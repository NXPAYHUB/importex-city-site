// Offline test of Женя (Nikita's personal assistant and coordinator) and structured project records from Telegram.
// Run:  node server/test/records.mjs   (Node 22+, free port 8080). Telegram/Claude/GitHub are stubs.
// Public repo: the fixtures use the made-up project KASATKA and a neutral title for the port crane id.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startBot } from './harness.mjs';

const { dir, sent, wait, msg, tell, to, api, ok } = await startBot();
const notes = () => JSON.parse(fs.readFileSync(path.join(dir, 'data', 'project-notes.json'), 'utf8'));
const last = () => notes().at(-1);
const say = async (text) => { sent.length = 0; await tell(msg(1, 1, text)); await wait(300); return to(1); };
const OWNER = { 'x-key': 'k' };

await tell(msg(1, 1, '/bind vyacheslav 2'), msg(1, 1, '/bind slava 4'), msg(1, 1, '/sync now'));

// 1. typed amounts and currencies in one message; nothing mixed together
let r = await say('Касатка: получили КП от Zhoushan Marine — цена 1 200 000 юаней EXW, буксировка 85 000 USD, сертификат 12 000 долларов');
let n = last();
assert.equal(n.project, 'crane-kasatka');
assert.equal(n.text, 'Касатка: получили КП от Zhoushan Marine — цена 1 200 000 юаней EXW, буксировка 85 000 USD, сертификат 12 000 долларов');
assert.equal(n.data.type, 'quote');
const by = Object.fromEntries(n.data.amounts.map((a) => [a.what, a]));
assert.deepEqual([by.object.amount, by.object.currency, by.object.basis], [1200000, 'CNY', 'EXW']);
assert.deepEqual([by.towage.amount, by.towage.currency], [85000, 'USD']);
assert.deepEqual([by.certificate.amount, by.certificate.currency], [12000, 'USD']);
assert.equal(by.object.counterparty, 'Zhoushan Marine');
assert.ok(n.data.amounts.every((a) => a.status === 'получено КП'));
assert.equal(n.private, 'prices'); assert.equal(n.author, 'Никита'); assert.ok(n.at && n.where);
assert.match(r, /Записал в проект/); assert.match(r, /буксировка/); assert.match(r, /дословно/);
ok('typed amounts: object price, towage and certificate kept apart with their own currency, basis and supplier; verbatim text saved');

// 2. «получили КП» is not a confirmed deal
assert.match(n.data.deal, /не подтверждена/);
await say('Касатка: продали? нет, пока только КП 1 100 000 CNY');
assert.match(last().data.deal, /не подтверждена/); assert.equal(last().data.type, 'quote');
ok('a received КП (or a question about a sale) is never stored as a confirmed deal');

// 3. a new quote is a new version; the old one is marked «заменено», history kept
const all = notes().flatMap((x) => (x.data?.amounts || []).map((a) => ({ ...a, note: x.id })));
const objs = all.filter((a) => a.what === 'object');
assert.equal(objs.length, 2);
const old = objs.find((a) => a.amount === 1200000), cur = objs.find((a) => a.amount === 1100000);
assert.equal(old.status, 'заменено'); assert.equal(old.replacedBy, cur.id); assert.ok(old.history.length >= 1);
assert.notEqual(cur.status, 'заменено');
assert.equal(all.find((a) => a.what === 'towage').status, 'получено КП'); // a towage quote is not replaced by an object price
ok('quote versions: the newer object price replaces the older one (status «заменено», history kept), towage untouched');

// 4. ambiguous → ONE short question, the message is held as pending, the answer completes it
const cnt = notes().length;
r = await say('Касатка: цена 900 000');
assert.equal(notes().length, cnt, 'nothing saved before the answer');
assert.equal(r.split('\n').filter((l) => l.trim()).length <= 2, true); assert.match(r, /валют/i); assert.equal((r.match(/\?/g) || []).length, 1);
r = await say('USD');
n = last(); assert.equal(n.text, 'Касатка: цена 900 000'); assert.equal(n.data.amounts[0].currency, 'USD'); assert.equal(n.data.amounts[0].amount, 900000);
r = await say('получили КП 3 500 000 юаней');
assert.match(r, /проект/i); assert.equal((r.match(/\?/g) || []).length, 1);
await say('crane-kasatka');
assert.equal(last().project, 'crane-kasatka'); assert.equal(last().data.amounts[0].currency, 'CNY');
await say('Касатка: стоимость 50 000');
await say('/cancel');
assert.equal(notes().some((x) => x.text === 'Касатка: стоимость 50 000'), false);
ok('ambiguous currency or project → one short question; the original waits as pending and is saved with the answer; /cancel drops it');

