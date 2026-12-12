// Offline smoke test of bot.mjs: Telegram, Claude and GitHub are replaced by stubs, nothing leaves the machine.
// Run from anywhere:  node server/test/smoke.mjs   (needs Node 22+ and free port 8080 on 127.0.0.1)
// It copies bot.mjs into a temporary folder with a fake .env and checks people, org tree, queue, closed
// spaces, report routing, password links and what the API shows to whom.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startBot } from './harness.mjs';

const { dir, sent, prompts, gptCalls, wait, msg, tell, to, api, ok } = await startBot();

// people and org config (owner = Telegram 1)
await tell(msg(1, 1, '/bind vyacheslav 2'), msg(1, 1, '/bind larisa 3'), msg(1, 1, '/bind slava 4'), msg(1, 1, '/bind emilia 5'), msg(1, 1, '/setmanager slava nikita'));
await tell(msg(1, 1, '/sync now'));
sent.length = 0;
await tell(msg(1, 1, '/org'));
assert.match(to(1), /Слава \[slava\]/); assert.match(to(1), /Бухгалтерия \[accounting\] \(закрытое\)/); assert.match(to(1), /AI · руководитель PR/);
ok('org tree: people, directions, unnamed AI roles');
const pj = JSON.parse(fs.readFileSync(path.join(dir, 'data', 'people.json'), 'utf8'));
assert.deepEqual(Object.keys(pj).filter((l) => pj[l].spaces.includes('prices')).sort(), ['emilia', 'larisa', 'nikita', 'vyacheslav']);
assert.equal(pj.emilia.manager, 'nikita'); assert.equal(pj.vyacheslav.manager, 'nikita'); assert.equal(pj.larisa.manager, null);
assert.match(pj.vyacheslav.note, /принимает заявки из РФ и передаёт Никите/); assert.match(pj.emilia.note, /поставщики и закупки в Китае/); assert.match(pj.larisa.note, /бухгалтер в РФ/);
const oj = JSON.parse(fs.readFileSync(path.join(dir, 'data', 'org.json'), 'utf8'));
assert.equal(oj.directions.equit.manager, 'vyacheslav'); assert.deepEqual(['ships', 'pr', 'crm', 'it'].map((k) => oj.directions[k].manager), [null, null, null, null]);
ok('defaults: «Цены и КП» for Nikita, Vyacheslav, Emilia, Larisa; Vyacheslav and Emilia report to Nikita; equit under Vyacheslav; no other heads appointed');
await tell(msg(1, 1, '/setmanager nikita slava'));
assert.match(to(1), /круг/); ok('manager cycle refused');

