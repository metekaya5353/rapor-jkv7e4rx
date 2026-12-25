'use strict';

const $ = (id) => document.getElementById(id);
const money = (n) => new Intl.NumberFormat('tr-TR', {
  style: 'currency', currency: 'TRY', maximumFractionDigits: 2,
}).format(Number(n) || 0);
const qty = (n) => new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 }).format(Number(n) || 0);
const marginPct = (net, revenue) => {
  const r = Number(revenue) || 0;
  if (r <= 0) return '—';
  const v = ((Number(net) || 0) / r) * 100;
  return new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(v) + '%';
};
// Gider/gelir gibi satış dışı kalemleri ürün cirosuyla orantılı dağıt.
const netOfProduct = (p, period) => {
  const revenue = Number(p.revenue) || 0;
  const sales = period.sales || {};
  const totalRevenue = Number(sales.revenue) || 0;
  const net = Number(period.net ?? sales.net ?? sales.profit ?? 0);
  const adjustment = net - (Number(sales.profit) || 0);
  const share = totalRevenue > 0 ? revenue / totalRevenue : 0;
  return (Number(p.profit) || 0) + adjustment * share;
};
const methodLabel = {
  cash: 'Nakit', card: 'Kart', other: 'Diğer',
  'PEŞİN': 'Nakit', 'POS': 'Kart', 'VERESİYE': 'Veresiye', 'İADE': 'İade',
};
const reasonLabel = { bayat: 'Bayat', fire: 'Fire', hata: 'Hata', iade: 'İade', diger: 'Diğer' };
const CLOUD_BASE = (window.CLOUD_BASE || '').replace(/\/$/, '');
// Bulut adresinden açıldıysak PC'deki API yok; veriyi doğrudan buluttan okuyoruz.
// GitHub Pages'te adresin yol kısmı da var (https://kullanici.github.io/repo).
const CLOUD_MODE = Boolean(CLOUD_BASE)
  && (location.href === CLOUD_BASE || location.href.startsWith(CLOUD_BASE + '/'));
const cloudUrl = (file) => CLOUD_BASE + '/' + file + '?t=' + Date.now();

let token = localStorage.getItem('adisyon_token') || '';
let data = parseCache();
let saleRange = 'today';
let dailyDate = localDay();
let dailyData = null;
let dailyBusy = false;
let dailyRefreshAt = 0;
let liveData = null;
let liveBusy = false;

function parseCache() {
  try { return JSON.parse(localStorage.getItem('adisyon_cache') || 'null'); } catch { return null; }
}

function localDay(offset = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
}

