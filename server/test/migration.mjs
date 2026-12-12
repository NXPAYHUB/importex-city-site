// Migration check on data shaped like production after PR #2 (e248b09): Emilia under Vyacheslav, supply migration done.
//   node server/test/migration.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startBot } from './harness.mjs';

const P = (name, manager, note, spaces = []) => ({ name, tg: null, manager, note, spaces });
const people = {
  nikita: P('Никита', null, 'владелец, Китай и управление', ['accounting', 'management', 'hr', 'prices']),
  vyacheslav: P('Вячеслав', null, 'главный по снабжению со стороны России («Альянс»): приём заявок и координация', ['prices']),
  larisa: P('Лариса', null, 'главный бухгалтер', ['prices']),
  emilia: P('Эмилия', 'vyacheslav', 'снабжение в Китае: поиск поставщиков, закупка запчастей и деталей, заявки', ['prices']),
  slava: P('Слава', 'larisa', 'моя заметка о Славе'), // hand-set by the owner: must stay
  vitya: P('Витя', null, 'сотрудник в Китае')
};
const org = { directions: { equit: { name: 'Снабжение ЭКВИТ (запчасти, закупки)', manager: 'vyacheslav', staff: ['emilia'], bot: 'equit' }, ships: { name: 'Суда', manager: 'nikita', bot: 'ships' } }, migrations: { supply: 'x', prices: 'x' } };
const { dir } = await startBot({ 'people.json': people, 'org.json': org });
const pj = JSON.parse(fs.readFileSync(path.join(dir, 'data', 'people.json'), 'utf8'));
const oj = JSON.parse(fs.readFileSync(path.join(dir, 'data', 'org.json'), 'utf8'));
assert.equal(pj.emilia.manager, 'nikita'); assert.equal(pj.vyacheslav.manager, 'nikita');
assert.equal(pj.slava.manager, 'larisa'); assert.equal(pj.slava.note, 'моя заметка о Славе');
assert.match(pj.vyacheslav.note, /заявки из РФ/); assert.match(pj.larisa.note, /бухгалтер в РФ/);
assert.equal(oj.directions.equit.manager, 'vyacheslav'); assert.equal(oj.directions.ships.manager, 'nikita');
assert.deepEqual(Object.keys(pj).filter((l) => pj[l].spaces.includes('prices')).sort(), ['emilia', 'larisa', 'nikita', 'vyacheslav']);
assert.match(oj.migrations.managers2, /vyacheslav→nikita, emilia→nikita/);
assert.ok(oj.routes.ru && oj.routes.cn && oj.routes.kp);
console.log('ok   migration: Vyacheslav and Emilia → Nikita, hand-set manager and note kept, equit and ships managers kept, prices list unchanged, routes added');
fs.rmSync(dir, { recursive: true, force: true });
console.log('\nМиграция проверена.');
process.exit(0);
