// UI check of the «Команды» section and hidden prices in the city, end to end: the real bot.mjs (with stubbed
// Telegram/Claude/OpenAI/GitHub) serves /api/org and /api/book, the built city from this repo is served locally,
// and Chromium opens it as different people. Nothing leaves the machine.
//   node server/test/ui-org.mjs [folder-for-screenshots]
// Needs Playwright with Chromium (require('playwright')) and free ports 8080 and 5173.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { startBot } from './harness.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const shots = process.argv[2] || null;
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const { tell, to, wait, msg, api, ok, sent } = await startBot();

// org and tasks, as in Telegram
await tell(msg(1, 1, '/sync now'));
await tell(msg(1, 1, '/bind vyacheslav 2'), msg(1, 1, '/bind larisa 3'), msg(1, 1, '/bind slava 4'), msg(1, 1, '/bind emilia 5'), msg(1, 1, '/setmanager slava nikita'));
await tell(msg(4, 4, 'Найди фильтры для двигателя Cummins')); await wait(800);
await tell(msg(2, 2, 'сверка счёт за ноябрь')); await wait(800);
// each person sets a password through the one-time link and signs in
const tokens = {};
for (const [login, chat] of [['vyacheslav', 2], ['larisa', 3], ['slava', 4]]) {
  sent.length = 0;
  await tell(msg(chat, chat, '/password'));
  const token = to(chat).match(/reset\.html#(\S+)/)[1];
  assert.equal((await api('POST', '/api/reset', {}, { token, password: `pass-${login}-123` })).code, 200);
  tokens[login] = (await api('POST', '/api/login', {}, { login, password: `pass-${login}-123` })).json.token;
}

// static server for the built city (index.html + assets of this repo)
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.glb': 'model/gltf-binary', '.txt': 'text/plain' };
const web = http.createServer((req, res) => {
  const p = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.statusCode = 404; return res.end(); }
  res.setHeader('content-type', TYPES[path.extname(p)] || 'application/octet-stream');
  fs.createReadStream(p).pipe(res);
}).listen(5173, '127.0.0.1');

const browser = await chromium.launch();
async function open(who, storage, route = 'org') {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: shots ? 2 : 1, serviceWorkers: 'block' });
  await ctx.addInitScript((s) => { for (const [k, v] of Object.entries(s)) localStorage.setItem(k, JSON.stringify(v)); }, storage);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:5173/index.html?lite=1#${route}`);
  return { page, ctx, errors };
}
const session = (login) => ({ 'importex-session': { api: 'http://127.0.0.1:8080', token: tokens[login], name: login, mustChange: false } });
// tree = the org structure; list = the task list (a task in your direction shows who asked, by name)
const settle = async (page) => { await page.waitForSelector('#loader.done', { timeout: 30000 }); await page.waitForTimeout(800); await page.evaluate(() => { window.scrollTo(0, 0); document.querySelectorAll('#view-org, #view-org *').forEach((e) => { if (e.scrollTop) e.scrollTop = 0; }); }); };
const orgText = async (page) => { await page.locator('#view-org .og-person').first().waitFor({ timeout: 20000 }); return (await page.locator('#og-tree').innerText()) + '\n' + (await page.locator('#og-src').innerText()); };
const listText = (page) => page.locator('#og-list').innerText();