function timeOf(stamp) {
  const s = String(stamp || '');
  return s.length >= 16 ? s.slice(11, 16) : '—';
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function row(title, sub, value, cls = '') {
  return `<div class="row"><div class="row-main"><div class="row-title">${esc(title)}</div><div class="row-sub">${esc(sub)}</div></div><div class="row-value ${cls}">${esc(value)}</div></div>`;
}

function empty(text) { return `<div class="empty">${esc(text)}</div>`; }

function bars(items, labelKey, valueKey, format) {
  if (!items || !items.length) return empty('Bu dönemde veri yok.');
  const max = Math.max(...items.map((i) => Number(i[valueKey]) || 0), 1);
  return `<div class="bars">${items.map((i) => {
    const v = Number(i[valueKey]) || 0;
    const w = Math.max(2, (v / max) * 100);
    return `<div class="bar-row"><span class="label">${esc(i[labelKey])}</span><span class="bar-track"><span class="bar-fill" style="width:${w.toFixed(1)}%"></span></span><span class="value">${esc(format(v))}</span></div>`;
  }).join('')}</div>`;
}

function chart(rows) {
  if (!rows || !rows.length) return empty('Grafik verisi yok.');
  const W = 320, H = 142, top = 12, bottom = 24;
  const max = Math.max(...rows.map((r) => Number(r.revenue) || 0), 1) * 1.12;
  const X = (i) => (i * (W - 8)) / Math.max(1, rows.length - 1) + 4;
  const Y = (v) => top + (1 - (Number(v) || 0) / max) * (H - top - bottom);
  const path = (key) => rows.map((r, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(r[key]).toFixed(1)}`).join(' ');
  const rev = path('revenue');
  const pro = path('profit');
  const area = `${rev} L${X(rows.length - 1).toFixed(1)},${H - bottom} L${X(0).toFixed(1)},${H - bottom} Z`;
  const labels = rows.map((r, i) => (i % 4 === 0 || i === rows.length - 1)
    ? `<text x="${X(i).toFixed(1)}" y="${H - 5}" fill="#a79b90" font-size="8" text-anchor="${i === 0 ? 'start' : i === rows.length - 1 ? 'end' : 'middle'}">${esc(String(r.day).slice(5))}</text>`
    : '').join('');
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Son 14 gün ciro grafiği">
    <defs><linearGradient id="fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#f2a65a" stop-opacity=".32"/><stop offset="100%" stop-color="#f2a65a" stop-opacity="0"/></linearGradient></defs>
    <path d="M4,${H - bottom} H${W - 4}" stroke="#332d28" stroke-width="1"/>
    <path d="${area}" fill="url(#fade)"/>
    <path d="${rev}" fill="none" stroke="#f2a65a" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>
    <path d="${pro}" fill="none" stroke="#6bd395" stroke-width="1.6" stroke-dasharray="4 3" stroke-linejoin="round"/>
    ${labels}</svg>`;
}

function filteredSales() {
  const all = data?.recentSales || [];
  const today = localDay();
  const month = today.slice(0, 7);
  if (saleRange === 'all') return all;
  if (saleRange === 'today') return all.filter((s) => String(s.sold_at).startsWith(today));
  if (saleRange === 'month') return all.filter((s) => String(s.sold_at).startsWith(month));
  const weekAgo = localDay(-6);
  return all.filter((s) => String(s.sold_at).slice(0, 10) >= weekAgo);
}

function render() {
  if (!data) return;
  $('todayLabel').textContent = new Intl.DateTimeFormat('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());

  const sync = data.sync || {};
  const stamp = sync.generatedAt
    ? new Date(sync.generatedAt).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })
    : '—';
  const badge = $('sourceBadge');
  badge.hidden = false;
  badge.textContent = `${CLOUD_MODE ? 'Bulut · ' : ''}${sync.source || 'Via Pos'} · ${stamp}${sync.refreshing ? ' · güncelleniyor' : ''}`;
  badge.title = sync.error || 'Via Pos veritabanından okunuyor';

  const t = data.today, w = data.week, m = data.month;
  $('heroRevenue').textContent = money(t.sales.revenue);
  $('heroNet').textContent = `${t.net >= 0 ? '+' : ''}${money(t.net)} net`;
  $('heroMargin').textContent = `${marginPct(t.net, t.sales.revenue)} net kâr`;
  $('heroCount').textContent = `${t.sales.count} satış · ${qty(t.sales.quantity)} ürün`;
  $('statProfit').textContent = money(t.sales.profit);
  $('statProfitMargin').textContent = `${marginPct(t.net, t.sales.revenue)} net kâr oranı`;
  $('statExpense').textContent = money(t.expenses.amount);
  $('statWeek').textContent = money(w.sales.revenue);
  $('statWeekMargin').textContent = `${marginPct(w.net, w.sales.revenue)} net kâr oranı`;
  $('statMonth').textContent = money(m.sales.revenue);
  $('statMonthMargin').textContent = `${marginPct(m.net, m.sales.revenue)} net kâr oranı`;

  $('chart').innerHTML = chart(data.chart);
  $('methods').innerHTML = bars(data.methods.map((x) => ({ ...x, name: methodLabel[x.method] || x.method })), 'name', 'revenue', money);
  $('topProducts').innerHTML = data.topProducts.length
    ? data.topProducts.map((p) => row(p.name, `${qty(p.quantity)} adet · kâr ${money(p.profit)} · ${marginPct(netOfProduct(p, t), p.revenue)}`, money(p.revenue))).join('')
    : empty('Henüz satış verisi yok.');

  const sales = filteredSales();
  $('saleCount').textContent = `${sales.length} kayıt`;
  $('saleList').innerHTML = sales.length
    ? sales.map((s) => row(s.name, `${qty(s.quantity)} × ${money(s.unit_price)} · ${methodLabel[s.method] || s.method} · ${timeOf(s.sold_at)}`, money(s.total))).join('')
    : empty('Bu aralıkta satış yok.');

  $('productCount').textContent = String(data.productCount);
  $('productList').innerHTML = data.topProducts.length
    ? data.topProducts.map((p, i) => row(`${i + 1}. ${p.name}`, `${qty(p.quantity)} adet · kâr ${money(p.profit)} · ${marginPct(netOfProduct(p, m), p.revenue)}`, money(p.revenue))).join('')
    : empty('Ürün performans verisi yok.');

  $('lowStockCount').textContent = String(data.lowStock.length);
  $('lowStockList').innerHTML = data.lowStock.length
    ? data.lowStock.map((s) => row(s.name, `Min ${qty(s.min_stock)} ${s.unit} · maliyet ${money(s.unit_cost)}`, `${qty(s.stock)} ${s.unit}`, 'red')).join('')
    : empty('Kritik stok yok.');
  $('stockList').innerHTML = data.stock.length
    ? data.stock.map((s) => row(s.name, `Min ${qty(s.min_stock)} ${s.unit}`, `${qty(s.stock)} ${s.unit}`, s.stock <= s.min_stock ? 'red' : '')).join('')
    : empty('Malzeme yok.');

  $('expenseCategories').innerHTML = bars(data.expensesByCategory, 'category', 'amount', money);
  $('expenseList').innerHTML = data.recentExpenses.length
    ? data.recentExpenses.map((e) => row(e.description, `${e.category} · ${String(e.spent_at).slice(0, 10)}`, money(e.amount), 'red')).join('')
    : empty('Gider kaydı yok.');
  const incomes = data.recentIncome || [];
  $('incomeList').innerHTML = incomes.length
    ? incomes.map((e) => row(e.description, `${e.category} · ${String(e.spent_at).slice(0, 10)}`, money(e.amount))).join('')
    : empty('Gelir kaydı yok.');
  $('wasteList').innerHTML = data.wasteByReason.length
    ? data.wasteByReason.map((w) => row(reasonLabel[w.reason] || w.reason, `${qty(w.quantity)} adet · ${w.count} kayıt`, money(w.cost), 'red')).join('')
    : empty('Fire kaydı yok.');
  $('productionNote').textContent = `Son 30 günde üretilen: ${qty(data.production.quantity)} adet (${data.production.count} kayıt).`;
  applyLive();
}

function renderDaily() {
  if (!dailyData) return;
  const s = dailyData.sales || {};
  $('dailyLabel').textContent = 'Günlük ciro · ' + dailyData.date;
  $('dailyRevenue').textContent = money(s.revenue);
  $('dailyNet').textContent = `${s.net >= 0 ? '+' : ''}${money(s.net)} net`;
  $('dailyMargin').textContent = `${marginPct(s.net, s.revenue)} net kâr`;
  $('dailyCount').textContent = `${s.count} satış · ${qty(s.quantity)} ürün`;
  $('dailyProfit').textContent = money(s.profit);
  $('dailyProfitMargin').textContent = `${marginPct(s.net, s.revenue)} net kâr oranı`;
  $('dailyQty').textContent = qty(s.quantity);
  $('dailyDateLabel').textContent = dailyData.date;

  $('dailyMethods').innerHTML = bars(
    (dailyData.methods || []).map((x) => ({ ...x, name: methodLabel[x.method] || x.method })),
    'name', 'revenue', money,
  );
  const products = dailyData.products || [];
  $('dailyProductCount').textContent = `${products.length} ürün`;
  $('dailyProducts').innerHTML = products.length
    ? products.slice(0, 15).map((p) => row(p.name, `${qty(p.quantity)} adet · kâr ${money(p.profit)} · ${marginPct(netOfProduct(p, dailyData), p.revenue)}`, money(p.revenue))).join('')
    : empty('Bu gün satış yok.');

  const receipts = dailyData.receipts || [];
  $('dailyReceiptCount').textContent = `${receipts.length} fiş`;
  $('dailyReceipts').innerHTML = receipts.length
    ? receipts.map((r) => {
      const preview = r.items.slice(0, 3).map((i) => `${i.name} (${qty(i.quantity)})`).join(', ');
      const sub = (r.items.length > 3 ? preview + ' …' : preview)
        + (r.table ? ' · Masa ' + r.table : '') + ' · ' + (methodLabel[r.method] || r.method);
      return row(`Fiş #${r.id} · ${r.time}`, sub, money(r.total));
    }).join('')
    : empty('Bu gün fiş yok.');
  applyLive();
}

function applyLive() {
  if (!liveData || liveData.date !== localDay()) return;
  $('heroRevenue').textContent = money(liveData.revenue);
  $('heroNet').textContent = `${liveData.net >= 0 ? '+' : ''}${money(liveData.net)} net`;
  $('heroMargin').textContent = `${marginPct(liveData.net, liveData.revenue)} net kâr`;
  $('heroCount').textContent = `${liveData.count} satış · ${qty(liveData.quantity)} ürün`;
  $('statProfit').textContent = money(liveData.profit);
  $('statProfitMargin').textContent = `${marginPct(liveData.net, liveData.revenue)} net kâr oranı`;
  // Günlük ekranın yalnızca başlığını canlı rakamla ezmeyiz; ödeme dağılımı,
  // ürünler ve fişler eski kalırsa toplamlar birbiriyle uyuşmaz. Bunun yerine
  // günlük raporun tamamını kısa aralıklarla tazeleriz.
  if (dailyDate === liveData.date && !$('gunluk').hidden
    && (!dailyData || Date.parse(dailyData.generatedAt || 0) < Date.parse(liveData.generatedAt || 0))
    && Date.now() - dailyRefreshAt > 8000) {
    void loadDaily();
  }
  $('liveDot').hidden = false;
}

async function loadLive() {
  if (liveBusy || (!token && !CLOUD_MODE) || $('app').hidden || document.visibilityState !== 'visible') return;
  liveBusy = true;
  try {
    const res = CLOUD_MODE
      ? await fetch(cloudUrl('live.json'), { cache: 'no-store' })
      : await fetch('/api/live?t=' + Date.now(), {
        headers: { Authorization: 'Bearer ' + token }, cache: 'no-store',
      });
    if (res.status === 401) { showLogin('Erişim kodu hatalı. Tekrar dene.'); return; }
    if (res.ok) {
      const next = await res.json();
      // Bulutta eski bir canlı dosya varsa daha yeni olan tam raporu bozmasın.
      const cacheTime = data && data.sync ? Date.parse(data.sync.generatedAt) || 0 : 0;
      if (!cacheTime || Date.parse(next.generatedAt) >= cacheTime) {
        liveData = next;
        applyLive();
      }
    }
  } catch { /* PC kapalıysa son veriler kalır */ } finally {
    liveBusy = false;
  }
}

async function loadDaily() {
  if (dailyBusy) return;
  dailyBusy = true;
  dailyRefreshAt = Date.now();
  const wantedDate = dailyDate;
  const hasSameData = dailyData && dailyData.date === wantedDate;
  if (!hasSameData) $('dailyReceipts').innerHTML = '<div class="empty">Yükleniyor…</div>';
  try {
    let res;
    if (CLOUD_MODE) {
      res = await fetch(cloudUrl('daily/' + wantedDate + '.json'), { cache: 'no-store' });
    } else {
      res = await fetch('/api/daily?date=' + encodeURIComponent(wantedDate) + '&t=' + Date.now(), {
        headers: { Authorization: 'Bearer ' + token }, cache: 'no-store',
      });
      if (res.status === 401) { showLogin('Erişim kodu hatalı. Tekrar dene.'); return; }
    }
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const next = await res.json();
    if (wantedDate !== dailyDate) return;
    dailyData = next;
    renderDaily();
  } catch (err) {
    if (!CLOUD_MODE && CLOUD_BASE) {
      try {
        const res = await fetch(cloudUrl('daily/' + wantedDate + '.json'), { cache: 'no-store' });
        if (res.ok && wantedDate === dailyDate) {
          dailyData = await res.json();
          renderDaily();
          return;
        }
      } catch { /* bulutta o gün yoksa yerel hata mesajını göster */ }
    }
    // Elimizde o güne ait veri varsa listeyi silme; yalnızca durumu bildir.
    if (!hasSameData) $('dailyReceipts').innerHTML = empty('Günlük rapor alınamadı: ' + err.message);
  } finally {
    dailyBusy = false;
  }
}

async function load() {
  const btn = $('refreshBtn');
  btn.classList.add('spin');
  try {
    let res;
    if (CLOUD_MODE) {
      res = await fetch(cloudUrl('via-cache.json'), { cache: 'no-store' });
    } else {
      res = await fetch('/api/dashboard?t=' + Date.now(), {
        headers: { Authorization: 'Bearer ' + token }, cache: 'no-store',
      });
      if (res.status === 401) { showLogin('Erişim kodu hatalı. Tekrar dene.'); return false; }
    }
    if (!res.ok) throw new Error('HTTP ' + res.status);
    data = await res.json();
    localStorage.setItem('adisyon_cache', JSON.stringify(data));
    $('offlineBadge').textContent = CLOUD_MODE ? 'Bulut kopyası · PC kapalı olabilir' : '';
    $('offlineBadge').hidden = !CLOUD_MODE;
    render();
    return true;
  } catch (err) {
    if (!CLOUD_MODE && CLOUD_BASE) {
      try {
        const res = await fetch(cloudUrl('via-cache.json'), { cache: 'no-store' });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        data = await res.json();
        localStorage.setItem('adisyon_cache', JSON.stringify(data));
        $('offlineBadge').textContent = 'Bulut kopyası · PC kapalı olabilir';
        $('offlineBadge').hidden = false;
        render();
        return true;
      } catch { /* bulut da yoksa aşağıdaki çevrimdışı durağa düş */ }
    }
    if (data) {
      $('offlineBadge').textContent = 'Çevrimdışı · son kaydedilen veriler';
      $('offlineBadge').hidden = false;
      render();
    } else {
      $('offlineBadge').textContent = (CLOUD_MODE ? 'Buluta ulaşılamadı: ' : 'Sunucuya ulaşılamadı: ') + err.message;
      $('offlineBadge').hidden = false;
    }
    return false;
  } finally {
    btn.classList.remove('spin');
  }
}

function showLogin(message) {
  token = '';
  localStorage.removeItem('adisyon_token');
  $('login').hidden = false;
  $('app').hidden = true;
  $('loginError').textContent = message || '';
  $('loginError').hidden = !message;
}

async function start() {
  if (!CLOUD_MODE && !token) {
    // Sunucu çerezle giriş yaptıysa kodu oturumdan al; iki kez giriş gerekmesin.
    try {
      const res = await fetch('/api/session?t=' + Date.now(), { cache: 'no-store' });
      if (res.ok) {
        const session = await res.json();
        if (session.token) {
          token = session.token;
          localStorage.setItem('adisyon_token', token);
        }
      }
    } catch { /* çerez yoksa uygulama giriş ekranına düşer */ }
  }
  if (!CLOUD_MODE && !token) return showLogin('');
  $('login').hidden = true;
  $('app').hidden = false;
  $('refreshBtn').hidden = CLOUD_MODE;
  $('dailyDate').value = dailyDate;
  void loadLive();
  await load();
}

$('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const value = $('tokenInput').value.trim();
  if (!value) return;
  token = value;
  localStorage.setItem('adisyon_token', token);
  await start();
});