// 5. status / next step without amounts; no invented fields
await say('Касатка: статус — ждём сертификат от регистра, следующий шаг запросить буксир');
n = last(); assert.equal(n.data.type, 'status'); assert.deepEqual(n.data.amounts, []); assert.equal(n.data.counterparty ?? null, null);
ok('status message: typed as status, no amounts or counterparty invented');

// 6. Мамонт/MAMONT-class: the port crane id and Cyrillic names link to the card; the card gets the typed amounts
await say('/note crane-mamont буксировка 40 000 USD CFR, со слов пользователя');
n = last(); assert.equal(n.project, 'crane-mamont'); assert.equal(n.data.amounts[0].what, 'towage'); assert.equal(n.data.amounts[0].basis, 'CFR');
let book = (await api('GET', '/api/book', OWNER)).json;
const mam = book.notes.filter((x) => x.project === 'crane-mamont');
assert.ok(mam.some((x) => x.data?.amounts?.some((a) => a.amount === 40000 && a.currency === 'USD')));
const kas = book.notes.filter((x) => x.project === 'crane-kasatka');
assert.ok(kas.filter((x) => x.data?.amounts?.length).length >= 4);
ok('crane card: Telegram amounts reach /api/book for the crane id and the named project (no more «price not found» for Telegram data)');

// 7. old notes imported without a currency get no price
const { parseRecordForTest } = globalThis.__importexTest || {};
if (parseRecordForTest) {
  const p = parseRecordForTest('Касатка: обсуждали 900 000 и срок', { imported: true });
  assert.deepEqual(p.amounts, []);
  const q = parseRecordForTest('Касатка: 900 000 CNY', { imported: true });
  assert.equal(q.amounts[0].currency, 'CNY');
  ok('import of old notes: a bare number never becomes a price; only amounts with a currency are kept');
}

// 8. access: notes with amounts hidden for people without «Цены и КП»
sent.length = 0;
await tell(msg(1, 1, '/accounts'), msg(4, 4, '/password'));
const tk = to(4).match(/reset\.html#(\S+)/)[1];
assert.equal((await api('POST', '/api/reset', {}, { token: tk, password: 'slavapass12' })).code, 200);
const HS = { 'x-token': (await api('POST', '/api/login', {}, { login: 'slava', password: 'slavapass12' })).json.token };
const bS = (await api('GET', '/api/book', HS)).json;
assert.equal(bS.prices, false);
assert.equal(JSON.stringify(bS.notes || []).includes('85000'), false); assert.equal((bS.notes || []).some((x) => x.data?.amounts?.length), false);
sent.length = 0; await tell(msg(4, 4, '/notes касатка'));
assert.doesNotMatch(to(4), /85 000|85000|USD|CNY/);
ok('access: Slava (no «Цены и КП») sees no amounts in /api/book or /notes');
sent.length = 0; await tell(msg(4, 4, 'Касатка: цена 70 000 USD')); await wait(800);
assert.equal(notes().some((x) => x.text === 'Касатка: цена 70 000 USD' && x.data?.amounts?.length && x.author === 'Слава'), true);
assert.doesNotMatch(to(4), /Записал в проект.*70 000/); // only Женя (owner's office DM) parses and confirms
ok('only Женя\'s DM confirms structured records; others are archived as before');

// 9. Женя is the assistant and coordinator: in the chain, the roster and /api/org
const org = (await api('GET', '/api/org', OWNER)).json;
assert.equal(org.people.nikita.assistant.name, 'Женя');
const st = (await api('GET', '/api/state', OWNER)).json;
assert.equal(st.roster.find((a) => a.id === 'office').name, 'Женя');
sent.length = 0; await tell(msg(1, 1, 'Найди фильтры для двигателя')); await wait(900);
assert.match(to(1), /Женя \(ассистент Никита\)/);
ok('Женя: the office bot persona and Nikita\'s assistant; shown in the task chain, roster and /api/org');

fs.rmSync(dir, { recursive: true, force: true });
console.log('\nВсе проверки пройдены.');
process.exit(0);
