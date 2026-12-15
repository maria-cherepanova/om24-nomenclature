const dns = require('dns').promises;
const net = require('net');
const cheerio = require('cheerio');
const XLSX = require('xlsx');
const pdfParse = require('pdf-parse');
const Tesseract = require('tesseract.js');
const sharp = require('sharp');

function isPrivateOrReservedIp(ip) {
  const raw = String(ip || '').trim().toLowerCase();
  if (!raw) return true;
  if (raw.startsWith('::ffff:')) {
    return isPrivateOrReservedIp(raw.slice(7));
  }
  const kind = net.isIP(raw);
  if (kind === 4) {
    const parts = raw.split('.').map(Number);
    if (parts.length !== 4 || parts.some(n => Number.isNaN(n) || n < 0 || n > 255)) return true;
    const [a, b, c] = parts;
    if (a === 0) return true;                          // 0.0.0.0/8
    if (a === 10) return true;                         // 10.0.0.0/8 (private / Coolify internal)
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
    if (a === 127) return true;                        // 127.0.0.0/8 (loopback)
    if (a === 169 && b === 254) return true;           // 169.254.0.0/16 (link-local / metadata)
    if (a === 172 && b >= 16 && b <= 31) return true;  // 172.16.0.0/12 (private / Docker)
    if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
    if (a === 192 && b === 168) return true;           // 192.168.0.0/16 (private)
    if (a === 198 && (b === 18 || b === 19)) return true;
    if (a === 198 && b === 51 && c === 100) return true;
    if (a === 203 && b === 0 && c === 113) return true;
    if (a >= 224) return true;                         // multicast & reserved
    return false;
  }
  if (kind === 6) {
    const clean = raw.split('%')[0];
    if (clean === '::' || clean === '::1') return true;
    if (clean.startsWith('fe8') || clean.startsWith('fe9') || clean.startsWith('fea') || clean.startsWith('feb')) return true; // fe80::/10
    if (clean.startsWith('fc') || clean.startsWith('fd')) return true; // fc00::/7 ULA
    if (clean.startsWith('ff')) return true; // multicast
    if (clean.startsWith('2001:db8:')) return true;
    return false;
  }
  return true;
}

async function assertSafeExternalUrl(rawUrl) {
  let u;
  try {
    u = new URL(String(rawUrl || '').trim());
  } catch (_) {
    throw new Error('Некорректный URL');
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    throw new Error('Разрешены только HTTP/HTTPS ссылки');
  }
  if (u.username || u.password) {
    throw new Error('Ссылки с логином/паролем в URL запрещены');
  }
  const host = u.hostname.toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('Внутренние и локальные адреса запрещены');
  }
  if (isBlockedDomain(host)) {
    throw new Error('Домен заблокирован политикой безопасности');
  }
  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error('Доступ к приватным и локальным IP-адресам запрещён');
    }
    return u.toString();
  }
  let records;
  try {
    records = await dns.lookup(host, { all: true });
  } catch (_) {
    throw new Error('Не удалось разрешить доменное имя');
  }
  if (!Array.isArray(records) || records.length === 0) {
    throw new Error('Домен не вернул IP-адрес');
  }
  for (const rec of records) {
    if (isPrivateOrReservedIp(rec.address)) {
      throw new Error('Домен указывает на запрещённый внутренний IP-адрес');
    }
  }
  return u.toString();
}

async function readResponseBufferWithLimit(resp, maxBytes) {
  const cl = parseInt(resp.headers.get('content-length') || '', 10);
  if (Number.isFinite(cl) && cl > maxBytes) {
    throw new Error('Ответ внешнего сервера превышает допустимый размер');
  }
  if (!resp.body || typeof resp.body.getReader !== 'function') {
    const buf = Buffer.from(await resp.arrayBuffer());
    if (buf.length > maxBytes) throw new Error('Ответ внешнего сервера превышает допустимый размер');
    return buf;
  }
  const reader = resp.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error('Ответ внешнего сервера превышает допустимый размер');
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, total);
}

async function safeFetchExternal(rawUrl, options = {}, { maxBytes = 8 * 1024 * 1024, timeoutMs = 8000, maxRedirects = 5 } = {}) {
  let currentUrl = await assertSafeExternalUrl(rawUrl);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    for (let hop = 0; hop <= maxRedirects; hop++) {
      const resp = await fetch(currentUrl, {
        ...options,
        redirect: 'manual',
        signal: ctrl.signal
      });
      if (resp.status >= 300 && resp.status < 400) {
        const loc = resp.headers.get('location');
        if (!loc) return { ok: false, status: resp.status, headers: resp.headers, buffer: Buffer.alloc(0) };
        const nextUrl = new URL(loc, currentUrl).toString();
        currentUrl = await assertSafeExternalUrl(nextUrl);
        continue;
      }
      const buffer = await readResponseBufferWithLimit(resp, maxBytes);
      return { ok: resp.ok, status: resp.status, headers: resp.headers, buffer, finalUrl: currentUrl };
    }
    throw new Error('Слишком много перенаправлений');
  } finally {
    clearTimeout(timer);
  }
}

const KNOWN_BRANDS = [
  'SvetoCopy', 'Xerox', 'Zoom', 'HP', 'Canon', 'Samsung', 'Logitech',
  'Mercator', 'Nitrylex', 'Optimum', 'Kleenex', 'Tork', 'BuroMax', 'Buromax',
  'Axent', 'Economix', 'Norma', 'Monarch', 'ErichKrause', 'Koh-i-Noor',
  'Bic', 'Pilot', 'Stabilo', 'Schneider', '3M', 'Post-it', 'Scotch',
  'Dolphin', 'Gala', 'Fairy', 'Domestos', 'Cif', 'Selpak', 'Ruta', 'Zewa', 'ZiBi'
];

const COUNTRY_NON_BRANDS = new Set([
  'україна', 'украина', 'китай', 'імпорт', 'импорт', 'туреччина', 'турция',
  'польща', 'польша', 'італія', 'италия', 'узбекистан', 'болгарія', 'болгария',
  'німеччина', 'германия', 'франція', 'франция', 'чехія', 'чехия', 'без тм', 'none', '-'
]);

const DEFAULT_SITE_FLAGS = {
  inStock: true,
  onOrder: false,
  bestseller: false,
  wholesaleCheaper: false,
  nicePrice: false,
  prof: false
};