// delegation and reports up
sent.length = 0;
await tell(msg(4, 4, 'Найди фильтры для двигателя')); await wait(800);
assert.match(to(4), /T-2001 · ассистент Слава → Снабжение ЭКВИТ.*Елена.* → Чэнь Цзин/s);
assert.match(to(5), /T-2001 .*Итог/s); assert.match(to(1), /T-2001 .*Итог/s);
ok('task: assistant → direction lead → specialist; summary to direction manager and to the requester\'s manager');
assert.match(to(2), /T-2001 · Снабжение ЭКВИТ.*Итог/s);
assert.doesNotMatch(to(3), /T-2001/);
assert.match(to(5), /Маршрут «Заявка из Китая»: \[Никита \+ Эмилия\] → Вячеслав/); assert.match(to(5), /\/pass T-2001/);
ok('supply request from the China side (Slava): Nikita + Emilia hold it first, Vyacheslav gets the summary as head of supply, Larisa nothing');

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
assert.doesNotMatch(to(5), /Лариса|Слава \[|Витя|Бухгалтерия/); assert.match(to(5), /Снабжение ЭКВИТ/);
assert.match(to(5), /Ваши руководители: Никита/); assert.match(to(5), /сотрудники: Эмилия/);
assert.match(to(4), /Ваши руководители: Никита/); assert.doesNotMatch(to(4), /Лариса|Эмилия \[|Витя/);
assert.match(to(2), /Ваши руководители: Никита/); assert.match(to(2), /сверка/);
assert.doesNotMatch(to(2), /Лариса \[|Слава \[|Витя/);
assert.doesNotMatch(to(2), /Эмилия \[emilia\]/); assert.match(to(2), /сотрудники: Эмилия/); assert.match(to(2), /▸ Снабжение ЭКВИТ/); assert.match(to(2), /внутренние исполнители.*★ Елена.*Игорь.*Чэнь Цзин/s);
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
assert.match(to(2), /T-2004 · Снабжение ЭКВИТ.*Итог/s); assert.doesNotMatch(to(3), /T-2004/);
ok('supply report (Emilia): Vyacheslav as head of supply gets the summary');

// passwords: never shown to the owner, one-time link to the person's own chat
sent.length = 0;
await tell(msg(1, 1, '/accounts'), msg(1, 1, '/resetpass larisa'), msg(2, 2, '/password'));
assert.doesNotMatch(to(1), /reset\.html|old-temp/); assert.match(to(3), /reset\.html#/);
const token = to(2).match(/reset\.html#(\S+)/)[1], tokenL = to(3).match(/reset\.html#(\S+)/)[1];
assert.equal(fs.readFileSync(path.join(dir, 'data', 'accounts.json'), 'utf8').includes('old-temp'), false);
assert.equal(fs.readFileSync(path.join(dir, 'data', 'resets.json'), 'utf8').includes(token), false);
assert.equal((await api('POST', '/api/reset', {}, { token, password: 'newpassword1' })).code, 200);
assert.equal((await api('POST', '/api/reset', {}, { token, password: 'again12345' })).code, 400);
ok('password: no clear text in Telegram or files, link works once');
assert.equal((await api('POST', '/api/reset', {}, { token: tokenL, password: 'larisapass1' })).code, 200);

// API: what Larisa (accounting only) and Vyacheslav (head of supply) see
const HL = { 'x-token': (await api('POST', '/api/login', {}, { login: 'larisa', password: 'larisapass1' })).json.token };
const stL = (await api('GET', '/api/state', HL)).json;
assert.deepEqual(stL.tasks.map((t) => t.id), ['T-2002']);
assert.equal(stL.log.some((e) => e.private || e.task === 'T-2001'), false);
const orgL = (await api('GET', '/api/org', HL)).json;
assert.deepEqual(Object.keys(orgL.people), ['larisa']); assert.ok(orgL.directions.accounting); assert.equal(orgL.directions.equit, undefined);
const { json: lg } = await api('POST', '/api/login', {}, { login: 'vyacheslav', password: 'newpassword1' });
const H = { 'x-token': lg.token };
const st = (await api('GET', '/api/state', H)).json;
assert.deepEqual(st.tasks.map((t) => t.id), ['T-2001', 'T-2002', 'T-2003', 'T-2004']);
assert.equal(st.log.some((e) => e.private), false);
assert.equal(st.tasks.some((t) => t.reply || t.requesterTg), false);
assert.equal(st.roster.some((a) => !a.name), false);
const org = (await api('GET', '/api/org', H)).json;
assert.deepEqual(Object.keys(org.people).sort(), ['nikita', 'vyacheslav']); assert.equal(org.people.vyacheslav.manager, 'nikita');
assert.equal(org.directions.equit.manager, 'vyacheslav'); assert.deepEqual(org.directions.equit.staff, ['Эмилия']);
assert.deepEqual(org.directions.equit.roles.filter((r) => ['equit', 'intake', 'buyer'].includes(r.id)).map((r) => r.name), ['Елена', 'Игорь', 'Чэнь Цзин']);
assert.equal(org.directions.accounting, undefined);
assert.equal(org.full, false);
const { json: lgS } = await api('POST', '/api/login', {}, { login: 'slava', password: 'x' });
assert.ok(lgS.error);
assert.equal((await api('GET', '/api/people', H)).code, 403);
assert.equal((await api('POST', '/api/control', H, { action: 'agent.pause', agent: 'buyer', value: true })).code, 403);
assert.equal((await api('POST', '/api/control', HL, { action: 'task.approve', task: 'T-2001' })).code, 404);
ok('API: Larisa sees accounting only; Vyacheslav sees supply (staff Emilia) and his manager Nikita, not accounting structure; no chat ids, owner-only actions');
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

// hand-off routes: Russia → Vyacheslav → Nikita; China → Nikita + Emilia → Vyacheslav; КП → Vyacheslav → Nikita → Larisa
sent.length = 0;
await tell(msg(2, 2, 'Найди фильтры для катера, заявка от клиента')); await wait(800); // T-2005, Vyacheslav, supply
assert.match(to(2), /T-2005.*Маршрут «Заявка из РФ»: \[Вячеслав\] → Никита/s); assert.match(to(2), /\/pass T-2005/);
await tell(msg(5, 5, '/pass T-2005'));
assert.match(to(5), /сейчас у: Вячеслав|Не нашёл/);
sent.length = 0;
await tell(msg(2, 2, '/pass T-2005 клиент ждёт до пятницы'));
assert.match(to(2), /T-2005 передана: Вячеслав → \[Никита\]/);
assert.match(to(1), /T-2005 передано от Вячеслав: «клиент ждёт до пятницы»/); assert.match(to(1), /Это последний этап. Закрыть: \/done T-2005/);
await tell(msg(2, 2, '/pass T-2005'));
assert.match(to(2), /сейчас у: Никита/);
ok('route Russia: Vyacheslav gets it first, /pass hands it to Nikita, only the current stage can pass');

sent.length = 0;
await tell(msg(5, 5, 'Найди фильтры у поставщиков в Китае')); await wait(800); // T-2006, Emilia
assert.match(to(5), /T-2006.*\[Никита \+ Эмилия\] → Вячеслав/s); assert.match(to(1), /T-2006.*\/pass T-2006/s);
sent.length = 0;
await tell(msg(1, 1, '/pass T-2006 КП готово, цена в отчёте'));
assert.match(to(2), /T-2006 передано от Никита/); assert.match(to(2), /Это последний этап/);
assert.match(to(5), /T-2006: передано дальше — Никита \+ Эмилия → \[Вячеслав\]/);
ok('route China: Nikita + Emilia hold it, the result goes to Vyacheslav');

sent.length = 0;
await tell(msg(1, 1, '#кп подготовь КП на ремонт двигателя')); await wait(800); // T-2007, from Nikita
assert.match(to(1), /T-2007.*Маршрут «КП»: \[Вячеслав\] → Никита → Лариса/s); assert.match(to(2), /T-2007.*\/pass T-2007/s);
await tell(msg(3, 3, '/branch T-2007'));
assert.match(to(3), /Не нашёл задачу/);
sent.length = 0;
await tell(msg(2, 2, '/pass T-2007'));
assert.match(to(1), /T-2007 передано от Вячеслав/); assert.doesNotMatch(to(3), /T-2007/);
await tell(msg(1, 1, '/pass T-2007 в бухгалтерию'));
assert.match(to(3), /T-2007 передано от Никита: «в бухгалтерию»/); assert.match(to(3), /Это последний этап/);
sent.length = 0;
await tell(msg(3, 3, '/branch T-2007'), msg(3, 3, '/done T-2007'));
assert.match(to(3), /Вячеслав → Никита → \[Лариса\]/); assert.match(to(3), /T-2007 закрыта/);
ok('route КП: Vyacheslav first, then Nikita, then Larisa (accounting); Larisa sees it only once it reaches her and closes it');

sent.length = 0;
await tell(msg(2, 2, 'Сделай коммерческое предложение по буксиру')); await wait(800); // T-2008, КП from Vyacheslav
assert.match(to(2), /T-2008.*Маршрут «КП»: \[Вячеслав\]/s);
await tell(msg(4, 4, 'Сделай КП по буксиру')); await wait(800); // T-2009, Slava: КП only from Nikita or Vyacheslav
assert.doesNotMatch(to(4), /T-2009.*Маршрут/s);
const routes = (await api('GET', '/api/org', { 'x-key': 'k' })).json.tasks.filter((t) => t.route).map((t) => `${t.id}:${t.route.name}:${t.route.stage}`);
assert.deepEqual(routes, ['T-2001:Заявка из Китая:0', 'T-2003:Заявка из Китая:0', 'T-2004:Заявка из Китая:0', 'T-2005:Заявка из РФ:1', 'T-2006:Заявка из Китая:1', 'T-2007:КП:2', 'T-2008:КП:0']);
ok('КП route only for КП from Nikita or Vyacheslav; /api/org shows route and stage');

// project archive from Telegram: named messages are kept verbatim with date, author, bot and source
const before = sent.length; sent.length = 0;
prompts.length = 0;
await tell(msg(5, 5, 'По Касатке: верфь прислала новые чертежи стрелы, проверить грузоподъёмность')); await wait(800);
let notesFile = () => JSON.parse(fs.readFileSync(path.join(dir, 'data', 'project-notes.json'), 'utf8'));
let n = notesFile().filter((x) => x.project === 'crane-kasatka');
assert.equal(n[0].text, 'По Касатке: верфь прислала новые чертежи стрелы, проверить грузоподъёмность');
assert.equal(n[0].author, 'Эмилия'); assert.equal(n[0].login, 'emilia'); assert.equal(n[0].source, 'telegram'); assert.equal(n[0].where, 'личка с ботом'); assert.match(n[0].link, /KASATK/); assert.ok(Date.parse(n[0].at));
assert.ok(n.some((x) => x.kind === 'answer' && x.task && /\(бот\)/.test(x.author)));
assert.ok(prompts.some((x) => x.sys.includes('Плавкран KASATKA') && x.sys.includes('Архив Telegram')));
ok('archive: «Касатке» in Cyrillic links to the KASATKA project; original text, date, author, bot and source kept; bot answer stored as an answer; agent sees the project');
await tell(msg(-100, 2, 'KASATKA: клиент спрашивает срок поставки')); await wait(800);
await tell(msg(5, 5, 'Найди фильтры для катера, срочно')); await wait(800);
n = notesFile().filter((x) => x.kind !== 'answer');
assert.ok(n.some((x) => x.where === 'группа «Офис Импортекс»' && x.author === 'Вячеслав' && x.text === 'KASATKA: клиент спрашивает срок поставки'));
assert.equal(n.some((x) => /катера/.test(x.text)), false);
ok('archive: group message linked by name; a message without a project name is not archived');
sent.length = 0;
await tell(msg(5, 5, '/note crane-kasatka Касатка: аванс 2 000 USD получен 12.12'), msg(4, 4, '/notes касатка'), msg(5, 5, '/notes касатка'));
assert.match(to(5), /Записал в архив проекта/);
assert.doesNotMatch(to(4), /2 000 USD/); assert.match(to(4), /верфь прислала новые чертежи/);
assert.match(to(5), /2 000 USD/);
const bkL = (await api('GET', '/api/book', HL)).json;
assert.ok(bkL.notes.some((x) => /2 000 USD/.test(x.text)));
const bkV = (await api('GET', '/api/book', H)).json; // Vyacheslav lost «Цены и КП» above
assert.ok(bkV.notes.length > 0); assert.equal(bkV.notes.some((x) => /USD/.test(x.text)), false);
ok('archive: /note and /notes; notes with amounts only for people with «Цены и КП» (Telegram and /api/book)');
await tell(msg(1, 1, '/archive off'));
const cnt = notesFile().length;
await tell(msg(5, 5, 'Касатка: ещё одно сообщение')); await wait(800);
assert.equal(notesFile().length, cnt);
await tell(msg(1, 1, '/archive on'));
assert.ok(sent.every((x) => [1, 2, 3, 4, 5, -100].includes(x.chat_id)));
ok('archive: owner can switch it off; nothing is sent outside the known chats');

// sync journal
sent.length = 0;
await tell(msg(1, 1, '/sync now'));
assert.match(to(1), /коммит abcdef1/); assert.match(to(1), /chat\.txt/);
ok('sync journal: commit, Drive import, next check');

fs.rmSync(dir, { recursive: true, force: true });
console.log('\nВсе проверки пройдены.');
process.exit(0);
