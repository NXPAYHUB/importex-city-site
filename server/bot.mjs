// Importex AI office: three Telegram bots run by Claude agents.
// Node 22+, no dependencies. Secrets come from .env next to this file.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const DIR = path.dirname(new URL(import.meta.url).pathname);
for (const line of fs.readFileSync(path.join(DIR, '.env'), 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
  if (m) process.env[m[1]] = m[2];
}
const MODEL = process.env.CLAUDE_MODEL || 'claude-sonnet-5-5';
const DATA = path.join(DIR, 'data');
fs.mkdirSync(DATA, { recursive: true });
const load = (f, d) => { try { return JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8')); } catch { return d; } };
const save = (f, v) => fs.writeFileSync(path.join(DATA, f), JSON.stringify(v, null, 2));

const state = load('state.json', { owner: null, allowed: [], offsets: {} });
const tasks = load('tasks.json', []);
const history = load('history.json', {});

const COMMON = `Ты работаешь в группе компаний Импортекс (Москва и Шанхай). Импортекс поставляет суда из Китая: подбор и продажа судов, строительство на китайских верфях от закладки до сдачи, двигатели и оборудование. Выполненный проект: продажа кабелеукладочного судна за 12 120 000 юаней. ЭКВИТ — дочерняя компания: судовое снабжение, запчасти по парт-номерам, КП, закупка у поставщиков Китая, доставка в порты России. Отвечай по-русски, коротко и по делу, как сотрудник компании. Не выдумывай цены, сроки и факты: если данных нет, скажи, что уточнишь, и перечисли, что нужно от человека. Ничего не отправляй клиентам и поставщикам сам: всё, что уходит наружу, сначала подтверждает руководитель.`;

const BOTS = {
  office: {
    token: process.env.TG_OFFICE, name: 'Импортекс Офис',
    system: `${COMMON}\nТы — главный AI-ассистент владельца (AI-гендиректор). Принимаешь задачи, распределяешь их по отделам (суда — бот Импортекс Суда, снабжение — бот ЭКВИТ Снабжение), следишь за статусами и отчитываешься владельцу. Если задача про суда или снабжение, скажи, какой отдел её возьмёт, и сформулируй задачу для него.`
  },
  ships: {
    token: process.env.TG_SHIPS, name: 'Импортекс Суда', company: 'Импортекс',
    system: `${COMMON}\nТы — агент отдела судов Импортекс: подбор судов, запросы верфям, сравнение предложений, подготовка описаний и презентаций судов, сопровождение сделок.`
  },
  equit: {
    token: process.env.TG_EQUIT, name: 'ЭКВИТ Снабжение', company: 'ЭКВИТ',
    system: `${COMMON}\nТы — агент снабжения ЭКВИТ: разбираешь заявки на запчасти (парт-номера, судно, количество), задаёшь уточняющие вопросы, готовишь черновик КП и список запросов поставщикам.`
  }
};

async function tg(bot, method, body) {
  const res = await fetch(`https://api.telegram.org/bot${bot.token}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) });
  const j = await res.json();
  if (!j.ok) throw new Error(`${method}: ${j.description}`);
  return j.result;
}

async function claude(system, messages) {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: MODEL, max_tokens: 900, system, messages })
  });
  const j = await res.json();
  if (j.error) throw new Error(j.error.message);
  return j.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n').trim();
}

const allowed = (id) => id === state.owner || state.allowed.includes(id);
const STATUS = { new: 'новая', work: 'в работе', review: 'на проверке', done: 'готово' };

function newTask(botKey, text, from) {
  const t = { id: `T-${2000 + tasks.length + 1}`, title: text.slice(0, 120), company: BOTS[botKey].company || 'Импортекс', bot: botKey, from, status: 'work', created: new Date().toISOString() };
  tasks.push(t); save('tasks.json', tasks);
  return t;
}

async function handle(botKey, bot, msg) {
  const chatId = msg.chat.id, uid = msg.from.id, text = (msg.text || msg.caption || '').trim();
  if (!text) return;
  if (text === '/start' && botKey === 'office' && !state.owner) {
    state.owner = uid; save('state.json', state);
    return tg(bot, 'sendMessage', { chat_id: chatId, text: 'Вы назначены владельцем AI-офиса Импортекс. Пишите задачи сюда или ботам отделов. Команды: /tasks — задачи, /report — сводка, /allow ID — дать доступ сотруднику.' });
  }
  if (!allowed(uid)) return tg(bot, 'sendMessage', { chat_id: chatId, text: `Доступ закрыт. Передайте руководителю ваш ID: ${uid}` });
  if (text.startsWith('/allow') && uid === state.owner) {
    const id = Number(text.split(/\s+/)[1]);
    if (id) { state.allowed.push(id); save('state.json', state); }
    return tg(bot, 'sendMessage', { chat_id: chatId, text: id ? `Доступ выдан: ${id}` : 'Формат: /allow 123456789' });
  }
  if (text === '/tasks' || text === '/report') {
    const open = tasks.filter((t) => t.status !== 'done');
    const lines = tasks.slice(-15).reverse().map((t) => `${t.id} · ${STATUS[t.status]} · ${t.company}: ${t.title}`);
    return tg(bot, 'sendMessage', { chat_id: chatId, text: `Задач всего: ${tasks.length}, открытых: ${open.length}\n\n${lines.join('\n') || 'Пока задач нет.'}` });
  }
  if (text.startsWith('/done ')) {
    const t = tasks.find((x) => x.id === text.split(/\s+/)[1]);
    if (t) { t.status = 'done'; save('tasks.json', tasks); }
    return tg(bot, 'sendMessage', { chat_id: chatId, text: t ? `${t.id} закрыта.` : 'Не нашёл задачу.' });
  }
  const task = text.startsWith('/') ? null : newTask(botKey, text, msg.from.first_name || String(uid));
  const key = `${botKey}:${chatId}`;
  const h = (history[key] ||= []);
  h.push({ role: 'user', content: text });
  while (h.length > 20) h.shift();
  await tg(bot, 'sendChatAction', { chat_id: chatId, action: 'typing' }).catch(() => {});
  let answer;
  try { answer = await claude(bot.system, h); } catch (e) { answer = `Не получилось ответить: ${e.message}`; }
  h.push({ role: 'assistant', content: answer });
  save('history.json', history);
  if (task) { task.status = 'review'; save('tasks.json', tasks); }
  await tg(bot, 'sendMessage', { chat_id: chatId, text: (task ? `${task.id}\n` : '') + answer.slice(0, 4000) });
  // the office bot keeps the owner informed about work in the departments
  if (botKey !== 'office' && state.owner && uid !== state.owner) {
    await tg(BOTS.office, 'sendMessage', { chat_id: state.owner, text: `${bot.name}: новая задача ${task?.id} от ${msg.from.first_name}: ${text.slice(0, 200)}` }).catch(() => {});
  }
}

async function poll(botKey) {
  const bot = BOTS[botKey];
  if (!bot.token) return console.log(`${botKey}: no token`);
  const me = await tg(bot, 'getMe');
  console.log(`${botKey}: @${me.username} started`);
  for (;;) {
    try {
      const ups = await tg(bot, 'getUpdates', { offset: state.offsets[botKey] || 0, timeout: 50 });
      for (const u of ups) {
        state.offsets[botKey] = u.update_id + 1; save('state.json', state);
        if (u.message) handle(botKey, bot, u.message).catch((e) => console.error(botKey, e.message));
      }
    } catch (e) { console.error(botKey, e.message); await new Promise((r) => setTimeout(r, 5000)); }
  }
}

// morning report at 09:00 Bangkok time
setInterval(async () => {
  const now = new Date(Date.now() + 7 * 3600 * 1000);
  const tag = now.toISOString().slice(0, 10);
  if (now.getUTCHours() === 9 && state.lastReport !== tag && state.owner) {
    state.lastReport = tag; save('state.json', state);
    const open = tasks.filter((t) => t.status !== 'done');
    const text = `Доброе утро! Сводка AI-офиса на ${tag}.\nОткрытых задач: ${open.length}\n` + open.slice(-10).map((t) => `• ${t.id} · ${STATUS[t.status]} · ${t.company}: ${t.title}`).join('\n');
    tg(BOTS.office, 'sendMessage', { chat_id: state.owner, text }).catch(() => {});
  }
}, 60 * 1000);

// read-only task feed for the city (no personal data)
http.createServer((req, res) => {
  res.setHeader('access-control-allow-origin', '*');
  if (req.url.startsWith('/api/tasks')) {
    res.setHeader('content-type', 'application/json; charset=utf-8');
    return res.end(JSON.stringify(tasks.slice(-50).map(({ id, title, company, bot, status, created }) => ({ id, title, company, bot, status, created }))));
  }
  res.end('Importex AI office');
}).listen(8080);

for (const k of Object.keys(BOTS)) poll(k).catch((e) => console.error(k, e.message));