function escapeHtmlBasic(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function sanitizeBrandAndCountry(brand, country) {
  let cleanBrand = String(brand || '').trim();
  let cleanCountry = String(country || '').trim();
  if (cleanBrand && COUNTRY_NON_BRANDS.has(cleanBrand.toLowerCase())) {
    if (!cleanCountry && !cleanBrand.toLowerCase().includes('без тм')) {
      cleanCountry = cleanBrand;
    }
    cleanBrand = '';
  }
  return { brand: cleanBrand, countryOfOrigin: cleanCountry };
}

function normalizeAttrValue(nameUk, rawVal) {
  let v = String(rawVal || '').replace(/\s+/g, ' ').trim();
  if (!v || v === '0' || v === '0.000' || v === '-' || v === '—') return '';
  const n = String(nameUk || '').toLowerCase();
  if (n.includes('щільність') || n.includes('плотность')) {
    v = v.replace(/(\d)\s*(?:г\/м2|гр\/м[²2]?)/gi, '$1 г/м²');
  }
  if (n.includes('розмір') || n.includes('размер') || n.includes('формат') || n.includes('габарит')) {
    v = v.replace(/(\d)\s*[xх*]\s*(\d)/gi, '$1×$2');
  }
  return v.slice(0, 180);
}

function normalizeAttributesList(rawAttrs) {
  if (!Array.isArray(rawAttrs)) return [];
  const seen = new Set();
  const out = [];
  for (const item of rawAttrs) {
    if (!item || typeof item !== 'object') continue;
    const nameUk = String(item.nameUk || item.name || item.label || item.nameRu || '').trim().slice(0, 64);
    const nameRu = String(item.nameRu || item.name || item.label || nameUk).trim().slice(0, 64);
    const rawValUk = item.valueUk !== undefined ? item.valueUk : item.value;
    const rawValRu = item.valueRu !== undefined ? item.valueRu : rawValUk;
    const valueUk = normalizeAttrValue(nameUk, rawValUk);
    const valueRu = normalizeAttrValue(nameRu, rawValRu || valueUk) || valueUk;
    if (!nameUk || !valueUk) continue;
    const key = nameUk.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ nameUk, nameRu, valueUk, valueRu });
    if (out.length >= 25) break;
  }
  return out;
}

function buildCharacteristicsHtml(attributes) {
  const list = normalizeAttributesList(attributes);
  if (!list.length) return '';
  const rows = list.map(a => `<tr><td>${escapeHtmlBasic(a.nameUk)}</td><td>${escapeHtmlBasic(a.valueUk)}</td></tr>`).join('');
  return `<table>${rows}</table>`;
}

function buildApplicationHtml(input) {
  if (!input) return '';
  if (Array.isArray(input)) {
    const items = input.map(s => String(s || '').trim()).filter(Boolean).slice(0, 8);
    if (!items.length) return '';
    return `<ul>${items.map(s => `<li>${escapeHtmlBasic(s)}</li>`).join('')}</ul>`;
  }
  const str = String(input).trim();
  if (!str) return '';
  if (str.startsWith('<ul')) return str;
  const lines = str.split(/\r?\n/).map(s => s.replace(/^[-•*]\s*/, '').trim()).filter(Boolean).slice(0, 8);
  if (!lines.length) return '';
  return `<ul>${lines.map(s => `<li>${escapeHtmlBasic(s)}</li>`).join('')}</ul>`;
}

function formatDimensions(length, width, depth, unit = 'мм') {
  const l = length !== null && length !== undefined && length !== '' ? parseFloat(length) : null;
  const w = width !== null && width !== undefined && width !== '' ? parseFloat(width) : null;
  const d = depth !== null && depth !== undefined && depth !== '' ? parseFloat(depth) : null;
  const hasAny = Number.isFinite(l) || Number.isFinite(w) || Number.isFinite(d);
  if (!hasAny) return null;
  const safeUnit = String(unit || 'мм').trim() || 'мм';
  const parts = [Number.isFinite(l) ? l : null, Number.isFinite(w) ? w : null, Number.isFinite(d) ? d : null].filter(x => x !== null);
  return {
    length: Number.isFinite(l) ? l : null,
    width: Number.isFinite(w) ? w : null,
    depth: Number.isFinite(d) ? d : null,
    unit: safeUnit,
    formatted: parts.length ? `${parts.join('×')} ${safeUnit}` : ''
  };
}

function extractAttributes(text) {
  const raw = String(text || '');
  const attrs = [];
  const fmt = raw.match(/(?:^|[^\p{L}\p{N}])(A[3-6]|А[3-6])(?=$|[^\p{L}\p{N}])/iu);
  if (fmt) {
    const v = fmt[1].toUpperCase().replace('А', 'A');
    attrs.push({ nameUk: 'Формат', nameRu: 'Формат', valueUk: v, valueRu: v });
  }

  const dens = raw.match(/(\d{2,3}\s*(?:г\/м[²2]?|гр\/м[²2]?|мкм))/i);
  if (dens) {
    const v = normalizeAttrValue('Щільність', dens[1]);
    attrs.push({ nameUk: 'Щільність', nameRu: 'Плотность', valueUk: v, valueRu: v });
  }

  const vol = raw.match(/(?:^|[^\p{L}\p{N}])(\d+(?:[.,]\d+)?\s*(?:мл|л))(?=$|[^\p{L}\p{N}])/iu);
  if (vol) {
    attrs.push({ nameUk: "Об'єм", nameRu: 'Объём', valueUk: vol[1], valueRu: vol[1] });
  }

  const size = raw.match(/(?:^|[^\p{L}\p{N}])(XS|S|M|L|XL|XXL|\d{2,3}\s*[xх*]\s*\d{2,3}(?:\s*[xх*]\s*\d{1,3})?)(?=$|[^\p{L}\p{N}])/iu);
  if (size) {
    const v = normalizeAttrValue('Розмір', size[1].toUpperCase());
    attrs.push({ nameUk: 'Розмір', nameRu: 'Размер', valueUk: v, valueRu: v });
  }

  const colorMap = [
    [/(?:^|[^\p{L}])(чорн|черн)/iu, 'чорний', 'чёрный'],
    [/(?:^|[^\p{L}])(біл|бел)/iu, 'білий', 'белый'],
    [/(?:^|[^\p{L}])син/iu, 'синій', 'синий'],
    [/(?:^|[^\p{L}])(червон|красн)/iu, 'червоний', 'красный'],
    [/(?:^|[^\p{L}])зелен/iu, 'зелений', 'зелёный'],
    [/(?:^|[^\p{L}])(жовт|желт)/iu, 'жовтий', 'жёлтый'],
    [/(?:^|[^\p{L}])(прозор|прозрач)/iu, 'прозорий', 'прозрачный'],
    [/(?:^|[^\p{L}])(сір|сер)/iu, 'сірий', 'серый']
  ];
  for (const [re, uk, ru] of colorMap) {
    if (re.test(raw)) {
      attrs.push({ nameUk: 'Колір', nameRu: 'Цвет', valueUk: uk, valueRu: ru });
      break;
    }
  }

  return attrs;
}

