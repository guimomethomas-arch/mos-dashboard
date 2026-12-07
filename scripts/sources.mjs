// sources.mjs — récupération des données brutes (Yahoo Finance, Stooq, FRED, Shiller).
// Chaque fonction renvoie des données réelles ou lève une erreur : rien n'est jamais inventé.

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36 mos-dashboard';
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function get(url, { tries = 3, accept = '*/*', timeout = 30000 } = {}) {
  let last;
  for (let k = 0; k < tries; k++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: accept }, signal: AbortSignal.timeout(timeout) });
      if (r.status === 429 || r.status >= 500) { last = new Error(`HTTP ${r.status}`); await sleep(2000 * (k + 1)); continue; }
      if (!r.ok) { const e = new Error(`HTTP ${r.status}`); e.fatal = true; throw e; }
      return r;
    } catch (e) { last = e; if (e.fatal) break; await sleep(1500 * (k + 1)); }
  }
  throw last;
}

/* ---------- Yahoo Finance (API « chart » publique, non officielle) ---------- */
export function parseYahoo(res) {
  const ts = res.timestamp || [];
  const q = (res.indicators && res.indicators.quote && res.indicators.quote[0]) || {};
  const adj = res.indicators && res.indicators.adjclose && res.indicators.adjclose[0] && res.indicators.adjclose[0].adjclose;
  const off = (res.meta && res.meta.gmtoffset) || 0;
  const m = new Map();
  for (let i = 0; i < ts.length; i++) {
    const c = q.close && q.close[i];
    if (c == null || !isFinite(c) || c <= 0) continue;
    const d = new Date((ts[i] + off) * 1000).toISOString().slice(0, 10);
    let h = q.high && q.high[i], l = q.low && q.low[i];
    h = h > 0 ? Math.max(h, c) : c; l = l > 0 ? Math.min(l, c) : c;
    m.set(d, { d, c, h, l, a: adj && adj[i] > 0 ? adj[i] : c });
  }
  const meta = res.meta || {};
  return { rows: [...m.values()].sort((x, y) => (x.d < y.d ? -1 : 1)), currency: meta.currency || null, name: meta.shortName || meta.longName || null, tz: meta.exchangeTimezoneName || null };
}

/** cours déjà téléchargés par scripts/fetch_yahoo.py (yfinance), s'ils existent */
async function fromCache(sym, range) {
  const dir = process.env.YAHOO_CACHE;
  if (!dir) return null;
  try {
    const fs = await import('node:fs/promises');
    const j = JSON.parse(await fs.readFile(`${dir}/${sym.replace(/[^A-Za-z0-9._-]/g, '_')}.json`, 'utf8'));
    const m = new Map();
    for (const [d, c, h, l, a] of j.rows || []) {
      if (!/^\d{4}-\d\d-\d\d$/.test(d) || !(c > 0)) continue;
      m.set(d, { d, c, h: h > 0 ? Math.max(h, c) : c, l: l > 0 ? Math.min(l, c) : c, a: a > 0 ? a : c });
    }
    let rows = [...m.values()].sort((x, y) => (x.d < y.d ? -1 : 1));
    if (!rows.length) return null;
    if (range) rows = rows.slice(-5);
    return { rows, currency: j.currency || null, name: j.name || null, tz: null, via: 'yfinance' };
  } catch { return null; }
}

export async function fetchYahoo(sym, { start, range } = {}) {
  const cached = await fromCache(sym, range);
  if (cached) return cached;
  const p1 = Math.floor(Date.parse((start || '2006-01-01') + 'T00:00:00Z') / 1000);
  const p2 = Math.floor(Date.now() / 1000) + 86400;
  const qs = range ? `range=${range}` : `period1=${p1}&period2=${p2}`;
  let last;
  for (const host of ['query1', 'query2']) {
    try {
      const r = await get(`https://${host}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?${qs}&interval=1d&events=div%2Csplit&includeAdjustedClose=true`, { accept: 'application/json', tries: 2 });
      const j = await r.json();
      const res = j && j.chart && j.chart.result && j.chart.result[0];
      if (!res) throw new Error((j && j.chart && j.chart.error && j.chart.error.description) || 'réponse vide');
      const out = parseYahoo(res);
      if (!out.rows.length) throw new Error('aucune séance');
      return out;
    } catch (e) { last = e; }
  }
  throw last;
}

