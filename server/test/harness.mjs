// Shared test harness: starts bot.mjs from a temporary copy with a fake .env; Telegram, Claude, OpenAI and
// GitHub are stubs, nothing leaves the machine. Used by smoke.mjs (API and Telegram) and ui-org.mjs (city UI).
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

export async function startBot(seed = {}) {
  const here = path.dirname(new URL(import.meta.url).pathname);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'importex-bot-'));
  fs.copyFileSync(path.join(here, '..', 'bot.mjs'), path.join(dir, 'bot.mjs'));
  fs.copyFileSync(path.join(here, '..', 'roles.json'), path.join(dir, 'roles.json')); // role catalog; prompts from the repo
  process.env.IMPORTEX_ROLES_DIR = path.join(here, '..', '..', '.claude', 'agents');
  fs.writeFileSync(path.join(dir, '.env'), 'TG_OFFICE=o\nTG_SHIPS=s\nTG_EQUIT=e\nANTHROPIC_API_KEY=sk-ant-test\nBOOK_GITHUB_TOKEN=github_pat_test\nOPENAI_API_KEY=sk-test-openai\n');
  fs.mkdirSync(path.join(dir, 'data'));
  for (const [f, v] of Object.entries(seed)) fs.writeFileSync(path.join(dir, 'data', f), JSON.stringify(v));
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
      projects: [{ id: 'filters', title: 'Фильтры двигателя Cummins', status: 'КП', price_history: 'CNY 500 за комплект', source: 'xlsx', source_date: '2026-12-01' },
        // test records only: the id of the crane in the 3D port, a made-up title; and a made-up named project for the archive
        { id: 'crane-mamont', title: 'Плавкран (тестовая запись) / 2,400 т', status: 'В работе', source: 'xlsx', source_date: '2026-12-10' },
        { id: 'crane-kasatka', title: 'Плавкран KASATKA (тест)', status: 'В работе', source: 'xlsx', source_date: '2026-12-10' }],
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
  return { dir, sent, upd, prompts, gptCalls, wait, msg, tell, to, api, ok };
}