function extractFromLine(raw, presets = []) {
  const text = String(raw || '').trim();
  const lower = text.toLowerCase();

  const priceMatch = text.match(/(\d+(?:[.,]\d{1,2})?)\s*(?:грн|uah|₴)/i);
  const priceIn = priceMatch ? parseFloat(priceMatch[1].replace(',', '.')) : null;

  const packMatch = text.match(/(\d+)\s*(?:арк|лист|шт|л|мл|кг|г)(?:\s*\/\s*(?:уп|пач|кор|рул))?/i);
  const packQty = packMatch ? parseFloat(packMatch[1]) : 1;

  let unit = 'шт';
  if (/\b(пач|пачка|пачек)\b/i.test(text)) unit = 'пач';
  else if (/\b(уп|упаковка|упаковок)\b/i.test(text)) unit = 'уп.';
  else if (/\b(рул|рулон)\b/i.test(text)) unit = 'рул';
  else if (/\b(ящ|коробка|ящик|кор)\b/i.test(text)) unit = 'ящ';
  else if (/\b(л|литр|літр)\b/i.test(text)) unit = 'л';
  else if (/\b(кг)\b/i.test(text)) unit = 'кг';

  const bcMatch = text.match(/\b(\d{8}|\d{12,14})\b/);
  const barcode = bcMatch ? bcMatch[1] : '';

  const artMatch = text.match(/\b([A-ZА-Я0-9]{2,}-[A-Z0-9-]{2,}|[A-Z]{1,4}\d{3,}[A-Z0-9-]*)\b/);
  const article = artMatch && artMatch[1] !== barcode ? artMatch[1] : '';

  const brandRegex = new RegExp(`\\b(${KNOWN_BRANDS.join('|')})\\b`, 'i');
  const brandMatch = text.match(brandRegex);
  const { brand, countryOfOrigin } = sanitizeBrandAndCountry(brandMatch ? brandMatch[1] : '', '');

  let cleanName = text
    .replace(/https?:\/\/\S+/g, '')
    .replace(/(\d+(?:[.,]\d{1,2})?)\s*(?:грн|uah|₴)/gi, '')
    .replace(/\b(акція|акция|хіт|хит|знижка|скидка|купить|купити|топ продаж|суперціна)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  let matchedPreset = null;
  for (const p of presets) {
    const kws = p.keywords.split(',').map(k => k.trim().toLowerCase());
    if (kws.some(k => lower.includes(k))) {
      matchedPreset = p;
      break;
    }
  }

  const finalUnit = unit !== 'шт' ? unit : (matchedPreset?.defaultUnit === 'уп' ? 'уп.' : (matchedPreset?.defaultUnit || 'шт'));
  const formattedName = cleanName ? cleanName.charAt(0).toUpperCase() + cleanName.slice(1) : '';
  const fullName1C = [
    formattedName,
    brand && !formattedName.toLowerCase().includes(brand.toLowerCase()) ? brand : '',
    packQty > 1 ? `(${packQty} ${finalUnit})` : ''
  ].filter(Boolean).join(' ');
  const attrs = extractAttributes(formattedName || text);

  return {
    name: formattedName,
    fullName1C,
    nameUk: formattedName,
    nameRu: formattedName,
    brand,
    countryOfOrigin,
    article,
    manufacturerSku: article,
    barcode,
    barcodes: barcode ? [barcode] : [],
    unit: finalUnit,
    packQty,
    packUnit: '',
    orderMultiple: 1,
    boxQty: null,
    priceIn,
    priceSite: null,
    vatRate: matchedPreset?.vatRate || '20%',
    category1C: matchedPreset?.category1C || '',
    nomenclatureType: matchedPreset?.nomenclatureType || 'Товар',
    assortimentType: 'Прайс',
    uktzed: matchedPreset?.uktzed || '',
    dk021: matchedPreset?.dk021 || '',
    weightKg: null,
    dimLength: null,
    dimWidth: null,
    dimDepth: null,
    dimUnit: 'мм',
    descriptionUk: '',
    descriptionRu: '',
    applicationHtml: '',
    characteristicsHtml: buildCharacteristicsHtml(attrs),
    attributes: attrs,
    siteFlags: { ...DEFAULT_SITE_FLAGS },
    matchedPreset
  };
}

async function scrapeProductUrl(url, presets = []) {
  let fallbackName = 'Товар по ссылке';
  try {
    const u = new URL(url);
    const slug = u.pathname.split('/').filter(Boolean).pop() || u.hostname;
    fallbackName = decodeURIComponent(slug).replace(/[-_]+/g, ' ').replace(/\.\w+$/, '').trim();
    fallbackName = fallbackName.charAt(0).toUpperCase() + fallbackName.slice(1);
  } catch (_) {}

  const result = {
    name: fallbackName,
    brand: '',
    countryOfOrigin: '',
    article: '',
    manufacturerSku: '',
    barcode: '',
    priceSite: null,
    imageUrl: '',
    description: '',
    weightKg: null,
    rawSpecs: [],
    scrapeStatus: 'ok'
  };

  try {
    const resp = await safeFetchExternal(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'uk-UA,uk;q=0.9,ru;q=0.8,en;q=0.7'
      }
    }, { maxBytes: 5 * 1024 * 1024, timeoutMs: 8000, maxRedirects: 5 });

    if (!resp.ok) {
      result.scrapeStatus = `http_${resp.status}`;
      const base = extractFromLine(result.name, presets);
      return { ...base, ...result, name: result.name || base.name };
    }

    const html = resp.buffer.toString('utf8');
    const $ = cheerio.load(html);
    const seenSpecKeys = new Set();
    const pushSpec = (k, v) => {
      const key = String(k || '').replace(/\s+/g, ' ').replace(/:$/, '').trim();
      const val = String(v || '').replace(/\s+/g, ' ').trim();
      if (!key || !val || key.length > 70 || val.length > 180) return;
      if (seenSpecKeys.has(key.toLowerCase()) || result.rawSpecs.length >= 25) return;
      seenSpecKeys.add(key.toLowerCase());
      result.rawSpecs.push({ key, value: val });
      if (!result.countryOfOrigin && /(країна|страна|country)/i.test(key)) {
        result.countryOfOrigin = val;
      }
      if (!result.weightKg && /^(вага|вес|weight)/i.test(key)) {
        const wm = val.match(/(\d+(?:[.,]\d+)?)\s*(кг|г|g|kg)?/i);
        if (wm) {
          const num = parseFloat(wm[1].replace(',', '.'));
          if (Number.isFinite(num) && num > 0) {
            result.weightKg = /^(г|g)$/i.test(wm[2] || '') ? +(num / 1000).toFixed(4) : num;
          }
        }
      }
    };

    // 1. Try JSON-LD schema.org Product
    $('script[type="application/ld+json"]').each((_, el) => {
      try {
        const rawJson = $(el).html();
        if (!rawJson) return;
        const parsed = JSON.parse(rawJson);
        const nodes = Array.isArray(parsed) ? parsed : (parsed['@graph'] || [parsed]);
        for (const node of nodes) {
          if (node && (node['@type'] === 'Product' || (Array.isArray(node['@type']) && node['@type'].includes('Product')))) {
            if (node.name) result.name = String(node.name).trim();
            if (node.brand) {
              result.brand = typeof node.brand === 'string' ? node.brand : (node.brand.name || '');
            }
            if (node.sku) result.article = String(node.sku).trim();
            if (node.mpn) result.manufacturerSku = String(node.mpn).trim();
            else if (node.sku && !result.manufacturerSku) result.manufacturerSku = String(node.sku).trim();
            if (node.gtin13 || node.gtin || node.gtin12 || node.gtin8) {
              result.barcode = String(node.gtin13 || node.gtin || node.gtin12 || node.gtin8).trim();
            }
            if (node.image) {
              result.imageUrl = Array.isArray(node.image) ? node.image[0] : (typeof node.image === 'string' ? node.image : node.image.url || '');
            }
            if (node.description) result.description = String(node.description).replace(/<[^>]+>/g, ' ').trim().slice(0, 1000);
            if (node.offers) {
              const offer = Array.isArray(node.offers) ? node.offers[0] : node.offers;
              if (offer?.price) result.priceSite = parseFloat(String(offer.price).replace(',', '.')) || null;
            }
            if (node.weight?.value) {
              result.weightKg = parseFloat(String(node.weight.value).replace(',', '.')) || null;
            }
            if (Array.isArray(node.additionalProperty)) {
              for (const prop of node.additionalProperty) {
                if (prop?.name && prop?.value) pushSpec(prop.name, prop.value);
              }
            }
          }
        }
      } catch (_) {}
    });

    // 2. Fallback to OpenGraph / H1 / Title
    const ogTitle = $('meta[property="og:title"]').attr('content') || $('h1').first().text() || $('title').text() || '';
    if ((!result.name || result.name === fallbackName) && ogTitle.trim()) {
      result.name = ogTitle.replace(/\s*[-|–].*(Rozetka|Епіцентр|Epicentr|Prom|Купити).*$/i, '').trim();
    }
    if (!result.imageUrl) {
      result.imageUrl = $('meta[property="og:image"]').attr('content') || '';
    }
    if (!result.description) {
      result.description = ($('meta[property="og:description"]').attr('content') || $('meta[name="description"]').attr('content') || '').trim().slice(0, 1000);
    }
    if (!result.priceSite) {
      const metaPrice = $('meta[property="product:price:amount"]').attr('content') || $('meta[itemprop="price"]').attr('content');
      if (metaPrice) result.priceSite = parseFloat(String(metaPrice).replace(',', '.')) || null;
    }

    // 3. Extract structured specification tables (Prom.ua / Rozetka / standard tables & dl)
    $('[data-qaid="attribute_item"], .characteristics-full__item').each((_, el) => {
      const cells = $(el).children();
      if (cells.length >= 2) {
        pushSpec($(cells[0]).text(), $(cells[1]).text());
      }
    });
    $('table tr').each((_, tr) => {
      const cells = $(tr).find('th, td');
      if (cells.length === 2) {
        pushSpec($(cells[0]).text(), $(cells[1]).text());
      }
    });
    $('dl dt').each((_, dt) => {
      const dd = $(dt).next('dd');
      if (dd.length) pushSpec($(dt).text(), dd.text());
    });

    // 4. Scan body text for barcode/article if missing
    const bodyText = $('body').text().replace(/\s+/g, ' ');
    if (!result.barcode) {
      const eanMatch = bodyText.match(/(?:штрих[-\s]?код|ean|barcode)[:\s]*(\d{8}|\d{12,14})/i);
      if (eanMatch) result.barcode = eanMatch[1];
    }
    if (!result.article) {
      const skuMatch = bodyText.match(/(?:артикул|код товара|код товару|sku)[:\s#]*([A-ZА-Я0-9._-]{3,24})/i);
      if (skuMatch) result.article = skuMatch[1];
    }
  } catch (err) {
    result.scrapeStatus = err.name === 'AbortError' ? 'timeout' : 'blocked';
  }

  const lineExtracted = extractFromLine(result.name, presets);
  const { brand, countryOfOrigin } = sanitizeBrandAndCountry(
    result.brand || lineExtracted.brand,
    result.countryOfOrigin
  );
  const specAttrs = result.rawSpecs
    .filter(s => !/(виробник|производитель|країна|страна|гарант|код|артикул)/i.test(s.key))
    .slice(0, 10)
    .map(s => ({ nameUk: s.key, nameRu: s.key, valueUk: s.value, valueRu: s.value }));
  const mergedAttrs = normalizeAttributesList([...(lineExtracted.attributes || []), ...specAttrs]);
  const finalName = result.name || lineExtracted.name;
  const finalSku = result.article || lineExtracted.article;
  const finalBc = result.barcode || lineExtracted.barcode;

  return {
    ...lineExtracted,
    name: finalName,
    fullName1C: finalName || lineExtracted.fullName1C,
    nameUk: finalName,
    nameRu: finalName,
    brand,
    countryOfOrigin,
    article: finalSku,
    manufacturerSku: result.manufacturerSku || finalSku,
    barcode: finalBc,
    barcodes: finalBc ? [finalBc] : [],
    priceIn: null,
    priceSite: result.priceSite ?? null,
    imageUrl: result.imageUrl,
    description: result.description,
    descriptionUk: result.description || '',
    descriptionRu: result.description || '',
    characteristicsHtml: buildCharacteristicsHtml(mergedAttrs),
    attributes: mergedAttrs,
    rawSpecs: result.rawSpecs,
    weightKg: result.weightKg,
    scrapeStatus: result.scrapeStatus
  };
}

async function callGeminiWithFallback(geminiKey, contents, responseMimeType = 'application/json') {
  const models = [
    process.env.GEMINI_MODEL || 'gemini-3.1-flash-lite-preview',
    'gemini-flash-lite-latest',
    'gemini-3-flash-preview',
    'gemini-flash-latest'
  ];
  for (const model of [...new Set(models)]) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 10000);
      const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${geminiKey}`, {
        method: 'POST',
        signal: ctrl.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents,
          generationConfig: { temperature: 0.1, responseMimeType }
        })
      });
      clearTimeout(timer);
      if (resp.ok) {
        const d = await resp.json();
        const txt = d.candidates?.[0]?.content?.parts?.[0]?.text || '';
        if (txt) return txt;
      }
    } catch (_) {}
  }
  return '';
}

// Optional LLM enrichment when GEMINI_API_KEY or OPENAI_API_KEY is configured
async function enrichWithLLM(rawInput, parsed, presets = []) {
  const geminiKey = process.env.GEMINI_API_KEY;
  const openaiKey = process.env.OPENAI_API_KEY;
  if (!geminiKey && !openaiKey) return parsed;

  const categories = presets.map(p => p.category1C).join('; ');
  const safeInput = String(rawInput || '').slice(0, 1500);
  const rawSpecsStr = Array.isArray(parsed.rawSpecs) && parsed.rawSpecs.length
    ? `\nХарактеристики со страницы: ${JSON.stringify(parsed.rawSpecs.slice(0, 20))}`
    : '';
  const descHint = parsed.description ? `\nОписание со страницы: "${String(parsed.description).slice(0, 600)}"` : '';

  const prompt = `Ты ассистент по номенклатуре 1С и интернет-магазина OM24 (Украина).
Извлеки и заполни все поля товара из ввода: "${safeInput}".
Уже распознано: ${JSON.stringify({
    name: parsed.name,
    brand: parsed.brand,
    countryOfOrigin: parsed.countryOfOrigin,
    article: parsed.article,
    barcode: parsed.barcode,
    unit: parsed.unit,
    packQty: parsed.packQty,
    priceIn: parsed.priceIn,
    priceSite: parsed.priceSite
  })}.${rawSpecsStr}${descHint}
Доступные группы 1С: [${categories}].
Правила:
1. "brand" — только реальная торговая марка (НЕ страна! Страну пиши строго в "countryOfOrigin").
2. Сделай аккуратные "nameUk" (укр), "nameRu" (рус), стандартизированное "fullName1C" (без рекламного мусора), и короткие качественные описания для сайта "descriptionUk" (укр, 1-2 предложения) и "descriptionRu" (рус, 1-2 предложения).
3. Подбери группу из списка ("category1C"), реальный 10-значный код УКТ ЗЕД (например "4802 56 20 00") и код ДК 021:2015.
4. Заполни "unit" из списка: ["шт","уп.","пач","рул","кг","л","набір","пар","міш","пак","паков","пог.м","ящ","100 шт"].
5. "attributes": массив ключевых характеристик для фильтров (Цвет/Колір, Материал/Матеріал, Формат, Плотность/Щільність, Вес/Вага, Объём/Об'єм, Размер/Розмір, Тип товара/Тип товару, Кількість аркушів и т.п.) с нормализованными единицами ("г/м²", "мл"/"л", "×" в размерах).
6. "applicationBullets": 2-3 коротких пункта применения на украинском.

Верни строго JSON без markdown:
{"name":"","fullName1C":"","nameUk":"","nameRu":"","brand":"","countryOfOrigin":"","article":"","manufacturerSku":"","barcode":"","unit":"шт","packQty":1,"packUnit":"","boxQty":null,"orderMultiple":1,"category1C":"","nomenclatureType":"Товар","assortimentType":"Прайс","uktzed":"","dk021":"","weightKg":null,"dimLength":null,"dimWidth":null,"dimDepth":null,"dimUnit":"мм","descriptionUk":"","descriptionRu":"","applicationBullets":[],"attributes":[{"nameUk":"","nameRu":"","valueUk":"","valueRu":""}]}.`;

  try {
    let jsonText = '';
    if (geminiKey) {
      jsonText = await callGeminiWithFallback(geminiKey, [{ parts: [{ text: prompt }] }]);
    } else if (openaiKey) {
      const resp = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${openaiKey}` },
        body: JSON.stringify({ model: 'gpt-4o-mini', messages: [{ role: 'user', content: prompt }], temperature: 0.1 })
      });
      if (resp.ok) {
        const d = await resp.json();
        jsonText = d.choices?.[0]?.message?.content || '';
      }
    }
    const clean = jsonText.replace(/```json|```/g, '').trim();
    if (clean.startsWith('{')) {
      const ai = JSON.parse(clean);
      const { brand, countryOfOrigin } = sanitizeBrandAndCountry(
        ai.brand || parsed.brand,
        ai.countryOfOrigin || parsed.countryOfOrigin
      );
      const attrs = normalizeAttributesList(
        Array.isArray(ai.attributes) && ai.attributes.length > 0 ? ai.attributes : parsed.attributes
      );
      const finalName = ai.name || parsed.name;
      const finalSku = ai.article || parsed.article;
      const finalBc = ai.barcode || parsed.barcode;
      const boxQtyNum = ai.boxQty !== null && ai.boxQty !== undefined && ai.boxQty !== '' ? parseInt(ai.boxQty, 10) : parsed.boxQty;
      const orderMultNum = ai.orderMultiple ? parseInt(ai.orderMultiple, 10) : (parsed.orderMultiple || 1);
      const appHtml = buildApplicationHtml(ai.applicationBullets) || parsed.applicationHtml || '';

      return {
        ...parsed,
        name: finalName,
        fullName1C: ai.fullName1C || parsed.fullName1C || finalName,
        nameUk: ai.nameUk || parsed.nameUk || finalName,
        nameRu: ai.nameRu || parsed.nameRu || finalName,
        brand,
        countryOfOrigin,
        article: finalSku,
        manufacturerSku: ai.manufacturerSku || parsed.manufacturerSku || finalSku,
        barcode: finalBc,
        barcodes: finalBc ? Array.from(new Set([...(parsed.barcodes || []), finalBc])) : (parsed.barcodes || []),
        unit: ai.unit || parsed.unit,
        packQty: ai.packQty || parsed.packQty,
        packUnit: ai.packUnit || parsed.packUnit || '',
        boxQty: Number.isInteger(boxQtyNum) && boxQtyNum > 0 ? boxQtyNum : null,
        orderMultiple: Number.isInteger(orderMultNum) && orderMultNum > 0 ? orderMultNum : 1,
        category1C: ai.category1C || parsed.category1C,
        nomenclatureType: ai.nomenclatureType || parsed.nomenclatureType || 'Товар',
        assortimentType: ai.assortimentType || parsed.assortimentType || 'Прайс',
        uktzed: ai.uktzed || parsed.uktzed,
        dk021: ai.dk021 || parsed.dk021,
        weightKg: ai.weightKg ?? parsed.weightKg,
        dimLength: ai.dimLength ?? parsed.dimLength ?? null,
        dimWidth: ai.dimWidth ?? parsed.dimWidth ?? null,
        dimDepth: ai.dimDepth ?? parsed.dimDepth ?? null,
        dimUnit: ai.dimUnit || parsed.dimUnit || 'мм',
        descriptionUk: ai.descriptionUk || parsed.descriptionUk || '',
        descriptionRu: ai.descriptionRu || parsed.descriptionRu || '',
        applicationHtml: appHtml,
        characteristicsHtml: buildCharacteristicsHtml(attrs),
        attributes: attrs,
        aiEnriched: true
      };
    }
  } catch (_) {}
  return parsed;
}