/* ---------- Stooq (secours) : utilisé seulement si ses cours concordent avec l'historique Yahoo ---------- */
export const STOOQ = { '^GSPC': '^spx', '^NDX': '^ndx', '^FCHI': '^cac', '^N225': '^nkx', '^FTSE': '^ukx', '^STOXX50E': '^stx', 'EEM': 'eem.us', 'GLD': 'gld.us', 'BTC-USD': 'btcusd' };
export function parseStooq(text) {
  const lines = text.trim().split(/\r?\n/);
  if (!/^Date,Open,High,Low,Close/i.test(lines[0] || '')) throw new Error('format Stooq inattendu');
  const rows = [];
  for (const ln of lines.slice(1)) {
    const [d, , h, l, c] = ln.split(',');
    const C = +c, H = +h, Lo = +l;
    if (!/^\d{4}-\d\d-\d\d$/.test(d) || !(C > 0)) continue;
    rows.push({ d, c: C, h: H > 0 ? Math.max(H, C) : C, l: Lo > 0 ? Math.min(Lo, C) : C, a: C });
  }
  return { rows };
}
export async function fetchStooq(sym) {
  const s = STOOQ[sym];
  if (!s) throw new Error('pas de correspondance Stooq');
  const r = await get(`https://stooq.com/q/d/l/?s=${encodeURIComponent(s)}&i=d`, { tries: 2 });
  return parseStooq(await r.text());
}

/* ---------- FRED (Réserve fédérale de St. Louis) ---------- */
export function parseFredCsv(text) {
  const lines = text.trim().split(/\r?\n/);
  if (!/date/i.test(lines[0] || '')) throw new Error('format FRED inattendu');
  const out = [];
  for (const ln of lines.slice(1)) {
    const [d, v] = ln.split(',');
    if (!/^\d{4}-\d\d-\d\d$/.test(d) || v === '.' || v === '' || v == null || !isFinite(+v)) continue;
    out.push([d, +v]);
  }
  return out;
}
export async function fetchFred(id, start) {
  const key = process.env.FRED_API_KEY;
  if (key) {
    const r = await get(`https://api.stlouisfed.org/fred/series/observations?series_id=${id}&api_key=${key}&file_type=json&observation_start=${start}`, { accept: 'application/json' });
    const j = await r.json();
    return (j.observations || []).filter(o => o.value !== '.' && isFinite(+o.value)).map(o => [o.date, +o.value]);
  }
  const r = await get(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}&cosd=${start}`, { tries: 2, timeout: 20000 });
  return parseFredCsv(await r.text());
}
/** moyenne mensuelle (comme l'agrégation « frequency=m » de FRED) → [['AAAA-MM', valeur]] */
export function monthly(obs) {
  const m = new Map();
  for (const [d, v] of obs) { const k = d.slice(0, 7); const o = m.get(k) || [0, 0]; o[0] += v; o[1]++; m.set(k, o); }
  return [...m.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([k, [s, n]]) => [k, +(s / n).toFixed(4)]);
}
/** glissement annuel en % d'une série mensuelle de niveaux (CPI) */
export function yoy(mo) {
  const mp = new Map(mo);
  const out = [];
  for (const [k, v] of mo) { const y = +k.slice(0, 4) - 1; const prev = mp.get(`${y}${k.slice(4)}`); if (prev) out.push([k, +((v / prev - 1) * 100).toFixed(3)]); }
  return out;
}

/* ---------- Shiller : CAPE, taux long, CPI (mensuel) ---------- */
export function parseShiller(text) {
  const lines = text.trim().split(/\r?\n/);
  const head = lines[0].split(',');
  const ix = n => head.findIndex(h => h.trim().toLowerCase() === n);
  const iD = ix('date'), iP = ix('pe10'), iL = ix('long interest rate'), iC = ix('consumer price index');
  if (iD < 0 || iP < 0 || iL < 0 || iC < 0) throw new Error('colonnes Shiller introuvables');
  const m = [], cape = [], lr = [], cpi = [];
  for (const ln of lines.slice(1)) {
    const f = ln.split(',');
    if (!f[iD] || f[iD] < '1881-01-01') continue;
    const num = s => (s && isFinite(+s) ? +s : null);
    m.push(f[iD].slice(0, 7)); cape.push(num(f[iP])); lr.push(num(f[iL])); cpi.push(num(f[iC]));
  }
  if (m.length < 1000) throw new Error('historique Shiller incomplet');
  return { m, cape, lr, cpi, src: 'Robert Shiller / datasets/s-and-p-500 (GitHub, mensuel)' };
}
export async function fetchShiller() {
  const r = await get('https://raw.githubusercontent.com/datasets/s-and-p-500/main/data/data.csv');
  return parseShiller(await r.text());
}
