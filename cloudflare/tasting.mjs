import menu from '../_planner/index.html';
import {dailyDishes, germanNames, museumSnacks, snacks} from './tasting-names.mjs';

const groups = {
  soup: '汤', starter: '前菜', sorbet: '雪葩', fish: '鱼主菜', meat: '肉主菜', dessert: '甜品',
  snack320: '小食 €3.20/件', snack450: '小食 €4.50/件', kids: '儿童菜', other: '其他',
};
const course = group => ['main', 'google', 'snack'].includes(group) ? 'other' : group;
const googleCourses = {
  'google-1': 'dessert', 'google-2': 'meat', 'google-3': 'meat',
  'google-4': 'starter', 'google-5': 'dessert',
};
const duplicateDishes = new Map([
  ['google-1', 'dessert-2'],
  ['google-4', 'starter-2'],
]);
const canonicalDish = id => duplicateDishes.get(id) || id;
const dishes = new Map(Array.from(menu.matchAll(/<tr data-tasting-dish="([a-z]+-\d+)"><td>([^<]+)<\/td><td>([^<]+)<\/td><td>([^<]+)<\/td><\/tr>/g),
  ([, id, name, source, extra]) => {
    const googleGroup = googleCourses[id];
    return [id, googleGroup
      ? {name, source: 'Google 推荐', extra: [source, extra].join(' · '), group: googleGroup}
      : {name, source, extra, group: course(id.split('-')[0])}];
  }));
for (const [duplicate, canonical] of duplicateDishes) {
  const review = dishes.get(duplicate);
  if (!review || !dishes.has(canonical)) continue;
  dishes.get(canonical).review = review.source + ' · ' + review.extra;
  dishes.delete(duplicate);
}
const snackCourses = {
  'snack-1': 'snack320', 'snack-2': 'snack450', 'snack-3': 'snack450', 'snack-4': 'snack320',
  'snack-5': 'snack450', 'snack-6': 'snack450', 'snack-7': 'snack320',
};
const splitSnackIds = new Map();
for (const [parent, category, , items] of snacks) {
  const ids = [];
  for (const [key, name, german] of items) {
    const id = parent + '-' + key;
    ids.push(id);
    dishes.set(id, {name, german, source: category, group: snackCourses[parent]});
  }
  splitSnackIds.set(parent, ids);
}
for (const [id, name, german] of museumSnacks) {
  dishes.set(id, {name, german, source: '厨房特制', group: snackCourses[id]});
}
const schema = 'CREATE TABLE IF NOT EXISTS wedding_tasting (dish TEXT PRIMARY KEY, wants_try INTEGER NOT NULL, score INTEGER)';
const customSchema = 'CREATE TABLE IF NOT EXISTS wedding_tasting_dishes (id TEXT PRIMARY KEY, category TEXT NOT NULL, name TEXT NOT NULL)';

const orderSchema = 'CREATE TABLE IF NOT EXISTS wedding_tasting_order (category TEXT PRIMARY KEY, dish_ids TEXT NOT NULL)';
const translationSchema = 'CREATE TABLE IF NOT EXISTS wedding_tasting_translations (dish TEXT PRIMARY KEY, german TEXT NOT NULL)';

const dishNotesSchema = `CREATE TABLE IF NOT EXISTS wedding_tasting_dish_notes (
  dish TEXT PRIMARY KEY, special INTEGER, manuel INTEGER, note TEXT
)`;

// Initial editorial picks for distinctive regional ingredients, preparations, or pairings.
const specialByDefault = new Set([
  'soup-1', 'soup-4', 'soup-5', 'starter-3', 'starter-4', 'starter-5',
  'sorbet-2', 'sorbet-3', 'fish-1', 'meat-2', 'meat-6',
  'dessert-1', 'dessert-4', 'dessert-5', 'google-2', 'google-3', 'google-5',
  'snack-1-liptauer', 'snack-1-grammelschmalz', 'snack-1-speck',
  'snack-4-strudel', 'snack-4-plum-cake', 'snack-5', 'snack-6', 'snack-7',
]);
const noteFields = new Set(['special', 'manuel', 'note']);

