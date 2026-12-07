require('dotenv').config();
const express = require('express');
const cors = require('cors');
const compression = require('compression');
const helmet = require('helmet');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const { PrismaClient } = require('@prisma/client');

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
app.use(express.json({ limit: '5mb' }));

// Seed initial presets & sample 1C cache if empty
async function seedDefaults() {
  try {
    const presetCount = await prisma.categoryPreset.count();
    if (presetCount === 0) {
      await prisma.categoryPreset.createMany({
        data: [
          { keywords: 'папір,бумага,а4,а3,svetocopy,zoom,xerox,блокнот,зошит', category1C: 'Канцтовары / Бумага и бумажная продукция', nomenclatureType: 'Товар', defaultUnit: 'пач', vatRate: '20%', uktzed: '4802 56 20 00', dk021: '30197630-1' },
          { keywords: 'ручка,маркер,олівець,карандаш,степлер,скріпки,папка,файл,скотч', category1C: 'Канцтовары / Офисные принадлежности', nomenclatureType: 'Товар', defaultUnit: 'шт', vatRate: '20%', uktzed: '9608 10 10 00', dk021: '30192000-1' },
          { keywords: 'рукавички,перчатки,нітрилові,нитриловые,маска,бахіли,спецодяг', category1C: 'Хозтовары / СИЗ и спецодежда', nomenclatureType: 'Товар', defaultUnit: 'уп', vatRate: '20%', uktzed: '4015 19 00 00', dk021: '18140000-2' },
          { keywords: 'мило,мыло,антисептик,серветки,салфетки,пакет,мішок,сміття,засіб,порошок', category1C: 'Хозтовары / Бытовая химия и гигиена', nomenclatureType: 'Товар', defaultUnit: 'шт', vatRate: '20%', uktzed: '3402 50 00 00', dk021: '39830000-9' },
          { keywords: 'кава,кофе,чай,вода,цукор,сахар,печиво', category1C: 'Продукты / Напитки и кофе', nomenclatureType: 'Товар', defaultUnit: 'уп', vatRate: '20%', uktzed: '0901 21 00 00', dk021: '15860000-4' },
          { keywords: 'ноутбук,монітор,миша,клавіатура,кабель,hdmi,usb,флешка,картридж,тонер', category1C: 'IT и Оргтехника', nomenclatureType: 'Товар', defaultUnit: 'шт', vatRate: '20%', uktzed: '8471 60 60 00', dk021: '30230000-0' }
        ]
      });
    }

    const cacheCount = await prisma.catalog1CCache.count();
    if (cacheCount === 0) {
      await prisma.catalog1CCache.createMany({
        data: [
          { code1C: '00004182', name: 'Папір офісний SvetoCopy А4 80г/м2 (500 арк)', article: 'SC-A4-80', barcode: '4820001234567', unit: 'пач', category: 'Канцтовары / Бумага и бумажная продукция', uktzed: '4802 56 20 00' },
          { code1C: '00005119', name: 'Рукавички нітрилові чорні L (100 шт/уп)', article: 'NIT-BLK-L', barcode: '5901234567890', unit: 'уп', category: 'Хозтовары / СИЗ и спецодежда', uktzed: '4015 19 00 00' },
          { code1C: '00006204', name: 'Пакети для сміття 120л чорні (10 шт/рул)', article: 'TRASH-120-10', barcode: '4823012345678', unit: 'рул', category: 'Хозтовары / Бытовая химия и гигиена', uktzed: '3923 21 00 00' }
        ]
      });
    }
  } catch (err) {
    console.error('[SEED ERROR]:', err.message);
  }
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

// Smart extraction endpoint (URL, text, invoice line, barcode)
app.post('/api/products/smart-extract', async (req, res) => {
  try {
    const { input = '', sourceType = 'text' } = req.body;
    const raw = String(input).trim();
    if (!raw) {
      return res.status(400).json({ error: 'Пустой запрос для анализа' });
    }

    const lower = raw.toLowerCase();
    let detectedType = sourceType;
    if (raw.startsWith('http://') || raw.startsWith('https://')) {
      detectedType = 'url';
    } else if (/^\d{8,14}$/.test(raw)) {
      detectedType = 'barcode';
    }

    // Extract price if present (e.g. "185 грн", "185.50 uah")
    const priceMatch = raw.match(/(\d+(?:[.,]\d{1,2})?)\s*(?:грн|uah|₴)/i);
    const priceIn = priceMatch ? parseFloat(priceMatch[1].replace(',', '.')) : null;

    // Extract pack quantity (e.g. "500 арк", "100 шт", "10 шт/уп")
    const packMatch = raw.match(/(\d+)\s*(?:арк|лист|шт|л|мл|кг|г)(?:\s*\/\s*(?:уп|пач|кор|рул))?/i);
    const packQty = packMatch ? parseFloat(packMatch[1]) : 1;

    // Extract unit
    let unit = 'шт';
    if (/\b(пач|пачка|пачек)\b/i.test(raw)) unit = 'пач';
    else if (/\b(уп|упаковка|упаковок)\b/i.test(raw)) unit = 'уп';
    else if (/\b(рул|рулон)\b/i.test(raw)) unit = 'рул';
    else if (/\b(кор|ящ|коробка|ящик)\b/i.test(raw)) unit = 'кор';
    else if (/\b(л|литр|літр)\b/i.test(raw)) unit = 'л';
    else if (/\b(кг)\b/i.test(raw)) unit = 'кг';

    // Extract article if looks like SKU (e.g. SC-A4-80, ART-123)
    const artMatch = raw.match(/\b([A-ZА-Я0-9]{2,}-[A-Z0-9-]{2,})\b/);
    const article = artMatch ? artMatch[1] : '';

    // Extract brand (known or capitalized Latin word)
    const brandMatch = raw.match(/\b(SvetoCopy|Xerox|Zoom|HP|Canon|Samsung|Logitech|Mercator|Nitrylex|Optimum|Kleenex|Tork|BuroMax|Axent|Economix)\b/i);
    const brand = brandMatch ? brandMatch[1] : '';

    // Clean name
    let cleanName = raw
      .replace(/https?:\/\/\S+/g, '')
      .replace(/(\d+(?:[.,]\d{1,2})?)\s*(?:грн|uah|₴)/gi, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (detectedType === 'url') {
      try {
        const u = new URL(raw);
        const slug = u.pathname.split('/').filter(Boolean).pop() || u.hostname;
        cleanName = decodeURIComponent(slug).replace(/[-_]+/g, ' ').replace(/\.\w+$/, '').trim();
      } catch (e) {
        cleanName = 'Товар по ссылке';
      }
    } else if (detectedType === 'barcode') {
      cleanName = `Товар по штрихкоду ${raw}`;
    }

    // Match CategoryPreset
    const presets = await prisma.categoryPreset.findMany();
    let matchedPreset = null;
    for (const p of presets) {
      const kws = p.keywords.split(',').map(k => k.trim().toLowerCase());
      if (kws.some(k => lower.includes(k))) {
        matchedPreset = p;
        break;
      }
    }

    // Check 1C Cache for duplicates
    const cacheItems = await prisma.catalog1CCache.findMany();
    let duplicate = null;
    for (const item of cacheItems) {
      if (
        (detectedType === 'barcode' && item.barcode === raw) ||
        (article && item.article && item.article.toLowerCase() === article.toLowerCase()) ||
        (cleanName.length > 5 && item.name.toLowerCase().includes(cleanName.toLowerCase().slice(0, 12)))
      ) {
        duplicate = item;
        break;
      }
    }

    const finalUnit = unit !== 'шт' ? unit : (matchedPreset?.defaultUnit || 'шт');
    const formattedName = cleanName.charAt(0).toUpperCase() + cleanName.slice(1);
    const fullName1C = [formattedName, brand && !formattedName.toLowerCase().includes(brand.toLowerCase()) ? brand : '', packQty > 1 ? `(${packQty} ${finalUnit})` : '']
      .filter(Boolean)
      .join(' ');

    res.json({
      sourceType: detectedType,
      sourceInput: raw,
      name: formattedName,
      fullName1C,
      brand,
      article,
      barcode: detectedType === 'barcode' ? raw : '',
      unit: finalUnit,
      packQty,
      priceIn,
      vatRate: matchedPreset?.vatRate || '20%',
      category1C: matchedPreset?.category1C || '',
      nomenclatureType: matchedPreset?.nomenclatureType || 'Товар',
      uktzed: matchedPreset?.uktzed || '',
      dk021: matchedPreset?.dk021 || '',
      duplicateMatch: duplicate,
      confidence: {
        name: formattedName ? 'high' : 'low',
        category1C: matchedPreset ? 'high' : 'review',
        uktzed: matchedPreset?.uktzed ? 'review' : 'low',
        unit: 'high'
      }
    });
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

// Create product draft
app.post('/api/products', async (req, res) => {
  try {
    const data = req.body;
    const item = await prisma.productDraft.create({
      data: {
        sourceType: data.sourceType || 'text',
        sourceInput: data.sourceInput || null,
        name: data.name,
        fullName1C: data.fullName1C || data.name,
        brand: data.brand || null,
        article: data.article || null,
        barcode: data.barcode || null,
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

// Update product draft
app.patch('/api/products/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const data = req.body;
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

// 1C integration endpoints (ready for 1C pull-sync)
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
});
