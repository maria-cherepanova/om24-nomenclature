require('dotenv').config();
const express = require('express');
const cors = require('cors');
const compression = require('compression');
const helmet = require('helmet');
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
  normalizeImageTo500WhiteBg, searchProductImages
} = require('./parser');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 }
});

const prisma = new PrismaClient();
const app = express();
const PORT = process.env.PORT || 3000;

app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginEmbedderPolicy: false,
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  xFrameOptions: false
}));
app.use(compression());
app.use(cors());
app.use(express.json({ limit: '10mb' }));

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
app.post('/api/sso/verify', (req, res) => {
  try {
    const { ssoToken } = req.body;
    if (!ssoToken || !ssoToken.includes('.')) {
      return res.status(400).json({ error: 'Invalid SSO token' });
    }
    const [dataStr, signature] = ssoToken.split('.');
    const secret = process.env.SSO_SECRET || process.env.SYSTEM_API_SECRET || 'SUPER_SECRET_SSO_KEY_123';
    const expectedSig = crypto.createHmac('sha256', secret).update(dataStr).digest('base64');

    if (signature !== expectedSig) {
      return res.status(403).json({ error: 'Invalid SSO signature' });
    }

    const payload = JSON.parse(Buffer.from(dataStr, 'base64').toString('utf8'));
    if (payload.exp && Date.now() > payload.exp) {
      return res.status(401).json({ error: 'SSO token expired' });
    }

    res.json({ user: payload });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 1C catalog stats & sync
app.get('/api/1c/catalog/stats', async (req, res) => {
  try {
    const totalItems = await prisma.catalog1CCache.count();
    res.json({
      totalItems,
      lastSyncAt: syncState.lastSyncAt,
      syncing: syncState.syncing,
      lastError: syncState.lastError
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/1c/catalog/search', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    if (!q) return res.json([]);
    const matches = await findCatalogMatches(q, {
      barcode: /^\d{8,14}$/.test(q) ? q : '',
      article: q.length <= 32 ? q : '',
      limit: 15
    });
    res.json(matches);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/1c/sync-from-om', async (req, res) => {
  try {
    const result = await syncFromOfficemanager();
    const totalItems = await prisma.catalog1CCache.count();
    res.json({ ...result, totalItems });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Smart extraction endpoint (URL scraping, text, invoice line, barcode)
app.post('/api/products/smart-extract', async (req, res) => {
  try {
    const { input = '', sourceType = 'text' } = req.body;
    const raw = String(input).trim();
    if (!raw) {
      return res.status(400).json({ error: 'Пустой запрос для анализа' });
    }

    let detectedType = sourceType;
    if (raw.startsWith('http://') || raw.startsWith('https://')) {
      detectedType = 'url';
      if (isBlockedDomain(raw)) {
        return res.status(400).json({ error: 'Сайты в зонах .ru / .su / .рф / .by заблокированы. Используйте украинские или международные сайты.' });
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
      brand: parsed.brand || '',
      article: parsed.article || '',
      barcode: parsed.barcode || '',
      unit: parsed.unit !== 'шт' ? parsed.unit : (duplicate?.unit || parsed.unit || 'шт'),
      packQty: parsed.packQty || 1,
      priceIn: parsed.priceIn ?? null,
      vatRate: duplicate?.vatRate || parsed.vatRate || '20%',
      category1C: parsed.category1C || '',
      nomenclatureType: parsed.nomenclatureType || 'Товар',
      uktzed: duplicate?.uktzed || parsed.uktzed || '',
      dk021: parsed.dk021 || '',
      weightKg: parsed.weightKg ?? null,
      imageUrl: finalImageUrl || parsed.imageUrl || '',
      description: parsed.description || '',
      scrapeStatus: parsed.scrapeStatus || null,
      aiEnriched: !!parsed.aiEnriched,
      packUnit: parsed.packUnit || '',
      attributes: parsed.attributes || [],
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
    res.status(500).json({ error: err.message });
  }
});

// Serve processed 500x500 white-bg images from PostgreSQL
app.get('/api/images/:id', async (req, res) => {
  try {
    const cleanId = String(req.params.id || '').replace(/\.jpg$/i, '');
    const img = await prisma.productImage.findUnique({ where: { id: cleanId } });
    if (!img) return res.status(404).send('Not found');
    res.setHeader('Content-Type', img.mimeType || 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.send(Buffer.from(img.data));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Search product images in web
app.post('/api/products/search-images', async (req, res) => {
  try {
    const q = String(req.body?.query || '').trim();
    if (!q) return res.status(400).json({ error: 'Пустой запрос для поиска фото' });
    const images = await searchProductImages(q);
    res.json({ images });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Download or upload an image and normalize to 500x500 JPEG on pure white background
app.post('/api/products/process-image', upload.single('file'), async (req, res) => {
  try {
    const source = req.file ? req.file.buffer : req.body?.url;
    if (!source) return res.status(400).json({ error: 'Передайте файл или URL картинки' });
    if (typeof source === 'string' && isBlockedDomain(source)) {
      return res.status(400).json({ error: 'Сайты в зонах .ru / .su / .рф / .by заблокированы.' });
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
        sourceUrl: typeof source === 'string' ? source : null
      }
    });
    res.json({ imageUrl: `/api/images/${saved.id}.jpg`, width: 500, height: 500 });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Web search endpoint (find product pages right inside CRM)
app.post('/api/products/web-search', async (req, res) => {
  try {
    const q = String(req.body?.query || '').trim();
    if (!q) return res.status(400).json({ error: 'Пустой поисковый запрос' });
    const results = await searchWebForProduct(q);
    res.json({ results });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Batch parse endpoint (Excel .xlsx/.xls/.csv, PDF, or multi-line pasted text)
app.post('/api/products/parse-batch', upload.single('file'), async (req, res) => {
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
    res.status(500).json({ error: err.message });
  }
});

// Bulk create non-duplicate products
app.post('/api/products/batch', async (req, res) => {
  try {
    const { items = [], status = 'draft', createdByEmail = null, createdByName = null } = req.body || {};
    const created = [];
    const skipped = [];

    for (const data of items) {
      if (!data?.name?.trim()) continue;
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
      const item = await prisma.productDraft.create({
        data: {
          sourceType: data.sourceType || 'file',
          name: String(data.name).trim(),
          fullName1C: String(data.fullName1C || data.name).trim(),
          brand: data.brand ? String(data.brand).trim() : null,
          article: data.article ? String(data.article).trim() : null,
          barcode: data.barcode ? String(data.barcode).trim() : null,
          unit: data.unit || 'шт',
          packUnit: data.packUnit || null,
          packQty: data.packQty ? parseFloat(data.packQty) : 1,
          priceIn: data.priceIn ? parseFloat(data.priceIn) : null,
          vatRate: data.vatRate || '20%',
          category1C: data.category1C || null,
          nomenclatureType: data.nomenclatureType || 'Товар',
          uktzed: data.uktzed || null,
          dk021: data.dk021 || null,
          weightKg: data.weightKg ? parseFloat(data.weightKg) : null,
          imageUrl: data.imageUrl || null,
          description: data.description || null,
          status,
          createdByEmail,
          createdByName
        }
      });
      created.push(item);
    }

    res.status(201).json({ createdCount: created.length, skippedCount: skipped.length, created, skipped });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Export products to Excel (.xlsx) or XML (1C)
app.get('/api/products/export/xlsx', async (req, res) => {
  try {
    const where = req.query.status && req.query.status !== 'all' ? { status: req.query.status } : {};
    const items = await prisma.productDraft.findMany({ where, orderBy: { createdAt: 'desc' } });
    const buf = buildExcelExportBuffer(items);
    const fname = `nomenclature_${new Date().toISOString().slice(0, 10)}.xlsx`;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${fname}"`);
    res.send(buf);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/products/export/xml', async (req, res) => {
  try {
    const where = req.query.status && req.query.status !== 'all' ? { status: req.query.status } : {};
    const items = await prisma.productDraft.findMany({ where, orderBy: { createdAt: 'desc' } });
    const xml = buildXml1C(items);
    const fname = `nomenclature_1c_${new Date().toISOString().slice(0, 10)}.xml`;
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${fname}"`);
    res.send(xml);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// List products
app.get('/api/products', async (req, res) => {
  try {
    const { status, search } = req.query;
    const where = {};
    if (status && status !== 'all') where.status = status;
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
    res.json(items);
  } catch (err) {
    res.status(500).json({ error: err.message });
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
app.post('/api/products/check-duplicates', async (req, res) => {
  try {
    const conflicts = await checkStrictDuplicates(req.body || {});
    res.json({ hasConflicts: conflicts.length > 0, conflicts });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Create product draft (with strict duplicate blocking)
app.post('/api/products', async (req, res) => {
  try {
    const data = req.body;
    if (data.status === 'ready_for_1c' && !String(data.imageUrl || '').trim()) {
      return res.status(400).json({ error: 'Фото товара (500×500) обязательно перед отправкой в 1С.' });
    }
    const conflicts = await checkStrictDuplicates({
      name: data.name,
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

    const item = await prisma.productDraft.create({
      data: {
        sourceType: data.sourceType || 'text',
        sourceInput: data.sourceInput || null,
        name: String(data.name || '').trim(),
        fullName1C: String(data.fullName1C || data.name || '').trim(),
        brand: data.brand ? String(data.brand).trim() : null,
        article: data.article ? String(data.article).trim() : null,
        barcode: data.barcode ? String(data.barcode).trim() : null,
        unit: data.unit || 'шт',
        packQty: data.packQty ? parseFloat(data.packQty) : 1,
        packUnit: data.packUnit || null,
        priceIn: data.priceIn ? parseFloat(data.priceIn) : null,
        vatRate: data.vatRate || '20%',
        category1C: data.category1C || null,
        nomenclatureType: data.nomenclatureType || 'Товар',
        uktzed: data.uktzed || null,
        dk021: data.dk021 || null,
        weightKg: data.weightKg ? parseFloat(data.weightKg) : null,
        imageUrl: data.imageUrl || null,
        description: data.description || null,
        status: data.status || 'draft',
        duplicateCode1C: data.duplicateCode1C || null,
        duplicateName1C: data.duplicateName1C || null,
        confidenceJson: data.confidence ? JSON.stringify(data.confidence) : null,
        createdByEmail: data.createdByEmail || null,
        createdByName: data.createdByName || null
      }
    });
    res.status(201).json(item);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Update product draft (with strict duplicate blocking when key fields change)
app.patch('/api/products/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const data = req.body;
    if (data.status === 'ready_for_1c') {
      const cur = await prisma.productDraft.findUnique({ where: { id } });
      const effectiveImg = data.imageUrl !== undefined ? data.imageUrl : cur?.imageUrl;
      if (!String(effectiveImg || '').trim()) {
        return res.status(400).json({ error: 'Фото товара (500×500) обязательно перед отправкой в 1С.' });
      }
    }
    if (data.name !== undefined || data.article !== undefined || data.barcode !== undefined) {
      const existing = await prisma.productDraft.findUnique({ where: { id } });
      if (existing) {
        const conflicts = await checkStrictDuplicates({
          name: data.name ?? existing.name,
          fullName1C: data.fullName1C ?? existing.fullName1C,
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
    }

    const item = await prisma.productDraft.update({
      where: { id },
      data: {
        ...data,
        packQty: data.packQty !== undefined ? parseFloat(data.packQty) : undefined,
        priceIn: data.priceIn !== undefined && data.priceIn !== null ? parseFloat(data.priceIn) : undefined,
        weightKg: data.weightKg !== undefined && data.weightKg !== null ? parseFloat(data.weightKg) : undefined
      }
    });
    res.json(item);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Delete product draft
app.delete('/api/products/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    await prisma.productDraft.delete({ where: { id } });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Category presets
app.get('/api/presets', async (req, res) => {
  try {
    const presets = await prisma.categoryPreset.findMany({ orderBy: { id: 'asc' } });
    res.json(presets);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 1C integration endpoints (ready for 1C pull-sync & full catalog push)
app.post('/api/1c/sync-catalog', async (req, res) => {
  try {
    const secret = process.env.ONE_C_SECRET || process.env.SYSTEM_API_SECRET;
    const hdr = req.headers['x-1c-token'] || req.headers['x-api-key'];
    if (secret && hdr && hdr !== secret) {
      return res.status(403).json({ error: 'Invalid 1C token' });
    }
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    if (!items.length) return res.status(400).json({ error: 'Empty items array' });

    const mapped = items.map(r => ({
      code1C: String(r.code1C || r.code || '').trim(),
      name: String(r.name || '').trim(),
      article: r.article ? String(r.article).trim() : null,
      barcode: r.barcode ? String(r.barcode).trim() : null,
      barcodesJson: Array.isArray(r.barcodes) ? JSON.stringify(r.barcodes) : null,
      unit: r.unit ? String(r.unit).trim() : null,
      category: r.category ? String(r.category).trim() : null,
      assortimentType: r.assortimentType ? String(r.assortimentType).trim() : null,
      vatRate: r.vatRate ? String(r.vatRate).trim() : null,
      uktzed: r.uktzed ? String(r.uktzed).trim() : null
    })).filter(x => x.code1C && x.name);

    await prisma.$transaction(async (tx) => {
      await tx.catalog1CCache.deleteMany({});
      for (let i = 0; i < mapped.length; i += 1000) {
        await tx.catalog1CCache.createMany({ data: mapped.slice(i, i + 1000), skipDuplicates: true });
      }
    });
    await refreshCatalogIndex();
    res.json({ ok: true, syncedCount: mapped.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/1c/pending', async (req, res) => {
  try {
    const items = await prisma.productDraft.findMany({
      where: { status: 'ready_for_1c' },
      orderBy: { createdAt: 'asc' }
    });
    res.json(items);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/1c/confirm', async (req, res) => {
  try {
    const { id, code1C } = req.body;
    const item = await prisma.productDraft.update({
      where: { id: parseInt(id, 10) },
      data: { status: 'synced_1c', code1C }
    });
    res.json(item);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Serve frontend static files
const publicDir = path.join(__dirname, '..', 'public');
if (fs.existsSync(publicDir)) {
  app.use(express.static(publicDir));
  app.get('*', (req, res) => {
    res.sendFile(path.join(publicDir, 'index.html'));
  });
}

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