const preferencesSchema = 'CREATE TABLE IF NOT EXISTS wedding_tasting_preferences (dish TEXT NOT NULL, person TEXT NOT NULL, wants_try INTEGER NOT NULL, PRIMARY KEY (dish, person))';

function menuDishes(custom, html) {
  const allDishes = new Map(dishes);
  for (const {id, category, name, german} of custom) {
    allDishes.set(id, {name: html(name), german, group: course(category), source: '手动添加', extra: ''});
  }
  return allDishes;
}

function legacyCategories(group) {
  if (group.startsWith('snack')) return ['snack'];
  if (group === 'fish' || group === 'meat' || group === 'other') return ['main', 'google'];
  return ['google'];
}

function categoryOrder(allDishes, group, savedOrder, legacyOrders) {
  const remaining = new Set([...allDishes].filter(([, dish]) => dish.group === group).map(([id]) => id));
  const rankedIds = [...JSON.parse(savedOrder ?? '[]'), ...legacyOrders.flatMap(order => JSON.parse(order ?? '[]'))];
  const ordered = rankedIds.flatMap(id => splitSnackIds.get(id) || [id]).map(canonicalDish).filter(id => remaining.delete(id));
  return [...ordered, ...remaining];
}

const listChoices = db => db.prepare('SELECT dish, wants_try, score FROM wedding_tasting').all();
const listCustom = db => db.prepare(
  'SELECT d.id, d.category, d.name, t.german FROM wedding_tasting_dishes d LEFT JOIN wedding_tasting_translations t ON t.dish=d.id ORDER BY d.rowid'
).all();

const restaurantQuestions = {
  buffet: [
    '婚宴可以做自助餐吗？如果可以，通常提供几种前菜和主菜，每人约多少钱？',
    'Ist bei unserer Hochzeit ein Buffet möglich? Wie viele Vorspeisen und Hauptgerichte stehen dabei zur Auswahl, und was kostet es ungefähr pro Person?',
  ],

};
const answerSchema = 'CREATE TABLE IF NOT EXISTS wedding_tasting_answers (question TEXT PRIMARY KEY, answer TEXT NOT NULL)';
const restaurantQuestionSchema = 'CREATE TABLE IF NOT EXISTS wedding_tasting_questions (id TEXT PRIMARY KEY, title TEXT NOT NULL, german TEXT NOT NULL)';
const surchargeSchema = 'CREATE TABLE IF NOT EXISTS wedding_tasting_surcharges (dish TEXT PRIMARY KEY, cents INTEGER)';

