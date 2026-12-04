import plan from '../_planner/index.html';
import {listQuestions, questionSummary, serveQuestions} from './questions.mjs';
import {listTodos, serveTodo} from './todo.mjs';
import {addGermanMenuNames, serveTasting} from './tasting.mjs';

import {storyAdmin, storyApi} from './story.mjs';
import {tastingAutosave} from './tasting-autosave.mjs';

const policy = "default-src 'none'; style-src 'unsafe-inline' https://yueyao.de; img-src 'self'; form-action 'self'; frame-ancestors 'none'";

function html(value) {
  const escapes = {'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'};
  return String(value).replace(/[&<>"']/g, character => escapes[character]);
}

function response(body, status = 200, headers = {}) {
  return new Response(body, {status, headers: {'Cache-Control':'private, no-store', 'X-Content-Type-Options':'nosniff', 'Content-Security-Policy':policy, ...headers}});
}

async function equal(left, right) {
  const encoder = new TextEncoder();
  const digests = await Promise.all([left, right].map(value => crypto.subtle.digest('SHA-256', encoder.encode(value))));
  const first = new Uint8Array(digests[0]);
  const second = new Uint8Array(digests[1]);
  return first.reduce((difference, byte, index) => difference | (byte ^ second[index]), 0) === 0;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/story') return storyApi(request, env);
    if (!env.QUESTIONS_LOGIN_SECRET) return response('婚礼筹备尚未配置。', 503);
    const header = request.headers.get('Authorization') || '';
    let credentials = '';
    try { if (header.startsWith('Basic ')) credentials = atob(header.slice(6)); } catch {}
    if (!await equal(credentials, 'yueyao:' + env.QUESTIONS_LOGIN_SECRET)) {
      return response('请登录婚礼筹备。', 401, {'WWW-Authenticate':'Basic realm="Yue and Yao Wedding Plan", charset="UTF-8"'});
    }
    const path = url.pathname;
    if (path === '/story-messages') {
      return storyAdmin(request, env.STORY_DB, (body, status, headers) =>
        response(body, status, {...headers, 'Content-Security-Policy':policy.replace("img-src 'self'", "img-src 'self' https://yueyao.de")}),
      html);
    }
    if (path === '/tasting-autosave.js' && request.method === 'GET') {
      return response(tastingAutosave, 200, {'Content-Type':'text/javascript; charset=utf-8'});
    }
    if (['/questions', '/todo', '/tasting'].includes(path)) {
      if (!['GET', 'POST'].includes(request.method)) return response(null, 405, {Allow:'GET, POST'});
      if (path === '/questions') return serveQuestions(request, env.QUESTIONS_DB, response, html);
      if (path === '/todo') return serveTodo(request, env.QUESTIONS_DB);
      return serveTasting(request, env.QUESTIONS_DB, (body, status, headers) =>
        response(body, status, {...headers, 'Content-Security-Policy':policy + "; script-src 'self'; connect-src 'self'"}), html);
    }
    if (!['GET', 'HEAD'].includes(request.method)) return response(null, 405, {Allow:'GET, HEAD'});
    if (path === '/' || path === '/plan' || path === '/plan/index.html') return response(null, 302, {Location:'/plan/'});
    if (path === '/plan/museum-floor-plan.jpg') {
      const asset = await env.ASSETS.fetch(new Request(new URL('/museum-floor-plan.jpg', url), {method:request.method}));
      return response(asset.body, asset.status, {'Content-Type':'image/jpeg'});
    }
    if (path !== '/plan/') return response('页面不存在。', 404);
    if (request.method === 'HEAD') return response(null, 200, {'Content-Type':'text/html; charset=utf-8'});
    const [todos, questions] = await Promise.allSettled([listTodos(env.QUESTIONS_DB), listQuestions(env.QUESTIONS_DB)]);
    const taskList = todos.status === 'fulfilled'
      ? `<ul class="guide-list">${todos.value.map(({title, complete}) => `<li>${complete ? `<del>${html(title)}</del>` : html(title)}</li>`).join('')}</ul>`
      : '<p>暂时无法读取待办。</p>';
    const summary = questions.status === 'fulfilled'
      ? questionSummary(questions.value, html) || '<p>还没有已保存的问答。</p>'
      : '<p>暂时无法读取问答。</p>';
    return response(addGermanMenuNames(plan, html).replace('<!-- PLANNER_TODOS -->', () => taskList)
      .replace('<!-- PLANNER_QUESTIONS -->', () => summary)
      .replace('<a href="#visit-notes">探访问答</a>', '<a href="#visit-notes">探访问答</a><a href="/story-messages">相册弹幕管理</a>'), 200, {'Content-Type':'text/html; charset=utf-8'});
  },
};
