// Offline test of the role runtime (Agency Agents + Importex roles through Женя). NOT RUN YET (Nikita: no test runs
// in this stage). Run later:  node server/test/roles.mjs   (Node 22+, free port 8080; Telegram/Claude are stubs)
import assert from 'node:assert/strict';
import { startBot } from './harness.mjs';

const { sent, prompts, wait, msg, tell, to, api, ok } = await startBot();
await tell(msg(1, 1, '/bind emilia 5'), msg(1, 1, '/sync now'));

// inventory
sent.length = 0; await tell(msg(1, 1, '/roles'));
assert.match(to(1), /Ролей: 292/); assert.match(to(1), /Importex 9/);
sent.length = 0; await tell(msg(1, 1, '/roles sales'));
assert.match(to(1), /Отдел Продажи/); assert.match(to(1), /pipeline-analyst/);
ok('inventory: /roles shows 292 roles by division; /roles <division> lists them');

// explicit role by id: only that role's prompt is sent, with the Importex rules on top
prompts.length = 0; sent.length = 0;
await tell(msg(1, 1, '/role supply-chain-strategist найди поставщиков фильтров для Cummins NTA-855')); await wait(1500);
assert.match(to(1), /Роль \(по имени роли\): Supply Chain Strategist/);
const roleCalls = prompts.filter((p) => p.sys.includes('--- Роль ---'));
assert.ok(roleCalls.length >= 1); assert.ok(roleCalls[0].sys.includes('Supply Chain Strategist Agent')); assert.ok(roleCalls[0].sys.includes('ничего не отправляешь наружу'));
assert.equal(prompts.some((p) => p.sys.includes('Proposal Strategist') && p.sys.includes('--- Роль ---')), false);
ok('/role id: one role prompt loaded and run inside the Importex rules; no other role prompts sent');

// natural request through Женя with a target person
sent.length = 0;
await tell(msg(1, 1, 'дай Эмилии агента по закупке в Китае: подбери поставщиков фильтров')); await wait(1500);
assert.match(to(1), /Ответственный: Эмилия/);
const st = (await api('GET', '/api/state', { 'x-key': 'k' })).json;
const t = st.tasks.find((x) => x.roles?.length && x.owner === 'emilia');
assert.ok(t); assert.ok(t.roleRun?.roles?.length);
ok('«дай Эмилии агента по закупке в Китае»: role chosen by meaning, Emilia is responsible, task keeps role, source and status');

const cat = (await api('GET', '/api/roles', { 'x-key': 'k' })).json;
assert.equal(cat.roles.length, 292);
ok('/api/roles: catalog for the city');
process.exit(0);
