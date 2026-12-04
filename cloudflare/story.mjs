const origins = new Set(['https://yueyao.de', 'https://www.yueyao.de']);
const token = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const photos = new Set(
  '01.jpg 02.jpg 03.jpg 04.jpg 05.jpg 06.jpg 07.jpg 08.jpg 09.jpg 11.jpg 12.jpg 14.jpg 15.jpg 17.jpg 18.jpg 19.jpg 20.jpg 22.jpg 24.jpg 25.jpg 29.jpg 30.jpg 33.jpg 34.jpg 35.jpg 54.jpg 55.jpg 56.jpg 57.jpg 58.jpg 59.jpg 60.jpg 61.jpg'.split(' ')
);
const validMessage = value => typeof value === 'string' && value.trim().length > 0 && value.trim().length <= 60;

export async function storyApi(request, env) {
  const origin = request.headers.get('Origin');
  const headers = {'Cache-Control': 'no-store', 'Vary': 'Origin', 'X-Content-Type-Options': 'nosniff'};
  if (origins.has(origin)) headers['Access-Control-Allow-Origin'] = origin;
  const json = (body, status = 200) => Response.json(body, {status, headers});
  const error = status => json({error: true}, status);
  if (!origins.has(origin)) return error(403);
  if (request.method === 'OPTIONS') {
    return new Response(null, {status: 204, headers: {
      ...headers, 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'Content-Type',
    }});
  }
  if (!env.STORY_DB) return error(503);
  const url = new URL(request.url);
  const photo = url.searchParams.get('photo');
  const visitor = url.searchParams.get('visitor');
  if (!photos.has(photo) || !token.test(visitor || '')) return error(400);
  const db = env.STORY_DB;
  try {
    if (request.method === 'POST') {
      if (!request.headers.get('Content-Type')?.startsWith('application/json')) return error(415);
      const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
      if (env.STORY_WRITES && !(await env.STORY_WRITES.limit({key: ip})).success) return error(429);
      const reader = request.body?.getReader();
      if (!reader) return error(400);
      const decoder = new TextDecoder();
      let bytes = 0;
      let text = '';
      for (;;) {
        const {done, value} = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > 2048) {
          await reader.cancel();
          return error(413);
        }
        text += decoder.decode(value, {stream: true});
      }
      let input;
      try { input = JSON.parse(text + decoder.decode()); } catch { return error(400); }
      if (typeof input?.liked === 'boolean') {
        const sql = input.liked
          ? 'INSERT OR IGNORE INTO photo_likes (photo, visitor) VALUES (?, ?)'
          : 'DELETE FROM photo_likes WHERE photo = ? AND visitor = ?';
        await db.prepare(sql).bind(photo, visitor).run();
      } else if (validMessage(input?.message) && token.test(input?.id || '')) {
        await db.prepare('INSERT OR IGNORE INTO photo_messages (id, photo, message, created_at) VALUES (?, ?, ?, ?)')
          .bind(input.id, photo, input.message.trim(), Date.now()).run();
      } else {
        return error(400);
      }
    } else if (request.method !== 'GET') {
      return error(405);
    }
    const [likes, messages] = await db.batch([
      db.prepare('SELECT count(*) AS total, coalesce(max(visitor = ?), 0) AS liked FROM photo_likes WHERE photo = ?').bind(visitor, photo),
      db.prepare('SELECT id, message FROM photo_messages WHERE photo = ? ORDER BY created_at DESC, id DESC LIMIT 20').bind(photo),
    ]);
    return json({
      count: likes.results[0].total,
      liked: Boolean(likes.results[0].liked),
      messages: messages.results.reverse(),
    });
  } catch {
    return error(503);
  }
}

export async function storyAdmin(request, db, response, html) {
  if (!db) return response('相册数据库暂未连接。', 503);
  const url = new URL(request.url);
  const page = Math.max(0, Math.min(100000, Math.floor(Number(url.searchParams.get('page')) || 0)));
  const back = '/story-messages' + (page ? '?page=' + page : '');
  if (request.method === 'POST') {
    if (request.headers.get('Origin') !== url.origin) return response('请求来源无效。', 403);
    const length = Number(request.headers.get('Content-Length'));
    if (!length || length > 4096) return response('请求过大。', 413);
    const data = await request.formData();
    const id = data.get('id');
    if (!token.test(id || '')) return response('弹幕编号无效。', 400);
    if (data.get('action') === 'delete') {
      await db.prepare('DELETE FROM photo_messages WHERE id = ?').bind(id).run();
    } else if (data.get('action') === 'edit' && validMessage(data.get('message'))) {
      await db.prepare('UPDATE photo_messages SET message = ? WHERE id = ?').bind(data.get('message').trim(), id).run();
    } else {
      return response('请输入 1–60 个字符。', 400);
    }
    return response(null, 303, {Location: back});
  }
  if (request.method !== 'GET') return response(null, 405, {Allow: 'GET, POST'});
  const {results} = await db.prepare(
    'SELECT id, photo, message FROM photo_messages ORDER BY created_at DESC, id DESC LIMIT 51 OFFSET ?'
  ).bind(page * 50).all();
  const next = results.length > 50;
  const cards = results.slice(0, 50).map(({id, photo, message}) => `
    <article>
      <img src="https://yueyao.de/public/gallery/${html(photo)}" alt="照片 ${html(photo)}" loading="lazy">
      <form method="post" action="${back}">
        <input type="hidden" name="id" value="${html(id)}">
        <label>弹幕 <input name="message" maxlength="60" required value="${html(message)}"></label>
        <div><button name="action" value="edit">保存</button> <button name="action" value="delete" formnovalidate>删除</button></div>
      </form>
    </article>`).join('');
  return response(`<!doctype html><html lang="zh-Hans"><meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1"><title>相册弹幕管理</title>
  <style>body{margin:2rem auto;padding:0 1rem;max-width:760px;background:#f5f0e7;color:#292e23;font:16px/1.5 system-ui}
  article{display:flex;gap:12px;padding:12px 0;border-bottom:1px solid #d6cebc}
  img{width:72px;height:72px;object-fit:cover}form{flex:1;min-width:0}input:not([type=hidden]){box-sizing:border-box;width:100%;font:inherit}
  button{font:inherit;margin-top:8px;padding:6px 12px}nav{display:flex;gap:16px;margin-top:12px}</style>
  <a href="/plan/">返回婚礼筹备</a><h1>相册弹幕管理</h1>
  ${cards || '<p>暂无弹幕。</p>'}
  <nav>${page ? `<a href="?page=${page - 1}">上一页</a>` : ''}${next ? `<a href="?page=${page + 1}">下一页</a>` : ''}</nav></html>`,
  200, {'Content-Type': 'text/html; charset=utf-8'});
}
