// update.mjs — mise à jour quotidienne des données du tableau de bord MOS.
// Lancé par GitHub Actions (voir .github/workflows/update.yml) ou à la main : `node scripts/update.mjs`.
// 1. cours quotidiens (Yahoo Finance, secours Stooq), macro FRED, CAPE Shiller, change, watchlist
// 2. contrôles de cohérence : en cas d'échec, les dernières données réelles sont conservées et signalées
// 3. calcul du MOS avec le même moteur que le site (app/engine.js)
// 4. widget.json, status.json, alertes et résumé quotidien (ntfy / Telegram)
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as E from '../app/engine.js';
import { fetchYahoo, fetchStooq, fetchFred, monthly, yoy, fetchShiller } from './sources.mjs';
import { notify, channels } from './notify.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const P = f => path.join(ROOT, f);
const START = '2006-01-01';
const ADJ = new Set(['EEM', ...E.ASSETS.filter(a => a.single).map(a => a.s)]); // séries reconstruites à partir des cours ajustés des dividendes
const sleep = ms => new Promise(r => setTimeout(r, ms));
const readJSON = async (f, d = null) => { try { return JSON.parse(await fs.readFile(P(f), 'utf8')); } catch { return d; } };
const writeJSON = async (f, o, pretty = false) => { await fs.mkdir(path.dirname(P(f)), { recursive: true }); await fs.writeFile(P(f), JSON.stringify(o, null, pretty ? 1 : 0) + '\n'); };
const nowISO = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
const today = nowISO.slice(0, 10);
const round = (x, d = 0) => (x == null || !isFinite(x) ? null : +x.toFixed(d));
const median = v => { const s = [...v].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };

function siteUrl() {
  if (process.env.SITE_URL) return process.env.SITE_URL.replace(/\/?$/, '/');
  const gr = process.env.GITHUB_REPOSITORY;
  if (!gr) return '';
  const [owner, repo] = gr.split('/');
  return repo.toLowerCase() === `${owner.toLowerCase()}.github.io` ? `https://${repo.toLowerCase()}/` : `https://${owner.toLowerCase()}.github.io/${repo}/`;
}
const SITE = siteUrl();

/* ---------- encodage compact des séries (format lu par app/engine.js) ---------- */
function decodeRows(o) { const d = E.decode(o); return d.dates.map((x, i) => ({ d: x, c: d.c[i], h: d.h[i], l: d.l[i] })); }
function encodeRows(rows, adj) {
  const d0 = rows[0].d; let prev = Date.parse(d0 + 'T00:00:00Z'); let dd = '';
  const c = [], hb = [], lb = [];
  rows.forEach((r, k) => {
    if (k) {
      const t = Date.parse(r.d + 'T00:00:00Z'); const delta = Math.round((t - prev) / 864e5); prev = t;
      if (delta < 1 || delta > 35) throw new Error(`écart de ${delta} jours le ${r.d} : série incohérente`);
      dd += delta.toString(36);
    }
    c.push(+r.c.toPrecision(6));
    hb.push(Math.max(0, Math.round((r.h / r.c - 1) * 1e4)));
    lb.push(Math.max(0, Math.round((1 - r.l / r.c) * 1e4)));
  });
  return { d0, dd, c, hb, lb, adj: !!adj };
}
/** retire les séances « fantômes » (jours fériés remplis par Yahoo avec un cours plat) */
function clean(rows) {
  const out = [];
  for (const r of rows) {
    const p = out[out.length - 1];
    if (p && r.d === p.d) { out[out.length - 1] = r; continue; }
    if (p && r.h === r.l && r.c === r.h && Math.abs(r.c - p.c) < 1e-9) continue;
    out.push(r);
  }
  return out;
}
/** refuse une réponse tronquée ou incohérente avec l'historique déjà publié */
function checkAgainst(rows, prevRows) {
  if (!prevRows.length) return;
  if (rows.length < prevRows.length * 0.6) throw new Error(`réponse tronquée (${rows.length} séances contre ${prevRows.length})`);
  const mp = new Map(rows.map(r => [r.d, r.c]));
  const ratios = prevRows.slice(-40).filter(r => mp.has(r.d)).map(r => mp.get(r.d) / r.c);
  if (ratios.length >= 5) { const m = median(ratios); if (Math.abs(m - 1) > 0.03) throw new Error(`cours incohérents avec l'historique (écart médian ${((m - 1) * 100).toFixed(1)} %)`); }
}
/** secours : prolonge l'historique avec Stooq seulement si les cours se recoupent */
function mergeFallback(prevRows, stRows) {
  const mp = new Map(stRows.map(r => [r.d, r.c]));
  const ratios = prevRows.slice(-60).filter(r => mp.has(r.d)).map(r => mp.get(r.d) / r.c);
  if (ratios.length < 5) throw new Error('pas assez de séances communes pour vérifier les cours');
  const m = median(ratios);
  if (Math.abs(m - 1) > 0.02) throw new Error(`cours non concordants (écart médian ${((m - 1) * 100).toFixed(1)} %)`);
  const lastD = prevRows[prevRows.length - 1].d;
  const add = stRows.filter(r => r.d > lastD);
  return clean(prevRows.concat(add));
}

