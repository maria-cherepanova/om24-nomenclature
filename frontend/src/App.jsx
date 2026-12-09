import React, { useState, useEffect } from 'react';
import {
  Sparkles, PackagePlus, Search, AlertTriangle, CheckCircle2,
  Trash2, Send, Sun, Moon, ChevronDown, ChevronUp, FileSpreadsheet,
  RefreshCw, Database, Copy
} from 'lucide-react';

const EMPTY_FORM = {
  sourceType: 'text',
  sourceInput: '',
  name: '',
  fullName1C: '',
  brand: '',
  article: '',
  barcode: '',
  unit: 'шт',
  packQty: 1,
  priceIn: '',
  vatRate: '20%',
  category1C: '',
  nomenclatureType: 'Товар',
  uktzed: '',
  dk021: '',
  weightKg: '',
  description: '',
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

export default function App() {
  const [theme, setTheme] = useState('light');
  const [smartInput, setSmartInput] = useState('');
  const [extracting, setExtracting] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [showTechFields, setShowTechFields] = useState(false);
  const [products, setProducts] = useState([]);
  const [presets, setPresets] = useState([]);
  const [statusFilter, setStatusFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const [user, setUser] = useState(null);

  // 1C catalog stats & live duplicate matches
  const [catalogStats, setCatalogStats] = useState({ totalItems: 0, lastSyncAt: null, syncing: false });
  const [liveMatches, setLiveMatches] = useState([]);
  const [searchingCatalog, setSearchingCatalog] = useState(false);
  const [dismissedDuplicates, setDismissedDuplicates] = useState(false);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const ssoToken = params.get('ssoToken');
    if (ssoToken) {
      fetch('/api/sso/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ssoToken })
      })
        .then(r => r.ok ? r.json() : null)
        .then(data => { if (data?.user) setUser(data.user); })
        .catch(() => {});
    }
    loadProducts();
    loadCatalogStats();
    fetch('/api/presets').then(r => r.json()).then(setPresets).catch(() => {});
  }, []);

  // Debounced live search in 1C catalog as user types
  useEffect(() => {
    const q = smartInput.trim();
    if (q.length < 2) {
      setLiveMatches([]);
      return;
    }
    const timer = setTimeout(async () => {
      setSearchingCatalog(true);
      try {
        const res = await fetch(`/api/1c/catalog/search?q=${encodeURIComponent(q)}`);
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
  }, [smartInput]);

  const loadProducts = async () => {
    const res = await fetch('/api/products');
    if (res.ok) setProducts(await res.json());
  };

  const loadCatalogStats = async () => {
    try {
      const res = await fetch('/api/1c/catalog/stats');
      if (res.ok) setCatalogStats(await res.json());
    } catch (_) {}
  };

  const handleSyncCatalog = async () => {
    setCatalogStats(s => ({ ...s, syncing: true }));
    try {
      const res = await fetch('/api/1c/sync-from-om', { method: 'POST' });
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
      const res = await fetch('/api/products/smart-extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ input: val })
      });
      if (res.ok) {
        const data = await res.json();
        setForm({
          ...EMPTY_FORM,
          ...data,
          priceIn: data.priceIn ?? '',
          weightKg: data.weightKg ?? ''
        });
        if (data.duplicateMatches) {
          setLiveMatches(data.duplicateMatches);
        }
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
      const res = await fetch('/api/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          status: targetStatus,
          duplicateCode1C: form.duplicateMatch?.code1C || null,
          duplicateName1C: form.duplicateMatch?.name || null,
          createdByEmail: user?.email || null,
          createdByName: user?.name || null
        })
      });
      if (res.ok) {
        setForm(EMPTY_FORM);
        setSmartInput('');
        setLiveMatches([]);
        await loadProducts();
      }
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateStatus = async (id, status) => {
    await fetch(`/api/products/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status })
    });
    loadProducts();
  };

  const handleDelete = async (id) => {
    await fetch(`/api/products/${id}`, { method: 'DELETE' });
    loadProducts();
  };

  const exportCsv = () => {
    const headers = ['Название', 'Полное наименование 1С', 'Бренд', 'Артикул', 'Штрихкод', 'Ед.', 'Фасовка', 'Цена', 'НДС', 'Папка 1С', 'УКТ ЗЕД', 'ДК 021:2015', 'Статус'];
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
    if (statusFilter !== 'all' && p.status !== statusFilter) return false;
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
    if (c === 'high') return <span className="badge badge-high">Авто</span>;
    if (c === 'review') return <span className="badge badge-review">Проверь</span>;
    return <span className="badge badge-low">Уточнить</span>;
  };

  const statusLabel = (s) => {
    if (s === 'ready_for_1c') return <span className="badge badge-high">Готово к 1С</span>;
    if (s === 'synced_1c') return <span className="badge badge-high">В 1С</span>;
    if (s === 'review') return <span className="badge badge-review">На проверке</span>;
    return <span className="badge badge-neutral">Черновик</span>;
  };

  const activeMatches = !dismissedDuplicates
    ? (liveMatches.length > 0 ? liveMatches : form.duplicateMatches || [])
    : [];

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-icon"><PackagePlus size={22} /></div>
          <div>
            <h1>Создание товаров (1С)</h1>
            <p>Проверка дублей по всей базе 1С и быстрое оформление новых карточек</p>
          </div>
        </div>
        <div className="topbar-actions">
          <span className="badge badge-neutral" style={{ padding: '5px 10px', fontSize: 12 }}>
            <Database size={13} />
            База 1С: <strong>{catalogStats.totalItems.toLocaleString('ru-RU')}</strong> товаров
          </span>
          <button className="btn btn-sm" onClick={handleSyncCatalog} disabled={catalogStats.syncing} title="Синхронизировать справочник 1С из Канбана закупок">
            <RefreshCw size={14} className={catalogStats.syncing ? 'spin' : ''} />
            {catalogStats.syncing ? 'Синхронизация...' : 'Обновить базу 1С'}
          </button>
          {user && <span className="badge badge-neutral">{user.name || user.email}</span>}
          <button className="btn btn-sm" onClick={() => setTheme(t => t === 'light' ? 'dark' : 'light')}>
            {theme === 'light' ? <Moon size={15} /> : <Sun size={15} />}
          </button>
        </div>
      </header>

      {/* Smart Input */}
      <section className="card smart-box">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 15 }}>
            <Sparkles size={18} color="var(--primary)" />
            Введите название, артикул, штрихкод или вставьте ссылку
          </div>
          {searchingCatalog && <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Ищу в базе 1С...</span>}
        </div>
        <div className="smart-input-row">
          <input
            className="input smart-input"
            placeholder="Начните ввод для мгновенной проверки по 11 400+ товарам 1С или нажмите «Распознать»..."
            value={smartInput}
            onChange={e => setSmartInput(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && handleSmartExtract()}
          />
          <button className="btn btn-primary" onClick={() => handleSmartExtract()} disabled={extracting}>
            <Sparkles size={16} />
            {extracting ? 'Анализ...' : 'Распознать'}
          </button>
        </div>
        <div className="chips">
          <span style={{ fontSize: 12, color: 'var(--text-muted)', alignSelf: 'center' }}>Примеры:</span>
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

      {/* Duplicate Matches Panel */}
      {activeMatches.length > 0 && (
        <section className="card" style={{ border: '1.5px solid var(--warning)', background: 'var(--warning-soft)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <AlertTriangle size={20} color="var(--warning)" />
              <div>
                <strong style={{ fontSize: 14.5 }}>
                  Найдено в вашей базе 1С: {activeMatches.length} {activeMatches.length === 1 ? 'совпадение' : 'совпадения(ий)'}
                </strong>
                <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                  Проверьте список ниже — возможно, этот товар уже заведён в 1С и создавать новый не нужно
                </div>
              </div>
            </div>
            <button className="btn btn-sm" onClick={() => setDismissedDuplicates(true)}>
              Это другой товар, создаю новый
            </button>
          </div>

          <div className="table-wrap" style={{ background: 'var(--surface)', borderRadius: 8, border: '1px solid var(--border)' }}>
            <table>
              <thead>
                <tr>
                  <th>Код 1С</th>
                  <th>Наименование в 1С</th>
                  <th>Артикул</th>
                  <th>Штрихкод</th>
                  <th>НДС / Тип</th>
                  <th>Совпадение</th>
                  <th style={{ textAlign: 'right' }}>Действие</th>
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
                      <button className="btn btn-sm" onClick={() => useCatalogItemAsTemplate(item)} title="Скопировать поля в карточку как шаблон">
                        <Copy size={13} />
                        Взять за основу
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
          <h3 style={{ margin: '0 0 14px', fontSize: 15 }}>Основные данные товара</h3>
          <div className="field-grid">
            <div className="field full">
              <label className="field-label">
                <span>Рабочее название</span>
                {renderConfidence('name')}
              </label>
              <input
                className="input"
                value={form.name}
                onChange={e => setForm({ ...form, name: e.target.value })}
                placeholder="Название товара"
              />
              {form.fullName1C && (
                <div className="preview-1c">
                  <span style={{ color: 'var(--text-muted)' }}>Стандарт для 1С: </span>
                  <strong>{form.fullName1C}</strong>
                </div>
              )}
            </div>

            <div className="field">
              <label className="field-label"><span>Бренд</span></label>
              <input className="input" value={form.brand} onChange={e => setForm({ ...form, brand: e.target.value })} placeholder="Например, SvetoCopy" />
            </div>

            <div className="field">
              <label className="field-label"><span>Артикул поставщика</span></label>
              <input className="input" value={form.article} onChange={e => setForm({ ...form, article: e.target.value })} placeholder="SKU / Артикул" />
            </div>

            <div className="field">
              <label className="field-label"><span>Штрихкод (EAN)</span></label>
              <input className="input" value={form.barcode} onChange={e => setForm({ ...form, barcode: e.target.value })} placeholder="482..." />
            </div>

            <div className="field">
              <label className="field-label"><span>Входящая цена, грн</span></label>
              <input className="input" type="number" step="0.01" value={form.priceIn} onChange={e => setForm({ ...form, priceIn: e.target.value })} placeholder="0.00" />
            </div>

            <div className="field">
              <label className="field-label"><span>Единица измерения</span>{renderConfidence('unit')}</label>
              <select className="select" value={form.unit} onChange={e => setForm({ ...form, unit: e.target.value })}>
                <option value="шт">шт</option>
                <option value="пач">пач</option>
                <option value="уп">уп</option>
                <option value="рул">рул</option>
                <option value="кор">кор</option>
                <option value="л">л</option>
                <option value="кг">кг</option>
              </select>
            </div>

            <div className="field">
              <label className="field-label"><span>Кол-во в упаковке</span></label>
              <input className="input" type="number" value={form.packQty} onChange={e => setForm({ ...form, packQty: e.target.value })} />
            </div>
          </div>
        </section>

        <section className="card">
          <h3 style={{ margin: '0 0 14px', fontSize: 15 }}>Реквизиты 1С (автоподстановка)</h3>
          <div className="field-grid">
            <div className="field full">
              <label className="field-label"><span>Папка / Группа в 1С</span>{renderConfidence('category1C')}</label>
              <select className="select" value={form.category1C} onChange={e => setForm({ ...form, category1C: e.target.value })}>
                <option value="">Выберите группу...</option>
                {presets.map(p => (
                  <option key={p.id} value={p.category1C}>{p.category1C}</option>
                ))}
              </select>
            </div>

            <div className="field">
              <label className="field-label"><span>УКТ ЗЕД</span>{renderConfidence('uktzed')}</label>
              <input className="input" value={form.uktzed} onChange={e => setForm({ ...form, uktzed: e.target.value })} placeholder="4802 56 20 00" />
            </div>

            <div className="field">
              <label className="field-label"><span>Ставка НДС</span></label>
              <select className="select" value={form.vatRate} onChange={e => setForm({ ...form, vatRate: e.target.value })}>
                <option value="20%">20%</option>
                <option value="7%">7%</option>
                <option value="0%">0%</option>
                <option value="Без НДС">Без НДС</option>
              </select>
            </div>
          </div>

          <button
            className="btn btn-sm"
            style={{ marginTop: 12 }}
            onClick={() => setShowTechFields(s => !s)}
          >
            {showTechFields ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            Дополнительные реквизиты (ДК 021:2015, вес)
          </button>

          {showTechFields && (
            <div className="field-grid" style={{ marginTop: 12 }}>
              <div className="field">
                <label className="field-label"><span>Код ДК 021:2015</span></label>
                <input className="input" value={form.dk021} onChange={e => setForm({ ...form, dk021: e.target.value })} placeholder="30197630-1" />
              </div>
              <div className="field">
                <label className="field-label"><span>Вес, кг</span></label>
                <input className="input" type="number" step="0.01" value={form.weightKg} onChange={e => setForm({ ...form, weightKg: e.target.value })} placeholder="0.00" />
              </div>
            </div>
          )}

          <div style={{ display: 'flex', gap: 10, marginTop: 18 }}>
            <button className="btn" style={{ flex: 1 }} onClick={() => handleSave('draft')} disabled={saving || !form.name}>
              Сохранить черновик
            </button>
            <button className="btn btn-success" style={{ flex: 1 }} onClick={() => handleSave('ready_for_1c')} disabled={saving || !form.name}>
              <Send size={15} />
              В очередь 1С
            </button>
          </div>
        </section>
      </div>

      {/* Queue / Drafts Table */}
      <section className="card">
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 14 }}>
          <h3 style={{ margin: 0, fontSize: 15 }}>Очередь и созданные карточки ({filteredProducts.length})</h3>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <div style={{ position: 'relative' }}>
              <input
                className="input"
                style={{ paddingLeft: 32, width: 220 }}
                placeholder="Поиск..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
              />
              <Search size={15} style={{ position: 'absolute', left: 10, top: 11, color: 'var(--text-muted)' }} />
            </div>
            <select className="select" style={{ width: 160 }} value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
              <option value="all">Все статусы</option>
              <option value="draft">Черновики</option>
              <option value="ready_for_1c">Готово к 1С</option>
              <option value="synced_1c">В 1С</option>
            </select>
            <button className="btn btn-sm" onClick={exportCsv}>
              <FileSpreadsheet size={15} />
              Экспорт CSV
            </button>
          </div>
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Название</th>
                <th>Артикул / Бренд</th>
                <th>Ед.</th>
                <th>Группа 1С</th>
                <th>УКТ ЗЕД</th>
                <th>Статус</th>
                <th style={{ textAlign: 'right' }}>Действия</th>
              </tr>
            </thead>
            <tbody>
              {filteredProducts.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 28 }}>
                    Пока нет карточек. Вставьте ссылку или текст товара выше, чтобы создать первую.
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
                  <td>{statusLabel(p.status)}</td>
                  <td style={{ textAlign: 'right' }}>
                    <div style={{ display: 'inline-flex', gap: 6 }}>
                      {p.status === 'draft' && (
                        <button className="btn btn-sm" title="Отправить в очередь 1С" onClick={() => handleUpdateStatus(p.id, 'ready_for_1c')}>
                          <CheckCircle2 size={14} color="var(--success)" />
                        </button>
                      )}
                      <button className="btn btn-sm" title="Удалить" onClick={() => handleDelete(p.id)}>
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
