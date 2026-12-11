// Offline smoke test of bot.mjs: Telegram, Claude and GitHub are replaced by stubs, nothing leaves the machine.
// Run from anywhere:  node server/test/smoke.mjs   (needs Node 22+ and free port 8080 on 127.0.0.1)
// It copies bot.mjs into a temporary folder with a fake .env and checks people, org tree, queue, closed
// spaces, report routing, password links and what the API shows to whom.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const here = path.dirname(new URL(import.meta.url).pathname);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'importex-bot-'));
fs.copyFileSync(path.join(here, '..', 'bot.mjs'), path.join(dir, 'bot.mjs'));
fs.writeFileSync(path.join(dir, '.env'), 'TG_OFFICE=o\nTG_SHIPS=s\nTG_EQUIT=e\nANTHROPIC_API_KEY=sk-ant-test\nBOOK_GITHUB_TOKEN=github_pat_test\nOPENAI_API_KEY=sk-test-openai\n');
fs.mkdirSync(path.join(dir, 'data'));
fs.writeFileSync(path.join(dir, 'data', 'state.json'), JSON.stringify({ owner: 1, allowed: [], offsets: {}, cabinetKey: 'k', group: -100, topics: {} }));
fs.writeFileSync(path.join(dir, 'data', 'accounts.json'), JSON.stringify({ nikita: { name: 'Никита', temp: 'old-temp', salt: 's', hash: 'h', mustChange: true } }));

const sent = [], upd = { o: [], s: [], e: [] }, prompts = [], gptCalls = [];
const J = (o) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });
globalThis.fetch = async (url, opt = {}) => {
  url = String(url);
  if (url.includes('api.telegram.org')) {
    const [, tok, method] = url.match(/bot([^/]+)\/(\w+)/); const b = JSON.parse(opt.body || '{}');
    if (method === 'getMe') return J({ ok: true, result: { username: tok } });
    if (method === 'getUpdates') { await new Promise((r) => setTimeout(r, 20)); return J({ ok: true, result: upd[tok].splice(0) }); }
    if (method === 'createForumTopic') return J({ ok: true, result: { message_thread_id: 100 + sent.length } });
    if (method !== 'sendChatAction') sent.push({ tok, method, ...b });
    return J({ ok: true, result: {} });
  }
  if (url.includes('api.anthropic.com')) {
    const b = JSON.parse(opt.body), sys = b.system, last = b.messages.at(-1).content;
    prompts.push({ sys, last });
    let text;
    if (sys.includes('"kind":"task"|"chat"')) text = JSON.stringify(/привет/i.test(last) ? { kind: 'chat', direction: 'office', topic: 'dispatch', brief: '' }
      : /счёт|бухгалтер/i.test(last) ? { kind: 'task', direction: 'accounting', topic: 'dispatch', brief: 'сверка' }
      : /фильтр/i.test(last) ? { kind: 'task', direction: 'equit', topic: 'procurement', brief: 'фильтры' }
      : { kind: 'task', direction: 'ships', topic: 'engines', brief: 'КП' });
    else if (sys.includes('Выбери одного исполнителя')) text = sys.includes('buyer —') ? 'buyer' : 'engines';
    else if (sys.includes('проверяешь ответ исполнителя')) text = last.includes('ПОЛНЫЙ') ? 'Принято' : '1. Нет Incoterms';
    else text = last.includes('Замечания') ? 'Итог: ПОЛНЫЙ ответ\nДанные: 141 000 CNY EXW (источник: книга, 20.11.2026)\nНеопределённость: срок\nСледующий шаг: запрос поставщику\nВнешнее действие: нет' : 'Итог: черновик\nВнешнее действие: нет';
    return J({ content: [{ type: 'text', text }] });
  }
  if (url.includes('api.openai.com/v1/models')) return J({ data: [{ id: 'gpt-5', created: 1 }] });
  if (url.includes('api.openai.com')) { gptCalls.push(JSON.parse(opt.body).messages.at(-1).content); return J({ choices: [{ message: { content: 'Замечаний нет' } }] }); }
  if (url.includes('api.github.com') && url.includes('/commits')) return J([{ sha: 'abcdef1234567', commit: { committer: { date: '2026-12-11T05:00:00Z' }, message: 'Импорт из Google Диска 11.12: +2' } }]);
  if (url.includes('api.github.com')) return J({ tables: {
    projects: [{ id: 'filters', title: 'Фильтры двигателя Cummins', status: 'КП', price_history: 'CNY 500 за комплект', source: 'xlsx', source_date: '2026-12-01' }],
    quotes: [{ uid: 'q1', project_id: 'filters', position: 'фильтры двигателя', amount: 500, currency: 'CNY', source: 'xlsx', date: '2026-11-20' }],
    events: [{ id: 'e1', project_id: 'filters', title: 'оплата', cost: 'USD 100' }] }, imports: [{ file: 'chat.txt', at: '2026-12-11T04:50:00' }] });
  throw new Error('unexpected request ' + url);
};