// owner (cabinet key): the whole scheme, accounting included
{
  const { page, ctx, errors } = await open('owner', { 'importex-cabinet': { api: 'http://127.0.0.1:8080', k: 'k' } });
  const t = await orgText(page);
  for (const n of ['Никита', 'Вячеслав', 'Лариса', 'Эмилия', 'Слава', 'Витя', 'Бухгалтерия', 'Снабжение ЭКВИТ', 'AI · бухгалтер-аналитик']) assert.ok(t.includes(n), `owner sees ${n}`);
  assert.match(t, /Вся схема/);
  assert.ok(await page.locator('.hud-nav button[data-view="org"]').isVisible());
  await page.locator('.og-dir', { hasText: 'Снабжение ЭКВИТ' }).first().click();
  assert.match(await page.locator('#og-list').innerText(), /T-2001/);
  if (shots) { await settle(page); await page.screenshot({ path: path.join(shots, 'komandy-vladelec.png') }); }
  assert.deepEqual(errors.filter((e) => /org|Команды/.test(e)), []);
  await ctx.close(); ok('UI owner: whole org, accounting, nav button «Команды», click filters tasks');
}
// Larisa: her accounting branch with roles and the task; nobody else's branch
{
  const { page, ctx } = await open('larisa', session('larisa'));
  const t = await orgText(page);
  assert.match(t, /Бухгалтерия/); assert.match(t, /закрытое/i); assert.match(t, /AI · бухгалтер-аналитик/); assert.match(await listText(page), /T-2002/);
  for (const n of ['Эмилия', 'Вячеслав', 'Слава', 'Витя', 'Снабжение ЭКВИТ']) assert.ok(!t.includes(n), `Larisa must not see ${n}`);
  await ctx.close(); ok('UI Larisa: closed accounting branch visible to its manager only');
}
// Vyacheslav: only himself and his own task, no accounting direction, no other people
{
  const { page, ctx } = await open('vyacheslav', session('vyacheslav'));
  const t = await orgText(page);
  assert.match(t, /Ваша ветка/); assert.match(await listText(page), /T-2002/);
  assert.match(await listText(page), /T-2001/); assert.match(await listText(page), /маршрут «Заявка из Китая»: Никита \+ Эмилия → Вячеслав/);
  assert.match(t, /Никита/); assert.match(t, /Эмилия/); assert.match(t, /Снабжение ЭКВИТ/); assert.match(t, /сотрудники: Эмилия/); assert.match(t, /внутренние исполнители/i); assert.match(t, /Елена/); assert.match(t, /Чэнь Цзин/);
  for (const n of ['Лариса', 'Слава', 'Витя', 'AI · бухгалтер-аналитик', 'Бухгалтерия']) assert.ok(!t.includes(n), `Vyacheslav must not see ${n}`);
  if (shots) { await settle(page); await page.screenshot({ path: path.join(shots, 'komandy-sotrudnik.png') }); }
  await ctx.close(); ok('UI Vyacheslav: under Nikita, head of supply (staff Emilia, internal AI roles Елена, Игорь, Чэнь Цзин), China route shown, accounting hidden');
}
// Slava: his manager above, the ЭКВИТ direction where his task is, no accounting; projects without prices
{
  const { page, ctx } = await open('slava', session('slava'));
  const t = await orgText(page);
  assert.match(t, /Никита/); assert.match(t, /Снабжение ЭКВИТ/); assert.match(await listText(page), /T-2001/);
  assert.doesNotMatch(await listText(page), /T-2002/);
  assert.match(t, /руководитель: Вячеслав/);
  for (const n of ['Бухгалтерия', 'Лариса', 'Витя', 'бухгалтер']) assert.ok(!t.includes(n), `Slava must not see ${n}`);
  await page.evaluate(() => { location.hash = '#projects'; });
  await page.locator('#pj-src').filter({ hasText: /скрыты|снимок|не подключён/ }).waitFor({ timeout: 20000 });
  const src = await page.locator('#pj-src').innerText();
  assert.match(src, /Цены и КП скрыты/);
  assert.equal((await page.locator('#view-projects').innerText()).includes('500'), false);
  await ctx.close(); ok('UI Slava: manager + ЭКВИТ task, no accounting; projects say prices are hidden and show none');
}
// 3D city: a click on a project's vessel (the floating crane, pid crane-mamont) and on its label opens the project card,
// and the card shows the Telegram archive of that project
await tell(msg(5, 5, 'crane-mamont: верфь прислала акт осмотра крана')); await wait(800);
{
  const { page, ctx, errors } = await open('owner', { 'importex-cabinet': { api: 'http://127.0.0.1:8080', k: 'k' } }, 'city');
  await page.goto('http://127.0.0.1:5173/index.html?lite=1&zone=fleet#city');
  await page.waitForSelector('#loader.done', { timeout: 60000 }); await page.waitForTimeout(3000);
  const modal = page.locator('.vmodal:not([hidden])');
  // the 3D model itself
  let pt = null;
  for (let i = 0; i < 20 && !(pt && pt.front && pt.x > 0 && pt.x < 1440 && pt.y > 0 && pt.y < 1000); i++) { pt = await page.evaluate(() => window.__cityProbe?.projectPoint('crane-mamont')); await page.waitForTimeout(300); }
  assert.ok(pt && pt.front, 'crane is on screen');
  await page.evaluate(({ x, y }) => { const c = window.__cityProbe.canvas(); for (const type of ['pointerdown', 'pointerup']) c.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, bubbles: true, pointerId: 1, isPrimary: true })); }, pt);
  await modal.waitFor({ timeout: 10000 });
  let card = await modal.innerText();
  assert.match(card, /Плавкран \(тестовая запись\)/); assert.match(card, /Архив Telegram · 2/); assert.match(card, /ответ бота, не проверенный факт/); assert.match(card, /верфь прислала акт осмотра крана/); assert.match(card, /Эмилия/);
  if (shots) await page.screenshot({ path: path.join(shots, 'gorod-plavkran.png') });
  await page.evaluate(() => document.querySelectorAll('.vmodal').forEach((m) => { m.hidden = true; }));
  // the label above it
  await page.evaluate(() => document.querySelector('.plabel[data-pid="crane-mamont"]').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
  await modal.waitFor({ timeout: 10000 });
  assert.match(await modal.innerText(), /Плавкран \(тестовая запись\)/);
  assert.deepEqual(errors, []);
  await ctx.close(); ok('UI city: a click on the crane model and on its label opens the project card with its Telegram archive');
}
// One project card from every section, with the typed Telegram records written through Женя, and live refresh
sent.length = 0;
await tell(msg(1, 1, 'crane-mamont: получили КП от Zhoushan Marine — буксировка 40 000 USD CFR, сертификат 9 000 USD')); await wait(500);
assert.match(to(1), /Записал в проект «Плавкран \(тестовая запись\)»/);
await tell(msg(1, 1, 'crane-mamont: запроси у регистра сертификат на кран')); await wait(1200);
{
  const { page, ctx, errors } = await open('owner', { 'importex-cabinet': { api: 'http://127.0.0.1:8080', k: 'k' } }, 'projects');
  await page.waitForSelector('#loader.done', { timeout: 60000 });
  const modal = page.locator('.vmodal:not([hidden])');
  const close = () => page.evaluate(() => document.querySelectorAll('.vmodal').forEach((m) => { m.hidden = true; }));
  const checkCard = async (from) => {
    await modal.waitFor({ timeout: 10000 });
    const c = await modal.innerText();
    assert.match(c, /Плавкран \(тестовая запись\)/, from); assert.match(c, /Суммы и предложения из Telegram/, from);
    assert.match(c, /Буксировка[\s\S]*40\s000 USD[\s\S]*CFR/, from); assert.match(c, /Сертификат[\s\S]*9\s000 USD/, from);
    assert.match(c, /получено КП/, from); assert.match(c, /Никита/, from); assert.doesNotMatch(c, /Цен пока нет/, from);
    assert.match(c, /сделка: не подтверждена/, from);
    await close();
  };
  await page.locator('#view-projects .prow[data-pid="crane-mamont"]').click(); await checkCard('Проекты');
  assert.match(await page.locator('#view-projects .prow[data-pid="crane-mamont"]').innerText(), /2 из Telegram/);
  if (shots) { await page.locator('#view-projects .prow[data-pid="crane-mamont"]').click(); await modal.waitFor(); await page.screenshot({ path: path.join(shots, 'kartochka-telegram.png') }); await close(); }
  await page.evaluate(() => { location.hash = '#history'; });
  await page.locator('#view-history tr[data-pid="crane-mamont"]').first().waitFor({ timeout: 20000 });
  assert.match(await page.locator('#view-history').innerText(), /Telegram \(Женя\)/);
  await page.locator('#view-history tr[data-pid="crane-mamont"]').first().click(); await checkCard('История');
  for (const [route, sel] of [['fleet', '#view-fleet [data-pid="crane-mamont"]'], ['procurement', '#view-procurement a[data-pid="crane-mamont"]']]) {
    await page.evaluate((r) => { location.hash = '#' + r; }, route); await page.waitForTimeout(1500);
    console.log(`     ${route}: ${(await page.locator(sel).count()) ? 'клик по записи в разделе' : 'проекта нет в этом разделе, карточка открыта событием importex:project'}`);
    if (await page.locator(sel).count()) { await page.locator(sel).first().click(); await checkCard(route); }
    else await page.evaluate(() => window.dispatchEvent(new CustomEvent('importex:project', { detail: 'crane-mamont' }))).then(() => checkCard(route + ' (event)'));
  }
  await page.evaluate(() => { location.hash = '#tasks'; });
  await page.locator('#cc-queue .qrow').first().waitFor({ timeout: 20000 });
  const q = page.locator('#cc-queue .qrow', { hasText: 'сертификат' });
  await q.first().click();
  await page.locator('#cc-draft [data-project-card="crane-mamont"]').click(); await checkCard('Задачи');
  // live refresh: a newer towage quote arrives while the card is open
  await page.evaluate(() => window.__openProject('crane-mamont')); await modal.waitFor();
  await tell(msg(1, 1, 'crane-mamont: новое КП Zhoushan Marine — буксировка 38 000 USD CFR')); await wait(500);
  await page.evaluate(() => window.__refreshRegistry());
  await page.waitForFunction(() => /38\s000 USD/.test(document.querySelector('.vmodal:not([hidden])')?.innerText || ''), null, { timeout: 10000 });
  const c2 = await modal.innerText();
  assert.match(c2, /заменено/); assert.match(c2, /есть более новая версия/); assert.match(c2, /40\s000 USD/);
  // Женя in the city
  await close(); await page.evaluate(() => { location.hash = '#org'; });
  assert.match(await orgText(page), /Женя — личный ассистент и координатор/);
  assert.deepEqual(errors, []);
  await ctx.close(); ok('UI card: Проекты, История, Флот, Закупки and Задачи open the same card with typed Telegram amounts; it refreshes on a new quote; Женя shown');
}
// Slava has no «Цены и КП»: the card opens, without any amounts
{
  const { page, ctx } = await open('slava', session('slava'), 'projects');
  await page.waitForSelector('#loader.done', { timeout: 60000 }); await page.waitForTimeout(1000);
  await page.evaluate(() => window.__openProject('crane-mamont'));
  const modal = page.locator('.vmodal:not([hidden])'); await modal.waitFor({ timeout: 10000 });
  const c = await modal.innerText();
  assert.doesNotMatch(c, /Суммы и предложения из Telegram|40\s000|38\s000|9\s000/);
  await ctx.close(); ok('UI Slava: the same card without Telegram amounts (no «Цены и КП»)');
}
await browser.close(); web.close();
console.log('\nВсе проверки интерфейса пройдены.');
process.exit(0);
