import React, { useState, useEffect, useRef } from 'react';
import {
  Sparkles, PackagePlus, Search, AlertTriangle, CheckCircle2,
  Trash2, Send, ChevronDown, ChevronUp, FileSpreadsheet,
  RefreshCw, Database, Copy, Upload, X, Pencil, ListPlus, Globe, Image as ImageIcon
} from 'lucide-react';

const TRANSLATIONS = {
  ru: {
    title: 'Создание товаров (1С)',
    subtitle: 'Проверка дублей по всей базе 1С и быстрое оформление новых карточек',
    dbLabel: 'База 1С:',
    itemsWord: 'товаров',
    syncBtn: 'Обновить базу 1С',
    syncingBtn: 'Синхронизация...',
    syncTitle: 'Синхронизировать справочник 1С из Канбана закупок',
    smartTitle: 'Введите название, артикул, штрихкод или вставьте ссылку',
    searching1C: 'Ищу в базе 1С...',
    smartPlaceholder: 'Начните ввод для мгновенной проверки по 11 400+ товарам 1С или нажмите «Распознать»...',
    extractBtn: 'Распознать',
    extractingBtn: 'Анализ...',
    examplesLabel: 'Примеры:',
    dupFound: 'Найдено в вашей базе 1С:',
    dupSingle: 'совпадение',
    dupPlural: 'совпадения(ий)',
    dupHint: 'Проверьте список ниже — возможно, этот товар уже заведён в 1С и создавать новый не нужно',
    dupDismiss: 'Это другой товар, создаю новый',
    colCode1C: 'Код 1С',
    colName1C: 'Наименование в 1С',
    colArticle: 'Артикул',
    colBarcode: 'Штрихкод',
    colVatType: 'НДС / Тип',
    colMatch: 'Совпадение',
    colAction: 'Действие',
    useTemplate: 'Взять за основу',
    mainDataTitle: 'Основные данные товара',
    workName: 'Рабочее название',
    workNamePh: 'Название товара',
    std1C: 'Стандарт для 1С:',
    brand: 'Бренд',
    brandPh: 'Например, SvetoCopy',
    supplierSku: 'Артикул поставщика',
    skuPh: 'SKU / Артикул',
    barcodeLabel: 'Штрихкод (EAN)',
    priceInLabel: 'Входящая цена, грн',
    unitLabel: 'Единица измерения',
    packQtyLabel: 'Кол-во в упаковке',
    reqsTitle: 'Реквизиты 1С (автоподстановка)',
    folder1C: 'Папка / Группа в 1С',
    chooseGroup: 'Выберите группу...',
    uktzed: 'УКТ ЗЕД',
    vatRate: 'Ставка НДС',
    noVat: 'Без НДС',
    extraReqs: 'Дополнительные реквизиты (ДК 021:2015, вес)',
    dk021: 'Код ДК 021:2015',
    weightKg: 'Вес, кг',
    saveDraft: 'Сохранить черновик',
    sendTo1C: 'В очередь 1С',
    queueTitle: 'Очередь и созданные карточки',
    searchPh: 'Поиск...',
    allStatuses: 'Все статусы',
    activeStatuses: 'Активные (в работе)',
    statusDrafts: 'Черновики',
    statusReady: 'Готово к 1С',
    statusArchived: 'В архиве (забрано 1С)',
    statusSynced: 'В 1С',
    statusReview: 'На проверке',
    statusDraft: 'Черновик',
    queueBadgeWait: 'В очереди 1С:',
    queueBadgeArch: 'Архив 1С:',
    exportCsv: 'Экспорт CSV',
    colTitle: 'Название',
    colSkuBrand: 'Артикул / Бренд',
    colUnit: 'Ед.',
    colGroup1C: 'Группа 1С',
    colStatus: 'Статус',
    colActions: 'Действия',
    emptyTable: 'Пока нет карточек. Вставьте ссылку или текст товара выше, чтобы создать первую.',
    confAuto: 'Авто',
    confReview: 'Проверь',
    confLow: 'Уточнить',
    blockTitle: 'Создание заблокировано — найден дубль:',
    uploadBtn: 'Загрузить счёт / фото',
    uploadingBtn: 'Разбор файла...',
    batchTitle: 'Пакетный разбор счёта / прайса',
    batchSummary: 'Всего позиций:',
    batchNew: 'Новых:',
    batchDup: 'Дублей (заблокированы):',
    batchCreateBtn: 'Создать выбранные',
    batchClose: 'Закрыть',
    batchBadgeNew: 'Новый',
    batchBadgeDup: 'Дубль',
    pasteListBtn: 'Вставить списком',
    pasteListPh: 'Вставьте несколько строк товаров из Excel, Viber или письма (каждый товар с новой строки)...',
    pasteParseBtn: 'Разобрать список',
    editingLabel: 'Редактирование карточки #',
    cancelEdit: 'Отмена',
    saveChanges: 'Сохранить изменения',
    webSearchBtn: 'Найти в интернете',
    webSearchingBtn: 'Поиск...',
    webResultsTitle: 'Найдено в интернете (нажмите, чтобы подтянуть поля с сайта):',
    pullFromSite: 'Подтянуть с сайта',
    sendAllDrafts: 'Все черновики в 1С',
    packUnitLabel: 'Доп. упаковка (кратность)',
    exportXlsx: 'Excel (.xlsx)',
    exportXml: 'XML (1С)',
    photoLabel: 'Фото товара (500×500, белый фон) *',
    photoMissing: 'Обязательно для отправки в 1С',
    photoBadge500: '500×500 · Белый фон',
    findPhotoBtn: 'Найти фото в сети',
    findingPhotoBtn: 'Ищу фото...',
    uploadPhotoBtn: 'Загрузить с ПК',
    processPhotoBtn: 'В 500×500',
    processingPhoto: 'Обработка...',
    siteSection: 'Для сайта OM24 (UA/RU, характеристики, флаги)',
    techSection: 'Логистика и коды (ДК 021, вес, габариты, ящик)',
    countryLabel: 'Страна производства',
    mfgSkuLabel: 'Артикул производителя',
    priceSiteLabel: 'Цена сайта (ориентир), грн',
    assortimentLabel: 'Тип ассортимента',
    nomTypeLabel: 'Вид номенклатуры',
    boxQtyLabel: 'В ящике, шт',
    orderMultipleLabel: 'Кратность заказа',
    extraBarcodesLabel: 'Доп. штрихкоды (через запятую)',
    dimsLabel: 'Габариты Д × Ш × В (мм)',
    attrsLabel: 'Характеристики для фильтров',
    addAttrBtn: '+ Характеристика',
    flagsLabel: 'Флаги на витрине',
    nameLangLabel: 'Название для сайта',
    descLangLabel: 'Описание для сайта',
    appLangLabel: 'Применение (каждый пункт с новой строки)',
    readinessLabel: 'Готовность:',
    autoCountLabel: 'авто'
  },
  ua: {
    title: 'Створення товарів (1С)',
    subtitle: 'Перевірка дублів по всій базі 1С та швидке оформлення нових карток',
    dbLabel: 'База 1С:',
    itemsWord: 'товарів',
    syncBtn: 'Оновити базу 1С',
    syncingBtn: 'Синхронізація...',
    syncTitle: 'Синхронізувати довідник 1С з Канбану закупівель',
    smartTitle: 'Введіть назву, артикул, штрихкод або вставте посилання',
    searching1C: 'Шукаю в базі 1С...',
    smartPlaceholder: 'Почніть введення для миттєвої перевірки по 11 400+ товарах 1С або натисніть «Розпізнати»...',
    extractBtn: 'Розпізнати',
    extractingBtn: 'Аналіз...',
    examplesLabel: 'Приклади:',
    dupFound: 'Знайдено у вашій базі 1С:',
    dupSingle: 'збіг',
    dupPlural: 'збіги(ів)',
    dupHint: 'Перевірте список нижче — можливо, цей товар вже є в 1С і створювати новий не потрібно',
    dupDismiss: 'Це інший товар, створюю новий',
    colCode1C: 'Код 1С',
    colName1C: 'Найменування в 1С',
    colArticle: 'Артикул',
    colBarcode: 'Штрихкод',
    colVatType: 'ПДВ / Тип',
    colMatch: 'Збіг',
    colAction: 'Дія',
    useTemplate: 'Взяти за основу',
    mainDataTitle: 'Основні дані товару',
    workName: 'Робоча назва',
    workNamePh: 'Назва товару',
    std1C: 'Стандарт для 1С:',
    brand: 'Бренд',
    brandPh: 'Наприклад, SvetoCopy',
    supplierSku: 'Артикул постачальника',
    skuPh: 'SKU / Артикул',
    barcodeLabel: 'Штрихкод (EAN)',
    priceInLabel: 'Вхідна ціна, грн',
    unitLabel: 'Одиниця виміру',
    packQtyLabel: 'К-сть в упаковці',
    reqsTitle: 'Реквізити 1С (автопідстановка)',
    folder1C: 'Папка / Група в 1С',
    chooseGroup: 'Оберіть групу...',
    uktzed: 'УКТ ЗЕД',
    vatRate: 'Ставка ПДВ',
    noVat: 'Без ПДВ',
    extraReqs: 'Додаткові реквізити (ДК 021:2015, вага)',
    dk021: 'Код ДК 021:2015',
    weightKg: 'Вага, кг',
    saveDraft: 'Зберегти чернетку',
    sendTo1C: 'В чергу 1С',
    queueTitle: 'Черга та створені картки',
    searchPh: 'Пошук...',
    allStatuses: 'Усі статуси',
    activeStatuses: 'Активні (в роботі)',
    statusDrafts: 'Чернетки',
    statusReady: 'Готово до 1С',
    statusArchived: 'В архіві (забрано 1С)',
    statusSynced: 'В 1С',
    statusReview: 'На перевірці',
    statusDraft: 'Чернетка',
    queueBadgeWait: 'У черзі 1С:',
    queueBadgeArch: 'Архів 1С:',
    exportCsv: 'Експорт CSV',
    colTitle: 'Назва',
    colSkuBrand: 'Артикул / Бренд',
    colUnit: 'Од.',
    colGroup1C: 'Група 1С',
    colStatus: 'Статус',
    colActions: 'Дії',
    emptyTable: 'Поки що немає карток. Вставте посилання або текст товару вище, щоб створити першу.',
    confAuto: 'Авто',
    confReview: 'Перевір',
    confLow: 'Уточнити',
    blockTitle: 'Створення заблоковано — знайдено дубль:',
    uploadBtn: 'Завантажити рахунок / фото',
    uploadingBtn: 'Розбір файлу...',
    batchTitle: 'Пакетний розбір рахунку / прайсу',
    batchSummary: 'Усього позицій:',
    batchNew: 'Нових:',
    batchDup: 'Дублів (заблоковані):',
    batchCreateBtn: 'Створити обрані',
    batchClose: 'Закрити',
    batchBadgeNew: 'Новий',
    batchBadgeDup: 'Дубль',
    pasteListBtn: 'Вставити списком',
    pasteListPh: 'Вставте кілька рядків товарів з Excel, Viber або листа (кожен товар з нового рядка)...',
    pasteParseBtn: 'Розібрати список',
    editingLabel: 'Редагування картки #',
    cancelEdit: 'Скасувати',
    saveChanges: 'Зберегти зміни',
    webSearchBtn: 'Знайти в інтернеті',
    webSearchingBtn: 'Пошук...',
    webResultsTitle: 'Знайдено в інтернеті (натисніть, щоб підтягнути поля з сайту):',
    pullFromSite: 'Підтягнути з сайту',
    sendAllDrafts: 'Усі чернетки в 1С',
    packUnitLabel: 'Дод. упаковка (кратність)',
    exportXlsx: 'Excel (.xlsx)',
    exportXml: 'XML (1С)',
    photoLabel: 'Фото товару (500×500, білий фон) *',
    photoMissing: "Обов'язково для відправки в 1С",
    photoBadge500: '500×500 · Білий фон',
    findPhotoBtn: 'Знайти фото в мережі',
    findingPhotoBtn: 'Шукаю фото...',
    uploadPhotoBtn: 'Завантажити з ПК',
    processPhotoBtn: 'У 500×500',
    processingPhoto: 'Обробка...',
    siteSection: 'Для сайту OM24 (UA/RU, характеристики, прапорці)',
    techSection: 'Логістика та коди (ДК 021, вага, габарити, ящик)',
    countryLabel: 'Країна виробництва',
    mfgSkuLabel: 'Артикул виробника',
    priceSiteLabel: 'Ціна сайту (орієнтир), грн',
    assortimentLabel: 'Тип асортименту',
    nomTypeLabel: 'Вид номенклатури',
    boxQtyLabel: 'У ящику, шт',
    orderMultipleLabel: 'Кратність замовлення',
    extraBarcodesLabel: 'Дод. штрихкоди (через кому)',
    dimsLabel: 'Габарити Д × Ш × В (мм)',
    attrsLabel: 'Характеристики для фільтрів',
    addAttrBtn: '+ Характеристика',
    flagsLabel: 'Прапорці на вітрині',
    nameLangLabel: 'Назва для сайту',
    descLangLabel: 'Опис для сайту',
    appLangLabel: 'Застосування (кожен пункт з нового рядка)',
    readinessLabel: 'Готовність:',
    autoCountLabel: 'авто'
  }
};