/* ============================ 1. cours ============================ */
console.log(`Mise à jour MOS — ${nowISO}${SITE ? ' — ' + SITE : ''}`);
const prices = await readJSON('data/prices.json', { meta: {}, assets: {} });
const status = { updatedAt: nowISO, series: {}, macro: {}, notes: [] };
const symbols = E.ASSETS.map(a => a.s).concat('^VIX');
let okCount = 0;
for (const s of symbols) {
  const prev = prices.assets[s];
  const prevRows = prev ? decodeRows(prev) : [];
  try {
    const y = await fetchYahoo(s, { start: START });
    let rows = y.rows;
    if (ADJ.has(s)) rows = rows.map(r => { const f = r.a / r.c; return { d: r.d, c: r.c * f, h: r.h * f, l: r.l * f }; });
    rows = clean(rows);
    checkAgainst(rows, prevRows);
    prices.assets[s] = encodeRows(rows, ADJ.has(s));
    status.series[s] = { ok: true, source: y.via === 'yfinance' ? 'Yahoo Finance (yfinance)' : 'Yahoo Finance', last: rows[rows.length - 1].d, bars: rows.length };
    okCount++;
  } catch (e) {
    const msg = 'Yahoo : ' + e.message;
    try {
      if (!prevRows.length) throw new Error("pas d'historique à prolonger");
      const merged = mergeFallback(prevRows, (await fetchStooq(s)).rows);
      prices.assets[s] = encodeRows(merged, ADJ.has(s));
      status.series[s] = { ok: true, source: 'Stooq (secours)', last: merged[merged.length - 1].d, bars: merged.length, warning: msg };
      okCount++;
    } catch (e2) {
      status.series[s] = { ok: false, source: 'Yahoo Finance', last: prevRows.length ? prevRows[prevRows.length - 1].d : null, error: `${msg} ; secours Stooq : ${e2.message}` };
    }
  }
  console.log(`  ${s.padEnd(10)} ${status.series[s].ok ? '✓ ' + status.series[s].source + ' → ' + status.series[s].last : '✗ ' + status.series[s].error}`);
  await sleep(350);
}
prices.meta = { asOf: nowISO, source: 'Yahoo Finance (API chart), clôtures quotidiennes depuis 2006 ; secours Stooq' };

