require('dotenv').config();
const express = require('express');
const cors = require('cors');
const compression = require('compression');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const { Pool } = require('pg');
const { PrismaClient } = require('@prisma/client');
const {
  extractFromLine, scrapeProductUrl, parseExcelBuffer, parsePdfBuffer,
  parseImageBuffer, buildExcelExportBuffer, buildXml1C,
  enrichWithLLM, lookupBarcodeOnline, searchWebForProduct, isBlockedDomain,
  normalizeImageTo500WhiteBg, searchProductImages, assertSafeExternalUrl,
  DEFAULT_SITE_FLAGS, sanitizeBrandAndCountry, normalizeAttributesList,
  buildCharacteristicsHtml, buildApplicationHtml, formatDimensions, resolvePublicImageUrl
} = require('./parser');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 }
});

const prisma = new PrismaClient();
const app = express();
const PORT = process.env.PORT || 3000;

app.set('trust proxy', 1);

const DEFAULT_ALLOWED_ORIGINS = [
  'https://crm.officem.com.ua',
  'https://crm.37-60-246-45.nip.io',
  'https://nomenclature.37-60-246-45.nip.io',
  ...(process.env.NODE_ENV !== 'production' ? [
    'http://localhost:5173',
    'http://localhost:3000',
    'http://127.0.0.1:5173',
    'http://127.0.0.1:3000'
  ] : []),
  ...(process.env.CORS_ORIGINS ? process.env.CORS_ORIGINS.split(',').map(s => s.trim()).filter(Boolean) : [])
];
const ALLOWED_CORS_ORIGINS = new Set(DEFAULT_ALLOWED_ORIGINS);
const ALLOWED_FRAME_ANCESTORS = Array.from(new Set([
  "'self'",
  'https://crm.officem.com.ua',
  'https://crm.37-60-246-45.nip.io',
  ...(process.env.CRM_ORIGINS ? process.env.CRM_ORIGINS.split(',').map(s => s.trim()).filter(Boolean) : [])
]));

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
      connectSrc: ["'self'"],
      fontSrc: ["'self'", 'data:'],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'"],
      frameAncestors: ALLOWED_FRAME_ANCESTORS,
      upgradeInsecureRequests: null
    }
  },
  crossOriginEmbedderPolicy: false,
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  xFrameOptions: false
}));
app.use(compression());
app.use(cors({
  origin: (origin, callback) => {
    if (!origin || ALLOWED_CORS_ORIGINS.has(origin)) {
      return callback(null, true);
    }
    return callback(null, false);
  }
}));
app.use(express.json({ limit: '10mb' }));

// Security & authentication helpers
function getSsoSecret() {
  return process.env.SSO_SECRET || process.env.SYSTEM_API_SECRET || '';
}

function getSessionSecret() {
  const base = process.env.SESSION_SECRET || getSsoSecret();
  if (!base) return '';
  return crypto.createHash('sha256').update(`om24-nom-session:${base}`).digest('hex');
}

function get1CSecret() {
  return process.env.ONE_C_SECRET || process.env.SYSTEM_API_SECRET || '';
}

function safeEqual(a, b) {
  const s1 = String(a || '');
  const s2 = String(b || '');
  if (!s1 || !s2) return false;
  const h1 = crypto.createHash('sha256').update(s1).digest();
  const h2 = crypto.createHash('sha256').update(s2).digest();
  return crypto.timingSafeEqual(h1, h2);
}

const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

function parseAllowedTabs(allowedTabs) {
  if (Array.isArray(allowedTabs)) {
    return allowedTabs.map((s) => String(s || '').trim()).filter(Boolean);
  }
  if (typeof allowedTabs === 'string' && allowedTabs.trim()) {
    const raw = allowedTabs.trim();
    if (raw.startsWith('[')) {
      try {
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed.map((s) => String(s || '').trim()).filter(Boolean) : [];
      } catch (_) {
        return [];
      }
    }
    return raw.split(',').map((s) => s.trim()).filter(Boolean);
  }
  return [];
}

function canAccessNomenclatureSso(payload) {
  if (!payload || typeof payload !== 'object') return false;
  const role = String(payload.role || '').trim().toUpperCase();
  if (role === 'SYSADMIN' || payload.isChiefAdmin === true) return true;
  if (role === 'ADMIN' && payload.allowedTabs === undefined) return true;
  const tabs = parseAllowedTabs(payload.allowedTabs);
  return tabs.includes('nomenclature');
}

function issueSessionToken(userPayload) {
  const secret = getSessionSecret();
  if (!secret) throw new Error('Session secret is not configured');
  const payload = {
    email: String(userPayload.email || ''),
    name: String(userPayload.name || ''),
    role: String(userPayload.role || ''),
    department: userPayload.department ? String(userPayload.department) : null,
    ...(userPayload.allowedTabs !== undefined ? {
      allowedTabs: typeof userPayload.allowedTabs === 'string'
        ? userPayload.allowedTabs
        : parseAllowedTabs(userPayload.allowedTabs).join(',')
    } : {}),
    isChiefAdmin: Boolean(userPayload.isChiefAdmin),
    type: 'nom_session',
    iat: Date.now(),
    exp: Date.now() + SESSION_TTL_MS
  };
  const dataStr = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(dataStr).digest('base64url');
  return `${dataStr}.${sig}`;
}

function verifySessionToken(token) {
  const secret = getSessionSecret();
  if (!secret || !token || typeof token !== 'string' || !token.includes('.')) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [dataStr, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', secret).update(dataStr).digest('base64url');
  if (!safeEqual(sig, expectedSig)) return null;
  try {
    const payload = JSON.parse(Buffer.from(dataStr, 'base64url').toString('utf8'));
    if (payload?.type !== 'nom_session') return null;
    if (!payload.exp || Date.now() > payload.exp) return null;
    if (!payload.email && !payload.name) return null;
    return payload;
  } catch (_) {
    return null;
  }
}

function requireUserAuth(req, res, next) {
  const auth = String(req.headers.authorization || '');
  if (!auth.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Требуется авторизация через CRM OM24' });
  }
  const token = auth.slice(7).trim();
  const user = verifySessionToken(token);
  if (!user) {
    return res.status(401).json({ error: 'Сессия недействительна или истекла' });
  }
  if (!canAccessNomenclatureSso(user)) {
    return res.status(403).json({ error: 'Доступ к модулю «Создание товаров» запрещён в CRM' });
  }
  req.user = user;
  next();
}

function require1CAuth(req, res, next) {
  const secret = get1CSecret();
  if (!secret) {
    return res.status(503).json({ error: 'Токен интеграции 1С (ONE_C_SECRET) не настроен на сервере' });
  }
  const authHdr = String(req.headers.authorization || '');
  const bearer = authHdr.startsWith('Bearer ') ? authHdr.slice(7).trim() : '';
  const token = String(req.headers['x-1c-token'] || req.headers['x-api-key'] || bearer || '');
  if (!safeEqual(token, secret)) {
    return res.status(401).json({ error: 'Недействительный токен 1С' });
  }
  next();
}

function sendServerError(res, label, err) {
  console.error(`[API ERROR] ${label}:`, err);
  return res.status(500).json({ error: 'Внутренняя ошибка сервера' });
}

const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 180,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => req.path === '/health',
  message: { error: 'Слишком много запросов. Повторите через минуту.' }
});

const authLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Слишком много попыток авторизации. Повторите через минуту.' }
});

const heavyLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Превышен лимит запросов на распознавание/поиск. Подождите минуту.' }
});

app.use('/api', apiLimiter);

let syncState = {
  syncing: false,
  lastSyncAt: null,
  lastSyncCount: 0,
  lastError: null
};

// Read-only sync from officemanager.products into local Catalog1CCache
async function syncFromOfficemanager() {
  const omUrl = process.env.OM_DATABASE_URL;
  if (!omUrl) {
    return { skipped: true, reason: 'OM_DATABASE_URL not set' };
  }
  if (syncState.syncing) {
    return { skipped: true, reason: 'Sync already in progress' };
  }

  syncState.syncing = true;
  syncState.lastError = null;
  const pool = new Pool({ connectionString: omUrl, max: 2, connectionTimeoutMillis: 10000 });

  try {
    const { rows } = await pool.query(`
      SELECT
        product_id_1c,
        product_name,
        unit_of_measure,
        vendor_code,
        barcodes,
        pdv,
        assortiment_type
      FROM public.products
      WHERE product_id_1c IS NOT NULL
        AND product_id_1c NOT LIKE 'ocr_%'
        AND product_id_1c NOT LIKE 'UNMAPPED-%'
      ORDER BY product_id_1c
    `);

    const mapped = rows.map(r => {
      let barcodesArr = [];
      if (Array.isArray(r.barcodes)) {
        barcodesArr = r.barcodes.map(b => String(b).trim()).filter(Boolean);
      } else if (typeof r.barcodes === 'string' && r.barcodes.startsWith('[')) {
        try {
          barcodesArr = JSON.parse(r.barcodes).map(b => String(b).trim()).filter(Boolean);
        } catch (_) {}
      }
      return {
        code1C: String(r.product_id_1c).trim(),
        name: String(r.product_name || '').trim(),
        article: r.vendor_code ? String(r.vendor_code).trim() : null,
        barcode: barcodesArr[0] || null,
        barcodesJson: barcodesArr.length ? JSON.stringify(barcodesArr) : null,
        unit: r.unit_of_measure ? String(r.unit_of_measure).trim() : null,
        assortimentType: r.assortiment_type ? String(r.assortiment_type).trim() : null,
        vatRate: r.pdv ? String(r.pdv).trim() : null
      };
    });

    // Replace cache atomically in chunks inside a transaction (60s timeout for 11k+ rows)
    await prisma.$transaction(async (tx) => {
      await tx.catalog1CCache.deleteMany({});
      const chunkSize = 2500;
      for (let i = 0; i < mapped.length; i += chunkSize) {
        await tx.catalog1CCache.createMany({
          data: mapped.slice(i, i + chunkSize),
          skipDuplicates: true
        });
      }
    }, { maxWait: 10000, timeout: 60000 });

    syncState.lastSyncAt = new Date().toISOString();
    syncState.lastSyncCount = mapped.length;
    await refreshCatalogIndex();
    console.log(`[OM SYNC] Synced ${mapped.length} real 1C products from officemanager`);
    return { ok: true, count: mapped.length, lastSyncAt: syncState.lastSyncAt };
  } catch (err) {
    syncState.lastError = err.message;
    console.error('[OM SYNC ERROR]:', err.message);
    throw err;
  } finally {
    syncState.syncing = false;
    await pool.end().catch(() => {});
  }
}