function parseExcelBuffer(buffer, presets = []) {
  const wb = XLSX.read(buffer, {
    type: 'buffer',
    dense: true,
    cellFormula: false,
    cellHTML: false,
    cellStyles: false
  });
  const sheetName = wb.SheetNames[0];
  const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, defval: '' });

  if (!rows.length) return [];

  // Detect header row in first 15 rows
  let headerIdx = -1;
  let colMap = {};
  for (let i = 0; i < Math.min(15, rows.length); i++) {
    const cells = rows[i].map(c => String(c || '').toLowerCase().trim());
    const nameCol = cells.findIndex(c => /наимен|наймен|назва|товар|позиц|product|name/.test(c));
    if (nameCol !== -1) {
      headerIdx = i;
      colMap = {
        name: nameCol,
        article: cells.findIndex(c => /артикул|sku|код/.test(c)),
        barcode: cells.findIndex(c => /штрих|ean|barcode/.test(c)),
        unit: cells.findIndex(c => /^(ед|од|unit)/.test(c)),
        price: cells.findIndex(c => /цена|ціна|price|сума|сумма/.test(c))
      };
      break;
    }
  }

  const items = [];
  const startRow = headerIdx !== -1 ? headerIdx + 1 : 0;
  for (let i = startRow; i < rows.length; i++) {
    const row = rows[i];
    if (!row || row.every(c => !String(c || '').trim())) continue;

    let parsed;
    if (headerIdx !== -1) {
      const rawName = String(row[colMap.name] || '').trim();
      if (!rawName || rawName.length < 3 || /^(итого|всього|разом|всего)/i.test(rawName)) continue;
      parsed = extractFromLine(rawName, presets);
      if (colMap.article !== -1 && row[colMap.article]) parsed.article = String(row[colMap.article]).trim();
      if (colMap.barcode !== -1 && row[colMap.barcode]) parsed.barcode = String(row[colMap.barcode]).trim();
      if (colMap.unit !== -1 && row[colMap.unit]) parsed.unit = String(row[colMap.unit]).trim();
      if (colMap.price !== -1 && row[colMap.price]) {
        const p = parseFloat(String(row[colMap.price]).replace(',', '.').replace(/[^\d.]/g, ''));
        if (!isNaN(p) && p > 0) parsed.priceIn = p;
      }
    } else {
      const line = row.map(c => String(c || '').trim()).filter(Boolean).join(' ');
      if (line.length < 4 || /^(итого|всього|разом|всего|№)/i.test(line)) continue;
      parsed = extractFromLine(line, presets);
    }

    if (parsed.name) items.push(parsed);
    if (items.length >= 100) break;
  }
  return items;
}