const DEFAULT_SITE_FLAGS = {
  inStock: true,
  onOrder: false,
  bestseller: false,
  wholesaleCheaper: false,
  nicePrice: false,
  prof: false
};

const UNIT_OPTIONS = [
  'шт', 'уп.', 'пач', 'рул', 'кг', 'л', 'набір', 'пар', 'міш', 'пак', 'паков', 'пог.м', 'ящ', '100 шт', 'уп', 'кор'
];

function htmlListToLines(html) {
  const s = String(html || '').trim();
  if (!s) return '';
  if (!s.includes('<')) return s;
  return s
    .replace(/<\/li>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean)
    .join('\n');
}

const EMPTY_FORM = {
  sourceType: 'text',
  sourceInput: '',
  name: '',
  fullName1C: '',
  nameUk: '',
  nameRu: '',
  brand: '',
  countryOfOrigin: '',
  article: '',
  manufacturerSku: '',
  barcode: '',
  barcodesText: '',
  unit: 'шт',
  packUnit: '',
  packQty: 1,
  orderMultiple: 1,
  boxQty: '',
  priceIn: '',
  priceSite: '',
  vatRate: '20%',
  category1C: '',
  nomenclatureType: 'Товар',
  assortimentType: 'Прайс',
  uktzed: '',
  dk021: '',
  weightKg: '',
  dimLength: '',
  dimWidth: '',
  dimDepth: '',
  dimUnit: 'мм',
  imageUrl: '',
  description: '',
  descriptionUk: '',
  descriptionRu: '',
  applicationText: '',
  attributes: [],
  siteFlags: { ...DEFAULT_SITE_FLAGS },
  duplicateMatch: null,
  duplicateMatches: [],
  confidence: {}
};

const EXAMPLES = [
  'Папір А4 SvetoCopy 80г/м2 500 арк пач 185 грн',
  'Клей-карандаш E41203',
  'Кофе растворимый Monarch 90г',
  '4044572412034'
];

function getInitialParam(name, fallback) {
  try {
    const p = new URLSearchParams(window.location.search);
    return p.get(name) || fallback;
  } catch (_) {
    return fallback;
  }
}

const SESSION_KEY = 'om24_nom_session';
let inMemorySessionToken = '';

function getSessionToken() {
  if (inMemorySessionToken) return inMemorySessionToken;
  try {
    const saved = window.sessionStorage.getItem(SESSION_KEY) || '';
    if (saved) inMemorySessionToken = saved;
    return saved;
  } catch (_) {
    return '';
  }
}

function saveSessionToken(token) {
  inMemorySessionToken = token || '';
  try {
    if (token) window.sessionStorage.setItem(SESSION_KEY, token);
    else window.sessionStorage.removeItem(SESSION_KEY);
  } catch (_) {}
}

const ALLOWED_CRM_ORIGINS = new Set([
  'https://crm.officem.com.ua',
  'https://crm.37-60-246-45.nip.io',
  typeof window !== 'undefined' ? window.location.origin : '',
  'http://localhost:5173',
  'http://127.0.0.1:5173'
]);