// Seed initial presets & run initial OM sync
const DEFAULT_PRESETS = [
  { keywords: 'папір,бумага,а4,а3,svetocopy,zoom,xerox,блокнот,зошит,тетрад,стікер,стикер', category1C: 'Канцтовары / Бумага и бумажная продукция', nomenclatureType: 'Товар', defaultUnit: 'пач', vatRate: '20%', uktzed: '4802 56 20 00', dk021: '30197630-1' },
  { keywords: 'ручка,маркер,олівець,карандаш,степлер,скріпки,скрепки,папка,файл,клей,ножиці,ножницы,реєстратор', category1C: 'Канцтовары / Офисные принадлежности', nomenclatureType: 'Товар', defaultUnit: 'шт', vatRate: '20%', uktzed: '9608 10 10 00', dk021: '30192000-1' },
  { keywords: 'скотч,стрейч,стрічка,лента,плівка,пленка,пломба,шпагат,коробка,гофроящик', category1C: 'Упаковочные материалы', nomenclatureType: 'Товар', defaultUnit: 'рул', vatRate: '20%', uktzed: '3919 10 80 00', dk021: '44423000-1' },
  { keywords: 'рукавички,перчатки,нітрилові,нитриловые,латекс,маска,бахіли,спецодяг,респіратор,жилет', category1C: 'Хозтовары / СИЗ и спецодежда', nomenclatureType: 'Товар', defaultUnit: 'уп', vatRate: '20%', uktzed: '4015 19 00 00', dk021: '18140000-2' },
  { keywords: 'мило,мыло,антисептик,дезінф,дезинф,засіб,средство,порошок,гель,доместос,domestos,fairy,cif', category1C: 'Хозтовары / Бытовая химия и дезинфекция', nomenclatureType: 'Товар', defaultUnit: 'шт', vatRate: '20%', uktzed: '3402 50 00 00', dk021: '39830000-9' },
  { keywords: 'серветки,салфетки,рушники,полотенца,туалетний,туалетная,паперові,бумажные', category1C: 'Хозтовары / Бумажная гигиена', nomenclatureType: 'Товар', defaultUnit: 'уп', vatRate: '20%', uktzed: '4818 20 10 00', dk021: '33760000-5' },
  { keywords: 'пакет,пакети,мішок,мешок,мішки,мешки,сміття,мусор,відро,ведро,швабра,щітка,щетка,губка', category1C: 'Хозтовары / Инвентарь и пакеты для мусора', nomenclatureType: 'Товар', defaultUnit: 'рул', vatRate: '20%', uktzed: '3923 21 00 00', dk021: '19640000-4' },
  { keywords: 'стакан,склянка,тарілка,тарелка,виделка,вилка,ложка,одноразов,контейнер,ланчбокс', category1C: 'Хозтовары / Одноразовая посуда', nomenclatureType: 'Товар', defaultUnit: 'уп', vatRate: '20%', uktzed: '3924 10 00 90', dk021: '39222100-5' },
  { keywords: 'кава,кофе,чай,вода,цукор,сахар,печиво,печенье,вершки,сливки', category1C: 'Продукты / Напитки и кофе', nomenclatureType: 'Товар', defaultUnit: 'уп', vatRate: '20%', uktzed: '0901 21 00 00', dk021: '15860000-4' },
  { keywords: 'картридж,тонер,барабан,чорнила,чернила,стрічка друк', category1C: 'IT и Оргтехника / Расходные материалы', nomenclatureType: 'Товар', defaultUnit: 'шт', vatRate: '20%', uktzed: '8443 99 90 00', dk021: '30125100-2' },
  { keywords: 'ноутбук,монітор,монитор,миша,мышь,клавіатура,клавиатура,кабель,hdmi,usb,флешка,принтер,роутер', category1C: 'IT и Оргтехника', nomenclatureType: 'Товар', defaultUnit: 'шт', vatRate: '20%', uktzed: '8471 60 60 00', dk021: '30230000-0' },
  { keywords: 'батарейк,акумулятор,лампа,лампочка,світильник,подовжувач,удлинитель,розетка', category1C: 'Электрика и освещение', nomenclatureType: 'Товар', defaultUnit: 'шт', vatRate: '20%', uktzed: '8506 10 11 00', dk021: '31400000-0' },
  { keywords: 'крісло,кресло,стілець,стул,стіл,стол,шафа,шкаф,сейф,тумба', category1C: 'Мебель и сейфы', nomenclatureType: 'Товар', defaultUnit: 'шт', vatRate: '20%', uktzed: '9401 31 00 00', dk021: '39110000-6' }
];

async function seedDefaults() {
  try {
    const existing = await prisma.categoryPreset.findMany();
    const existingCats = new Set(existing.map(e => e.category1C));
    const toAdd = DEFAULT_PRESETS.filter(p => !existingCats.has(p.category1C));
    if (toAdd.length > 0) {
      await prisma.categoryPreset.createMany({ data: toAdd });
    }

    if (process.env.OM_DATABASE_URL) {
      syncFromOfficemanager().catch(() => {});
    }
  } catch (err) {
    console.error('[SEED ERROR]:', err.message);
  }
}

function normalizeSku(str) {
  return String(str || '').toLowerCase().replace(/[\s\-_./\\]+/g, '').trim();
}

