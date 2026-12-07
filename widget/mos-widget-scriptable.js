// MOS — widget iPhone pour l'application Scriptable (gratuite sur l'App Store).
// 1. Remplacez l'adresse ci-dessous par celle de votre site (finissant par /data/widget.json).
// 2. Dans Scriptable : « + », collez ce script, nommez-le « MOS ».
// 3. Écran d'accueil : ajoutez un widget Scriptable (petit ou moyen), touchez-le en mode édition, Script = MOS.
const URL_WIDGET = 'https://VOTRE-PSEUDO.github.io/mos-dashboard/data/widget.json';

const C = { bg: new Color('#0b1433'), mute: new Color('#9aa6c9'), ink: new Color('#e9edf9') };
let d = null;
try { d = await new Request(URL_WIDGET).loadJSON(); } catch (e) { d = null; }
const w = new ListWidget();
w.backgroundColor = C.bg;
w.setPadding(12, 14, 12, 14);
const txt = (stack, s, font, color) => { const t = stack.addText(s); t.font = font; t.textColor = color; t.lineLimit = 1; return t; };
const pct = x => (x == null ? '—' : (x > 0 ? '+' : '') + (x * 100).toFixed(2).replace('.', ',') + ' %');

if (!d || !d.ref) {
  txt(w, 'MOS', Font.boldSystemFont(14), C.ink);
  txt(w, 'Données indisponibles', Font.systemFont(11), C.mute);
} else {
  const r = d.ref;
  const fam = config.widgetFamily || 'medium';
  const top = w.addStack(); top.layoutHorizontally(); top.centerAlignContent();
  const left = top.addStack(); left.layoutVertically();
  txt(left, `MOS · ${r.n}`, Font.semiboldSystemFont(11), C.mute);
  txt(left, String(r.mos ?? '—'), Font.heavySystemFont(fam === 'small' ? 38 : 42), new Color(r.color || '#e9edf9'));
  txt(left, r.sigLabel, Font.boldSystemFont(10), new Color(r.color || '#e9edf9'));
  txt(left, `Jour ${pct(r.chg1d)} · risque ${String(r.riskLabel).toLowerCase()}`, Font.systemFont(10), C.ink);
  if (fam !== 'small') {
    top.addSpacer(14);
    const right = top.addStack(); right.layoutVertically();
    for (const m of d.markets.filter(x => x.s !== r.s).slice(0, 5)) {
      const row = right.addStack(); row.layoutHorizontally();
      txt(row, m.n, Font.systemFont(10), C.ink); row.addSpacer(6);
      txt(row, String(m.mos ?? '—'), Font.boldSystemFont(10), new Color(m.color || '#e9edf9'));
    }
  }
  w.addSpacer();
  txt(w, `Séance du ${r.date.split('-').reverse().join('/')}`, Font.systemFont(9), C.mute);
  if (d.url) w.url = d.url + '#rapide';
}
w.refreshAfterDate = new Date(Date.now() + 3 * 3600 * 1000);
if (config.runsInWidget) Script.setWidget(w); else await w.presentMedium();
Script.complete();
