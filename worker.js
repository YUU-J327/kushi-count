// 串カウント用 LINE bot（Cloudflare Workers）
// 設定（Settings → Variables and Secrets）:
//   LINE_TOKEN  チャネルアクセストークン（Secret）
//   PASS        自分で決めた合言葉（Secret）
//   LINE_TO     送り先のID（なくてもよい。ないときはbotの友だち全員に送る）
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};
const reply = (code, status) =>
  new Response(JSON.stringify({ code }), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

async function same(a, b) {
  const h = async (s) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  const [x, y] = await Promise.all([h(a), h(b)]);
  return x.reduce((d, v, i) => d | (v ^ y[i]), 0) === 0;
}

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    if (req.method !== 'POST') return reply('ready', 200);
    if (!env.LINE_TOKEN?.trim() || !env.PASS?.trim()) return reply('setup', 500);

    let body;
    try { body = await req.json(); } catch { return reply('bad', 400); }
    if (typeof body?.pass !== 'string' || !(await same(body.pass, env.PASS.trim()))) return reply('pass', 401);
    if (typeof body.text !== 'string' || !body.text.trim() || body.text.length > 4500) return reply('bad', 400);

    const to = env.LINE_TO?.trim();
    const message = { messages: [{ type: 'text', text: body.text }] };
    if (to) message.to = to;
    const res = await fetch(`https://api.line.me/v2/bot/message/${to ? 'push' : 'broadcast'}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.LINE_TOKEN.trim()}` },
      body: JSON.stringify(message),
    });
    if (res.ok) return reply('ok', 200);
    console.log('LINE error', res.status, await res.text());
    if (res.status === 401 || res.status === 403) return reply('token', 502);
    if (res.status === 429) return reply('limit', 502);
    if (res.status === 400 && to) return reply('to', 502);
    return reply('line', 502);
  },
};