// Bilingual RU <-> UA normalization & synonym expansion
function crossLangNorm(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[ііїы]/g, 'и')
    .replace(/[єэё]/g, 'е')
    .replace(/ґ/g, 'г')
    .replace(/['’`"]/g, '')
    .replace(/(\d)([\p{L}])/gu, '$1 $2')
    .replace(/([\p{L}])(\d)/gu, '$1 $2')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const BILINGUAL_GROUPS = [
  ['бумаг', 'папир', 'папер'],
  ['карандаш', 'оливец', 'оливц'],
  ['шариков', 'кулков'],
  ['перчатк', 'рукавичк'],
  ['мусор', 'смитт'],
  ['мыл', 'мил'],
  ['салфет', 'сервет'],
  ['полотен', 'рушник'],
  ['коф', 'кав'],
  ['растворим', 'розчин'],
  ['сахар', 'цукор'],
  ['тетрад', 'зошит'],
  ['скоросшивател', 'швидкозшивач'],
  ['скреп', 'скрип'],
  ['ножниц', 'ножиц'],
  ['ластик', 'гумк'],
  ['ведр', 'видр'],
  ['мешок', 'мешк', 'мишок', 'мишк'],
  ['средств', 'засиб', 'засоб'],
  ['моющ', 'мий', 'миюч'],
  ['чистящ', 'чистяч'],
  ['черн', 'чорн'],
  ['бел', 'бил'],
  ['красн', 'червон'],
  ['желт', 'жовт'],
  ['прозрачн', 'прозор'],
  ['лист', 'арк'],
  ['лент', 'стричк'],
  ['набор', 'набир'],
  ['тарелк', 'тарилк'],
  ['стакан', 'склянк'],
  ['короб', 'ящ'],
  ['пачк', 'пач'],
  ['упаков', 'уп']
];

function expandTokenVariants(rawToken) {
  const norm = crossLangNorm(rawToken);
  if (!norm) return [];
  const variants = new Set([norm]);
  if (norm.length >= 5) {
    variants.add(norm.slice(0, norm.length - 1));
    variants.add(norm.slice(0, norm.length - 2));
  }
  for (const grp of BILINGUAL_GROUPS) {
    if (grp.some(stem => norm.startsWith(stem) || stem.startsWith(norm))) {
      for (const stem of grp) variants.add(stem);
    }
  }
  return Array.from(variants).filter(v => v.length >= 2);
}

let catalogMemIndex = [];

async function refreshCatalogIndex() {
  const all = await prisma.catalog1CCache.findMany();
  catalogMemIndex = all.map(item => ({
    ...item,
    normName: crossLangNorm(item.name),
    artLower: (item.article || '').toLowerCase(),
    artNorm: normalizeSku(item.article),
    bcStr: `${item.barcode || ''} ${item.barcodesJson || ''}`.replace(/\s+/g, '')
  }));
  return catalogMemIndex;
}

// Fast bilingual multi-factor search across full Catalog1CCache (RU + UA)
async function findCatalogMatches(query, { article = '', barcode = '', limit = 10 } = {}) {
  const cleanQ = String(query || '').trim();
  const cleanArt = String(article || '').trim();
  const cleanBc = String(barcode || '').replace(/\s+/g, '').trim();

  if (!cleanQ && !cleanArt && !cleanBc) return [];
  if (catalogMemIndex.length === 0) {
    await refreshCatalogIndex();
  }

  const normQ = crossLangNorm(cleanQ);
  const qTokens = normQ.split(' ').filter(t => t.length >= 2);
  const expandedTokens = qTokens.map(t => expandTokenVariants(t));
  const cleanQLower = cleanQ.toLowerCase();
  const cleanArtLower = cleanArt.toLowerCase();
  const cleanArtNorm = normalizeSku(cleanArt);
  const qArtNorm = normalizeSku(cleanQ);

  const scored = [];
  for (const item of catalogMemIndex) {
    let score = 0;
    const reasons = [];

    if (cleanBc && item.bcStr.includes(cleanBc)) {
      score += 100;
      reasons.push('Штрихкод');
    }
    if (cleanQ && item.code1C === cleanQ) {
      score += 100;
      reasons.push('Код 1С');
    }
    if ((cleanArtNorm && item.artNorm === cleanArtNorm) || (qArtNorm.length >= 3 && item.artNorm === qArtNorm)) {
      score += 95;
      reasons.push('Точный артикул');
    } else if (cleanArtLower && (item.artLower.includes(cleanArtLower) || (cleanArtNorm.length >= 3 && item.artNorm.includes(cleanArtNorm)))) {
      score += 65;
      reasons.push('Артикул');
    }

    if (cleanQ && item.name.toLowerCase() === cleanQLower) {
      score += 95;
      reasons.push('Точное название');
    } else if (normQ && item.normName === normQ) {
      score += 92;
      reasons.push('Точное совпадение');
    } else if (normQ && item.normName.includes(normQ)) {
      score += 75;
      reasons.push('Фраза в названии');
    }

    if (expandedTokens.length > 0) {
      let matchedTokens = 0;
      for (const variants of expandedTokens) {
        if (variants.some(v => item.normName.includes(v) || item.artLower.includes(v))) {
          matchedTokens++;
        }
      }
      if (matchedTokens > 0) {
        const ratio = matchedTokens / expandedTokens.length;
        score += Math.round(ratio * 65);
        if (!reasons.length) reasons.push(`Совпадение ${matchedTokens}/${expandedTokens.length} слов (RU/UA)`);
      }
    }

    if (score >= 30) {
      const { normName, artLower, bcStr, ...plainItem } = item;
      scored.push({
        ...plainItem,
        matchScore: Math.min(100, score),
        matchReason: reasons.join(' · ') || 'Похожий товар'
      });
    }
  }

  scored.sort((a, b) => b.matchScore - a.matchScore);
  return scored.slice(0, limit);
}

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', service: 'om24-nomenclature', timestamp: new Date().toISOString() });
});

// SSO verification compatible with crm-om24-system /api/sso/officemanager
app.post('/api/sso/verify', authLimiter, (req, res) => {
  try {
    const secret = getSsoSecret();
    if (!secret) {
      return res.status(503).json({ error: 'SSO_SECRET не настроен на сервере' });
    }
    const { ssoToken } = req.body || {};
    if (!ssoToken || typeof ssoToken !== 'string' || !ssoToken.includes('.')) {
      return res.status(400).json({ error: 'Invalid SSO token' });
    }
    const parts = ssoToken.split('.');
    if (parts.length !== 2) {
      return res.status(400).json({ error: 'Invalid SSO token format' });
    }
    const [dataStr, signature] = parts;
    const expectedSig = crypto.createHmac('sha256', secret).update(dataStr).digest('base64');

    if (!safeEqual(signature, expectedSig)) {
      return res.status(403).json({ error: 'Invalid SSO signature' });
    }

    const payload = JSON.parse(Buffer.from(dataStr, 'base64').toString('utf8'));
    if (!payload || typeof payload !== 'object' || (!payload.email && !payload.name)) {
      return res.status(400).json({ error: 'Invalid SSO payload' });
    }
    if (payload.exp && Date.now() > payload.exp) {
      return res.status(401).json({ error: 'SSO token expired' });
    }
    if (!canAccessNomenclatureSso(payload)) {
      return res.status(403).json({ error: 'Доступ к модулю «Создание товаров» запрещён в CRM' });
    }

    const sessionToken = issueSessionToken(payload);
    res.json({
      user: {
        email: payload.email || '',
        name: payload.name || '',
        role: payload.role || '',
        department: payload.department || null
      },
      sessionToken
    });
  } catch (err) {
    return res.status(400).json({ error: 'Invalid SSO token' });
  }
});

app.get('/api/sso/me', requireUserAuth, (req, res) => {
  res.json({
    user: {
      email: req.user.email,
      name: req.user.name,
      role: req.user.role,
      department: req.user.department
    }
  });
});

// 1C catalog stats & sync
app.get('/api/1c/catalog/stats', requireUserAuth, async (req, res) => {
  try {
    const totalItems = await prisma.catalog1CCache.count();
    res.json({
      totalItems,
      lastSyncAt: syncState.lastSyncAt,
      syncing: syncState.syncing,
      lastError: syncState.lastError ? 'Ошибка синхронизации (подробности в логах сервера)' : null
    });
  } catch (err) {
    return sendServerError(res, 'catalog/stats', err);
  }
});

app.get('/api/1c/catalog/search', requireUserAuth, async (req, res) => {
  try {
    const q = String(req.query.q || '').trim().slice(0, 160);
    if (!q) return res.json([]);
    const matches = await findCatalogMatches(q, {
      barcode: /^\d{8,14}$/.test(q) ? q : '',
      article: q.length <= 32 ? q : '',
      limit: 15
    });
    res.json(matches);
  } catch (err) {
    return sendServerError(res, 'catalog/search', err);
  }
});

app.post('/api/1c/sync-from-om', requireUserAuth, heavyLimiter, async (req, res) => {
  try {
    const result = await syncFromOfficemanager();
    const totalItems = await prisma.catalog1CCache.count();
    res.json({ ...result, totalItems });
  } catch (err) {
    return sendServerError(res, 'sync-from-om', err);
  }
});