/* ============================ 2. macro, valorisation, change ============================ */
const macro = await readJSON('data/macro.json', { fred: {}, shiller: null, fx: {} });
const FRED = { T10Y2Y: 'avg', UNRATE: 'm', SAHMREALTIME: 'm', CPIAUCSL: 'yoy', FEDFUNDS: 'm', BAMLH0A0HYM2: 'avg', NFCI: 'avg', DGS10: 'avg', ECBDFR: 'avg' };
let fredFails = 0;
for (const [id, mode] of Object.entries(FRED)) {
  if (fredFails >= 2) {
    // FRED injoignable : inutile d'attendre les autres séries, on garde les dernières valeurs publiées
    const L = macro.fred[id];
    status.macro[id] = { ok: false, error: 'FRED injoignable lors de cette exécution', last: L && L.length ? L[L.length - 1][0] : null };
    continue;
  }
  try {
    const obs = await fetchFred(id, mode === 'yoy' ? '2003-01-01' : '2004-01-01');
    let mo = monthly(obs);
    if (mode === 'yoy') mo = yoy(mo).filter(x => x[0] >= '2004-01');
    if (mo.length < 12) throw new Error('trop peu de données');
    macro.fred[id] = mo;
    status.macro[id] = { ok: true, last: mo[mo.length - 1][0] };
    fredFails = 0;
  } catch (e) {
    fredFails++;
    console.log(`  FRED ${id} ✗ ${e.message}`);
    const L = macro.fred[id];
    status.macro[id] = { ok: false, error: e.message, last: L && L.length ? L[L.length - 1][0] : null };
  }
  await sleep(250);
}
try { macro.shiller = await fetchShiller(); status.shiller = { ok: true, last: macro.shiller.m[macro.shiller.m.length - 1] }; }
catch (e) { status.shiller = { ok: false, error: e.message }; }
const fx = Object.assign({}, macro.fx);
let fxOk = 0;
for (const [k, sym] of [['EURUSD', 'EURUSD=X'], ['GBPUSD', 'GBPUSD=X'], ['USDJPY', 'JPY=X'], ['EURCHF', 'EURCHF=X']]) {
  try { const y = await fetchYahoo(sym, { range: '5d' }); const r = y.rows[y.rows.length - 1]; fx[k] = +r.c.toPrecision(6); fx.asOf = r.d; fxOk++; } catch (e) { status.notes.push(`change ${k} : ${e.message}`); }
}
if (fxOk) fx.src = 'Yahoo Finance';
macro.fx = fx;
console.log(`  macro : ${Object.values(status.macro).filter(x => x.ok).length}/${Object.keys(FRED).length} séries FRED · Shiller ${status.shiller.ok ? '✓' : '✗'} · change ${fxOk}/4`);

/* ============================ 3. watchlist (cours des positions) ============================ */
const wl = await readJSON('config/watchlist.json', { tickers: [] });
const quotes = { updatedAt: nowISO, quotes: {} };
for (const t of (wl.tickers || []).slice(0, 40)) {
  const sym = String(t).trim();
  if (!/^[A-Za-z0-9^][A-Za-z0-9.=^&\-]{0,19}$/.test(sym)) continue;
  try { const y = await fetchYahoo(sym, { range: '5d' }); const r = y.rows[y.rows.length - 1]; quotes.quotes[sym.toUpperCase()] = { px: +r.c.toPrecision(7), cur: y.currency, d: r.d, name: y.name }; }
  catch (e) { quotes.quotes[sym.toUpperCase()] = { error: e.message }; }
  await sleep(250);
}

/* ============================ 4. calcul du MOS ============================ */
const cfg = await readJSON('config/alerts.json', { dailySummary: false, rules: [] });
const S = structuredClone(E.DEF);
if (cfg.model && cfg.model.weights) Object.assign(S.weights, cfg.model.weights);
if (cfg.model && cfg.model.th) Object.assign(S.th, cfg.model.th);
if (cfg.ref && E.ASSETS.some(a => a.s === cfg.ref)) S.ref = cfg.ref;
E.setS(S); E.setData(prices, macro); E.build(); E.computeAll();
const COLORS = { r2: '#ff4d4d', r: '#ef6b5b', o: '#f2a33a', g: '#5bd08f', g2: '#22c06e', m: '#9aa6c9' };
const card = s => {
  const a = E.A[s]; if (!a) return null;
  const i = E.lastValid(a), j = E.last(a);
  return { s, n: a.n, mos: round(a.mos[i]), label: E.scoreTxt(a.mos[i]), color: COLORS[E.scoreCls(a.mos[i])], sig: a.sig[i], sigLabel: E.SIG[a.sig[i]][0],
    risk: round(a.risk[i]), riskLabel: E.riskTxt(a.risk[i]), chg1d: round(j > 0 ? a.c[j] / a.c[j - 1] - 1 : null, 5), px: round(a.c[j], 2), cur: a.cur, date: a.dates[j] };
};
const markets = E.ASSETS.map(a => card(a.s)).filter(Boolean);
const eq = markets.filter(m => E.A[m.s].k === 'Actions' && !E.A[m.s].single && m.mos != null);
const widget = { updatedAt: nowISO, url: SITE, ref: card(S.ref) || card('^GSPC'), avgEquity: round(eq.reduce((t, m) => t + m.mos, 0) / Math.max(1, eq.length)), markets };
console.log(`  MOS ${widget.ref.n} : ${widget.ref.mos}/100 · ${widget.ref.sigLabel} · risque ${widget.ref.riskLabel}`);