async function parsePdfBuffer(buffer, presets = []) {
  const data = await pdfParse(buffer);
  const lines = String(data.text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const items = [];
  for (const line of lines) {
    if (line.length < 6 || line.length > 220) continue;
    if (/^(рахунок|счет|постачальник|поставщик|покупець|покупатель|ітого|итого|всього|всего|пдв|ндс|iban|єдрпоу|едрпоу|мфо|тел|дата|№)/i.test(line)) continue;
    if (/^\d+$/.test(line)) continue;
    // Heuristic: invoice lines usually contain letters and numbers/units
    if (/\p{L}{3,}/u.test(line)) {
      const parsed = extractFromLine(line.replace(/^\d+[.)]\s*/, ''), presets);
      if (parsed.name && parsed.name.length >= 4) {
        items.push(parsed);
      }
    }
    if (items.length >= 100) break;
  }
  return items;
}

// Lookup product metadata by EAN barcode via public catalogs (OpenFoodFacts / UPCitemdb)
async function lookupBarcodeOnline(ean) {
  const clean = String(ean || '').trim();
  if (!/^\d{8,14}$/.test(clean)) return null;
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 4000);
    const resp = await fetch(`https://world.openfoodfacts.org/api/v0/product/${clean}.json`, { signal: ctrl.signal });
    clearTimeout(t);
    if (resp.ok) {
      const data = await resp.json();
      if (data?.status === 1 && data.product?.product_name) {
        return {
          name: data.product.product_name_uk || data.product.product_name_ru || data.product.product_name,
          brand: data.product.brands || '',
          imageUrl: data.product.image_front_small_url || data.product.image_url || '',
          weightKg: data.product.product_quantity ? parseFloat(data.product.product_quantity) / 1000 : null
        };
      }
    }
  } catch (_) {}
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 4000);
    const resp = await fetch(`https://api.upcitemdb.com/prod/trial/lookup?upc=${clean}`, { signal: ctrl.signal });
    clearTimeout(t);
    if (resp.ok) {
      const data = await resp.json();
      const first = data?.items?.[0];
      if (first?.title) {
        return {
          name: first.title,
          brand: first.brand || '',
          imageUrl: first.images?.[0] || '',
          weightKg: null
        };
      }
    }
  } catch (_) {}
  return null;
}