await import(path.join(dir, 'bot.mjs'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const msg = (chat, from, text) => ({ update_id: 1, message: { chat: { id: chat, type: chat < 0 ? 'supergroup' : 'private', is_forum: true }, from: { id: from, first_name: 'U' + from }, text } });
const tell = async (...m) => { upd.o.push(...m); await wait(400); };
const to = (chat) => sent.filter((s) => s.chat_id === chat).map((s) => s.text).join('\n---\n');
const api = (method, p, h = {}, body) => new Promise((ok) => { const r = http.request({ host: '127.0.0.1', port: 8080, path: p, method, headers: { 'content-type': 'application/json', ...h } }, (res) => { let d = ''; res.on('data', (c) => (d += c)); res.on('end', () => ok({ code: res.statusCode, json: JSON.parse(d || '{}') })); }); if (body) r.write(JSON.stringify(body)); r.end(); });
const ok = (name) => console.log('ok  ', name);
await wait(300);

// people and org config (owner = Telegram 1)
await tell(msg(1, 1, '/bind vyacheslav 2'), msg(1, 1, '/bind larisa 3'), msg(1, 1, '/bind slava 4'), msg(1, 1, '/bind emilia 5'), msg(1, 1, '/setmanager slava nikita'), msg(1, 1, '/setdir equit emilia'));
await tell(msg(1, 1, '/sync now'));
sent.length = 0;
await tell(msg(1, 1, '/org'));
assert.match(to(1), /Слава \[slava\]/); assert.match(to(1), /Бухгалтерия \[accounting\] \(закрытое\)/); assert.match(to(1), /AI · руководитель PR/);
ok('org tree: people, directions, unnamed AI roles');
await tell(msg(1, 1, '/setmanager nikita slava'));
assert.match(to(1), /круг/); ok('manager cycle refused');

// delegation and reports up
sent.length = 0;
await tell(msg(4, 4, 'Найди фильтры для двигателя')); await wait(800);
assert.match(to(4), /T-2001 · ассистент Слава → Снабжение ЭКВИТ.*Елена.* → Чэнь Цзин/s);
assert.match(to(5), /T-2001 .*Итог/s); assert.match(to(1), /T-2001 .*Итог/s);
ok('task: assistant → direction lead → specialist; summary to direction manager and to the requester\'s manager');

// closed direction asked in the shared group moves to the private chat
sent.length = 0;
await tell(msg(-100, 2, 'сверка счёт за ноябрь')); await wait(800);
assert.match(to(-100), /закрытое направление/); assert.doesNotMatch(to(-100), /Итог/);
assert.match(to(2), /T-2002 .*Итог/s); assert.match(to(3), /T-2002/); assert.doesNotMatch(to(5), /T-2002/);
ok('accounting: report only to requester (DM) and Larisa, nothing in the shared group');

// Larisa runs accounting by default and sees it without any /grant
sent.length = 0;
await tell(msg(3, 3, '/branch accounting'), msg(3, 3, '/org'));
assert.match(to(3), /T-2002/); assert.match(to(3), /AI · бухгалтер-аналитик/);
ok('accounting manager sees her closed direction without a separate /grant');

// /setdir moves closed access atomically; /revoke cannot strip a manager's derived access
sent.length = 0;
await tell(msg(1, 1, '/setdir accounting emilia'));
assert.match(to(1), /доступ теперь имеет Эмилия/); assert.match(to(1), /Лариса больше не имеет доступа/);
await tell(msg(3, 3, '/branch T-2002'), msg(5, 5, '/branch T-2002'));
assert.match(to(3), /Не нашёл задачу/); assert.match(to(5), /сверка/);
await tell(msg(1, 1, '/setdir accounting -'));
assert.match(to(1), /доступ теперь имеет Никита/);
await tell(msg(1, 1, '/setdir accounting larisa'), msg(1, 1, '/revoke larisa accounting'));
assert.match(to(1), /как руководитель направления: Бухгалтерия/);
sent.length = 0;
await tell(msg(5, 5, '/branch T-2002'));
assert.match(to(5), /Не нашёл задачу/);
ok('/setdir: access moves with the manager, never left empty (falls back to owner), old manager loses it');

// /org and /branch are limited to the viewer's branch, also when manager is not set
sent.length = 0;
await tell(msg(5, 5, '/org'), msg(4, 4, '/org'), msg(2, 2, '/org'), msg(2, 2, '/branch larisa'), msg(2, 2, '/branch T-2002'));
assert.doesNotMatch(to(5), /Вячеслав|Лариса|Слава|Витя|Бухгалтерия/); assert.match(to(5), /Снабжение ЭКВИТ/);
assert.match(to(4), /Ваши руководители: Никита/); assert.doesNotMatch(to(4), /Лариса|Эмилия \[|Витя/);
assert.match(to(2), /Руководитель не задан/); assert.match(to(2), /Доступно вам: vyacheslav/); assert.match(to(2), /сверка/);
assert.doesNotMatch(to(2), /Лариса \[|Эмилия \[|Слава \[|Витя/);
ok('/org and /branch: own branch only, unset manager shows nobody else');

// branch visibility in Telegram
sent.length = 0;
await tell(msg(5, 5, 'привет'), msg(5, 5, '/tasks'), msg(5, 5, '/branch T-2002'));
assert.doesNotMatch(to(5), /сверка/); assert.match(to(5), /Не нашёл задачу/);
ok('Emilia sees her branch only, not accounting');

// knowledge: money refused in the general base, secret material goes to a space
sent.length = 0;
await tell(msg(1, 1, '/learn Фильтры Cummins стоят 500 CNY'), msg(1, 1, '/learn #prices Фильтры Cummins: закупка 480 CNY у Welcun'), msg(1, 1, '/learn Офис в Шанхае работает с 9 до 18'));
assert.match(to(1), /Похоже на цены/); assert.match(to(1), /закрытую базу «Цены и КП»/);
assert.equal(fs.readFileSync(path.join(dir, 'data', 'knowledge.md'), 'utf8').includes('500'), false);
ok('/learn: amounts refused in the shared base, stored in #prices');

// prices: Slava (no prices access) gets no prices in the prompt and may be cross-checked; Emilia (prices) gets them and is not sent to OpenAI
prompts.length = 0; gptCalls.length = 0; sent.length = 0;
await tell(msg(4, 4, 'Найди фильтры для двигателя Cummins')); await wait(800);
const slavaWork = prompts.filter((x) => x.sys.includes('RESULT') || x.sys.includes('Формат ответа'));
assert.ok(slavaWork.length); assert.ok(slavaWork.every((x) => !/500|480|Welcun/.test(x.sys) && x.sys.includes('Цены и КП скрыты')));
assert.ok(gptCalls.length > 0 && gptCalls.every((c) => !/480|Welcun/.test(c)));
prompts.length = 0; gptCalls.length = 0; sent.length = 0;
await tell(msg(5, 5, 'Найди фильтры для двигателя Cummins, нужна цена')); await wait(800);
const emWork = prompts.filter((x) => x.sys.includes('Формат ответа'));
assert.ok(emWork.some((x) => /500 CNY/.test(x.sys) && /480 CNY/.test(x.sys)));
assert.equal(gptCalls.length, 0); assert.match(to(5), /Проверка ChatGPT не делалась/);
ok('prices: only for people with access, never sent to OpenAI; others get no prices and a normal cross-check');

// passwords: never shown to the owner, one-time link to the person's own chat
sent.length = 0;
await tell(msg(1, 1, '/accounts'), msg(1, 1, '/resetpass larisa'), msg(2, 2, '/password'));
assert.doesNotMatch(to(1), /reset\.html|old-temp/); assert.match(to(3), /reset\.html#/);
const token = to(2).match(/reset\.html#(\S+)/)[1];
assert.equal(fs.readFileSync(path.join(dir, 'data', 'accounts.json'), 'utf8').includes('old-temp'), false);
assert.equal(fs.readFileSync(path.join(dir, 'data', 'resets.json'), 'utf8').includes(token), false);
assert.equal((await api('POST', '/api/reset', {}, { token, password: 'newpassword1' })).code, 200);
assert.equal((await api('POST', '/api/reset', {}, { token, password: 'again12345' })).code, 400);
ok('password: no clear text in Telegram or files, link works once');

// API: what Vyacheslav sees
const { json: lg } = await api('POST', '/api/login', {}, { login: 'vyacheslav', password: 'newpassword1' });
const H = { 'x-token': lg.token };
const st = (await api('GET', '/api/state', H)).json;
assert.deepEqual(st.tasks.map((t) => t.id), ['T-2002']);
assert.equal(st.log.some((e) => e.private || e.task === 'T-2001'), false);
assert.equal(st.tasks.some((t) => t.reply || t.requesterTg), false);
assert.equal(st.roster.some((a) => !a.name), false);
const org = (await api('GET', '/api/org', H)).json;
assert.deepEqual(Object.keys(org.people), ['vyacheslav']); assert.equal(org.directions.accounting, undefined);
assert.equal(org.full, false);
const { json: lgS } = await api('POST', '/api/login', {}, { login: 'slava', password: 'x' });
assert.ok(lgS.error);
assert.equal((await api('GET', '/api/people', H)).code, 403);
assert.equal((await api('POST', '/api/control', H, { action: 'agent.pause', agent: 'buyer', value: true })).code, 403);
assert.equal((await api('POST', '/api/control', H, { action: 'task.approve', task: 'T-2001' })).code, 404);
ok('API: own branch only, no personal chats of others, no chat ids, closed direction without numbers, owner-only actions');
let book = (await api('GET', '/api/book', H)).json;
assert.equal(book.prices, true); assert.equal(book.tables.quotes.length, 1);
await tell(msg(1, 1, '/revoke vyacheslav prices'));
book = (await api('GET', '/api/book', H)).json;
assert.equal(book.prices, false); assert.equal(book.tables.quotes.length, 0);
assert.equal(JSON.stringify(book).includes('CNY 500'), false); assert.equal(JSON.stringify(book).includes('USD 100'), false);
assert.equal((await api('POST', '/api/book', H, { tables: { projects: [] } })).code, 403);
ok('/api/book: prices and costs only with the «prices» access, upload only with it');
const orgOwner = (await api('GET', '/api/org', { 'x-key': 'k' })).json;
assert.equal(orgOwner.full, true); assert.equal(Object.keys(orgOwner.people).length, 6); assert.ok(orgOwner.directions.accounting.roles.length);
ok('/api/org: employee gets only themselves, owner gets the whole scheme');
const own = (await api('GET', '/api/state', { 'x-key': 'k' })).json;
assert.deepEqual(own.tasks.map((t) => t.id), ['T-2001', 'T-2002', 'T-2003', 'T-2004']); ok('owner key sees all tasks');

// sync journal
sent.length = 0;
await tell(msg(1, 1, '/sync now'));
assert.match(to(1), /коммит abcdef1/); assert.match(to(1), /chat\.txt/);
ok('sync journal: commit, Drive import, next check');

fs.rmSync(dir, { recursive: true, force: true });
console.log('\nВсе проверки пройдены.');
process.exit(0);