function tastingPage(saved, allDishes, orders, selected, answers, customQuestions, surcharges, preferences, dishNotes, html) {
  const choices = new Map(saved.map(row => [row.dish, row]));
  for (const [duplicate, canonical] of duplicateDishes) {
    if (!choices.has(canonical) && choices.has(duplicate)) choices.set(canonical, choices.get(duplicate));
  }
  selected = canonicalDish(selected);
  const sections = Object.entries(groups).map(([group, name]) => {
    const savedOrder = orders.get(group);
    const order = categoryOrder(allDishes, group, savedOrder, legacyCategories(group).map(category => orders.get(category)));
    const rows = order.map((id, index) => {
      const dish = allDishes.get(id);
      const german = dish.german || germanNames[id];
      const source = {'菜单 1':'菜单 1', '菜单 2':'菜单 2', '菜单 3':'菜单 3',
        '另选':'另选'}[dish.source] || dish.source;
      const mainType = id.startsWith('fish-') ? '鱼 · ' : id.startsWith('meat-') ? '肉 · ' : '';
      const choice = choices.get(id);
      const options = Array.from({length: 10}, (_, i) => i + 1).map(score =>
        `<option value="${score}"${choice?.score === score ? ' selected' : ''}>${score}</option>`).join('');
      const yao = preferences.get(id + ':yao');
      const yue = preferences.get(id + ':yue');
      const shared = yao === undefined && yue === undefined && choice?.wants_try === 1;
      const decided = preferences.get(id + ':decided');
      const checklist = `<label><input type="checkbox" name="decided" value="1"${decided ? ' checked' : ''}> 已决定食材</label>
        <label><input type="checkbox" name="yao" value="1"${yao ? ' checked' : ''}> 尧想试</label>
        <label><input type="checkbox" name="yue" value="1"${yue ? ' checked' : ''}> 越想试</label>
        ${shared ? '<small>原共同标记：想试菜</small>' : ''}`;
      const details = dishNotes.get(id);
      const special = details?.special ?? specialByDefault.has(id);
      const markup = `<article id="${id}" class="dish" data-menu-order="${index}">
        <div class="dish-name"><span class="rank">${index + 1}</span><div><strong>${dish.name}</strong>
        <span lang="de">${german ? html(german) : '德语待补'}</span>
        <small>${mainType}${source}${dish.review ? ' · ' + html(dish.review) : Object.hasOwn(googleCourses, id) ? ' · ' + html(dish.extra) : ''}</small></div></div>
        <form class="dish-rating" data-autosave method="post" action="/tasting">
        <input type="hidden" name="dish" value="${id}">
        <input type="hidden" name="individual" value="1">
        <input type="hidden" name="decision-control" value="1">
        <div class="controls rank-actions"><button type="submit" name="action" value="up" formnovalidate${index === 0 ? ' disabled' : ''}>↑ 上移一位</button>
        <button type="submit" name="action" value="down" formnovalidate${index === order.length - 1 ? ' disabled' : ''}>↓ 下移一位</button>
        <button type="submit" name="action" value="top" formnovalidate${index === 0 ? ' disabled' : ''}>置顶</button></div>
        <div class="controls dish-checklist">${checklist}
            <label><input form="notes-${id}" type="checkbox" name="special" value="1"${special ? ' checked' : ''}> 地域特色或少见</label>
            <label><input form="notes-${id}" type="checkbox" name="manuel" value="1"${details?.manuel ? ' checked' : ''}> Manuel 推荐</label></div>
        <div class="controls dish-score"><label>评分 <select name="score"><option value="">未评分</option>${options}</select> / 10</label>
        <button type="submit" data-save-button>保存评分</button><span role="status" data-save-status>${selected === id ? '已保存' : ''}</span></div>
      </form><form class="surcharge" data-autosave method="post" action="/tasting">
        <input type="hidden" name="action" value="surcharge"><input type="hidden" name="dish" value="${id}">
        <div class="controls"><label>换菜加价 (€)
          <input name="amount" inputmode="decimal" maxlength="12" value="${surcharges.get(id) == null ? '' : (surcharges.get(id) / 100).toFixed(2)}"></label>
          <button type="submit" data-save-button>保存加价</button><span role="status" data-save-status></span></div>
      </form>
        <form id="notes-${id}" class="dish-notes" data-autosave method="post" action="/tasting">
          <input type="hidden" name="action" value="dish-notes">
          <input type="hidden" name="dish" value="${id}">
          <div class="controls"><label>备注 <input name="note" maxlength="500" value="${html(details?.note ?? '')}"></label>
          <button type="submit" data-save-button>保存备注和标记</button><span role="status" data-save-status></span></div>
        </form>
      </article>`;
      return {id, decided, markup};
    });
    const decidedRows = rows.filter(row => row.decided);
    const candidateRows = rows.filter(row => !row.decided);
    const candidatesOpen = !decidedRows.length || candidateRows.some(row => row.id === selected);
    const previousSnackRatings = snacks.filter(([id]) => snackCourses[id] === group)
      .flatMap(([id, category]) => {
      const choice = choices.get(id);
      return choice ? [`<li>${category} · ${choice.score ?? '未评分'}${choice.score ? '/10' : ''}${choice.wants_try ? ' · 想试菜' : ''}</li>`] : [];
    });
    const history = previousSnackRatings.length
      ? `<details><summary>原分组评分</summary><ul>${previousSnackRatings.join('')}</ul></details>`
      : '';
    return `<section class="tasting-category" aria-labelledby="category-${group}"><h3 id="category-${group}">${name}</h3>
      <div data-decision-group>
        <div data-decided-dishes>${decidedRows.map(row => row.markup).join('')}</div>
        <details data-candidate-dishes${candidatesOpen ? ' open' : ''}>
          <summary>其他候选菜（<span data-candidate-count>${candidateRows.length}</span>）</summary>
          <form method="post" action="/tasting">
            <input type="hidden" name="category" value="${group}">
            <div class="controls"><label>中文菜名 <input name="name" required maxlength="120"></label>
            <label lang="de">德语菜名 <input name="german" maxlength="240"></label>
            <button type="submit" name="action" value="add">添加菜品</button></div>
          </form>
          <div data-candidate-list>${candidateRows.map(row => row.markup).join('')}</div>
        </details>
      </div>${history}</section>`;
  }).join('');
  const questionEntries = [...Object.entries(restaurantQuestions),
    ...customQuestions.map(({id, title, german}) => [id, [title, german]])];
  const questions = questionEntries.map(([id, [title]]) => `
    <form id="${id}" data-autosave method="post" action="/tasting">
      <input type="hidden" name="action" value="answer"><input type="hidden" name="question" value="${id}">
      <label><strong>${html(title)}</strong>
      <textarea name="answer" rows="2" maxlength="2000" placeholder="记录餐厅答复">${html(answers.get(id) ?? '')}</textarea></label>
      <button type="submit" data-save-button>保存答复</button><span role="status" data-save-status></span>
    </form>`).join('');
  return `<!doctype html><html lang="zh-Hans"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>婚礼试菜</title>
  <style>
  body{font:16px/1.55 system-ui,sans-serif;background:#f9f5ed;color:#262a20;margin:0;padding:24px 16px}main{max-width:46rem;margin:auto}a{color:inherit}summary{font-weight:600;cursor:pointer;padding:.65rem 0}details,form{border-top:1px solid #d6cfbe}form{padding:.8rem 0;scroll-margin:12px}small{display:block;color:#55594b}.controls{display:flex;flex-wrap:wrap;align-items:center;gap:.7rem;margin-top:.5rem}button,select{font:inherit;background:#fffdf8;color:inherit;border:1px solid #777963;padding:.35rem}button{cursor:pointer}
  input[name=name],input[name=german]{font:inherit;max-width:100%;box-sizing:border-box;padding:.35rem;border:1px solid #777963;background:#fffdf8}
  .tasting-category{border-top:1px solid #d6cfbe;margin-top:1rem}.tasting-category h3{margin:0;padding:.65rem 0}
  .dish{display:grid;grid-template-columns:auto minmax(0,1fr);align-items:start;gap:.45rem .8rem;border-top:1px solid #d6cfbe;padding:.65rem 0;scroll-margin:12px}
  .dish form{border:0;padding:0}.dish-rating{display:contents}
  .dish-name,.rank-actions,.dish-checklist,.dish-notes{grid-column:1/-1}
  .dish .controls{margin-top:0}.dish-score label,.surcharge label{white-space:nowrap}.dish-notes input[name=note]{font:inherit;max-width:100%;padding:.35rem;border:1px solid #777963;background:#fffdf8}
  .dish-name{display:flex;gap:.7rem;align-items:baseline}.rank{color:#536044;font-weight:700;min-width:1.6rem}
  textarea,input[name=amount]{font:inherit;background:#fffdf8;color:inherit;border:1px solid #777963;padding:.35rem;box-sizing:border-box}
  textarea{display:block;width:100%;margin:.45rem 0}.surcharge input{width:5rem}
  @media(max-width:360px){.dish{column-gap:.45rem}.surcharge input{width:3.75rem}}
  [lang=de]:not(label){display:block}button{min-height:44px}button:disabled{opacity:.42;cursor:default}
  </style><main><nav><a href="/plan/#menu">餐酒菜单</a> · <a href="/todo">待办</a></nav><h1>婚礼试菜</h1>
  <section id="restaurant-questions"><h2>问餐厅</h2>
  <form method="post" action="/tasting">
      <label>问题 <input name="name" required maxlength="300"></label>
      <label>答案（选填） <textarea name="answer" rows="2" maxlength="2000"></textarea></label>
      <button type="submit" name="action" value="add-question">添加问题</button>
  </form>${questions}
  <p>每道菜下方可填餐厅确认的欧元加价。空白表示待确认，0 表示免费替换。
</p></section>
  <h2>试菜排序</h2>
  <p>候选来自 2026 年夏季婚宴菜单和 Google 推荐。用 ↑／↓ 或「置顶」调整各类别的顺序，调整后自动保存。选择评分、勾选标记或填写备注后自动保存。勾选「已决定食材」后，该菜会优先显示，其余候选菜可以展开查看。地域特色或少见是预先标好的参考，可以修改。</p>${sections}</main><script src="/tasting-autosave.js" defer></script></html>`;
}