const BLOCKED_TLDS = ['.ru', '.su', '.by', '.xn--p1ai', '.xn--90ais']; // .ru, .su, .by, .рф, .бел
const BLOCKED_HOSTS = [
  'ozon.', 'wildberries.', 'wb.', 'yandex.', 'ya.ru', 'avito.', 'komus.',
  'sbermegamarket', 'megamarket.', 'citilink.', 'dns-shop.', 'vseinstrumenti',
  'leroymerlin.', 'market.yandex', 'tiu.', 'pulscen.', 'blizko.'
];

function isBlockedDomain(urlOrHost) {
  try {
    const raw = String(urlOrHost || '').trim().toLowerCase();
    const host = raw.includes('://') ? new URL(raw).hostname.toLowerCase() : raw.split('/')[0];
    if (!host) return false;
    if (BLOCKED_TLDS.some(tld => host.endsWith(tld))) return true;
    if (BLOCKED_HOSTS.some(b => host.includes(b))) return true;
    return false;
  } catch (_) {
    return false;
  }
}

async function searchPromUa(query) {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 7000);
    const resp = await fetch(`https://prom.ua/ua/search?search_term=${encodeURIComponent(query)}`, {
      signal: ctrl.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept-Language': 'uk-UA,uk;q=0.9,ru;q=0.8'
      }
    });
    clearTimeout(t);
    if (!resp.ok) return [];
    const html = await resp.text();
    const $ = cheerio.load(html);
    const seen = new Set();
    const out = [];
    $('a').each((_, el) => {
      const h = $(el).attr('href') || '';
      const title = ($(el).attr('title') || $(el).text() || '').replace(/\s+/g, ' ').trim();
      if (/\/p\d+-/.test(h) && title.length >= 6 && out.length < 5) {
        const url = h.startsWith('http') ? h : `https://prom.ua${h}`;
        const cleanUrl = url.split('?')[0];
        if (!seen.has(cleanUrl) && !isBlockedDomain(cleanUrl)) {
          seen.add(cleanUrl);
          out.push({ title, url: cleanUrl, domain: 'prom.ua', snippet: 'Prom.ua — маркетплейс України' });
        }
      }
    });
    return out;
  } catch (_) {
    return [];
  }
}

async function searchRozetkaUa(query) {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 6000);
    const r = await fetch(`https://search.rozetka.com.ua/search/api/v6/?front-type=xl&country=UA&lang=uk&text=${encodeURIComponent(query)}`, {
      signal: ctrl.signal,
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' }
    });
    clearTimeout(t);
    if (!r.ok) return [];
    const d = await r.json();
    const ids = (d?.data?.goods || []).slice(0, 4).map(g => g.id).filter(Boolean);
    if (!ids.length) return [];

    const ctrl2 = new AbortController();
    const t2 = setTimeout(() => ctrl2.abort(), 6000);
    const r2 = await fetch(`https://xl-catalog-api.rozetka.com.ua/v4/goods/get-details?country=UA&lang=uk&product_ids=${ids.join(',')}`, {
      signal: ctrl2.signal,
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' }
    });
    clearTimeout(t2);
    if (!r2.ok) return [];
    const d2 = await r2.json();
    const items = Array.isArray(d2?.data) ? d2.data : [];
    return items.slice(0, 4).map(g => ({
      title: g.title || '',
      url: g.href || `https://rozetka.com.ua/ua/p${g.id}/`,
      domain: 'rozetka.com.ua',
      snippet: g.price ? `${g.price} грн · Rozetka Україна` : 'Rozetka Україна'
    })).filter(x => x.title && x.url);
  } catch (_) {
    return [];
  }
}