// Smart extraction endpoint (URL scraping, text, invoice line, barcode)
app.post('/api/products/smart-extract', requireUserAuth, heavyLimiter, async (req, res) => {
  try {
    const { input = '', sourceType = 'text' } = req.body || {};
    const raw = String(input).trim().slice(0, 2000);
    if (!raw) {
      return res.status(400).json({ error: 'Пустой запрос для анализа' });
    }

    let detectedType = sourceType;
    if (sourceType === 'url' || /^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) {
      detectedType = 'url';
      try {
        await assertSafeExternalUrl(raw);
      } catch (urlErr) {
        return res.status(400).json({ error: urlErr.message || 'Недопустимая ссылка' });
      }
    } else if (/^\d{8,14}$/.test(raw)) {
      detectedType = 'barcode';
    }

    const presets = await prisma.categoryPreset.findMany();
    let parsed;
    if (detectedType === 'url') {
      parsed = await scrapeProductUrl(raw, presets);
    } else if (detectedType === 'barcode') {
      const online = await lookupBarcodeOnline(raw);
      const baseName = online?.name || `Товар по штрихкоду ${raw}`;
      parsed = {
        ...extractFromLine(baseName, presets),
        name: baseName,
        fullName1C: [baseName, online?.brand].filter(Boolean).join(' '),
        brand: online?.brand || '',
        imageUrl: online?.imageUrl || '',
        weightKg: online?.weightKg ?? null,
        barcode: raw
      };
    } else {
      parsed = extractFromLine(raw, presets);
    }

    parsed = await enrichWithLLM(raw, parsed, presets);

    // Automatically ensure a 500x500 white-background product image is fetched and stored
    let finalImageUrl = '';
    try {
      let candidateUrl = parsed.imageUrl || '';
      if (!candidateUrl && parsed.name) {
        const imgs = await searchProductImages(parsed.name);
        if (imgs.length > 0) candidateUrl = imgs[0].image;
      }
      if (candidateUrl) {
        const processed = await normalizeImageTo500WhiteBg(candidateUrl);
        if (processed) {
          const savedImg = await prisma.productImage.create({
            data: { data: processed, mimeType: 'image/jpeg', width: 500, height: 500, sourceUrl: candidateUrl }
          });
          finalImageUrl = `/api/images/${savedImg.id}.jpg`;
        }
      }
    } catch (_) {}

    // Search full 1C cache for duplicates
    const duplicateMatches = await findCatalogMatches(parsed.name, {
      article: parsed.article,
      barcode: parsed.barcode,
      limit: 8
    });
    const duplicate = duplicateMatches[0] || null;

    res.json({
      sourceType: detectedType,
      sourceInput: raw,
      name: parsed.name,
      fullName1C: parsed.fullName1C || parsed.name,
      nameUk: parsed.nameUk || parsed.name,
      nameRu: parsed.nameRu || parsed.name,
      brand: parsed.brand || '',
      countryOfOrigin: parsed.countryOfOrigin || '',
      article: parsed.article || '',
      manufacturerSku: parsed.manufacturerSku || parsed.article || '',
      barcode: parsed.barcode || '',
      barcodes: Array.isArray(parsed.barcodes) && parsed.barcodes.length
        ? parsed.barcodes
        : (parsed.barcode ? [parsed.barcode] : []),
      unit: parsed.unit !== 'шт' ? parsed.unit : (duplicate?.unit || parsed.unit || 'шт'),
      packQty: parsed.packQty || 1,
      packUnit: parsed.packUnit || '',
      orderMultiple: parsed.orderMultiple || 1,
      boxQty: parsed.boxQty ?? null,
      priceIn: parsed.priceIn ?? null,
      priceSite: parsed.priceSite ?? null,
      vatRate: duplicate?.vatRate || parsed.vatRate || '20%',
      category1C: parsed.category1C || '',
      nomenclatureType: parsed.nomenclatureType || 'Товар',
      assortimentType: duplicate?.assortimentType || parsed.assortimentType || 'Прайс',
      uktzed: duplicate?.uktzed || parsed.uktzed || '',
      dk021: parsed.dk021 || '',
      weightKg: parsed.weightKg ?? null,
      dimLength: parsed.dimLength ?? null,
      dimWidth: parsed.dimWidth ?? null,
      dimDepth: parsed.dimDepth ?? null,
      dimUnit: parsed.dimUnit || 'мм',
      dimensions: formatDimensions(parsed.dimLength, parsed.dimWidth, parsed.dimDepth, parsed.dimUnit || 'мм'),
      imageUrl: finalImageUrl || parsed.imageUrl || '',
      description: parsed.description || '',
      descriptionUk: parsed.descriptionUk || parsed.description || '',
      descriptionRu: parsed.descriptionRu || parsed.description || '',
      applicationHtml: parsed.applicationHtml || '',
      characteristicsHtml: parsed.characteristicsHtml || buildCharacteristicsHtml(parsed.attributes || []),
      attributes: normalizeAttributesList(parsed.attributes || []),
      siteFlags: parsed.siteFlags || { ...DEFAULT_SITE_FLAGS },
      scrapeStatus: parsed.scrapeStatus || null,
      aiEnriched: !!parsed.aiEnriched,
      duplicateMatch: duplicate,
      duplicateMatches,
      confidence: {
        name: parsed.name ? 'high' : 'low',
        category1C: parsed.matchedPreset ? 'high' : 'review',
        uktzed: parsed.uktzed ? 'review' : 'low',
        unit: 'high'
      }
    });
  } catch (err) {
    return sendServerError(res, 'products/smart-extract', err);
  }
});

// Serve processed 500x500 white-bg images from PostgreSQL (UUID v4 unguessable IDs for <img> & 1C sync)
app.get('/api/images/:id', async (req, res) => {
  try {
    const cleanId = String(req.params.id || '').replace(/\.jpg$/i, '');
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanId)) {
      return res.status(400).send('Invalid image id');
    }
    const img = await prisma.productImage.findUnique({ where: { id: cleanId } });
    if (!img) return res.status(404).send('Not found');
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.send(Buffer.from(img.data));
  } catch (err) {
    return sendServerError(res, 'images/:id', err);
  }
});

// Search product images in web
app.post('/api/products/search-images', requireUserAuth, heavyLimiter, async (req, res) => {
  try {
    const q = String(req.body?.query || '').trim().slice(0, 200);
    if (!q) return res.status(400).json({ error: 'Пустой запрос для поиска фото' });
    const images = await searchProductImages(q);
    res.json({ images });
  } catch (err) {
    return sendServerError(res, 'products/search-images', err);
  }
});

// Download or upload an image and normalize to 500x500 JPEG on pure white background
app.post('/api/products/process-image', requireUserAuth, heavyLimiter, upload.single('file'), async (req, res) => {
  try {
    const source = req.file ? req.file.buffer : req.body?.url;
    if (!source) return res.status(400).json({ error: 'Передайте файл или URL картинки' });
    if (typeof source === 'string') {
      try {
        await assertSafeExternalUrl(source);
      } catch (urlErr) {
        return res.status(400).json({ error: urlErr.message || 'Недопустимый URL картинки' });
      }
    }
    const processed = await normalizeImageTo500WhiteBg(source);
    if (!processed) {
      return res.status(422).json({ error: 'Не удалось загрузить или обработать изображение' });
    }
    const saved = await prisma.productImage.create({
      data: {
        data: processed,
        mimeType: 'image/jpeg',
        width: 500,
        height: 500,
        sourceUrl: typeof source === 'string' ? source.slice(0, 1000) : null
      }
    });
    res.json({ imageUrl: `/api/images/${saved.id}.jpg`, width: 500, height: 500 });
  } catch (err) {
    return sendServerError(res, 'products/process-image', err);
  }
});

// Web search endpoint (find product pages right inside CRM)
app.post('/api/products/web-search', requireUserAuth, heavyLimiter, async (req, res) => {
  try {
    const q = String(req.body?.query || '').trim().slice(0, 200);
    if (!q) return res.status(400).json({ error: 'Пустой поисковый запрос' });
    const results = await searchWebForProduct(q);
    res.json({ results });
  } catch (err) {
    return sendServerError(res, 'products/web-search', err);
  }
});

// Batch parse endpoint (Excel .xlsx/.xls/.csv, PDF, or multi-line pasted text)
app.post('/api/products/parse-batch', requireUserAuth, heavyLimiter, upload.single('file'), async (req, res) => {
  try {
    const presets = await prisma.categoryPreset.findMany();
    let parsedItems = [];

    if (req.file) {
      const ext = path.extname(req.file.originalname).toLowerCase();
      if (['.xlsx', '.xls', '.csv'].includes(ext)) {
        parsedItems = parseExcelBuffer(req.file.buffer, presets);
      } else if (ext === '.pdf') {
        parsedItems = await parsePdfBuffer(req.file.buffer, presets);
      } else if (['.png', '.jpg', '.jpeg', '.webp'].includes(ext)) {
        const ocr = await parseImageBuffer(req.file.buffer, presets, req.file.mimetype);
        parsedItems = ocr.items;
      } else {
        return res.status(400).json({ error: `Неподдерживаемый формат файла: ${ext}. Разрешены .xlsx, .xls, .csv, .pdf, .png, .jpg, .webp` });
      }
    } else if (req.body?.text) {
      const lines = String(req.body.text).split(/\r?\n/).map(l => l.trim()).filter(l => l.length >= 4);
      parsedItems = lines.slice(0, 100).map(l => extractFromLine(l.replace(/^\d+[.)]\s*/, ''), presets));
    } else {
      return res.status(400).json({ error: 'Передайте файл или текст со списком товаров' });
    }

    // Check every parsed item against 1C catalog & existing drafts
    const enriched = [];
    for (const item of parsedItems) {
      const conflicts = await checkStrictDuplicates({
        name: item.name,
        fullName1C: item.fullName1C,
        article: item.article,
        barcode: item.barcode
      });
      const fuzzyMatches = conflicts.length === 0
        ? await findCatalogMatches(item.name, { article: item.article, barcode: item.barcode, limit: 2 })
        : [];
      enriched.push({
        ...item,
        sourceType: req.file ? 'file' : 'batch_text',
        conflicts,
        isDuplicate: conflicts.length > 0,
        fuzzyMatch: fuzzyMatches[0] || null
      });
    }

    res.json({
      total: enriched.length,
      duplicatesCount: enriched.filter(x => x.isDuplicate).length,
      newCount: enriched.filter(x => !x.isDuplicate).length,
      items: enriched
    });
  } catch (err) {
    return sendServerError(res, 'products/parse-batch', err);
  }
});

const ALLOWED_USER_STATUSES = new Set(['draft', 'review', 'ready_for_1c']);
const ALLOWED_FILTER_STATUSES = new Set(['draft', 'review', 'ready_for_1c', 'archived', 'synced_1c']);

function buildStatusWhere(status) {
  if (!status || status === 'all') return {};
  if (status === 'active') return { status: { in: ['draft', 'review', 'ready_for_1c'] } };
  if (ALLOWED_FILTER_STATUSES.has(status)) return { status };
  return {};
}