export default function App() {
  const [theme, setTheme] = useState(() => getInitialParam('theme', 'light') === 'dark' ? 'dark' : 'light');
  const [language, setLanguage] = useState(() => getInitialParam('lang', 'ru') === 'ua' ? 'ua' : 'ru');
  const [authStatus, setAuthStatus] = useState('checking');
  const [smartInput, setSmartInput] = useState('');
  const [extracting, setExtracting] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [showTechFields, setShowTechFields] = useState(false);
  const [showSiteFields, setShowSiteFields] = useState(false);
  const [siteLangTab, setSiteLangTab] = useState('ua');
  const [products, setProducts] = useState([]);
  const [presets, setPresets] = useState([]);
  const [statusFilter, setStatusFilter] = useState('active');
  const [searchQuery, setSearchQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const [user, setUser] = useState(null);

  const [catalogStats, setCatalogStats] = useState({ totalItems: 0, lastSyncAt: null, syncing: false });
  const [liveMatches, setLiveMatches] = useState([]);
  const [searchingCatalog, setSearchingCatalog] = useState(false);
  const [dismissedDuplicates, setDismissedDuplicates] = useState(false);
  const [strictConflicts, setStrictConflicts] = useState([]);
  const [batchResult, setBatchResult] = useState(null);
  const [selectedBatchIdx, setSelectedBatchIdx] = useState(new Set());
  const [uploadingBatch, setUploadingBatch] = useState(false);
  const [pasteMode, setPasteMode] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [webResults, setWebResults] = useState([]);
  const [webSearching, setWebSearching] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [imageCandidates, setImageCandidates] = useState([]);
  const [searchingImages, setSearchingImages] = useState(false);
  const [processingImage, setProcessingImage] = useState(false);
  const fileInputRef = useRef(null);
  const photoFileRef = useRef(null);
  const initialSsoRef = useRef('');

  const t = TRANSLATIONS[language] || TRANSLATIONS.ru;

  const apiFetch = async (url, options = {}) => {
    const makeHeaders = (tok) => {
      const h = new Headers(options.headers || {});
      if (tok) h.set('Authorization', `Bearer ${tok}`);
      return h;
    };
    let tok = getSessionToken();
    let res = await fetch(url, { ...options, headers: makeHeaders(tok) });
    if (res.status === 401 && initialSsoRef.current) {
      try {
        const vr = await fetch('/api/sso/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ssoToken: initialSsoRef.current })
        });
        if (vr.ok) {
          const vd = await vr.json();
          if (vd?.sessionToken) {
            saveSessionToken(vd.sessionToken);
            if (vd.user) setUser(vd.user);
            res = await fetch(url, { ...options, headers: makeHeaders(vd.sessionToken) });
          }
        }
      } catch (_) {}
    }
    if (res.status === 401) {
      saveSessionToken('');
      setAuthStatus('unauthorized');
    }
    return res;
  };

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  // Listen to parent CRM postMessage for theme & language changes (with strict origin check)
  useEffect(() => {
    const onMessage = (event) => {
      if (!ALLOWED_CRM_ORIGINS.has(event.origin)) return;
      if (!event.data || typeof event.data !== 'object') return;
      if (event.data.type === 'CRM_THEME_CHANGE' && event.data.theme) {
        setTheme(event.data.theme === 'dark' ? 'dark' : 'light');
      }
      if (event.data.type === 'CRM_LANGUAGE_CHANGE' && event.data.language) {
        setLanguage(event.data.language === 'ua' || event.data.language === 'uk' ? 'ua' : 'ru');
      }
      if (event.data.type === 'CRM_SSO_REFRESH' && typeof event.data.ssoToken === 'string' && event.data.ssoToken) {
        initialSsoRef.current = event.data.ssoToken;
        fetch('/api/sso/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ssoToken: event.data.ssoToken })
        })
          .then(async (r) => {
            if (!r.ok) {
              saveSessionToken('');
              setAuthStatus('unauthorized');
              return;
            }
            const data = await r.json();
            if (data?.sessionToken) {
              saveSessionToken(data.sessionToken);
              if (data.user) setUser(data.user);
              setAuthStatus('authenticated');
              loadProducts();
              loadCatalogStats();
            }
          })
          .catch(() => {});
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  useEffect(() => {
    const initAuth = async () => {
      const urlObj = new URL(window.location.href);
      const ssoToken = urlObj.searchParams.get('sso') || urlObj.searchParams.get('ssoToken');
      if (ssoToken) {
        initialSsoRef.current = ssoToken;
        // Strip SSO token from URL bar / browser history immediately
        urlObj.searchParams.delete('sso');
        urlObj.searchParams.delete('ssoToken');
        try {
          window.history.replaceState(null, '', urlObj.pathname + (urlObj.search || ''));
        } catch (_) {}

        try {
          const r = await fetch('/api/sso/verify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ssoToken })
          });
          if (r.ok) {
            const data = await r.json();
            if (data?.sessionToken) {
              saveSessionToken(data.sessionToken);
              if (data.user) setUser(data.user);
              setAuthStatus('authenticated');
              loadProducts();
              loadCatalogStats();
              apiFetch('/api/presets').then(pr => pr.ok ? pr.json() : []).then(setPresets).catch(() => {});
              return;
            }
          }
        } catch (_) {}
        saveSessionToken('');
        setAuthStatus('unauthorized');
        return;
      }

      const cached = getSessionToken();
      if (cached) {
        try {
          const r = await fetch('/api/sso/me', {
            headers: { Authorization: `Bearer ${cached}` }
          });
          if (r.ok) {
            const data = await r.json();
            if (data?.user) setUser(data.user);
            setAuthStatus('authenticated');
            loadProducts();
            loadCatalogStats();
            apiFetch('/api/presets').then(pr => pr.ok ? pr.json() : []).then(setPresets).catch(() => {});
            return;
          }
        } catch (_) {}
        saveSessionToken('');
      }
      setAuthStatus('unauthorized');
    };
    initAuth();
  }, []);

  useEffect(() => {
    if (authStatus !== 'authenticated') return;
    const q = smartInput.trim();
    if (q.length < 2) {
      setLiveMatches([]);
      return;
    }
    const timer = setTimeout(async () => {
      setSearchingCatalog(true);
      try {
        const res = await apiFetch(`/api/1c/catalog/search?q=${encodeURIComponent(q)}`);
        if (res.ok) {
          const data = await res.json();
          setLiveMatches(data);
          setDismissedDuplicates(false);
        }
      } finally {
        setSearchingCatalog(false);
      }
    }, 280);
    return () => clearTimeout(timer);
  }, [smartInput, authStatus]);

  // Live strict duplicate validation on form fields (barcode, SKU, normalized name)
  useEffect(() => {
    if (authStatus !== 'authenticated') return;
    if (!form.name?.trim() && !form.article?.trim() && !form.barcode?.trim()) {
      setStrictConflicts([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await apiFetch('/api/products/check-duplicates', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: form.name,
            fullName1C: form.fullName1C,
            article: form.article,
            barcode: form.barcode,
            excludeDraftId: editingId
          })
        });
        if (res.ok) {
          const data = await res.json();
          setStrictConflicts(data.conflicts || []);
        }
      } catch (_) {}
    }, 250);
    return () => clearTimeout(timer);
  }, [form.name, form.fullName1C, form.article, form.barcode, editingId, authStatus]);

  const loadProducts = async () => {
    const res = await apiFetch('/api/products');
    if (res.ok) setProducts(await res.json());
  };

  const loadCatalogStats = async () => {
    try {
      const res = await apiFetch('/api/1c/catalog/stats');
      if (res.ok) setCatalogStats(await res.json());
    } catch (_) {}
  };

  const handleSyncCatalog = async () => {
    setCatalogStats(s => ({ ...s, syncing: true }));
    try {
      const res = await apiFetch('/api/1c/sync-from-om', { method: 'POST' });
      if (res.ok) {
        const data = await res.json();
        setCatalogStats({ totalItems: data.totalItems, lastSyncAt: data.lastSyncAt, syncing: false });
      }
    } finally {
      loadCatalogStats();
    }
  };

  const handleSmartExtract = async (customInput) => {
    const val = (customInput ?? smartInput).trim();
    if (!val) return;
    setExtracting(true);
    setDismissedDuplicates(false);
    try {
      const res = await apiFetch('/api/products/smart-extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ input: val })
      });
      if (res.ok) {
        const data = await res.json();
        const extraBcs = Array.isArray(data.barcodes) ? data.barcodes.filter(b => b && b !== data.barcode) : [];
        setForm({
          ...EMPTY_FORM,
          ...data,
          priceIn: data.priceIn ?? '',
          priceSite: data.priceSite ?? '',
          weightKg: data.weightKg ?? '',
          boxQty: data.boxQty ?? '',
          orderMultiple: data.orderMultiple || 1,
          dimLength: data.dimLength ?? '',
          dimWidth: data.dimWidth ?? '',
          dimDepth: data.dimDepth ?? '',
          barcodesText: extraBcs.join(', '),
          applicationText: htmlListToLines(data.applicationHtml),
          attributes: Array.isArray(data.attributes) ? data.attributes : [],
          siteFlags: { ...DEFAULT_SITE_FLAGS, ...(data.siteFlags || {}) }
        });
        if (data.duplicateMatches) {
          setLiveMatches(data.duplicateMatches);
        }
      } else {
        const err = await res.json().catch(() => ({}));
        if (err.error) alert(err.error);
      }
    } finally {
      setExtracting(false);
    }
  };

  const useCatalogItemAsTemplate = (item) => {
    setForm(f => ({
      ...f,
      name: item.name || f.name,
      fullName1C: item.name || f.fullName1C,
      article: item.article || f.article,
      barcode: item.barcode || f.barcode,
      unit: item.unit || f.unit,
      vatRate: item.vatRate || f.vatRate,
      uktzed: item.uktzed || f.uktzed,
      duplicateMatch: item
    }));
  };

  const handleSave = async (targetStatus = 'draft') => {
    if (!form.name.trim()) return;
    setSaving(true);
    try {
      const url = editingId ? `/api/products/${editingId}` : '/api/products';
      const method = editingId ? 'PATCH' : 'POST';
      const extraBarcodes = String(form.barcodesText || '')
        .split(/[\s,;]+/)
        .map(s => s.trim())
        .filter(Boolean);
      const allBarcodes = Array.from(new Set([form.barcode?.trim(), ...extraBarcodes].filter(Boolean)));
      const commonPayload = {
        name: form.name,
        fullName1C: form.fullName1C,
        nameUk: form.nameUk || form.name,
        nameRu: form.nameRu || form.name,
        brand: form.brand,
        countryOfOrigin: form.countryOfOrigin || '',
        article: form.article,
        manufacturerSku: form.manufacturerSku || form.article || '',
        barcode: form.barcode,
        barcodes: allBarcodes,
        unit: form.unit,
        packUnit: form.packUnit || null,
        packQty: form.packQty,
        orderMultiple: form.orderMultiple || 1,
        boxQty: form.boxQty || null,
        priceIn: form.priceIn || null,
        priceSite: form.priceSite || null,
        vatRate: form.vatRate,
        category1C: form.category1C,
        nomenclatureType: form.nomenclatureType || 'Товар',
        assortimentType: form.assortimentType || 'Прайс',
        uktzed: form.uktzed,
        dk021: form.dk021,
        weightKg: form.weightKg || null,
        dimLength: form.dimLength || null,
        dimWidth: form.dimWidth || null,
        dimDepth: form.dimDepth || null,
        dimUnit: form.dimUnit || 'мм',
        imageUrl: form.imageUrl || null,
        descriptionUk: form.descriptionUk || '',
        descriptionRu: form.descriptionRu || '',
        applicationHtml: form.applicationText || '',
        attributes: form.attributes || [],
        siteFlags: form.siteFlags || { ...DEFAULT_SITE_FLAGS },
        status: targetStatus
      };
      const payload = editingId ? commonPayload : {
        ...form,
        ...commonPayload,
        duplicateCode1C: form.duplicateMatch?.code1C || null,
        duplicateName1C: form.duplicateMatch?.name || null,
        createdByEmail: user?.email || null,
        createdByName: user?.name || null
      };

      const res = await apiFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (res.ok) {
        setForm(EMPTY_FORM);
        setEditingId(null);
        setSmartInput('');
        setLiveMatches([]);
        setStrictConflicts([]);
        await loadProducts();
      } else if (res.status === 409) {
        const errData = await res.json().catch(() => ({}));
        setStrictConflicts(errData.conflicts || [{ message: errData.error || 'Дубль товара' }]);
      } else {
        const errData = await res.json().catch(() => ({}));
        if (errData.error) alert(errData.error);
      }
    } finally {
      setSaving(false);
    }
  };

  const startEditingProduct = (p) => {
    setEditingId(p.id);
    const bcs = Array.isArray(p.barcodes) ? p.barcodes.filter(b => b && b !== p.barcode) : [];
    setForm({
      ...EMPTY_FORM,
      name: p.name || '',
      fullName1C: p.fullName1C || '',
      nameUk: p.nameUk || p.name || '',
      nameRu: p.nameRu || p.name || '',
      brand: p.brand || '',
      countryOfOrigin: p.countryOfOrigin || '',
      article: p.article || '',
      manufacturerSku: p.manufacturerSku || '',
      barcode: p.barcode || '',
      barcodesText: bcs.join(', '),
      unit: p.unit || 'шт',
      packUnit: p.packUnit || '',
      packQty: p.packQty || 1,
      orderMultiple: p.orderMultiple || 1,
      boxQty: p.boxQty ?? '',
      priceIn: p.priceIn ?? '',
      priceSite: p.priceSite ?? '',
      vatRate: p.vatRate || '20%',
      category1C: p.category1C || '',
      nomenclatureType: p.nomenclatureType || 'Товар',
      assortimentType: p.assortimentType || 'Прайс',
      uktzed: p.uktzed || '',
      dk021: p.dk021 || '',
      weightKg: p.weightKg ?? '',
      dimLength: p.dimLength ?? '',
      dimWidth: p.dimWidth ?? '',
      dimDepth: p.dimDepth ?? '',
      dimUnit: p.dimUnit || 'мм',
      imageUrl: p.imageUrl || '',
      descriptionUk: p.descriptionUk || '',
      descriptionRu: p.descriptionRu || '',
      applicationText: htmlListToLines(p.applicationHtml),
      attributes: Array.isArray(p.attributes) ? p.attributes : [],
      siteFlags: { ...DEFAULT_SITE_FLAGS, ...(p.siteFlags || {}) }
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handlePasteBatch = async () => {
    if (!pasteText.trim()) return;
    setUploadingBatch(true);
    try {
      const res = await apiFetch('/api/products/parse-batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: pasteText })
      });
      if (res.ok) {
        const data = await res.json();
        setBatchResult(data);
        const initialSel = new Set();
        data.items.forEach((it, idx) => {
          if (!it.isDuplicate) initialSel.add(idx);
        });
        setSelectedBatchIdx(initialSel);
        setPasteMode(false);
        setPasteText('');
      }
    } finally {
      setUploadingBatch(false);
    }
  };

  const handleUpdateStatus = async (id, status) => {
    const res = await apiFetch(`/api/products/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status })
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      if (err.error) alert(err.error);
      return;
    }
    loadProducts();
  };

  const handleDelete = async (id) => {
    const res = await apiFetch(`/api/products/${id}`, { method: 'DELETE' });
    if (res.ok) loadProducts();
  };

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await processUploadedFile(file);
    e.target.value = '';
  };

  const processUploadedFile = async (file) => {
    setUploadingBatch(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await apiFetch('/api/products/parse-batch', { method: 'POST', body: fd });
      if (res.ok) {
        const data = await res.json();
        setBatchResult(data);
        const initialSel = new Set();
        data.items.forEach((it, idx) => {
          if (!it.isDuplicate) initialSel.add(idx);
        });
        setSelectedBatchIdx(initialSel);
      } else {
        const err = await res.json().catch(() => ({}));
        if (err.error) alert(err.error);
      }
    } finally {
      setUploadingBatch(false);
    }
  };

  const handleWebSearch = async () => {
    const q = (smartInput || form.name || '').trim();
    if (!q) return;
    setWebSearching(true);
    try {
      const res = await apiFetch('/api/products/web-search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: q })
      });
      if (res.ok) {
        const data = await res.json();
        setWebResults(data.results || []);
      }
    } finally {
      setWebSearching(false);
    }
  };

  const handleSearchImages = async () => {
    const q = (form.name || smartInput || '').trim();
    if (!q) return;
    setSearchingImages(true);
    try {
      const res = await apiFetch('/api/products/search-images', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: q })
      });
      if (res.ok) {
        const data = await res.json();
        setImageCandidates(data.images || []);
      }
    } finally {
      setSearchingImages(false);
    }
  };

  const handleProcessImageUrl = async (url) => {
    if (!url?.trim()) return;
    setProcessingImage(true);
    try {
      const res = await apiFetch('/api/products/process-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url })
      });
      if (res.ok) {
        const data = await res.json();
        setForm(f => ({ ...f, imageUrl: data.imageUrl }));
        setImageCandidates([]);
      } else {
        const err = await res.json().catch(() => ({}));
        if (err.error) alert(err.error);
      }
    } finally {
      setProcessingImage(false);
    }
  };

  const handleProcessImageFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setProcessingImage(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await apiFetch('/api/products/process-image', { method: 'POST', body: fd });
      if (res.ok) {
        const data = await res.json();
        setForm(f => ({ ...f, imageUrl: data.imageUrl }));
        setImageCandidates([]);
      } else {
        const err = await res.json().catch(() => ({}));
        if (err.error) alert(err.error);
      }
    } finally {
      setProcessingImage(false);
      e.target.value = '';
    }
  };

  const handleSendAllDrafts = async () => {
    const drafts = products.filter(p => p.status === 'draft');
    let sent = 0;
    let skippedNoPhoto = 0;
    for (const d of drafts) {
      if (!d.imageUrl) {
        skippedNoPhoto++;
        continue;
      }
      const res = await apiFetch(`/api/products/${d.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'ready_for_1c' })
      });
      if (res.ok) sent++;
    }
    if (skippedNoPhoto > 0) {
      alert(`Отправлено в 1С: ${sent}. Пропущено без фото: ${skippedNoPhoto} (добавьте фото 500×500 в карточке).`);
    }
    loadProducts();
  };

  const handleBatchSave = async () => {
    if (!batchResult) return;
    const toCreate = batchResult.items.filter((_, idx) => selectedBatchIdx.has(idx));
    if (!toCreate.length) return;
    setSaving(true);
    try {
      const res = await apiFetch('/api/products/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: toCreate,
          status: 'draft',
          createdByEmail: user?.email || null,
          createdByName: user?.name || null
        })
      });
      if (res.ok) {
        setBatchResult(null);
        setSelectedBatchIdx(new Set());
        await loadProducts();
      }
    } finally {
      setSaving(false);
    }
  };

  const handleExport = async (fmt) => {
    const ext = fmt === 'xml' ? 'xml' : 'xlsx';
    const res = await apiFetch(`/api/products/export/${ext}?status=${encodeURIComponent(statusFilter)}`);
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      alert(err.error || 'Ошибка экспорта');
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = ext === 'xml'
      ? `nomenclature_1c_${new Date().toISOString().slice(0, 10)}.xml`
      : `nomenclature_${new Date().toISOString().slice(0, 10)}.xlsx`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const exportCsv = () => {
    const headers = [t.colTitle, t.std1C, t.brand, t.colArticle, t.colBarcode, t.colUnit, t.packQtyLabel, t.priceInLabel, t.vatRate, t.colGroup1C, t.uktzed, t.dk021, t.colStatus];
    const rows = filteredProducts.map(p => [
      p.name, p.fullName1C || '', p.brand || '', p.article || '', p.barcode || '',
      p.unit, p.packQty, p.priceIn ?? '', p.vatRate, p.category1C || '', p.uktzed || '', p.dk021 || '', p.status
    ]);
    const csv = [headers, ...rows].map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\n');
    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nomenclature_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  };

  const filteredProducts = products.filter(p => {
    if (statusFilter === 'active') {
      if (p.status === 'archived' || p.status === 'synced_1c') return false;
    } else if (statusFilter !== 'all' && p.status !== statusFilter) {
      return false;
    }
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      return (
        p.name.toLowerCase().includes(q) ||
        (p.article || '').toLowerCase().includes(q) ||
        (p.brand || '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  const renderConfidence = (key) => {
    const c = form.confidence?.[key];
    if (!c) return null;
    if (c === 'high') return <span className="badge badge-high">{t.confAuto}</span>;
    if (c === 'review') return <span className="badge badge-review">{t.confReview}</span>;
    return <span className="badge badge-low">{t.confLow}</span>;
  };

  const statusLabel = (s, pulledAt) => {
    if (s === 'ready_for_1c') return <span className="badge badge-high">{t.statusReady}</span>;
    if (s === 'archived') {
      return (
        <div>
          <span className="badge badge-neutral">{t.statusArchived}</span>
          {pulledAt && (
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
              {new Date(pulledAt).toLocaleString(language === 'ua' ? 'uk-UA' : 'ru-RU')}
            </div>
          )}
        </div>
      );
    }
    if (s === 'synced_1c') return <span className="badge badge-high">{t.statusSynced}</span>;
    if (s === 'review') return <span className="badge badge-review">{t.statusReview}</span>;
    return <span className="badge badge-neutral">{t.statusDraft}</span>;
  };

  const activeMatches = !dismissedDuplicates
    ? (liveMatches.length > 0 ? liveMatches : form.duplicateMatches || [])
    : [];

  if (authStatus === 'checking') {
    return (
      <div className="app-shell" style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '70vh' }}>
        <div className="card" style={{ padding: '28px 36px', textAlign: 'center' }}>
          <RefreshCw size={26} className="spin" style={{ color: 'var(--primary)', marginBottom: 10 }} />
          <div style={{ fontWeight: 600 }}>{language === 'ua' ? 'Перевірка доступу CRM OM24...' : 'Проверка доступа CRM OM24...'}</div>
        </div>
      </div>
    );
  }

  if (authStatus === 'unauthorized') {
    return (
      <div className="app-shell" style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '70vh' }}>
        <div className="card" style={{ maxWidth: 460, padding: '28px 32px', textAlign: 'center' }}>
          <AlertTriangle size={34} style={{ color: 'var(--warning)', marginBottom: 12 }} />
          <h2 style={{ margin: '0 0 8px', fontSize: 18 }}>
            {language === 'ua' ? 'Потрібен вхід через CRM OM24' : 'Требуется вход через CRM OM24'}
          </h2>
          <p style={{ margin: '0 0 18px', color: 'var(--text-muted)', fontSize: 14 }}>
            {language === 'ua'
              ? 'Цей модуль захищений авторизацією та відкривається з вкладки «Створення товарів» у CRM OM24.'
              : 'Этот модуль защищён авторизацией и открывается из вкладки «Создание товаров» в CRM OM24.'}
          </p>
          <a className="btn btn-primary" href="https://crm.officem.com.ua/nomenclature" target="_top" style={{ textDecoration: 'none' }}>
            {language === 'ua' ? 'Відкрити CRM OM24' : 'Открыть CRM OM24'}
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-icon"><PackagePlus size={22} /></div>
          <div>
            <h1>{t.title}</h1>
            <p>{t.subtitle}</p>
          </div>
        </div>
        <div className="topbar-actions">
          <span className="badge badge-neutral" style={{ padding: '5px 10px', fontSize: 12 }}>
            <Database size={13} />
            {t.dbLabel} <strong>{catalogStats.totalItems.toLocaleString('ru-RU')}</strong> {t.itemsWord}
          </span>
          <button className="btn btn-sm" onClick={handleSyncCatalog} disabled={catalogStats.syncing} title={t.syncTitle}>
            <RefreshCw size={14} className={catalogStats.syncing ? 'spin' : ''} />
            {catalogStats.syncing ? t.syncingBtn : t.syncBtn}
          </button>
        </div>
      </header>

      {/* Smart Input (with Drag & Drop) */}
      <section
        className="card smart-box"
        style={dragActive ? { borderStyle: 'dashed', boxShadow: '0 0 0 3px rgba(37,99,235,0.2)' } : undefined}
        onDragOver={(e) => { e.preventDefault(); setDragActive(true); }}
        onDragLeave={() => setDragActive(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragActive(false);
          const f = e.dataTransfer?.files?.[0];
          if (f) processUploadedFile(f);
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 15 }}>
            <Sparkles size={18} color="var(--primary)" />
            {t.smartTitle}
          </div>
          {searchingCatalog && <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{t.searching1C}</span>}
        </div>
        <div className="smart-input-row">
          <input
            className="input smart-input"
            placeholder={t.smartPlaceholder}
            value={smartInput}
            onChange={e => setSmartInput(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && handleSmartExtract()}
          />
          <button className="btn btn-primary" onClick={() => handleSmartExtract()} disabled={extracting}>
            <Sparkles size={16} />
            {extracting ? t.extractingBtn : t.extractBtn}
          </button>
          <button className="btn" onClick={handleWebSearch} disabled={webSearching || (!smartInput.trim() && !form.name.trim())}>
            <Globe size={16} />
            {webSearching ? t.webSearchingBtn : t.webSearchBtn}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls,.csv,.pdf,.png,.jpg,.jpeg,.webp"
            style={{ display: 'none' }}
            onChange={handleFileUpload}
          />
          <button className="btn" onClick={() => fileInputRef.current?.click()} disabled={uploadingBatch}>
            <Upload size={16} />
            {uploadingBatch ? t.uploadingBtn : t.uploadBtn}
          </button>
          <button className="btn" onClick={() => setPasteMode(m => !m)}>
            <ListPlus size={16} />
            {t.pasteListBtn}
          </button>
        </div>
        {pasteMode && (
          <div style={{ marginTop: 10 }}>
            <textarea
              className="textarea"
              rows={4}
              value={pasteText}
              onChange={e => setPasteText(e.target.value)}
              placeholder={t.pasteListPh}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
              <button className="btn btn-sm" onClick={() => setPasteMode(false)}>{t.batchClose}</button>
              <button className="btn btn-primary btn-sm" onClick={handlePasteBatch} disabled={uploadingBatch || !pasteText.trim()}>
                <Sparkles size={14} />
                {t.pasteParseBtn}
              </button>
            </div>
          </div>
        )}
        <div className="chips">
          <span style={{ fontSize: 12, color: 'var(--text-muted)', alignSelf: 'center' }}>{t.examplesLabel}</span>
          {EXAMPLES.map((ex, idx) => (
            <button
              key={idx}
              className="chip"
              onClick={() => { setSmartInput(ex); handleSmartExtract(ex); }}
            >
              {ex.length > 48 ? ex.slice(0, 48) + '...' : ex}
            </button>
          ))}
        </div>
      </section>

      {/* Web Search Results Panel */}
      {webResults.length > 0 && (
        <section className="card" style={{ border: '1px solid var(--primary)', overflow: 'hidden' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
            <strong style={{ fontSize: 14, display: 'flex', alignItems: 'center', gap: 7 }}>
              <Globe size={16} color="var(--primary)" />
              {t.webResultsTitle}
            </strong>
            <button className="btn btn-sm" onClick={() => setWebResults([])}><X size={14} /></button>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, width: '100%' }}>
            {webResults.map((r, i) => (
              <div
                key={i}
                className="web-result-row"
                onClick={() => { setSmartInput(r.url); setWebResults([]); handleSmartExtract(r.url); }}
              >
                <div style={{ flex: 1, minWidth: 0, overflow: 'hidden' }}>
                  <div style={{ fontWeight: 600, fontSize: 13.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.title}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    <strong>{r.domain}</strong> · {r.snippet}
                  </div>
                </div>
                <button
                  className="btn btn-primary btn-sm"
                  style={{ flexShrink: 0 }}
                  onClick={(e) => { e.stopPropagation(); setSmartInput(r.url); setWebResults([]); handleSmartExtract(r.url); }}
                >
                  {t.pullFromSite}
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Batch Upload Preview Panel */}
      {batchResult && (
        <section className="card" style={{ border: '1.5px solid var(--primary)' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 12 }}>
            <div>
              <h3 style={{ margin: 0, fontSize: 15 }}>{t.batchTitle}</h3>
              <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 3 }}>
                {t.batchSummary} <strong>{batchResult.total}</strong> · {t.batchNew} <strong style={{ color: 'var(--success)' }}>{batchResult.newCount}</strong> · {t.batchDup} <strong style={{ color: 'var(--danger)' }}>{batchResult.duplicatesCount}</strong>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="btn btn-success btn-sm" onClick={handleBatchSave} disabled={saving || selectedBatchIdx.size === 0}>
                <Send size={14} />
                {t.batchCreateBtn} ({selectedBatchIdx.size})
              </button>
              <button className="btn btn-sm" onClick={() => setBatchResult(null)}>
                <X size={14} />
                {t.batchClose}
              </button>
            </div>
          </div>

          <div className="table-wrap" style={{ maxHeight: 340, overflowY: 'auto' }}>
            <table>
              <thead>
                <tr>
                  <th style={{ width: 36 }}></th>
                  <th>{t.colTitle}</th>
                  <th>{t.colArticle}</th>
                  <th>{t.colBarcode}</th>
                  <th>{t.colUnit}</th>
                  <th>{t.colGroup1C}</th>
                  <th>{t.colStatus}</th>
                </tr>
              </thead>
              <tbody>
                {batchResult.items.map((it, idx) => (
                  <tr key={idx} style={{ opacity: it.isDuplicate ? 0.7 : 1 }}>
                    <td>
                      <input
                        type="checkbox"
                        disabled={it.isDuplicate}
                        checked={selectedBatchIdx.has(idx)}
                        onChange={(e) => {
                          const next = new Set(selectedBatchIdx);
                          if (e.target.checked) next.add(idx);
                          else next.delete(idx);
                          setSelectedBatchIdx(next);
                        }}
                      />
                    </td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{it.name}</div>
                      {it.isDuplicate && (
                        <div style={{ fontSize: 11.5, color: 'var(--danger)' }}>{it.conflicts[0]?.message}</div>
                      )}
                    </td>
                    <td>{it.article || '—'}</td>
                    <td><code>{it.barcode || '—'}</code></td>
                    <td>{it.unit}</td>
                    <td style={{ fontSize: 12 }}>{it.category1C || '—'}</td>
                    <td>
                      {it.isDuplicate
                        ? <span className="badge badge-low">{t.batchBadgeDup}</span>
                        : <span className="badge badge-high">{t.batchBadgeNew}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Duplicate Matches Panel */}
      {activeMatches.length > 0 && (
        <section className="card" style={{ border: '1.5px solid var(--warning)', background: 'var(--warning-soft)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <AlertTriangle size={20} color="var(--warning)" />
              <div>
                <strong style={{ fontSize: 14.5 }}>
                  {t.dupFound} {activeMatches.length} {activeMatches.length === 1 ? t.dupSingle : t.dupPlural}
                </strong>
                <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                  {t.dupHint}
                </div>
              </div>
            </div>
            <button className="btn btn-sm" onClick={() => setDismissedDuplicates(true)}>
              {t.dupDismiss}
            </button>
          </div>

          <div className="table-wrap" style={{ background: 'var(--surface)', borderRadius: 8, border: '1px solid var(--border)' }}>
            <table>
              <thead>
                <tr>
                  <th>{t.colCode1C}</th>
                  <th>{t.colName1C}</th>
                  <th>{t.colArticle}</th>
                  <th>{t.colBarcode}</th>
                  <th>{t.colVatType}</th>
                  <th>{t.colMatch}</th>
                  <th style={{ textAlign: 'right' }}>{t.colAction}</th>
                </tr>
              </thead>
              <tbody>
                {activeMatches.map(item => (
                  <tr key={item.code1C}>
                    <td>
                      <code style={{ fontWeight: 700, fontSize: 13 }}>{item.code1C}</code>
                    </td>
                    <td style={{ fontWeight: 600 }}>{item.name}</td>
                    <td>{item.article || '—'}</td>
                    <td><code>{item.barcode || '—'}</code></td>
                    <td style={{ fontSize: 12 }}>
                      {[item.vatRate, item.assortimentType].filter(Boolean).join(' · ') || '—'}
                    </td>
                    <td>
                      <span className={`badge ${item.matchScore >= 90 ? 'badge-low' : 'badge-review'}`}>
                        {item.matchReason} ({item.matchScore}%)
                      </span>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <button className="btn btn-sm" onClick={() => useCatalogItemAsTemplate(item)}>
                        <Copy size={13} />
                        {t.useTemplate}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Product Card Builder */}
      <div className="grid-2">
        <section className="card">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <h3 style={{ margin: 0, fontSize: 15 }}>
                {editingId ? `${t.editingLabel}${editingId}` : t.mainDataTitle}
              </h3>
              {editingId && (
                <button className="btn btn-sm" onClick={() => { setEditingId(null); setForm(EMPTY_FORM); setStrictConflicts([]); }}>
                  {t.cancelEdit}
                </button>
              )}
            </div>
          </div>
          <div className="field-grid">
            <div className="field full">
              <label className="field-label">
                <span>{t.workName}</span>
                {renderConfidence('name')}
              </label>
              <input
                className="input"
                value={form.name}
                onChange={e => setForm({ ...form, name: e.target.value })}
                placeholder={t.workNamePh}
              />
              {form.fullName1C && (
                <div className="preview-1c">
                  <span style={{ color: 'var(--text-muted)' }}>{t.std1C} </span>
                  <strong>{form.fullName1C}</strong>
                </div>
              )}
              {form.attributes?.length > 0 && (
                <div className="chips" style={{ marginTop: 6 }}>
                  {form.attributes.map((a, i) => (
                    <span key={i} className="badge badge-neutral">
                      {(language === 'ua' ? (a.nameUk || a.nameRu || a.label) : (a.nameRu || a.nameUk || a.label))}:{' '}
                      <strong>{language === 'ua' ? (a.valueUk || a.valueRu || a.value) : (a.valueRu || a.valueUk || a.value)}</strong>
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="field">
              <label className="field-label"><span>{t.brand}</span></label>
              <input className="input" value={form.brand} onChange={e => setForm({ ...form, brand: e.target.value })} placeholder={t.brandPh} />
            </div>

            <div className="field">
              <label className="field-label"><span>{t.supplierSku}</span></label>
              <input className="input" value={form.article} onChange={e => setForm({ ...form, article: e.target.value })} placeholder={t.skuPh} />
            </div>

            <div className="field">
              <label className="field-label"><span>{t.barcodeLabel}</span></label>
              <input className="input" value={form.barcode} onChange={e => setForm({ ...form, barcode: e.target.value })} placeholder="482..." />
            </div>

            <div className="field">
              <label className="field-label"><span>{t.priceInLabel}</span></label>
              <input className="input" type="number" step="0.01" value={form.priceIn} onChange={e => setForm({ ...form, priceIn: e.target.value })} placeholder="0.00" />
            </div>

            <div className="field">
              <label className="field-label"><span>{t.unitLabel}</span>{renderConfidence('unit')}</label>
              <select className="select" value={form.unit} onChange={e => setForm({ ...form, unit: e.target.value })}>
                {UNIT_OPTIONS.map(u => (
                  <option key={u} value={u}>{u}</option>
                ))}
                {form.unit && !UNIT_OPTIONS.includes(form.unit) && (
                  <option value={form.unit}>{form.unit}</option>
                )}
              </select>
            </div>

            <div className="field">
              <label className="field-label"><span>{t.packQtyLabel}</span></label>
              <input className="input" type="number" value={form.packQty} onChange={e => setForm({ ...form, packQty: e.target.value })} />
            </div>

            <div className="field">
              <label className="field-label"><span>{t.packUnitLabel}</span></label>
              <input className="input" value={form.packUnit || ''} onChange={e => setForm({ ...form, packUnit: e.target.value })} placeholder="коробка / ящик" />
            </div>

            {/* Mandatory 500x500 White-Background Photo Block */}
            <div className="field full" style={{ marginTop: 6, padding: 12, borderRadius: 10, border: `1px solid ${form.imageUrl ? 'var(--border)' : 'var(--warning)'}`, background: 'var(--surface-alt)' }}>
              <label className="field-label" style={{ marginBottom: 8 }}>
                <span>{t.photoLabel}</span>
                {form.imageUrl
                  ? <span className="badge badge-high">{t.photoBadge500}</span>
                  : <span className="badge badge-review">{t.photoMissing}</span>}
              </label>
              <div style={{ display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap' }}>
                <div style={{ width: 96, height: 96, borderRadius: 8, background: '#ffffff', border: '1px solid var(--border)', display: 'grid', placeItems: 'center', overflow: 'hidden', flexShrink: 0 }}>
                  {form.imageUrl
                    ? <img src={form.imageUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
                    : <ImageIcon size={28} color="#94a3b8" />}
                </div>
                <div style={{ flex: 1, minWidth: 200, display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input
                      className="input"
                      value={form.imageUrl || ''}
                      onChange={e => setForm({ ...form, imageUrl: e.target.value })}
                      placeholder="https://... или загрузите/найдите фото"
                    />
                    {form.imageUrl && !form.imageUrl.startsWith('/api/images/') && (
                      <button className="btn btn-sm" onClick={() => handleProcessImageUrl(form.imageUrl)} disabled={processingImage}>
                        {processingImage ? t.processingPhoto : t.processPhotoBtn}
                      </button>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button className="btn btn-sm" onClick={handleSearchImages} disabled={searchingImages || (!form.name && !smartInput)}>
                      <Globe size={14} />
                      {searchingImages ? t.findingPhotoBtn : t.findPhotoBtn}
                    </button>
                    <input ref={photoFileRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={handleProcessImageFile} />
                    <button className="btn btn-sm" onClick={() => photoFileRef.current?.click()} disabled={processingImage}>
                      <Upload size={14} />
                      {processingImage ? t.processingPhoto : t.uploadPhotoBtn}
                    </button>
                  </div>
                </div>
              </div>
              {imageCandidates.length > 0 && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(84px, 1fr))', gap: 8, marginTop: 10 }}>
                  {imageCandidates.map((img, i) => (
                    <div
                      key={i}
                      onClick={() => handleProcessImageUrl(img.image)}
                      style={{ height: 84, borderRadius: 8, background: '#fff', border: '1px solid var(--border)', cursor: 'pointer', overflow: 'hidden', display: 'grid', placeItems: 'center', padding: 4 }}
                      title={img.title}
                    >
                      <img src={img.thumbnail || img.image} alt="" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>

        <section className="card">
          <h3 style={{ margin: '0 0 14px', fontSize: 15 }}>{t.reqsTitle}</h3>
          <div className="field-grid">
            <div className="field full">
              <label className="field-label"><span>{t.folder1C}</span>{renderConfidence('category1C')}</label>
              <select className="select" value={form.category1C} onChange={e => setForm({ ...form, category1C: e.target.value })}>
                <option value="">{t.chooseGroup}</option>
                {presets.map(p => (
                  <option key={p.id} value={p.category1C}>{p.category1C}</option>
                ))}
              </select>
            </div>

            <div className="field">
              <label className="field-label"><span>{t.uktzed}</span>{renderConfidence('uktzed')}</label>
              <input className="input" value={form.uktzed} onChange={e => setForm({ ...form, uktzed: e.target.value })} placeholder="4802 56 20 00" />
            </div>

            <div className="field">
              <label className="field-label"><span>{t.vatRate}</span></label>
              <select className="select" value={form.vatRate} onChange={e => setForm({ ...form, vatRate: e.target.value })}>
                <option value="20%">20%</option>
                <option value="7%">7%</option>
                <option value="0%">0%</option>
                <option value="Без НДС">{t.noVat}</option>
              </select>
            </div>
          </div>

          {/* Accordion 1: OM24 Site Data (collapsed by default) */}
          <div style={{ marginTop: 12, border: '1px solid var(--border)', borderRadius: 10, padding: '8px 10px', background: 'var(--surface-alt)' }}>
            <div
              onClick={() => setShowSiteFields(s => !s)}
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer', gap: 8 }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600 }}>
                {showSiteFields ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                {t.siteSection}
              </span>
              <span className={`badge ${(form.nameUk || form.descriptionUk || (form.attributes?.length > 0)) ? 'badge-high' : 'badge-neutral'}`} style={{ fontSize: 11 }}>
                {form.nameUk && form.nameRu ? 'UA/RU ✓' : 'UA/RU'} · {form.attributes?.length || 0} {t.autoCountLabel}
              </span>
            </div>

            {showSiteFields && (
              <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <button
                    type="button"
                    className={`btn btn-sm ${siteLangTab === 'ua' ? 'btn-primary' : ''}`}
                    onClick={() => setSiteLangTab('ua')}
                  >
                    UA (uk-ua)
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${siteLangTab === 'ru' ? 'btn-primary' : ''}`}
                    onClick={() => setSiteLangTab('ru')}
                  >
                    RU (ru-ru)
                  </button>
                </div>

                <div className="field">
                  <label className="field-label"><span>{t.nameLangLabel} ({siteLangTab.toUpperCase()})</span></label>
                  <input
                    className="input"
                    value={siteLangTab === 'ua' ? (form.nameUk || '') : (form.nameRu || '')}
                    onChange={e => setForm(f => siteLangTab === 'ua' ? { ...f, nameUk: e.target.value } : { ...f, nameRu: e.target.value })}
                    placeholder={form.name || t.workNamePh}
                  />
                </div>

                <div className="field">
                  <label className="field-label"><span>{t.descLangLabel} ({siteLangTab.toUpperCase()})</span></label>
                  <textarea
                    className="input"
                    rows={2}
                    style={{ resize: 'vertical', fontFamily: 'inherit' }}
                    value={siteLangTab === 'ua' ? (form.descriptionUk || '') : (form.descriptionRu || '')}
                    onChange={e => setForm(f => siteLangTab === 'ua' ? { ...f, descriptionUk: e.target.value } : { ...f, descriptionRu: e.target.value })}
                  />
                </div>

                <div className="field">
                  <label className="field-label"><span>{t.appLangLabel}</span></label>
                  <textarea
                    className="input"
                    rows={2}
                    style={{ resize: 'vertical', fontFamily: 'inherit' }}
                    value={form.applicationText || ''}
                    onChange={e => setForm({ ...form, applicationText: e.target.value })}
                  />
                </div>

                <div className="field-grid">
                  <div className="field">
                    <label className="field-label"><span>{t.countryLabel}</span></label>
                    <input className="input" value={form.countryOfOrigin || ''} onChange={e => setForm({ ...form, countryOfOrigin: e.target.value })} placeholder="Україна" />
                  </div>
                  <div className="field">
                    <label className="field-label"><span>{t.mfgSkuLabel}</span></label>
                    <input className="input" value={form.manufacturerSku || ''} onChange={e => setForm({ ...form, manufacturerSku: e.target.value })} placeholder={form.article || 'SKU'} />
                  </div>
                  <div className="field">
                    <label className="field-label"><span>{t.priceSiteLabel}</span></label>
                    <input className="input" type="number" step="0.01" value={form.priceSite ?? ''} onChange={e => setForm({ ...form, priceSite: e.target.value })} placeholder="0.00" />
                  </div>
                  <div className="field">
                    <label className="field-label"><span>{t.assortimentLabel}</span></label>
                    <select className="select" value={form.assortimentType || 'Прайс'} onChange={e => setForm({ ...form, assortimentType: e.target.value })}>
                      <option value="Прайс">Прайс</option>
                      <option value="Спецпозиция">Спецпозиция</option>
                      <option value="Под заказ">Под заказ</option>
                    </select>
                  </div>
                </div>

                {/* Editable Attributes List */}
                <div className="field">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <span className="field-label" style={{ margin: 0 }}>{t.attrsLabel} ({form.attributes?.length || 0})</span>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => setForm(f => ({
                        ...f,
                        attributes: [...(f.attributes || []), { nameUk: '', nameRu: '', valueUk: '', valueRu: '' }]
                      }))}
                    >
                      {t.addAttrBtn}
                    </button>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {(form.attributes || []).map((attr, idx) => (
                      <div key={idx} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 28px', gap: 6, alignItems: 'center' }}>
                        <input
                          className="input"
                          style={{ fontSize: 12, padding: '5px 8px' }}
                          placeholder="Параметр"
                          value={siteLangTab === 'ua' ? (attr.nameUk || '') : (attr.nameRu || attr.nameUk || '')}
                          onChange={e => {
                            const val = e.target.value;
                            setForm(f => {
                              const next = [...(f.attributes || [])];
                              next[idx] = siteLangTab === 'ua'
                                ? { ...next[idx], nameUk: val, nameRu: next[idx].nameRu || val }
                                : { ...next[idx], nameRu: val, nameUk: next[idx].nameUk || val };
                              return { ...f, attributes: next };
                            });
                          }}
                        />
                        <input
                          className="input"
                          style={{ fontSize: 12, padding: '5px 8px' }}
                          placeholder="Значение"
                          value={siteLangTab === 'ua' ? (attr.valueUk || '') : (attr.valueRu || attr.valueUk || '')}
                          onChange={e => {
                            const val = e.target.value;
                            setForm(f => {
                              const next = [...(f.attributes || [])];
                              next[idx] = siteLangTab === 'ua'
                                ? { ...next[idx], valueUk: val, valueRu: next[idx].valueRu || val }
                                : { ...next[idx], valueRu: val, valueUk: next[idx].valueUk || val };
                              return { ...f, attributes: next };
                            });
                          }}
                        />
                        <button
                          type="button"
                          className="btn btn-sm"
                          style={{ padding: 4 }}
                          onClick={() => setForm(f => ({
                            ...f,
                            attributes: (f.attributes || []).filter((_, i) => i !== idx)
                          }))}
                        >
                          <X size={13} />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Storefront Flags */}
                <div className="field">
                  <span className="field-label">{t.flagsLabel}</span>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 14px', fontSize: 12.5 }}>
                    {[
                      ['inStock', language === 'ua' ? 'В наявності' : 'В наличии'],
                      ['onOrder', language === 'ua' ? 'Під замовлення' : 'Под заказ'],
                      ['bestseller', language === 'ua' ? 'Лідер продажів' : 'Лидер продаж'],
                      ['wholesaleCheaper', language === 'ua' ? 'Оптом дешевше' : 'Оптом дешевле'],
                      ['nicePrice', language === 'ua' ? 'Гарна ціна' : 'Красивая цена'],
                      ['prof', 'Проф']
                    ].map(([fk, flabel]) => (
                      <label key={fk} style={{ display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={!!form.siteFlags?.[fk]}
                          onChange={e => setForm(f => ({
                            ...f,
                            siteFlags: { ...DEFAULT_SITE_FLAGS, ...(f.siteFlags || {}), [fk]: e.target.checked }
                          }))}
                        />
                        {flabel}
                      </label>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Accordion 2: Logistics & Codes (collapsed by default) */}
          <div style={{ marginTop: 8, border: '1px solid var(--border)', borderRadius: 10, padding: '8px 10px', background: 'var(--surface-alt)' }}>
            <div
              onClick={() => setShowTechFields(s => !s)}
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer', gap: 8 }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600 }}>
                {showTechFields ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                {t.techSection}
              </span>
              <span className="badge badge-neutral" style={{ fontSize: 11 }}>
                {form.dk021 || form.weightKg || form.boxQty ? '✓' : '—'}
              </span>
            </div>

            {showTechFields && (
              <div className="field-grid" style={{ marginTop: 12 }}>
                <div className="field">
                  <label className="field-label"><span>{t.nomTypeLabel}</span></label>
                  <select className="select" value={form.nomenclatureType || 'Товар'} onChange={e => setForm({ ...form, nomenclatureType: e.target.value })}>
                    <option value="Товар">Товар</option>
                    <option value="МНМА">МНМА</option>
                    <option value="Услуга">Услуга</option>
                  </select>
                </div>
                <div className="field">
                  <label className="field-label"><span>{t.dk021}</span></label>
                  <input className="input" value={form.dk021} onChange={e => setForm({ ...form, dk021: e.target.value })} placeholder="30197630-1" />
                </div>
                <div className="field">
                  <label className="field-label"><span>{t.weightKg}</span></label>
                  <input className="input" type="number" step="0.001" value={form.weightKg} onChange={e => setForm({ ...form, weightKg: e.target.value })} placeholder="0.000" />
                </div>
                <div className="field">
                  <label className="field-label"><span>{t.boxQtyLabel}</span></label>
                  <input className="input" type="number" min="1" value={form.boxQty ?? ''} onChange={e => setForm({ ...form, boxQty: e.target.value })} placeholder="24" />
                </div>
                <div className="field">
                  <label className="field-label"><span>{t.orderMultipleLabel}</span></label>
                  <input className="input" type="number" min="1" value={form.orderMultiple ?? 1} onChange={e => setForm({ ...form, orderMultiple: e.target.value })} />
                </div>
                <div className="field">
                  <label className="field-label"><span>{t.extraBarcodesLabel}</span></label>
                  <input className="input" value={form.barcodesText || ''} onChange={e => setForm({ ...form, barcodesText: e.target.value })} placeholder="482..., 482..." />
                </div>
                <div className="field full">
                  <label className="field-label"><span>{t.dimsLabel}</span></label>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6 }}>
                    <input className="input" type="number" step="0.1" placeholder="Д" value={form.dimLength ?? ''} onChange={e => setForm({ ...form, dimLength: e.target.value })} />
                    <input className="input" type="number" step="0.1" placeholder="Ш" value={form.dimWidth ?? ''} onChange={e => setForm({ ...form, dimWidth: e.target.value })} />
                    <input className="input" type="number" step="0.1" placeholder="В" value={form.dimDepth ?? ''} onChange={e => setForm({ ...form, dimDepth: e.target.value })} />
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Completeness Status Strip */}
          <div style={{ marginTop: 12, fontSize: 12, color: 'var(--text-muted)', display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
            <strong>{t.readinessLabel}</strong>
            <span style={{ color: form.name && form.category1C ? 'var(--success)' : 'inherit' }}>
              1С {form.name && form.category1C ? '✓' : '○'}
            </span>
            <span>·</span>
            <span style={{ color: form.imageUrl ? 'var(--success)' : 'var(--warning)' }}>
              Фото 500×500 {form.imageUrl ? '✓' : '○'}
            </span>
            <span>·</span>
            <span style={{ color: (form.nameUk && (form.descriptionUk || form.attributes?.length > 0)) ? 'var(--success)' : 'inherit' }}>
              OM24 ({form.nameUk && form.nameRu ? 'UA/RU ✓' : 'UA/RU ○'} · {form.attributes?.length || 0} хар-к)
            </span>
          </div>

          {strictConflicts.length > 0 && (
            <div style={{ marginTop: 14, padding: '10px 12px', borderRadius: 8, background: 'var(--danger-soft)', border: '1px solid var(--danger)', color: 'var(--danger)', fontSize: 13 }}>
              <div style={{ fontWeight: 700, marginBottom: 4 }}>{t.blockTitle}</div>
              <ul style={{ margin: 0, paddingLeft: 18 }}>
                {strictConflicts.map((c, idx) => (
                  <li key={idx}>{c.message}</li>
                ))}
              </ul>
            </div>
          )}

          <div style={{ display: 'flex', gap: 10, marginTop: 18 }}>
            <button className="btn" style={{ flex: 1 }} onClick={() => handleSave('draft')} disabled={saving || !form.name || strictConflicts.length > 0}>
              {t.saveDraft}
            </button>
            <button className="btn btn-success" style={{ flex: 1 }} onClick={() => handleSave('ready_for_1c')} disabled={saving || !form.name || !form.imageUrl?.trim() || strictConflicts.length > 0} title={!form.imageUrl?.trim() ? t.photoMissing : ''}>
              <Send size={15} />
              {t.sendTo1C}
            </button>
          </div>
        </section>
      </div>

      {/* Queue / Drafts Table */}
      <section className="card">
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <h3 style={{ margin: 0, fontSize: 15 }}>{t.queueTitle} ({filteredProducts.length})</h3>
            <button
              type="button"
              className={`badge ${statusFilter === 'ready_for_1c' ? 'badge-high' : 'badge-neutral'}`}
              style={{ border: '1px solid var(--border)', cursor: 'pointer' }}
              onClick={() => setStatusFilter(s => s === 'ready_for_1c' ? 'active' : 'ready_for_1c')}
            >
              {t.queueBadgeWait} <strong>{products.filter(p => p.status === 'ready_for_1c').length}</strong>
            </button>
            <button
              type="button"
              className={`badge ${statusFilter === 'archived' ? 'badge-high' : 'badge-neutral'}`}
              style={{ border: '1px solid var(--border)', cursor: 'pointer' }}
              onClick={() => setStatusFilter(s => s === 'archived' ? 'active' : 'archived')}
            >
              {t.queueBadgeArch} <strong>{products.filter(p => p.status === 'archived' || p.status === 'synced_1c').length}</strong>
            </button>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <div style={{ position: 'relative' }}>
              <input
                className="input"
                style={{ paddingLeft: 32, width: 220 }}
                placeholder={t.searchPh}
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
              />
              <Search size={15} style={{ position: 'absolute', left: 10, top: 11, color: 'var(--text-muted)' }} />
            </div>
            <select className="select" style={{ width: 190 }} value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
              <option value="active">{t.activeStatuses}</option>
              <option value="draft">{t.statusDrafts}</option>
              <option value="ready_for_1c">{t.statusReady}</option>
              <option value="archived">{t.statusArchived}</option>
              <option value="synced_1c">{t.statusSynced}</option>
              <option value="all">{t.allStatuses}</option>
            </select>
            <button className="btn btn-sm" type="button" onClick={() => handleExport('xlsx')}>
              <FileSpreadsheet size={15} />
              {t.exportXlsx}
            </button>
            <button className="btn btn-sm" type="button" onClick={() => handleExport('xml')}>
              {t.exportXml}
            </button>
            {products.some(p => p.status === 'draft') && (
              <button className="btn btn-success btn-sm" onClick={handleSendAllDrafts}>
                <Send size={14} />
                {t.sendAllDrafts}
              </button>
            )}
          </div>
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t.colTitle}</th>
                <th>{t.colSkuBrand}</th>
                <th>{t.colUnit}</th>
                <th>{t.colGroup1C}</th>
                <th>{t.uktzed}</th>
                <th>{t.colStatus}</th>
                <th style={{ textAlign: 'right' }}>{t.colActions}</th>
              </tr>
            </thead>
            <tbody>
              {filteredProducts.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 28 }}>
                    {t.emptyTable}
                  </td>
                </tr>
              ) : filteredProducts.map(p => (
                <tr key={p.id}>
                  <td>
                    <div style={{ fontWeight: 600 }}>{p.name}</div>
                    {p.fullName1C && p.fullName1C !== p.name && (
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{p.fullName1C}</div>
                    )}
                  </td>
                  <td>{[p.article, p.brand].filter(Boolean).join(' · ') || '—'}</td>
                  <td>{p.unit}{p.packQty > 1 ? ` (${p.packQty})` : ''}</td>
                  <td style={{ fontSize: 12.5 }}>{p.category1C || '—'}</td>
                  <td><code>{p.uktzed || '—'}</code></td>
                  <td>{statusLabel(p.status, p.pulledAt)}</td>
                  <td style={{ textAlign: 'right' }}>
                    <div style={{ display: 'inline-flex', gap: 6 }}>
                      <button className="btn btn-sm" onClick={() => startEditingProduct(p)}>
                        <Pencil size={14} />
                      </button>
                      {p.status === 'draft' && (
                        <button className="btn btn-sm" onClick={() => handleUpdateStatus(p.id, 'ready_for_1c')}>
                          <CheckCircle2 size={14} color="var(--success)" />
                        </button>
                      )}
                      <button className="btn btn-sm" onClick={() => handleDelete(p.id)}>
                        <Trash2 size={14} color="var(--danger)" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