async function searchDuckDuckGoUa(query) {
  try {
    const searchQuery = `${query} Україна -site:ru -site:su -site:by`;
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 5000);
    const resp = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(searchQuery)}&kl=ua-uk`, {
      signal: ctrl.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept-Language': 'uk-UA,uk;q=0.9,en;q=0.7'
      }
    });
    clearTimeout(t);
    if (resp.status !== 200) return [];
    const html = await resp.text();
    const $ = cheerio.load(html);
    const results = [];
    $('.result').each((_, el) => {
      const linkEl = $(el).find('a.result__a').first();
      let href = linkEl.attr('href') || '';
      const title = linkEl.text().trim();
      const snippet = $(el).find('.result__snippet').text().trim();
      if (href.includes('uddg=')) {
        try {
          const u = new URL('https:' + href);
          href = decodeURIComponent(u.searchParams.get('uddg') || href);
        } catch (_) {}
      }
      if (title && href.startsWith('http') && !isBlockedDomain(href)) {
        let domain = '';
        try { domain = new URL(href).hostname.replace(/^www\./, ''); } catch (_) {}
        if (!isBlockedDomain(domain)) {
          results.push({ title, url: href, domain, snippet });
        }
      }
    });
    return results.slice(0, 4);
  } catch (_) {
    return [];
  }
}

// Multi-source Ukrainian web search (Prom.ua + Rozetka + DuckDuckGo, RU/BY blocked)
async function searchWebForProduct(query) {
  const q = String(query || '').trim();
  if (!q) return [];
  const [rozetka, prom, ddg] = await Promise.all([
    searchRozetkaUa(q),
    searchPromUa(q),
    searchDuckDuckGoUa(q)
  ]);
  const merged = [...rozetka, ...prom, ...ddg];
  const seen = new Set();
  const unique = [];
  for (const r of merged) {
    if (!r.url || seen.has(r.url) || isBlockedDomain(r.url)) continue;
    seen.add(r.url);
    unique.push(r);
  }
  return unique.slice(0, 8);
}

async function parseImageBuffer(buffer, presets = [], mimeType = 'image/jpeg') {
  const geminiKey = process.env.GEMINI_API_KEY;
  if (geminiKey) {
    try {
      const categories = presets.map(p => p.category1C).join('; ');
      const txt = await callGeminiWithFallback(geminiKey, [{
        parts: [
          { inlineData: { mimeType, data: buffer.toString('base64') } },
          { text: `Извлеки все товары с фото/этикетки/накладной для 1С. Доступные группы: [${categories}]. Верни строго JSON-массив: [{"name":"","fullName1C":"","brand":"","article":"","barcode":"","unit":"шт|пач|уп|рул|кор|л|кг","packQty":1,"priceIn":null,"category1C":"","uktzed":"","dk021":""}].` }
        ]
      }]);
      if (txt) {
        const arr = JSON.parse(txt.replace(/```json|```/g, '').trim());
        if (Array.isArray(arr) && arr.length > 0) {
          return {
            rawText: 'Gemini Vision',
            items: arr.map(it => ({
              ...extractFromLine(it.name || '', presets),
              ...it,
              aiEnriched: true
            }))
          };
        }
      }
    } catch (_) {}
  }

  const { data: { text } } = await Tesseract.recognize(buffer, 'ukr+rus+eng');
  const lines = String(text || '')
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(l => l.length >= 4);

  const items = [];
  for (const line of lines) {
    if (/^(рахунок|счет|постачальник|поставщик|ітого|итого|всього|всего|пдв|ндс|iban|єдрпоу|едрпоу|мфо|тел|дата)/i.test(line)) continue;
    if (/\p{L}{3,}/u.test(line) || /\b\d{8,14}\b/.test(line)) {
      const parsed = extractFromLine(line.replace(/^\d+[.)]\s*/, ''), presets);
      if (parsed.name && parsed.name.length >= 3) {
        items.push(parsed);
      }
    }
    if (items.length >= 50) break;
  }

  return { rawText: text, items };
}

function resolvePublicImageUrl(imgUrl, publicBaseUrl = '') {
  const s = String(imgUrl || '').trim();
  if (!s) return '';
  if (s.startsWith('http://') || s.startsWith('https://')) return s;
  if (publicBaseUrl && s.startsWith('/')) return `${publicBaseUrl.replace(/\/+$/, '')}${s}`;
  return s;
}

function buildExcelExportBuffer(products, publicBaseUrl = '') {
  const rows = products.map(p => {
    const dims = formatDimensions(p.dimLength, p.dimWidth, p.dimDepth, p.dimUnit || 'мм');
    let attrs = [];
    try { attrs = p.attributesJson ? JSON.parse(p.attributesJson) : (p.attributes || []); } catch (_) {}
    let barcodes = [];
    try { barcodes = p.barcodesJson ? JSON.parse(p.barcodesJson) : (p.barcodes || []); } catch (_) {}
    return {
      'Код 1С': p.code1C || '',
      'Название': p.name || '',
      'Полное наименование 1С': p.fullName1C || p.name || '',
      'Название (UK)': p.nameUk || p.name || '',
      'Название (RU)': p.nameRu || p.name || '',
      'Бренд': p.brand || '',
      'Страна': p.countryOfOrigin || '',
      'Артикул': p.article || '',
      'Артикул произв.': p.manufacturerSku || p.article || '',
      'Штрихкод': p.barcode || '',
      'Все штрихкоды': barcodes.join(', '),
      'Ед. изм.': p.unit || 'шт',
      'Доп. упаковка': p.packUnit || '',
      'Кол-во в уп.': p.packQty ?? 1,
      'Кратность заказа': p.orderMultiple ?? 1,
      'В ящике, шт': p.boxQty ?? '',
      'Входящая цена': p.priceIn ?? '',
      'Цена сайта (ориентир)': p.priceSite ?? '',
      'НДС': p.vatRate || '20%',
      'Папка / Группа 1С': p.category1C || '',
      'Вид номенклатуры': p.nomenclatureType || 'Товар',
      'Тип ассортимента': p.assortimentType || 'Прайс',
      'УКТ ЗЕД': p.uktzed || '',
      'ДК 021:2015': p.dk021 || '',
      'Вес, кг': p.weightKg ?? '',
      'Габариты': dims?.formatted || '',
      'Описание (UK)': p.descriptionUk || '',
      'Описание (RU)': p.descriptionRu || '',
      'Характеристики': attrs.map(a => `${a.nameUk}: ${a.valueUk}`).join('; '),
      'Фото 500x500': resolvePublicImageUrl(p.imageUrl, publicBaseUrl),
      'Статус': p.status || 'draft'
    };
  });
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, 'Номенклатура');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}

function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildXml1C(products, publicBaseUrl = '') {
  const itemsXml = products.map(p => {
    const dims = formatDimensions(p.dimLength, p.dimWidth, p.dimDepth, p.dimUnit || 'мм');
    let attrs = [];
    try { attrs = p.attributesJson ? JSON.parse(p.attributesJson) : (p.attributes || []); } catch (_) {}
    let flags = { ...DEFAULT_SITE_FLAGS };
    try { if (p.siteFlagsJson) flags = { ...DEFAULT_SITE_FLAGS, ...JSON.parse(p.siteFlagsJson) }; } catch (_) {}
    let barcodes = [];
    try { barcodes = p.barcodesJson ? JSON.parse(p.barcodesJson) : (p.barcodes || []); } catch (_) {}
    const attrsXml = attrs.map(a => `      <Attribute>
        <NameUk>${escapeXml(a.nameUk)}</NameUk>
        <NameRu>${escapeXml(a.nameRu || a.nameUk)}</NameRu>
        <ValueUk>${escapeXml(a.valueUk)}</ValueUk>
        <ValueRu>${escapeXml(a.valueRu || a.valueUk)}</ValueRu>
      </Attribute>`).join('\n');
    const bcXml = barcodes.map(b => `      <BarcodeItem>${escapeXml(b)}</BarcodeItem>`).join('\n');

    return `  <Product>
    <DraftId>${p.id}</DraftId>
    <Code1C>${escapeXml(p.code1C || '')}</Code1C>
    <Name>${escapeXml(p.name)}</Name>
    <FullName1C>${escapeXml(p.fullName1C || p.name)}</FullName1C>
    <NameUk>${escapeXml(p.nameUk || p.name)}</NameUk>
    <NameRu>${escapeXml(p.nameRu || p.name)}</NameRu>
    <Brand>${escapeXml(p.brand || '')}</Brand>
    <CountryOfOrigin>${escapeXml(p.countryOfOrigin || '')}</CountryOfOrigin>
    <Article>${escapeXml(p.article || '')}</Article>
    <ManufacturerSku>${escapeXml(p.manufacturerSku || p.article || '')}</ManufacturerSku>
    <Barcode>${escapeXml(p.barcode || '')}</Barcode>
    <Barcodes>