/* ============================ 5. alertes et résumé ============================ */
const state = await readJSON('data/alerts-state.json', {});
const cutoff = E.addDays(today, -5);
const ch = channels();
if (!ch.length) status.notes.push('Aucun canal de notification configuré (secrets NTFY_TOPIC ou TELEGRAM_*).');
let sent = 0;
for (const r of cfg.rules || []) {
  if (r.on === false || !E.A[r.sym] || !E.ATYPES[r.type]) continue;
  const evs = E.alertScan(r, 10).filter(ev => ev.d > (state[r.id] || '') && ev.d >= cutoff);
  for (const ev of evs.slice(-2)) {
    const c = card(r.sym); const t = E.ATYPES[r.type];
    await notify({
      title: `${c.n} : ${t[0].replace(' (%)', '').replace(' (jours)', '')}${t[1] ? ' ' + String(r.val).replace('.', ',') + (t[2] === '%' ? ' %' : t[2] === 'e' ? 'e centile' : r.type === 'ma_cross' ? ' jours' : '') : ''}`,
      message: `${ev.msg} (séance du ${E.fD(ev.d)}).\nMOS ${c.mos}/100 · ${c.sigLabel} · risque ${c.riskLabel.toLowerCase()}.`,
      tags: [r.type === 'drop1d' ? 'small_red_triangle_down' : 'bell'], priority: ['drop1d', 'move1d', 'volpct'].includes(r.type) ? 4 : 3,
      click: SITE ? SITE + '#analyse' : undefined,
    });
    sent++;
  }
  if (evs.length) state[r.id] = evs[evs.length - 1].d;
}
if (cfg.dailySummary && widget.ref && widget.ref.date > (state._summary || '')) {
  const w = widget.ref;
  const best = [...markets].filter(m => m.mos != null).sort((a, b) => b.mos - a.mos)[0];
  const fmtChg = x => (x == null ? '—' : (x > 0 ? '+' : '') + (x * 100).toFixed(2).replace('.', ',') + ' %');
  await notify({
    title: `MOS ${w.n} : ${w.mos}/100 · ${w.sigLabel}`,
    message: `Risque ${w.riskLabel.toLowerCase()} (${w.risk}/100) · jour ${fmtChg(w.chg1d)}\nMoyenne actions : ${widget.avgEquity}/100 · meilleur score : ${best.n} (${best.mos})\n` +
      markets.map(m => `${m.n} ${m.mos ?? '—'} · ${m.sigLabel}`).join('\n'),
    tags: ['bar_chart'], priority: 2, click: SITE ? SITE + '#rapide' : undefined,
  });
  state._summary = w.date; sent++;
}

/* ============================ 6. écriture ============================ */
status.ok = okCount;
status.total = symbols.length;
status.notifications = { channels: ch, sent };
await writeJSON('data/prices.json', prices);
await writeJSON('data/macro.json', macro);
await writeJSON('data/quotes.json', quotes, true);
await writeJSON('data/widget.json', widget, true);
await writeJSON('data/alerts-state.json', state, true);
await writeJSON('data/status.json', status, true);

if (process.env.GITHUB_STEP_SUMMARY) {
  const lines = ['## Mise à jour MOS', '', `${okCount}/${symbols.length} séries de cours à jour · ${sent} notification(s) · canaux : ${ch.join(', ') || 'aucun'}`, '', '| Marché | MOS | Signal | Risque | Variation du jour | Séance |', '|---|---:|---|---|---:|---|',
    ...markets.map(m => `| ${m.n} | ${m.mos ?? '—'} | ${m.sigLabel} | ${m.riskLabel} | ${m.chg1d == null ? '—' : (m.chg1d * 100).toFixed(2) + ' %'} | ${m.date} |`),
    '', ...Object.entries(status.series).filter(([, v]) => !v.ok).map(([k, v]) => `- ⚠️ ${k} : ${v.error}`)];
  await fs.appendFile(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n');
}
console.log(`Terminé : ${okCount}/${symbols.length} séries à jour, ${sent} notification(s).`);
if (okCount === 0) { console.error("Aucune série n'a pu être mise à jour : les données publiées restent celles de la veille."); process.exitCode = 1; }
