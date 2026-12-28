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

// 列のそろった表（Flex Message）。形がおかしいときは null を返し、普通の文字で送る
const str = (s, max) => typeof s === 'string' && s.trim() !== '' && s.length <= max;
function flex(t) {
  const line = (r) => Array.isArray(r) && r.length === 6 && r.every((s) => str(s, 40));
  if (!t || !str(t.title, 40) || !str(t.note, 40) || !line(t.head)) return null;
  if (!Array.isArray(t.rows) || !t.rows.length || t.rows.length > 50 || !t.rows.every(line)) return null;
  const row = (r, kind) => ({
    type: 'box', layout: 'horizontal', alignItems: kind === 'head' ? 'flex-end' : 'center',
    contents: r.map((text, i) => ({
      type: 'text', text, size: kind === 'head' ? 'xs' : 'sm', wrap: i === 0 || kind === 'head',
      flex: i === 0 ? 4 : 3, align: i === 0 ? 'start' : 'end',
      weight: kind !== 'head' && (kind === 'total' || i === 3 || i === 4) ? 'bold' : 'regular',
      color: kind === 'head' || i === 5 ? '#6B665E' : i === 4 ? '#8A5A00' : '#1D1B18',
    })),
  });
  const items = t.rows.slice(0, -1).map((r) => row(r, 'item'));
  return {
    type: 'flex', altText: `串カウント ${t.title}`,
    contents: {
      type: 'bubble', size: 'giga',
      body: {
        type: 'box', layout: 'vertical', paddingAll: '14px', spacing: 'sm', backgroundColor: '#FFFFFF',
        contents: [
          { type: 'text', text: t.title, weight: 'bold', size: 'md', color: '#1D1B18' },
          row(t.head, 'head'), { type: 'separator' }, ...items, { type: 'separator' },
          row(t.rows[t.rows.length - 1], 'total'),
          { type: 'text', text: t.note, size: 'xs', color: '#6B665E', wrap: true },
        ],
      },
    },
  };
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
    const post = (message) => fetch(`https://api.line.me/v2/bot/message/${to ? 'push' : 'broadcast'}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.LINE_TOKEN.trim()}` },
      body: JSON.stringify({ ...(to && { to }), messages: [message] }),
    });
    const plain = { type: 'text', text: body.text }, table = flex(body.table);
    let res = await post(table || plain);
    // 表の形をLINEが受け付けなかったとき（1通も送られていない）は、普通の文字で送り直す
    if (table && res.status === 400) {
      console.log('LINE flex error', await res.text());
      res = await post(plain);
    }
    if (res.ok) return reply('ok', 200);
    console.log('LINE error', res.status, await res.text());
    if (res.status === 401 || res.status === 403) return reply('token', 502);
    if (res.status === 429) return reply('limit', 502);
    if (res.status === 400 && to) return reply('to', 502);
    return reply('line', 502);
  },
};