function parsePositiveInt(raw) {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function parseOptionalFloat(val) {
  if (val === undefined || val === null || val === '') return null;
  const n = parseFloat(val);
  return Number.isFinite(n) ? n : null;
}

function cleanOptStr(val, maxLen = 500) {
  if (val === undefined || val === null) return null;
  const s = String(val).trim();
  return s ? s.slice(0, maxLen) : null;
}

function getPublicBaseUrl(req) {
  if (process.env.PUBLIC_URL) return process.env.PUBLIC_URL.replace(/\/+$/, '');
  const host = req.get('host');
  if (host) return `${req.protocol}://${host}`;
  return 'https://nomenclature.37-60-246-45.nip.io';
}

function safeParseJson(str, fallback) {
  if (!str) return fallback;
  try { return JSON.parse(str); } catch (_) { return fallback; }
}

function normalizeBarcodesInput(barcodesVal, primaryBarcode) {
  const list = [];
  if (Array.isArray(barcodesVal)) {
    for (const b of barcodesVal) {
      const s = String(b || '').replace(/\s+/g, '').trim();
      if (s && !list.includes(s)) list.push(s.slice(0, 64));
    }
  } else if (typeof barcodesVal === 'string' && barcodesVal.trim()) {
    for (const b of barcodesVal.split(/[\s,;]+/)) {
      const s = b.trim();
      if (s && !list.includes(s)) list.push(s.slice(0, 64));
    }
  }
  const mainBc = String(primaryBarcode || '').replace(/\s+/g, '').trim();
  if (mainBc && !list.includes(mainBc)) list.unshift(mainBc);
  return list.slice(0, 10);
}

function normalizeSiteFlags(raw) {
  const base = { ...DEFAULT_SITE_FLAGS };
  if (raw && typeof raw === 'object') {
    for (const k of Object.keys(base)) {
      if (raw[k] !== undefined) base[k] = Boolean(raw[k]);
    }
  }
  return base;
}

function serializeDraftForUi(p) {
  const attrs = normalizeAttributesList(safeParseJson(p.attributesJson, []));
  const barcodes = safeParseJson(p.barcodesJson, p.barcode ? [p.barcode] : []);
  const siteFlags = normalizeSiteFlags(safeParseJson(p.siteFlagsJson, null));
  return {
    ...p,
    dimensions: formatDimensions(p.dimLength, p.dimWidth, p.dimDepth, p.dimUnit || 'мм'),
    attributes: attrs,
    barcodes,
    siteFlags,
    characteristicsHtml: p.characteristicsHtml || buildCharacteristicsHtml(attrs)
  };
}

function serializeProductFor1C(p, publicBaseUrl = '') {
  const attrs = normalizeAttributesList(safeParseJson(p.attributesJson, []));
  const barcodes = normalizeBarcodesInput(safeParseJson(p.barcodesJson, []), p.barcode);
  const siteFlags = normalizeSiteFlags(safeParseJson(p.siteFlagsJson, null));
  return {
    id: p.id,
    status: p.status,
    name: p.name,
    fullName1C: p.fullName1C || p.name,
    nameUk: p.nameUk || p.name,
    nameRu: p.nameRu || p.name,
    brand: p.brand || '',
    countryOfOrigin: p.countryOfOrigin || '',
    article: p.article || '',
    manufacturerSku: p.manufacturerSku || p.article || '',
    barcode: p.barcode || '',
    barcodes,
    category1C: p.category1C || '',
    nomenclatureType: p.nomenclatureType || 'Товар',
    assortimentType: p.assortimentType || 'Прайс',
    unit: p.unit || 'шт',
    packQty: p.packQty ?? 1,
    packUnit: p.packUnit || '',
    orderMultiple: p.orderMultiple ?? 1,
    boxQty: p.boxQty ?? null,
    priceIn: p.priceIn ?? null,
    priceSite: p.priceSite ?? null,
    vatRate: p.vatRate || '20%',
    uktzed: p.uktzed || '',
    dk021: p.dk021 || '',
    weightKg: p.weightKg ?? null,
    dimensions: formatDimensions(p.dimLength, p.dimWidth, p.dimDepth, p.dimUnit || 'мм'),
    imageUrl: resolvePublicImageUrl(p.imageUrl, publicBaseUrl),
    descriptionUk: p.descriptionUk || p.description || '',
    descriptionRu: p.descriptionRu || p.description || '',
    applicationHtml: p.applicationHtml || '',
    characteristicsHtml: p.characteristicsHtml || buildCharacteristicsHtml(attrs),
    attributes: attrs,
    siteFlags,
    createdByEmail: p.createdByEmail || null,
    createdByName: p.createdByName || null,
    createdAt: p.createdAt instanceof Date ? p.createdAt.toISOString() : p.createdAt,
    pulledAt: p.pulledAt instanceof Date ? p.pulledAt.toISOString() : (p.pulledAt || null),
    pullBatchId: p.pullBatchId || null
  };
}

function buildExtendedCreateData(data, { defaultSourceType = 'text', status = 'draft', createdByEmail = null, createdByName = null } = {}) {
  const name = String(data.name || '').trim().slice(0, 300);
  const { brand, countryOfOrigin } = sanitizeBrandAndCountry(data.brand, data.countryOfOrigin);
  const primaryBarcode = cleanOptStr(data.barcode, 64);
  const barcodes = normalizeBarcodesInput(data.barcodes, primaryBarcode);
  const attrs = normalizeAttributesList(data.attributes || []);
  const siteFlags = normalizeSiteFlags(data.siteFlags);
  const packQtyVal = parseOptionalFloat(data.packQty);
  const ordMultVal = parsePositiveInt(data.orderMultiple);
  const boxQtyVal = parsePositiveInt(data.boxQty);
  const dims = data.dimensions && typeof data.dimensions === 'object' ? data.dimensions : {};
  const dimLength = parseOptionalFloat(data.dimLength !== undefined ? data.dimLength : dims.length);
  const dimWidth = parseOptionalFloat(data.dimWidth !== undefined ? data.dimWidth : dims.width);
  const dimDepth = parseOptionalFloat(data.dimDepth !== undefined ? data.dimDepth : dims.depth);
  const dimUnit = cleanOptStr(data.dimUnit !== undefined ? data.dimUnit : dims.unit, 16) || 'мм';
  const appHtml = buildApplicationHtml(data.applicationHtml || data.applicationBullets);
  const charHtml = cleanOptStr(data.characteristicsHtml, 8000) || buildCharacteristicsHtml(attrs);

  return {
    sourceType: cleanOptStr(data.sourceType, 32) || defaultSourceType,
    sourceInput: cleanOptStr(data.sourceInput, 2000),
    name,
    fullName1C: cleanOptStr(data.fullName1C, 400) || name,
    nameUk: cleanOptStr(data.nameUk, 400) || name,
    nameRu: cleanOptStr(data.nameRu, 400) || name,
    brand: brand ? brand.slice(0, 120) : null,
    countryOfOrigin: countryOfOrigin ? countryOfOrigin.slice(0, 120) : null,
    article: cleanOptStr(data.article, 120),
    manufacturerSku: cleanOptStr(data.manufacturerSku, 120) || cleanOptStr(data.article, 120),
    barcode: primaryBarcode,
    barcodesJson: barcodes.length ? JSON.stringify(barcodes) : null,
    unit: cleanOptStr(data.unit, 32) || 'шт',
    packQty: packQtyVal && packQtyVal > 0 ? packQtyVal : 1,
    packUnit: cleanOptStr(data.packUnit, 32),
    orderMultiple: ordMultVal || 1,
    boxQty: boxQtyVal,
    priceIn: parseOptionalFloat(data.priceIn),
    priceSite: parseOptionalFloat(data.priceSite),
    vatRate: cleanOptStr(data.vatRate, 32) || '20%',
    category1C: cleanOptStr(data.category1C, 200),
    nomenclatureType: cleanOptStr(data.nomenclatureType, 64) || 'Товар',
    assortimentType: cleanOptStr(data.assortimentType, 64) || 'Прайс',
    uktzed: cleanOptStr(data.uktzed, 64),
    dk021: cleanOptStr(data.dk021, 64),
    weightKg: parseOptionalFloat(data.weightKg),
    dimLength,
    dimWidth,
    dimDepth,
    dimUnit,
    imageUrl: cleanOptStr(data.imageUrl, 500),
    description: cleanOptStr(data.description, 1500) || cleanOptStr(data.descriptionUk, 1500),
    descriptionUk: cleanOptStr(data.descriptionUk, 2500),
    descriptionRu: cleanOptStr(data.descriptionRu, 2500),
    applicationHtml: appHtml ? appHtml.slice(0, 4000) : null,
    characteristicsHtml: charHtml ? charHtml.slice(0, 8000) : null,
    attributesJson: attrs.length ? JSON.stringify(attrs) : null,
    siteFlagsJson: JSON.stringify(siteFlags),
    status,
    duplicateCode1C: cleanOptStr(data.duplicateCode1C, 64),
    duplicateName1C: cleanOptStr(data.duplicateName1C, 300),
    confidenceJson: data.confidence ? JSON.stringify(data.confidence).slice(0, 1000) : null,
    createdByEmail,
    createdByName
  };
}

// Bulk create non-duplicate products
app.post('/api/products/batch', requireUserAuth, async (req, res) => {
  try {
    const { items = [], status = 'draft' } = req.body || {};
    if (!Array.isArray(items)) return res.status(400).json({ error: 'Ожидается массив items' });
    const safeStatus = ALLOWED_USER_STATUSES.has(status) ? status : 'draft';
    const createdByEmail = cleanOptStr(req.user?.email, 200);
    const createdByName = cleanOptStr(req.user?.name, 200);
    const created = [];
    const skipped = [];

    for (const data of items.slice(0, 100)) {
      if (!data?.name?.trim()) continue;
      if (safeStatus === 'ready_for_1c' && !String(data.imageUrl || '').trim()) {
        skipped.push({ name: data.name, reason: 'Фото товара (500×500) обязательно перед отправкой в 1С.' });
        continue;
      }
      const conflicts = await checkStrictDuplicates({
        name: data.name,
        fullName1C: data.fullName1C,
        article: data.article,
        barcode: data.barcode
      });
      if (conflicts.length > 0) {
        skipped.push({ name: data.name, reason: conflicts[0].message });
        continue;
      }
      const createData = buildExtendedCreateData(data, {
        defaultSourceType: 'file',
        status: safeStatus,
        createdByEmail,
        createdByName
      });
      const item = await prisma.productDraft.create({ data: createData });
      created.push(serializeDraftForUi(item));
    }

    res.status(201).json({ createdCount: created.length, skippedCount: skipped.length, created, skipped });
  } catch (err) {
    return sendServerError(res, 'products/batch', err);
  }
});

// Export products to Excel (.xlsx) or XML (1C)
app.get('/api/products/export/xlsx', requireUserAuth, async (req, res) => {
  try {
    const status = String(req.query.status || 'all');
    const where = buildStatusWhere(status);
    const items = await prisma.productDraft.findMany({ where, orderBy: { createdAt: 'desc' } });
    const buf = buildExcelExportBuffer(items, getPublicBaseUrl(req));
    const fname = `nomenclature_${new Date().toISOString().slice(0, 10)}.xlsx`;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${fname}"`);
    res.send(buf);
  } catch (err) {
    return sendServerError(res, 'products/export/xlsx', err);
  }
});

app.get('/api/products/export/xml', requireUserAuth, async (req, res) => {
  try {
    const status = String(req.query.status || 'all');
    const where = buildStatusWhere(status);
    const items = await prisma.productDraft.findMany({ where, orderBy: { createdAt: 'desc' } });
    const xml = buildXml1C(items, getPublicBaseUrl(req));
    const fname = `nomenclature_1c_${new Date().toISOString().slice(0, 10)}.xml`;
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${fname}"`);
    res.send(xml);
  } catch (err) {
    return sendServerError(res, 'products/export/xml', err);
  }
});

// List products
app.get('/api/products', requireUserAuth, async (req, res) => {
  try {
    const status = String(req.query.status || 'all');
    const search = req.query.search ? String(req.query.search).trim().slice(0, 120) : '';
    const where = buildStatusWhere(status);
    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { article: { contains: search, mode: 'insensitive' } },
        { barcode: { contains: search, mode: 'insensitive' } },
        { brand: { contains: search, mode: 'insensitive' } }
      ];
    }
    const items = await prisma.productDraft.findMany({
      where,
      orderBy: { createdAt: 'desc' }
    });
    res.json(items.map(serializeDraftForUi));
  } catch (err) {
    return sendServerError(res, 'products/list', err);
  }
});