export function addGermanMenuNames(plan, html) {
  const unique = plan.replace(/<tr data-tasting-dish="(google-\d+)">[^]*?<\/tr>/g,
    (row, id) => duplicateDishes.has(id) ? '' : row);
  const bilingual = unique.replace(/(<tr data-tasting-dish="([^"]+)"><td>[^<]+)(<\/td>)/g,
    (row, start, id, end) => germanNames[id]
      ? `${start}<br><span lang="de">${html(germanNames[id])}</span>${dishes.get(id)?.review ? '<br><small>Google 推荐</small>' : ''}${end}`
      : row);
  const dailyNames = new Map(Object.values(dailyDishes).flat());
  const snackNames = new Map([...snacks, ...museumSnacks].map(([, name, german]) => [name, german]));
  return bilingual.replace(/(<tr><td>)([^<]+)(<\/td>)/g, (row, start, name, end) => {
    const german = dailyNames.get(name) || snackNames.get(name);
    return german ? `${start}${name}<br><span lang="de">${html(german)}</span>${end}` : row;
  });
}

export async function serveTasting(request, db, response, html) {
  const url = new URL(request.url);
  try {
    await db.prepare(schema).run();
    await db.prepare(customSchema).run();
    await db.prepare(orderSchema).run();
    await db.prepare(translationSchema).run();
    await db.prepare(answerSchema).run();
    await db.prepare(restaurantQuestionSchema).run();
    await db.prepare(surchargeSchema).run();
    await db.prepare(preferencesSchema).run();
    await db.prepare(dishNotesSchema).run();
    if (request.method === 'POST') {
      if (request.headers.get('Origin') !== url.origin) return response('请从试菜网页提交。', 403);
      if (!request.headers.get('Content-Type')?.startsWith('application/x-www-form-urlencoded')) return response('请从试菜网页提交。', 415);
      const form = await request.formData();
      if (form.get('action') === 'add') {
        const category = form.get('category');
        const name = String(form.get('name') || '').trim();
        const german = String(form.get('german') || '').trim();
        if (!Object.hasOwn(groups, category) || !name || name.length > 120 || german.length > 240) return response('请检查菜品分类和名称。', 400);
        const id = 'custom-' + crypto.randomUUID();
        await db.batch([
          db.prepare('INSERT INTO wedding_tasting_dishes (id, category, name) VALUES (?, ?, ?)').bind(id, category, name),
          db.prepare('INSERT INTO wedding_tasting_translations (dish, german) VALUES (?, ?)').bind(id, german),
        ]);
        return response(null, 303, {Location:`/tasting?saved=${id}#${id}`});
      }
      const id = canonicalDish(form.get('dish'));
      const action = form.get('action');
      const autosave = request.headers.get('Accept') === 'application/json';
      if (action === 'add-question') {
        const title = String(form.get('name') ?? '').trim();
        const german = String(form.get('german') ?? '').trim();
        const answer = String(form.get('answer') ?? '').trim();
        if (!title || title.length > 300 || german.length > 300 || answer.length > 2000) {
          return response('请检查问题和答复。', 400);
        }
        const question = 'question-' + crypto.randomUUID();
        await db.batch([
          db.prepare('INSERT INTO wedding_tasting_questions (id, title, german) VALUES (?, ?, ?)').bind(question, title, german),
          db.prepare('INSERT INTO wedding_tasting_answers (question, answer) VALUES (?, ?)').bind(question, answer),
        ]);
        return response(null, 303, {Location:`/tasting#${question}`});
      }
      if (action === 'answer') {
        const question = form.get('question');
        const answer = form.get('answer');
        const knownQuestion = Object.hasOwn(restaurantQuestions, question) ||
          (/^question-[0-9a-f-]{36}$/.test(question) &&
            await db.prepare('SELECT id FROM wedding_tasting_questions WHERE id=?').bind(question).first());
        if (!knownQuestion || typeof answer !== 'string' || answer.length > 2000) {
          return response('请检查答复。', 400);
        }
        await db.prepare('INSERT INTO wedding_tasting_answers VALUES (?, ?) ON CONFLICT(question) DO UPDATE SET answer=excluded.answer')
          .bind(question, answer.trim()).run();
        return autosave ? response(null, 204) : response(null, 303, {Location:'/tasting#restaurant-questions'});
      }
      if (['up', 'down', 'top'].includes(action)) {
        const allDishes = menuDishes((await listCustom(db)).results, html);
        const group = allDishes.get(id)?.group;
        if (!group) return response('找不到这道菜。', 400);
        for (let attempt = 0; attempt < 3; attempt++) {
          const previous = await db.prepare('SELECT dish_ids FROM wedding_tasting_order WHERE category=?').bind(group).first();
          const legacy = await Promise.all(legacyCategories(group).map(category =>
            db.prepare('SELECT dish_ids FROM wedding_tasting_order WHERE category=?').bind(category).first()));
          const order = categoryOrder(allDishes, group, previous?.dish_ids, legacy.map(row => row?.dish_ids));
          const index = order.indexOf(id);
          const destination = action === 'top' ? 0 : index + (action === 'up' ? -1 : 1);
          if (destination < 0 || destination >= order.length || destination === index) break;
          order.splice(index, 1);
          order.splice(destination, 0, id);
          const update = previous
            ? db.prepare('UPDATE wedding_tasting_order SET dish_ids=? WHERE category=? AND dish_ids=?')
              .bind(JSON.stringify(order), group, previous.dish_ids)
            : db.prepare('INSERT OR IGNORE INTO wedding_tasting_order (dish_ids, category) VALUES (?, ?)')
              .bind(JSON.stringify(order), group);
          if ((await update.run()).meta.changes) return response(null, 303, {Location:`/tasting?ranked=${id}#${id}`});
          if (attempt === 2) return response('排序刚被更新，请返回后重试。', 409);
        }
        return response(null, 303, {Location:`/tasting?ranked=${id}#${id}`});
      }
      const score = form.get('score');
      const knownDish = dishes.has(id) || (/^custom-[0-9a-f-]{36}$/.test(id) &&
        await db.prepare('SELECT id FROM wedding_tasting_dishes WHERE id=?').bind(id).first());
      if (action === 'dish-notes') {
        const note = form.get('note');
        const field = form.get('changed');
        if (!knownDish || typeof note !== 'string' || note.length > 500 || (field !== null && !noteFields.has(field))) {
          return response('请检查菜品备注。', 400);
        }
        const values = {special: Number(form.get('special') === '1'), manuel: Number(form.get('manuel') === '1'), note: note.trim()};
        const save = key => db.prepare(
          `INSERT INTO wedding_tasting_dish_notes (dish, ${key}) VALUES (?, ?) ON CONFLICT(dish) DO UPDATE SET ${key}=excluded.${key}`
        ).bind(id, values[key]);
        if (field) await save(field).run();
        else await db.batch([...noteFields].map(save));
        return autosave ? response(null, 204) : response(null, 303, {Location:`/tasting?saved=${id}#${id}`});
      }
      if (action === 'surcharge') {
        const raw = form.get('amount');
        const amount = typeof raw === 'string' ? raw.trim() : null;
        if (!knownDish || amount === null || !/^(?:\d{1,8}(?:[.,]\d{1,2})?)?$/.test(amount)) {
          return response('请输入有效的欧元加价。', 400);
        }
        const cents = amount === '' ? null : Math.round(Number(amount.replace(',', '.')) * 100);
        await db.prepare('INSERT INTO wedding_tasting_surcharges VALUES (?, ?) ON CONFLICT(dish) DO UPDATE SET cents=excluded.cents')
          .bind(id, cents).run();
        return autosave ? response(null, 204) : response(null, 303, {Location:`/tasting?saved=${id}#${id}`});
      }
      if (!knownDish || typeof score !== 'string' || !/^(?:[1-9]|10)?$/.test(score)) return response('请检查菜名与评分。', 400);
      const field = form.get('changed');
      const savePreference = person => db.prepare(
        'INSERT INTO wedding_tasting_preferences (dish, person, wants_try) VALUES (?, ?, ?) ON CONFLICT(dish, person) DO UPDATE SET wants_try=excluded.wants_try'
      ).bind(id, person, Number(form.get(person) === '1'));
      const saveScore = db.prepare(
        'INSERT INTO wedding_tasting (dish, wants_try, score) VALUES (?, 0, ?) ON CONFLICT(dish) DO UPDATE SET score=excluded.score'
      ).bind(id, score ? Number(score) : null);
      if (field === 'yao' || field === 'yue' || field === 'decided') await savePreference(field).run();
      else if (field === 'score') await saveScore.run();
      else if (form.get('individual') === '1') {
        const statements = [saveScore, savePreference('yao'), savePreference('yue')];
        if (form.get('decision-control') === '1') statements.push(savePreference('decided'));
        await db.batch(statements);
      }
      else await db.prepare(
        'INSERT INTO wedding_tasting (dish, wants_try, score) VALUES (?, ?, ?) ON CONFLICT(dish) DO UPDATE SET wants_try=excluded.wants_try, score=excluded.score'
      ).bind(id, Number(form.get('try') === '1'), score ? Number(score) : null).run();
      if (autosave) return response(null, 204);
      return response(null, 303, {Location:`/tasting?saved=${id}#${id}`});
    }
    const [saved, custom, orders, answers, customQuestions, surcharges, preferences, dishNotes] = await Promise.all([
      listChoices(db),
      listCustom(db),
      db.prepare('SELECT category, dish_ids FROM wedding_tasting_order').all(),
      db.prepare('SELECT question, answer FROM wedding_tasting_answers').all(),
      db.prepare('SELECT id, title, german FROM wedding_tasting_questions ORDER BY rowid').all(),
      db.prepare('SELECT dish, cents FROM wedding_tasting_surcharges').all(),
      db.prepare('SELECT dish, person, wants_try FROM wedding_tasting_preferences').all(),
      db.prepare('SELECT dish, special, manuel, note FROM wedding_tasting_dish_notes').all(),
    ]);
    return response(tastingPage(saved.results, menuDishes(custom.results, html),
      new Map(orders.results.map(row => [row.category, row.dish_ids])),
      url.searchParams.get('saved') || url.searchParams.get('ranked'),
      new Map(answers.results.map(row => [row.question, row.answer])), customQuestions.results,
      new Map(surcharges.results.map(row => [row.dish, row.cents])),
      new Map(preferences.results.map(row => [row.dish + ':' + row.person, row.wants_try])),
      new Map(dishNotes.results.map(row => [row.dish, row])), html), 200, {'Content-Type':'text/html; charset=utf-8'});
  } catch {
    return response('试菜记录暂时无法加载，请稍后重试。', 503);
  }
}
