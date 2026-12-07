// notify.mjs — envoi des notifications (ntfy, Telegram). Les canaux non configurés sont ignorés.
// Secrets GitHub reconnus : NTFY_TOPIC (obligatoire pour ntfy), NTFY_SERVER, NTFY_TOKEN, NTFY_EMAIL,
// TELEGRAM_BOT_TOKEN et TELEGRAM_CHAT_ID.

export function channels() {
  const c = [];
  if (process.env.NTFY_TOPIC) c.push('ntfy');
  if (process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID) c.push('telegram');
  return c;
}

export async function notify({ title, message, tags = [], priority = 3, click }) {
  const sent = [];
  const topic = process.env.NTFY_TOPIC;
  if (topic) {
    // publication JSON : accents et symboles passent sans problème d'encodage d'en-têtes
    const server = (process.env.NTFY_SERVER || 'https://ntfy.sh').replace(/\/$/, '');
    const body = { topic, title, message, tags, priority };
    if (click) body.click = click;
    if (process.env.NTFY_EMAIL) body.email = process.env.NTFY_EMAIL;
    const headers = { 'Content-Type': 'application/json' };
    if (process.env.NTFY_TOKEN) headers.Authorization = 'Bearer ' + process.env.NTFY_TOKEN;
    try {
      const r = await fetch(server, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) });
      sent.push(`ntfy:${r.status}`);
    } catch (e) { sent.push(`ntfy:erreur ${e.message}`); }
  }
  const tok = process.env.TELEGRAM_BOT_TOKEN, chat = process.env.TELEGRAM_CHAT_ID;
  if (tok && chat) {
    try {
      const r = await fetch(`https://api.telegram.org/bot${tok}/sendMessage`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chat, text: `${title}\n${message}${click ? '\n' + click : ''}`, disable_web_page_preview: true }),
        signal: AbortSignal.timeout(20000),
      });
      sent.push(`telegram:${r.status}`);
    } catch (e) { sent.push(`telegram:erreur ${e.message}`); }
  }
  console.log(`  notification « ${title} » → ${sent.join(', ') || 'aucun canal configuré'}`);
  return sent;
}