// Normalize product title for strict duplicate comparison
function normalizeTitle(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/(\d)([\p{L}])/gu, '$1 $2')
    .replace(/([\p{L}])(\d)/gu, '$1 $2')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Strict programmatic duplicate check across 1C catalog AND existing drafts
async function checkStrictDuplicates({ name, fullName1C, article, barcode, excludeDraftId = null }) {
  const conflicts = [];
  const cleanBc = String(barcode || '').replace(/\s+/g, '').trim();
  const cleanArt = String(article || '').trim();
  const normArt = normalizeSku(cleanArt);
  const normName = normalizeTitle(name);
  const normFull = normalizeTitle(fullName1C);

  // 1. Strict Barcode check
  if (cleanBc.length >= 4) {
    const bcIn1C = await prisma.catalog1CCache.findFirst({
      where: {
        OR: [
          { barcode: cleanBc },
          { barcodesJson: { contains: `"${cleanBc}"` } }
        ]
      }
    });
    if (bcIn1C) {
      conflicts.push({
        field: 'barcode',
        source: '1c',
        code1C: bcIn1C.code1C,
        name: bcIn1C.name,
        article: bcIn1C.article,
        barcode: cleanBc,
        message: `Штрихкод ${cleanBc} уже существует в 1С (${bcIn1C.code1C} — ${bcIn1C.name})`
      });
    }

    const bcInDrafts = await prisma.productDraft.findFirst({
      where: {
        barcode: cleanBc,
        ...(excludeDraftId ? { id: { not: excludeDraftId } } : {})
      }
    });
    if (bcInDrafts) {
      conflicts.push({
        field: 'barcode',
        source: 'draft',
        draftId: bcInDrafts.id,
        name: bcInDrafts.name,
        article: bcInDrafts.article,
        barcode: cleanBc,
        message: `Штрихкод ${cleanBc} уже есть в очереди карточек (#${bcInDrafts.id} — ${bcInDrafts.name})`
      });
    }
  }

  // 2. Strict Article (SKU) check (insensitive to case, spaces, hyphens)
  if (normArt.length >= 3) {
    if (catalogMemIndex.length === 0) await refreshCatalogIndex();
    const artIn1C = catalogMemIndex.find(c => c.artNorm === normArt);
    if (artIn1C) {
      conflicts.push({
        field: 'article',
        source: '1c',
        code1C: artIn1C.code1C,
        name: artIn1C.name,
        article: artIn1C.article,
        barcode: artIn1C.barcode,
        message: `Артикул "${cleanArt}" уже существует в 1С (${artIn1C.code1C} — ${artIn1C.name})`
      });
    }

    const draftsWithArt = await prisma.productDraft.findMany({
      where: {
        article: { not: null },
        ...(excludeDraftId ? { id: { not: excludeDraftId } } : {})
      }
    });
    const artInDrafts = draftsWithArt.find(d => normalizeSku(d.article) === normArt);
    if (artInDrafts) {
      conflicts.push({
        field: 'article',
        source: 'draft',
        draftId: artInDrafts.id,
        name: artInDrafts.name,
        article: artInDrafts.article,
        barcode: artInDrafts.barcode,
        message: `Артикул "${cleanArt}" уже есть в очереди карточек (#${artInDrafts.id} — ${artInDrafts.name})`
      });
    }
  }

  // 3. Strict Normalized Name check
  if (normName.length >= 3) {
    const tokens = normName.split(' ').filter(t => t.length >= 2).slice(0, 4);
    if (tokens.length > 0) {
      const nameCandidates1C = await prisma.catalog1CCache.findMany({
        where: { AND: tokens.map(t => ({ name: { contains: t, mode: 'insensitive' } })) },
        take: 30
      });
      const exact1C = nameCandidates1C.find(c => {
        const cn = normalizeTitle(c.name);
        return cn === normName || (normFull && cn === normFull);
      });
      if (exact1C) {
        conflicts.push({
          field: 'name',
          source: '1c',
          code1C: exact1C.code1C,
          name: exact1C.name,
          article: exact1C.article,
          barcode: exact1C.barcode,
          message: `Товар с таким названием уже есть в 1С (${exact1C.code1C} — ${exact1C.name})`
        });
      }

      const nameCandidatesDrafts = await prisma.productDraft.findMany({
        where: {
          AND: tokens.map(t => ({ name: { contains: t, mode: 'insensitive' } })),
          ...(excludeDraftId ? { id: { not: excludeDraftId } } : {})
        },
        take: 20
      });
      const exactDraft = nameCandidatesDrafts.find(d => {
        const dn = normalizeTitle(d.name);
        return dn === normName || (normFull && dn === normFull);
      });
      if (exactDraft) {
        conflicts.push({
          field: 'name',
          source: 'draft',
          draftId: exactDraft.id,
          name: exactDraft.name,
          article: exactDraft.article,
          barcode: exactDraft.barcode,
          message: `Товар с таким названием уже есть в очереди (#${exactDraft.id} — ${exactDraft.name})`
        });
      }
    }
  }

  return conflicts;
}

// Check duplicates endpoint (live form validation)
app.post('/api/products/check-duplicates', requireUserAuth, async (req, res) => {
  try {
    const conflicts = await checkStrictDuplicates(req.body || {});
    res.json({ hasConflicts: conflicts.length > 0, conflicts });
  } catch (err) {
    return sendServerError(res, 'products/check-duplicates', err);
  }
});

// Create product draft (with strict duplicate blocking)
app.post('/api/products', requireUserAuth, async (req, res) => {
  try {
    const data = req.body || {};
    const name = String(data.name || '').trim().slice(0, 300);
    if (!name) {
      return res.status(400).json({ error: 'Название товара обязательно' });
    }
    const status = data.status ? String(data.status) : 'draft';
    if (!ALLOWED_USER_STATUSES.has(status)) {
      return res.status(400).json({ error: 'Недопустимый статус карточки' });
    }
    if (status === 'ready_for_1c' && !String(data.imageUrl || '').trim()) {
      return res.status(400).json({ error: 'Фото товара (500×500) обязательно перед отправкой в 1С.' });
    }
    const conflicts = await checkStrictDuplicates({
      name,
      fullName1C: data.fullName1C,
      article: data.article,
      barcode: data.barcode
    });
    if (conflicts.length > 0) {
      return res.status(409).json({
        error: conflicts[0].message,
        conflicts
      });
    }

    const createData = buildExtendedCreateData(data, {
      defaultSourceType: 'text',
      status,
      createdByEmail: cleanOptStr(req.user?.email, 200),
      createdByName: cleanOptStr(req.user?.name, 200)
    });
    const item = await prisma.productDraft.create({ data: createData });
    res.status(201).json(serializeDraftForUi(item));
  } catch (err) {
    return sendServerError(res, 'products/create', err);
  }
});

