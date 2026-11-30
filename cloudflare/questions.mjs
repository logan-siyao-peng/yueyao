const categories = new Map([
  ['venue', '场地（Museum）'],
  ['lodging', '住宿'],
  ['food', '蛋糕'],
  ['flowers', '花艺'],
  ['other', '其他'],
]);
const schema = 'CREATE TABLE IF NOT EXISTS wedding_questions (id INTEGER PRIMARY KEY AUTOINCREMENT, category TEXT NOT NULL, question TEXT NOT NULL, answer TEXT NOT NULL)';

function page(rows, saved, html, readOnly) {
  function pair(row = {}) {
    const {id, category = 'venue', question = '', answer = ''} = row;
    const options = Array.from(categories, ([value, label]) =>
      `<option value="${value}"${value === category ? ' selected' : ''}>${label}</option>`).join('');
    return `<form id="${id ? 'pair-' + id : 'new-pair'}" method="post" action="/questions">
      ${id ? `<input type="hidden" name="id" value="${id}">` : ''}
      <label>类别<select name="category">${options}</select></label>
      <div class="qa-columns">
        <label>问题<textarea name="question" required maxlength="500" rows="2">${html(question)}</textarea></label>
        <label>答案<textarea name="answer" maxlength="4000" rows="2" placeholder="可留空，之后再补">${html(answer)}</textarea></label>
      </div>
      ${id ? `<button type="submit">${answer ? '保存修改' : '保存或补答案'}</button>` : '<button type="submit" name="mode" value="question">只添加问题</button> <button type="submit">添加问题和答案</button>'}
      ${id && String(id) === saved ? '<span role="status">已保存</span>' : ''}
    </form>`;
  }

  const sections = readOnly ? questionSummary(rows, html) : Array.from(categories, ([key, label]) => {
    const items = rows.filter(row => row.category === key);
    return items.length ? `<section><h2>${label}</h2>${items.map(pair).join('')}</section>` : '';
  }).join('');

  return `<!doctype html><html lang="zh-Hans"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>越 &amp; 尧 · 探访问答</title>
  <style>
    *{box-sizing:border-box}body{font:16px/1.55 system-ui,sans-serif;background:#f9f5ed;color:#262a20;margin:0;padding:24px 16px}
    main{max-width:62rem;margin:auto}a{color:inherit}nav{display:flex;flex-wrap:wrap;gap:12px}
    form,article{padding:10px 14px;margin:8px 0;border:1px solid #d6cfbe;border-radius:8px;background:#fffdf8;scroll-margin:12px}
    label{display:block;margin-bottom:8px;font-weight:600}select{max-width:14rem}
    .qa-columns{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
    .qa-summary>div{display:grid;grid-template-columns:1fr 1fr;gap:12px;padding:8px 0}.qa-summary dd{margin:0}.qa-summary dd,.qa-summary dt{white-space:pre-wrap;overflow-wrap:anywhere}
    @media(max-width:560px){.qa-columns{grid-template-columns:1fr;gap:0}button{margin-bottom:4px}}
    textarea,select,button{display:block;font:inherit;color:inherit;margin-top:4px;padding:8px;border:1px solid #777963;border-radius:4px;background:white}
    textarea,select{width:100%}textarea{resize:vertical}button{display:inline-block;min-height:44px;background:#414b32;color:white;cursor:pointer}
    [role=status]{margin-inline-start:10px}
  </style><main><nav><a href="/plan/#visit-notes">婚礼筹备</a><a href="/todo">待办</a><a href="/tasting">试菜评分</a></nav>
  <h1>探访问答</h1><p>可以先留空答案，现场再补。每组填完请单独保存。</p>
  ${readOnly ? '' : `<h2>新增问答</h2>${pair()}`}${sections || (readOnly ? '<p>还没有已保存的问答。</p>' : '')}</main></html>`;
}

export async function listQuestions(db) {
  await db.prepare(schema).run();
  const {results} = await db.prepare('SELECT id, category, question, answer FROM wedding_questions ORDER BY id DESC').all();
  return results;
}

export function questionSummary(rows, html) {
  return Array.from(categories, ([key, label]) => {
    const items = rows.filter(row => row.category === key);
    if (!items.length) return '';
    return `<h3>${label}</h3><dl class="qa-summary">${items.map(row =>
      `<div><dt>${html(row.question)}</dt><dd>${html(row.answer || '待补答案')}</dd></div>`).join('')}</dl>`;
  }).join('');
}

export async function serveQuestions(request, db, response, html) {
  const url = new URL(request.url);
  try {
    if (request.method === 'GET') {
      const results = await listQuestions(db);
      const readOnly = url.searchParams.get('view') === 'summary';
      return response(page(results, url.searchParams.get('saved'), html, readOnly), 200, {
        'Content-Type':'text/html; charset=utf-8',
      });
    }
    if (request.headers.get('Origin') !== url.origin) return response('请从探访问答网页提交。', 403);
    if (!request.headers.get('Content-Type')?.startsWith('application/x-www-form-urlencoded')) return response('请从探访问答网页提交。', 415);
    const form = await request.formData();
    const id = form.get('id');
    const category = form.get('category');
    const question = String(form.get('question') || '').trim();
    const answer = id === null && form.get('mode') === 'question' ? '' : String(form.get('answer') || '').trim();
    if (!categories.has(category) || !question || question.length > 500 || answer.length > 4000 ||
        (id !== null && !/^[1-9]\d{0,14}$/.test(id))) {
      return response('请检查类别、问题或答案。', 400);
    }
    await db.prepare(schema).run();
    if (id === null) {
      const {meta} = await db.prepare('INSERT INTO wedding_questions (category, question, answer) VALUES (?, ?, ?)')
        .bind(category, question, answer).run();
      return response(null, 303, {Location: `/questions?saved=${meta.last_row_id}#pair-${meta.last_row_id}`});
    }
    const {meta} = await db.prepare('UPDATE wedding_questions SET category=?, question=?, answer=? WHERE id=?')
      .bind(category, question, answer, Number(id)).run();
    if (!meta.changes) return response('找不到这组问答。', 404);
    return response(null, 303, {Location: `/questions?saved=${id}#pair-${id}`});
  } catch {
    return response('暂时无法读取或保存探访问答，请稍后重试。', 503);
  }
}