$('refreshBtn').addEventListener('click', async () => {
  try {
    await fetch('/api/refresh', { method: 'POST', headers: { Authorization: 'Bearer ' + token } });
  } catch { /* sunucu kapalıysa load() mevcut veriyi gösterecek */ }
  await load();
});

document.querySelectorAll('#saleRange button').forEach((b) => b.addEventListener('click', () => {
  saleRange = b.dataset.range;
  document.querySelectorAll('#saleRange button').forEach((x) => x.classList.toggle('active', x === b));
  if (data) render();
}));

$('dailyDate').addEventListener('change', (e) => {
  dailyDate = e.target.value || localDay();
  loadDaily();
});
$('dailyToday').addEventListener('click', () => {
  dailyDate = localDay();
  $('dailyDate').value = dailyDate;
  loadDaily();
});
$('dailyYesterday').addEventListener('click', () => {
  dailyDate = localDay(-1);
  $('dailyDate').value = dailyDate;
  loadDaily();
});

document.querySelectorAll('.tabbar button').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('.tabbar button').forEach((x) => x.classList.toggle('active', x === b));
  document.querySelectorAll('.view').forEach((v) => { v.hidden = v.id !== b.dataset.view; });
  if (b.dataset.view === 'gunluk' && (token || CLOUD_MODE)) loadDaily();
  void loadLive();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}));

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  void loadLive();
  if ((token || CLOUD_MODE) && !$('app').hidden) load();
});

setInterval(loadLive, 1500);
setInterval(() => {
  if ((token || CLOUD_MODE) && !$('app').hidden && document.visibilityState === 'visible') {
    load();
    if (!$('gunluk').hidden) loadDaily();
  }
}, 60000);

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}

start();