// Update product draft (with strict allowlist & duplicate blocking when key fields change)
app.patch('/api/products/:id', requireUserAuth, async (req, res) => {
  try {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ error: 'Некорректный ID карточки' });
    }
    const existing = await prisma.productDraft.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ error: 'Карточка не найдена' });
    }

    const data = req.body || {};
    if (data.status !== undefined && !ALLOWED_USER_STATUSES.has(String(data.status))) {
      return res.status(400).json({ error: 'Недопустимый статус карточки' });
    }

    const targetStatus = data.status !== undefined ? String(data.status) : existing.status;
    const effectiveImg = data.imageUrl !== undefined ? data.imageUrl : existing.imageUrl;
    if (targetStatus === 'ready_for_1c' && !String(effectiveImg || '').trim()) {
      return res.status(400).json({ error: 'Фото товара (500×500) обязательно перед отправкой в 1С.' });
    }

    if (data.name !== undefined || data.article !== undefined || data.barcode !== undefined) {
      const conflicts = await checkStrictDuplicates({
        name: data.name !== undefined ? data.name : existing.name,
        fullName1C: data.fullName1C !== undefined ? data.fullName1C : existing.fullName1C,
        article: data.article !== undefined ? data.article : existing.article,
        barcode: data.barcode !== undefined ? data.barcode : existing.barcode,
        excludeDraftId: id
      });
      if (conflicts.length > 0) {
        return res.status(409).json({
          error: conflicts[0].message,
          conflicts
        });
      }
    }

    const updatePayload = {};
    if (data.name !== undefined) {
      const trimmedName = String(data.name || '').trim().slice(0, 300);
      if (!trimmedName) return res.status(400).json({ error: 'Название товара не может быть пустым' });
      updatePayload.name = trimmedName;
    }
    if (data.fullName1C !== undefined) updatePayload.fullName1C = cleanOptStr(data.fullName1C, 400);
    if (data.nameUk !== undefined) updatePayload.nameUk = cleanOptStr(data.nameUk, 400);
    if (data.nameRu !== undefined) updatePayload.nameRu = cleanOptStr(data.nameRu, 400);
    if (data.brand !== undefined || data.countryOfOrigin !== undefined) {
      const { brand, countryOfOrigin } = sanitizeBrandAndCountry(
        data.brand !== undefined ? data.brand : existing.brand,
        data.countryOfOrigin !== undefined ? data.countryOfOrigin : existing.countryOfOrigin
      );
      if (data.brand !== undefined) updatePayload.brand = brand ? brand.slice(0, 120) : null;
      if (data.countryOfOrigin !== undefined || brand !== (data.brand || '')) {
        updatePayload.countryOfOrigin = countryOfOrigin ? countryOfOrigin.slice(0, 120) : null;
      }
    }
    if (data.article !== undefined) updatePayload.article = cleanOptStr(data.article, 120);
    if (data.manufacturerSku !== undefined) updatePayload.manufacturerSku = cleanOptStr(data.manufacturerSku, 120);
    if (data.barcode !== undefined) updatePayload.barcode = cleanOptStr(data.barcode, 64);
    if (data.barcodes !== undefined || data.barcode !== undefined) {
      const bcs = normalizeBarcodesInput(
        data.barcodes !== undefined ? data.barcodes : safeParseJson(existing.barcodesJson, []),
        data.barcode !== undefined ? data.barcode : existing.barcode
      );
      updatePayload.barcodesJson = bcs.length ? JSON.stringify(bcs) : null;
    }
    if (data.unit !== undefined) updatePayload.unit = cleanOptStr(data.unit, 32) || 'шт';
    if (data.packUnit !== undefined) updatePayload.packUnit = cleanOptStr(data.packUnit, 32);
    if (data.packQty !== undefined) {
      const pq = parseOptionalFloat(data.packQty);
      if (pq !== null && pq > 0) updatePayload.packQty = pq;
    }
    if (data.orderMultiple !== undefined) updatePayload.orderMultiple = parsePositiveInt(data.orderMultiple) || 1;
    if (data.boxQty !== undefined) updatePayload.boxQty = parsePositiveInt(data.boxQty);
    if (data.priceIn !== undefined) updatePayload.priceIn = parseOptionalFloat(data.priceIn);
    if (data.priceSite !== undefined) updatePayload.priceSite = parseOptionalFloat(data.priceSite);
    if (data.vatRate !== undefined) updatePayload.vatRate = cleanOptStr(data.vatRate, 32) || '20%';
    if (data.category1C !== undefined) updatePayload.category1C = cleanOptStr(data.category1C, 200);
    if (data.nomenclatureType !== undefined) updatePayload.nomenclatureType = cleanOptStr(data.nomenclatureType, 64) || 'Товар';
    if (data.assortimentType !== undefined) updatePayload.assortimentType = cleanOptStr(data.assortimentType, 64) || 'Прайс';
    if (data.uktzed !== undefined) updatePayload.uktzed = cleanOptStr(data.uktzed, 64);
    if (data.dk021 !== undefined) updatePayload.dk021 = cleanOptStr(data.dk021, 64);
    if (data.weightKg !== undefined) updatePayload.weightKg = parseOptionalFloat(data.weightKg);
    if (data.dimLength !== undefined) updatePayload.dimLength = parseOptionalFloat(data.dimLength);
    if (data.dimWidth !== undefined) updatePayload.dimWidth = parseOptionalFloat(data.dimWidth);
    if (data.dimDepth !== undefined) updatePayload.dimDepth = parseOptionalFloat(data.dimDepth);
    if (data.dimUnit !== undefined) updatePayload.dimUnit = cleanOptStr(data.dimUnit, 16) || 'мм';
    if (data.imageUrl !== undefined) updatePayload.imageUrl = cleanOptStr(data.imageUrl, 500);
    if (data.description !== undefined) updatePayload.description = cleanOptStr(data.description, 1500);
    if (data.descriptionUk !== undefined) updatePayload.descriptionUk = cleanOptStr(data.descriptionUk, 2500);
    if (data.descriptionRu !== undefined) updatePayload.descriptionRu = cleanOptStr(data.descriptionRu, 2500);
    if (data.applicationHtml !== undefined) {
      const appHtml = buildApplicationHtml(data.applicationHtml);
      updatePayload.applicationHtml = appHtml ? appHtml.slice(0, 4000) : null;
    }
    if (data.attributes !== undefined) {
      const attrs = normalizeAttributesList(data.attributes);
      updatePayload.attributesJson = attrs.length ? JSON.stringify(attrs) : null;
      updatePayload.characteristicsHtml = attrs.length ? buildCharacteristicsHtml(attrs) : null;
    }
    if (data.siteFlags !== undefined) {
      updatePayload.siteFlagsJson = JSON.stringify(normalizeSiteFlags(data.siteFlags));
    }
    if (data.status !== undefined) updatePayload.status = String(data.status);
    if (data.duplicateCode1C !== undefined) updatePayload.duplicateCode1C = cleanOptStr(data.duplicateCode1C, 64);
    if (data.duplicateName1C !== undefined) updatePayload.duplicateName1C = cleanOptStr(data.duplicateName1C, 300);

    const item = await prisma.productDraft.update({
      where: { id },
      data: updatePayload
    });
    res.json(serializeDraftForUi(item));
  } catch (err) {
    return sendServerError(res, 'products/patch', err);
  }
});

// Delete product draft
app.delete('/api/products/:id', requireUserAuth, async (req, res) => {
  try {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ error: 'Некорректный ID карточки' });
    }
    await prisma.productDraft.delete({ where: { id } });
    res.json({ ok: true });
  } catch (err) {
    if (err.code === 'P2025') {
      return res.status(404).json({ error: 'Карточка не найдена' });
    }
    return sendServerError(res, 'products/delete', err);
  }
});

// Category presets
app.get('/api/presets', requireUserAuth, async (req, res) => {
  try {
    const presets = await prisma.categoryPreset.findMany({ orderBy: { id: 'asc' } });
    res.json(presets);
  } catch (err) {
    return sendServerError(res, 'presets', err);
  }
});