${bcXml}
    </Barcodes>
    <Unit>${escapeXml(p.unit || 'шт')}</Unit>
    <PackUnit>${escapeXml(p.packUnit || '')}</PackUnit>
    <PackQty>${p.packQty ?? 1}</PackQty>
    <OrderMultiple>${p.orderMultiple ?? 1}</OrderMultiple>
    <BoxQty>${p.boxQty ?? ''}</BoxQty>
    <PriceIn>${p.priceIn ?? ''}</PriceIn>
    <PriceSite>${p.priceSite ?? ''}</PriceSite>
    <VatRate>${escapeXml(p.vatRate || '20%')}</VatRate>
    <Category1C>${escapeXml(p.category1C || '')}</Category1C>
    <NomenclatureType>${escapeXml(p.nomenclatureType || 'Товар')}</NomenclatureType>
    <AssortimentType>${escapeXml(p.assortimentType || 'Прайс')}</AssortimentType>
    <UKTZED>${escapeXml(p.uktzed || '')}</UKTZED>
    <DK021>${escapeXml(p.dk021 || '')}</DK021>
    <WeightKg>${p.weightKg ?? ''}</WeightKg>
    <Dimensions length="${dims?.length ?? ''}" width="${dims?.width ?? ''}" depth="${dims?.depth ?? ''}" unit="${escapeXml(dims?.unit || 'мм')}">${escapeXml(dims?.formatted || '')}</Dimensions>
    <ImageUrl>${escapeXml(resolvePublicImageUrl(p.imageUrl, publicBaseUrl))}</ImageUrl>
    <DescriptionUk>${escapeXml(p.descriptionUk || '')}</DescriptionUk>
    <DescriptionRu>${escapeXml(p.descriptionRu || '')}</DescriptionRu>
    <ApplicationHtml>${escapeXml(p.applicationHtml || '')}</ApplicationHtml>
    <CharacteristicsHtml>${escapeXml(p.characteristicsHtml || buildCharacteristicsHtml(attrs))}</CharacteristicsHtml>
    <Attributes>
${attrsXml}
    </Attributes>
    <SiteFlags inStock="${flags.inStock}" onOrder="${flags.onOrder}" bestseller="${flags.bestseller}" wholesaleCheaper="${flags.wholesaleCheaper}" nicePrice="${flags.nicePrice}" prof="${flags.prof}" />
    <Status>${escapeXml(p.status)}</Status>
  </Product>`;
  }).join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>\n<NomenclatureImport generatedAt="${new Date().toISOString()}">\n${itemsXml}\n</NomenclatureImport>\n`;
}

async function normalizeImageTo500WhiteBg(bufferOrUrl) {
  let rawBuf = bufferOrUrl;
  if (typeof bufferOrUrl === 'string') {
    if (!bufferOrUrl.startsWith('http') || isBlockedDomain(bufferOrUrl)) return null;
    try {
      const resp = await safeFetchExternal(bufferOrUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          'Accept': 'image/jpeg,image/png,image/webp,image/gif,image/*;q=0.8'
        }
      }, { maxBytes: 10 * 1024 * 1024, timeoutMs: 8000, maxRedirects: 5 });
      if (!resp.ok) return null;
      const ct = (resp.headers.get('content-type') || '').toLowerCase();
      if (!ct.includes('image') || ct.includes('svg')) return null;
      rawBuf = resp.buffer;
    } catch (_) {
      return null;
    }
  }

  if (!Buffer.isBuffer(rawBuf) || rawBuf.length < 100 || rawBuf.length > 15 * 1024 * 1024) return null;
  const head = rawBuf.subarray(0, 64).toString('utf8').trimStart().toLowerCase();
  if (head.startsWith('<svg') || head.startsWith('<?xml') || head.startsWith('<!doctype') || head.startsWith('<html')) {
    return null;
  }

  return sharp(rawBuf, { limitInputPixels: 25_000_000 })
    .rotate()
    .flatten({ background: { r: 255, g: 255, b: 255 } })
    .resize(460, 460, { fit: 'contain', background: { r: 255, g: 255, b: 255 } })
    .extend({ top: 20, bottom: 20, left: 20, right: 20, background: { r: 255, g: 255, b: 255 } })
    .jpeg({ quality: 90, mozjpeg: true })
    .toBuffer();
}

async function searchProductImages(query) {
  const q = String(query || '').trim();
  if (!q) return [];
  try {
    const searchQ = `${q} белый фон -site:ru -site:su -site:by`;
    const ctrl1 = new AbortController();
    const t1 = setTimeout(() => ctrl1.abort(), 6000);
    const htmlResp = await fetch(`https://duckduckgo.com/?q=${encodeURIComponent(searchQ)}&iax=images&ia=images`, {
      signal: ctrl1.signal,
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' }
    });
    clearTimeout(t1);
    const html = await htmlResp.text();
    const vqdMatch = html.match(/vqd=["']?([\d-]+)["']?/);
    if (!vqdMatch) return [];

    const ctrl2 = new AbortController();
    const t2 = setTimeout(() => ctrl2.abort(), 6000);
    const jsonResp = await fetch(`https://duckduckgo.com/i.js?l=ua-uk&o=json&q=${encodeURIComponent(searchQ)}&vqd=${vqdMatch[1]}&f=,,,&p=1`, {
      signal: ctrl2.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'Referer': 'https://duckduckgo.com/'
      }
    });
    clearTimeout(t2);
    if (!jsonResp.ok) return [];
    const data = await jsonResp.json();
    const list = Array.isArray(data?.results) ? data.results : [];
    return list
      .filter(it => it.image && !isBlockedDomain(it.image) && !isBlockedDomain(it.url || ''))
      .slice(0, 8)
      .map(it => ({
        title: it.title || q,
        image: it.image,
        thumbnail: it.thumbnail || it.image,
        width: it.width,
        height: it.height,
        source: it.url || ''
      }));
  } catch (_) {
    return [];
  }
}

module.exports = {
  extractFromLine,
  scrapeProductUrl,
  parseExcelBuffer,
  parsePdfBuffer,
  parseImageBuffer,
  buildExcelExportBuffer,
  buildXml1C,
  enrichWithLLM,
  lookupBarcodeOnline,
  searchWebForProduct,
  isBlockedDomain,
  normalizeImageTo500WhiteBg,
  searchProductImages,
  isPrivateOrReservedIp,
  assertSafeExternalUrl,
  safeFetchExternal,
  DEFAULT_SITE_FLAGS,
  sanitizeBrandAndCountry,
  normalizeAttributesList,
  buildCharacteristicsHtml,
  buildApplicationHtml,
  formatDimensions,
  resolvePublicImageUrl
};