// 1C integration endpoints (machine-to-machine auth via ONE_C_SECRET)
app.post('/api/1c/sync-catalog', require1CAuth, async (req, res) => {
  try {
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    if (!items.length) return res.status(400).json({ error: 'Empty items array' });

    const mapped = items.slice(0, 50000).map(r => ({
      code1C: String(r.code1C || r.code || '').trim().slice(0, 64),
      name: String(r.name || '').trim().slice(0, 400),
      article: r.article ? String(r.article).trim().slice(0, 120) : null,
      barcode: r.barcode ? String(r.barcode).trim().slice(0, 64) : null,
      barcodesJson: Array.isArray(r.barcodes) ? JSON.stringify(r.barcodes).slice(0, 1000) : null,
      unit: r.unit ? String(r.unit).trim().slice(0, 32) : null,
      category: r.category ? String(r.category).trim().slice(0, 200) : null,
      assortimentType: r.assortimentType ? String(r.assortimentType).trim().slice(0, 64) : null,
      vatRate: r.vatRate ? String(r.vatRate).trim().slice(0, 32) : null,
      uktzed: r.uktzed ? String(r.uktzed).trim().slice(0, 64) : null
    })).filter(x => x.code1C && x.name);

    await prisma.$transaction(async (tx) => {
      await tx.catalog1CCache.deleteMany({});
      const chunkSize = 2500;
      for (let i = 0; i < mapped.length; i += chunkSize) {
        await tx.catalog1CCache.createMany({ data: mapped.slice(i, i + chunkSize), skipDuplicates: true });
      }
    }, { maxWait: 10000, timeout: 60000 });
    await refreshCatalogIndex();
    res.json({ ok: true, syncedCount: mapped.length });
  } catch (err) {
    return sendServerError(res, '1c/sync-catalog', err);
  }
});

// Read-only queue preview (does NOT archive; use /api/1c/exchange/pull-products for timer polling)
app.get('/api/1c/pending', require1CAuth, async (req, res) => {
  try {
    const items = await prisma.productDraft.findMany({
      where: { status: 'ready_for_1c' },
      orderBy: { createdAt: 'asc' }
    });
    const baseUrl = getPublicBaseUrl(req);
    res.json(items.map(p => serializeProductFor1C(p, baseUrl)));
  } catch (err) {
    return sendServerError(res, '1c/pending', err);
  }
});

// TEMPORARY RULE (until explicitly cancelled by user):
// 1C exchange endpoints must NEVER archive, hide, or remove queued products from ready_for_1c
// under any circumstances (ignores ?archive=1, ONE_C_ARCHIVE_ON_PULL, and keeps status on /api/1c/confirm).
const TEMPORARY_1C_PRESERVE_QUEUE = true;

// Main 1C timer endpoint (like Price Assistant /api/1c/exchange/pull-prices):
// Normally atomically fetches queued products (status = ready_for_1c) and archives them,
// but while TEMPORARY_1C_PRESERVE_QUEUE === true it NEVER archives or removes anything.
async function handle1CPullProducts(req, res) {
  try {
    const now = new Date();
    const archiveOnPull = !TEMPORARY_1C_PRESERVE_QUEUE && (process.env.ONE_C_ARCHIVE_ON_PULL === 'true' || req.query.archive === '1');
    const batchId = `pull_${crypto.randomUUID()}`;
    const format = String(req.query.format || req.body?.format || 'json').toLowerCase();
    const baseUrl = getPublicBaseUrl(req);

    const pulled = await prisma.$transaction(async (tx) => {
      const ready = await tx.productDraft.findMany({
        where: { status: 'ready_for_1c' },
        orderBy: { createdAt: 'asc' }
      });
      if (!ready.length) return [];

      if (!archiveOnPull) {
        return ready;
      }

      await tx.productDraft.updateMany({
        where: {
          id: { in: ready.map(r => r.id) },
          status: 'ready_for_1c'
        },
        data: {
          status: 'archived',
          pulledAt: now,
          pullBatchId: batchId
        }
      });

      return ready.map(r => ({
        ...r,
        status: 'archived',
        pulledAt: now,
        pullBatchId: batchId
      }));
    });

    if (format === 'xml') {
      const xml = buildXml1C(pulled, baseUrl);
      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      if (pulled.length > 0 && archiveOnPull) {
        res.setHeader('X-1C-Batch-Id', batchId);
      }
      res.setHeader('X-1C-Count', String(pulled.length));
      return res.send(xml);
    }

    if (!pulled.length) {
      return res.json({
        ok: true,
        batchId: null,
        pulledAt: now.toISOString(),
        archived: false,
        count: 0,
        items: []
      });
    }

    console.log(`[1C PULL] 1C pulled ${pulled.length} products (archived=${archiveOnPull}${archiveOnPull ? ', batch=' + batchId : ''})`);
    return res.json({
      ok: true,
      batchId: archiveOnPull ? batchId : null,
      pulledAt: now.toISOString(),
      archived: archiveOnPull,
      count: pulled.length,
      items: pulled.map(p => serializeProductFor1C(p, baseUrl))
    });
  } catch (err) {
    return sendServerError(res, '1c/exchange/pull-products', err);
  }
}

app.get('/api/1c/exchange/pull-products', require1CAuth, handle1CPullProducts);
app.post('/api/1c/exchange/pull-products', require1CAuth, handle1CPullProducts);

// Optional recovery endpoint if 1C crashed mid-import and needs to return a pulled batch back to ready_for_1c
app.post('/api/1c/exchange/requeue', require1CAuth, async (req, res) => {
  try {
    const batchId = cleanOptStr(req.body?.batchId, 120);
    const ids = Array.isArray(req.body?.ids)
      ? req.body.ids.map(parsePositiveInt).filter(Boolean)
      : [];

    if (!batchId && ids.length === 0) {
      return res.status(400).json({ error: 'Укажите batchId или массив ids' });
    }

    const where = batchId
      ? { pullBatchId: batchId, status: 'archived' }
      : { id: { in: ids }, status: 'archived' };

    const result = await prisma.productDraft.updateMany({
      where,
      data: { status: 'ready_for_1c', pulledAt: null, pullBatchId: null }
    });

    res.json({ ok: true, requeuedCount: result.count });
  } catch (err) {
    return sendServerError(res, '1c/exchange/requeue', err);
  }
});

app.post('/api/1c/confirm', require1CAuth, async (req, res) => {
  try {
    const entries = Array.isArray(req.body)
      ? req.body
      : (Array.isArray(req.body?.items) ? req.body.items : [req.body]);

    const normalized = entries
      .map(e => ({
        id: parsePositiveInt(e?.id),
        code1C: cleanOptStr(e?.code1C, 64)
      }))
      .filter(e => e.id);

    if (!normalized.length) {
      return res.status(400).json({ error: 'Укажите id (или массив items: [{ id, code1C }])' });
    }

    if (!Array.isArray(req.body) && !Array.isArray(req.body?.items)) {
      const single = normalized[0];
      if (TEMPORARY_1C_PRESERVE_QUEUE) {
        const item = await prisma.productDraft.findUnique({ where: { id: single.id } });
        if (!item) {
          return res.status(404).json({ error: 'Карточка не найдена' });
        }
        console.log(`[1C CONFIRM] Temporary preserve rule active: acknowledged id=${item.id} without changing status`);
        return res.json({ ok: true, preservedInQueue: true, ...serializeDraftForUi(item) });
      }
      const item = await prisma.productDraft.update({
        where: { id: single.id },
        data: {
          status: 'synced_1c',
          ...(single.code1C ? { code1C: single.code1C } : {})
        }
      });
      return res.json({ ok: true, ...serializeDraftForUi(item) });
    }

    const updated = [];
    const notFound = [];
    for (const entry of normalized) {
      if (TEMPORARY_1C_PRESERVE_QUEUE) {
        const item = await prisma.productDraft.findUnique({ where: { id: entry.id } });
        if (!item) {
          notFound.push(entry.id);
        } else {
          updated.push({ id: item.id, code1C: entry.code1C || item.code1C, status: item.status });
        }
        continue;
      }
      try {
        const item = await prisma.productDraft.update({
          where: { id: entry.id },
          data: {
            status: 'synced_1c',
            ...(entry.code1C ? { code1C: entry.code1C } : {})
          }
        });
        updated.push({ id: item.id, code1C: item.code1C, status: item.status });
      } catch (e) {
        if (e.code === 'P2025') notFound.push(entry.id);
        else throw e;
      }
    }
    if (TEMPORARY_1C_PRESERVE_QUEUE) {
      console.log(`[1C CONFIRM] Temporary preserve rule active: acknowledged ${updated.length} items without changing status`);
      return res.json({ ok: true, preservedInQueue: true, confirmedCount: updated.length, notFound, updated });
    }
    return res.json({ ok: true, confirmedCount: updated.length, notFound, updated });
  } catch (err) {
    if (err.code === 'P2025') {
      return res.status(404).json({ error: 'Карточка не найдена' });
    }
    return sendServerError(res, '1c/confirm', err);
  }
});

// Global error handler (Multer limits, malformed JSON, unexpected errors)
app.use((err, req, res, next) => {
  if (err && err.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ error: 'Файл слишком большой (максимум 15 МБ)' });
  }
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Некорректный JSON в теле запроса' });
  }
  return sendServerError(res, `${req.method} ${req.path}`, err);
});

// Serve frontend static files
const publicDir = path.join(__dirname, '..', 'public');
if (fs.existsSync(publicDir)) {
  app.use(express.static(publicDir));
  app.get('*', (req, res) => {
    res.sendFile(path.join(publicDir, 'index.html'));
  });
}

if (require.main === module) {
  app.listen(PORT, async () => {
    console.log(`om24-nomenclature listening on port ${PORT}`);
    await seedDefaults();
    // Sync from officemanager every 60 minutes
    if (process.env.OM_DATABASE_URL) {
      setInterval(() => {
        syncFromOfficemanager().catch(() => {});
      }, 60 * 60 * 1000);
    }
  });
}

module.exports = { app, prisma, seedDefaults, syncFromOfficemanager };
