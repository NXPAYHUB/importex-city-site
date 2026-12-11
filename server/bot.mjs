import crypto from 'node:crypto';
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
function apiKey() {
  const k = (process.env.ANTHROPIC_API_KEY || '').trim();
  if (!/^sk-ant-[\x21-\x7e]+$/.test(k)) throw new Error('на сервере неверный ключ Claude. Обновите его командой из инструкции (… | bash -s key)');
  return k;
}
const MODEL = process.env.CLAUDE_MODEL || 'claude-sonnet-5-5';
const DATA = path.join(DIR, 'data');
fs.mkdirSync(DATA, { recursive: true });
const load = (f, d) => { try { return JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8')); } catch { return d; } };
const save = (f, v) => fs.writeFileSync(path.join(DATA, f), JSON.stringify(v, null, 2));

const state = load('state.json', { owner: null, allowed: [], offsets: {} });
const tasks = load('tasks.json', []);
const history = load('history.json', {});
const log = load('log.json', []);
// the agent team: department leads are the Telegram bots, specialists work under them
const DEFAULT_ROSTER = [
  { id: 'office', name: 'Алексей', role: 'руководитель офиса', dept: 'office', lead: true, tg: '@importex_office_bot', city: 'moscow', hq: 'importex', floor: 'Руководство' },
  { id: 'marketing', name: 'Мария', role: 'маркетолог, сайты', dept: 'office', city: 'moscow', hq: 'importex', floor: 'Маркетинг и аналитика' },
  { id: 'analyst', name: 'Дмитрий', role: 'аналитик рынков', dept: 'office', city: 'moscow', hq: 'importex', floor: 'Маркетинг и аналитика' },
  { id: 'lawyer', name: 'Ольга', role: 'юрист, договоры', dept: 'office', city: 'moscow', hq: 'importex', floor: 'Руководство' },
  { id: 'ships', name: 'Ли Вэй', role: 'руководитель отдела судов', dept: 'ships', lead: true, tg: '@importex_ships_bot', city: 'shanghai', hq: 'importex', floor: 'Отдел судов' },
  { id: 'broker', name: 'Сергей', role: 'брокер судов', dept: 'ships', city: 'shanghai', hq: 'importex', floor: 'Отдел судов' },
  { id: 'shipyard', name: 'Чжан Мин', role: 'инженер по новостроению', dept: 'ships', city: 'shanghai', hq: 'importex', floor: 'Верфи и двигатели' },
  { id: 'engines', name: 'Андрей', role: 'менеджер по двигателям', dept: 'ships', city: 'shanghai', hq: 'importex', floor: 'Верфи и двигатели' },
  { id: 'registry', name: 'Ван Лэй', role: 'регистрация и экспорт судов', dept: 'ships', city: 'shanghai', hq: 'importex', floor: 'Отдел судов' },
  { id: 'equit', name: 'Елена', role: 'руководитель снабжения', dept: 'equit', lead: true, tg: '@equit_supply_bot', city: 'shanghai', hq: 'equit', floor: 'Заявки и КП' },
  { id: 'intake', name: 'Игорь', role: 'приёмщик заявок', dept: 'equit', city: 'shanghai', hq: 'equit', floor: 'Заявки и КП' },
  { id: 'quotes', name: 'Анна', role: 'менеджер КП', dept: 'equit', city: 'shanghai', hq: 'equit', floor: 'Заявки и КП' },
  { id: 'buyer', name: 'Чэнь Цзин', role: 'закупщик, Китай', dept: 'equit', city: 'shanghai', hq: 'equit', floor: 'Закупки · Китай' },
  { id: 'logistics', name: 'Павел', role: 'логист', dept: 'equit', city: 'moscow', hq: 'equit', floor: 'Логистика' }
];
const roster = load('agents.json', DEFAULT_ROSTER);
// Owner controls from the cabinet: paused agents, daily task limits, and an audit log of every action.
const control = load('control.json', { agents: {}, audit: [] });
function audit(actor, action, target, result) {
  control.audit.push({ t: new Date().toISOString(), actor, action, target, result });
  while (control.audit.length > 1000) control.audit.shift();
  save('control.json', control);
}
// People's accounts: login + password (scrypt). A new account gets a one-time password that the owner
// reads with /accounts in the office bot; the first login must replace it with the person's own password.
const PEOPLE = [['nikita', 'Никита'], ['vyacheslav', 'Вячеслав'], ['larisa', 'Лариса'], ['emilia', 'Эмилия'], ['slava', 'Слава'], ['vitya', 'Витя']];
const accounts = load('accounts.json', {});
const sessions = load('sessions.json', {});
const tempPass = () => Array.from(crypto.randomBytes(10), (b) => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');
const hashPass = (pw, salt) => crypto.scryptSync(String(pw), salt, 32).toString('hex');
function setPass(login, pw, temp) { const salt = crypto.randomBytes(12).toString('hex'); Object.assign(accounts[login], { salt, hash: hashPass(pw, salt), mustChange: !!temp, temp: temp ? pw : undefined, changedAt: temp ? undefined : new Date().toISOString() }); save('accounts.json', accounts); }
for (const [login, name] of PEOPLE) if (!accounts[login]) { accounts[login] = { name }; setPass(login, tempPass(), true); }
const tries = new Map();
function session(req) {
  const s = sessions[req.headers['x-token']];
  if (!s || s.exp < Date.now() || !accounts[s.login]) return null;
  return { login: s.login, name: accounts[s.login].name, mustChange: !!accounts[s.login].mustChange };
}
const today = () => new Date().toDateString();
const busyToday = (id) => tasks.filter((t) => t.agent === id && new Date(t.created).toDateString() === today()).length;
const available = (a) => { const c = control.agents[a.id] || {}; return !c.paused && !(c.limit > 0 && busyToday(a.id) >= c.limit); };
const agentById = (id) => roster.find((a) => a.id === id);
async function pickAgent(dept, text) {
  const all = roster.filter((a) => a.dept === dept);
  const team = all.filter(available);
  if (!team.length) return all.find((a) => a.lead) || agentById(dept); // everyone paused or at limit: the department lead answers
  if (team.length < 2) return team[0];
  try {
    const raw = await claude(`Выбери одного исполнителя для задачи. Ответь только id без пояснений. Варианты:\n${team.map((a) => `${a.id} — ${a.role}`).join('\n')}`, [{ role: 'user', content: text }]);
    const id = raw.trim().split(/\s/)[0].replace(/[^a-z0-9_-]/gi, '');
    return agentById(id) || team[0];
  } catch { return team[0]; }
}
const persona = (a) => `${BOTS[a.dept].system}\nТы — ${a.name}, ${a.role}. Пиши от своего имени.`;
const sig = (a) => `${a.name} (${a.role})`;
function addLog(bot, where, who, text, task, agent) {
  log.push({ t: new Date().toISOString(), bot, where, who, text: String(text).slice(0, 3000), task: task || null, agent: agent || null });
  while (log.length > 600) log.shift();
  save('log.json', log);
}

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

// knowledge base: the owner teaches the bots with /learn, it is added to every prompt
const KFILE = path.join(DATA, 'knowledge.md');
function knowledge() { try { return fs.readFileSync(KFILE, 'utf8'); } catch { return ''; } }
function withKnowledge(system) {
  const k = knowledge();
  return k ? `${system}\n\nБаза знаний компании (проекты, сделки, договорённости; сверяй с человеком перед внешними действиями):\n${k.slice(-60000)}` : system;
}

async function claude(system, messages) {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': apiKey(), 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: MODEL, max_tokens: 900, system: withKnowledge(system), messages })
  });
  const j = await res.json();
  if (j.error) throw new Error(j.error.message);
  return j.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n').trim();
}

// ChatGPT cross-check: when OPENAI_API_KEY is set, a second model reviews every agent answer to a task
// (made-up prices, missing data, risks). The owner turns it off and on with /crosscheck.
let gptModel = process.env.OPENAI_MODEL || '';
const gptKey = () => { const k = (process.env.OPENAI_API_KEY || '').trim(); return /^sk-[\x21-\x7e]+$/.test(k) ? k : ''; };
async function pickGptModel() {
  if (gptModel || !gptKey()) return gptModel;
  try {
    const j = await fetch('https://api.openai.com/v1/models', { headers: { authorization: `Bearer ${gptKey()}` } }).then((r) => r.json());
    const ok = (j.data || []).filter((m) => /^gpt-\d/.test(m.id) && !/audio|realtime|image|transcribe|tts|search|codex|nano|instruct|\d{4}-\d{2}-\d{2}/.test(m.id)).sort((a, b) => b.created - a.created);
    gptModel = ok[0]?.id || '';
  } catch { gptModel = ''; }
  return gptModel;
}
async function gpt(system, user) {
  const model = await pickGptModel();
  if (!model) throw new Error('ключ OpenAI не подходит или нет доступной модели');
  const j = await fetch('https://api.openai.com/v1/chat/completions', { method: 'POST', headers: { authorization: `Bearer ${gptKey()}`, 'content-type': 'application/json' }, body: JSON.stringify({ model, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }) }).then((r) => r.json());
  if (j.error) throw new Error(j.error.message);
  return (j.choices?.[0]?.message?.content || '').trim();
}
async function crossCheck(task, answer) {
  if (!gptKey() || state.crosscheck === false || /^(Ошибка|Не получилось)/.test(answer)) return '';
  try {
    const r = await gpt('Ты второй проверяющий в компании Импортекс (суда из Китая, судовое снабжение). Тебе дают задачу и ответ сотрудника, которого готовил Claude. Коротко, по-русски, до 4 пунктов: фактические ошибки, выдуманные цены или сроки, чего не хватает, риски. Если замечаний нет, ответь одной фразой «Замечаний нет».', `Задача: ${task}\n\nОтвет:\n${answer}`);
    return r ? `\n\n— Проверка ChatGPT: ${r}` : '';
  } catch (e) { return `\n\n— Проверка ChatGPT не удалась: ${e.message}`; }
}

const allowed = (id) => id === state.owner || state.allowed.includes(id);
const STATUS = { new: 'новая', work: 'в работе', review: 'на проверке', done: 'готово' };

function newTask(botKey, text, from) {
  const t = { id: `T-${2000 + tasks.length + 1}`, title: text.slice(0, 120), company: BOTS[botKey].company || 'Импортекс', bot: botKey, from, status: 'work', created: new Date().toISOString() };
  tasks.push(t); save('tasks.json', tasks);
  return t;
}

// ---------- group «Офис Импортекс»: bots discuss a task in front of the team ----------
const DEPT_TOPIC = { ships: 'Суда · Импортекс', equit: 'Снабжение · ЭКВИТ', office: 'Общее' };
function say(botKey, text, threadId, agent) {
  addLog(botKey, 'group', agent ? sig(agent) : BOTS[botKey].name, text, (text.match(/^T-\d+/) || [])[0], agent?.id);
  if (agent && !agent.lead) text = `${sig(agent)}:\n${text}`;
  const body = { chat_id: state.group, text: text.slice(0, 4000) };
  const tid = threadId ?? state.topics?.[botKey];
  if (tid) body.message_thread_id = tid;
  return tg(BOTS[botKey], 'sendMessage', body);
}
async function setupGroup(chat) {
  state.group = chat.id; state.topics = {};
  if (chat.is_forum) {
    for (const [k, name] of Object.entries(DEPT_TOPIC)) {
      try { const t = await tg(BOTS.office, 'createForumTopic', { chat_id: chat.id, name }); state.topics[k] = t.message_thread_id; } catch (e) { console.error('topic', e.message); }
    }
  }
  save('state.json', state);
}
async function groupFlow(msg, text) {
  const who = msg.from.first_name || 'Сотрудник';
  // 1. the office decides who does it
  let route = { dept: 'office', brief: text };
  try {
    const raw = await claude(`${COMMON}\nТы распределяешь задачи. Ответь только JSON без пояснений: {"dept":"ships"|"equit"|"office","brief":"задача для отдела в 1-2 предложениях"}. ships — суда, верфи, двигатели, продажа судов. equit — запчасти, снабжение, КП по запчастям, логистика запчастей. office — всё остальное.`, [{ role: 'user', content: text }]);
    route = { ...route, ...JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1)) };
  } catch (e) { console.error('route', e.message); }
  const dept = BOTS[route.dept] ? route.dept : 'office';
  const agent = await pickAgent(dept, text);
  const task = newTask(dept, text, who);
  task.agent = agent.id; save('tasks.json', tasks);
  const tid = state.topics?.[dept];
  await say('office', `${task.id} · принято от ${who}.\nИсполнитель: ${sig(agent)} (${BOTS[dept].name}). ${route.brief}`, tid, agentById('office'));
  // 2. the specialist works
  const work = await claude(persona(agent), [{ role: 'user', content: `Задача ${task.id} от ${who}: ${text}\nКратко от руководителя офиса: ${route.brief}` }]).catch((e) => `Ошибка: ${e.message}`);
  await say(dept, `${task.id} · ${work}`, tid, agent);
  task.status = 'review'; save('tasks.json', tasks);
  if (dept === 'office' && agent.id === 'office') return;
  // 3. the office checks and coaches, the department answers once
  const review = await claude(`${COMMON}\nТы руководитель AI-офиса и проверяешь работу отдела. Коротко (до 5 пунктов): что хорошо, чего не хватает, какой следующий шаг. Если всё готово, начни со слова «Принято».`, [{ role: 'user', content: `Задача: ${text}\n\nОтвет отдела ${BOTS[dept].name}:\n${work}` }]).catch((e) => `Ошибка проверки: ${e.message}`);
  await say('office', `${task.id} · проверка:\n${review}`, tid, agentById('office'));
  const second = await crossCheck(text, work);
  if (second) await say('office', `${task.id}${second.replace(/^\n\n— /, ' · ')}`, tid, agentById('office'));
  if (!/^принято/i.test(review.trim())) {
    const fix = await claude(persona(agent), [{ role: 'user', content: `Задача: ${text}\n\nТвой ответ:\n${work}\n\nЗамечания руководителя:\n${review}\n\nДополни ответ по замечаниям, кратко.` }]).catch((e) => `Ошибка: ${e.message}`);
    await say(dept, `${task.id} · доработал:\n${fix}`, tid, agent);
  }
  if (state.owner) tg(BOTS.office, 'sendMessage', { chat_id: state.owner, text: `${task.id} обсуждена в группе (${BOTS[dept].name}). Нужна ваша проверка: /done ${task.id}, когда всё ок.` }).catch(() => {});
}

async function handle(botKey, bot, msg) {
  const chatId = msg.chat.id, uid = msg.from.id, text = (msg.text || msg.caption || '').trim();
  if (!text) return;
  if (msg.chat.type === 'group' || msg.chat.type === 'supergroup') {
    if (botKey !== 'office' || msg.from.is_bot) return;
    if (text.startsWith('/setgroup')) {
      if (uid !== state.owner) return tg(bot, 'sendMessage', { chat_id: chatId, text: 'Подключить группу может только владелец.' });
      await setupGroup(msg.chat);
      return tg(bot, 'sendMessage', { chat_id: chatId, text: `Группа подключена как «Офис Импортекс».${msg.chat.is_forum ? ' Созданы темы: Суда, Снабжение, Общее.' : ''} Пишите сюда задачи, отделы обсудят их здесь.` });
    }
    if (chatId !== state.group || !allowed(uid) || text.startsWith('/')) return;
    return groupFlow(msg, text);
  }
  if (text === '/start' && botKey === 'office' && !state.owner) {
    state.owner = uid; save('state.json', state);
    return tg(bot, 'sendMessage', { chat_id: chatId, text: 'Вы назначены владельцем AI-офиса Импортекс. Пишите задачи сюда или ботам отделов. Команды: /tasks — задачи, /report — сводка, /allow ID — дать доступ сотруднику, /learn текст — научить ботов, /team — команда, /hire — нанять агента, /cabinet — личный кабинет.' });
  }
  if (!allowed(uid)) return tg(bot, 'sendMessage', { chat_id: chatId, text: `Доступ закрыт. Передайте руководителю ваш ID: ${uid}` });
  if (text === '/team') return tg(bot, 'sendMessage', { chat_id: chatId, text: roster.map((a) => `${a.lead ? '★' : '•'} ${a.name} — ${a.role} (${BOTS[a.dept].name}, ${a.city === 'moscow' ? 'Москва' : 'Шанхай'}) [${a.id}]`).join('\n') + '\n\nНанять: /hire Имя | роль | ships, equit или office | moscow или shanghai\nУволить: /fire id' });
  if (text.startsWith('/hire') && uid === state.owner) {
    const [name, role, dept = botKey, city = 'shanghai'] = text.replace(/^\/hire(@\w+)?\s*/, '').split('|').map((x) => x.trim());
    if (!name || !role || !BOTS[dept]) return tg(bot, 'sendMessage', { chat_id: chatId, text: 'Формат: /hire Имя | роль | ships, equit или office | moscow или shanghai' });
    const lead = roster.find((a) => a.dept === dept && a.lead);
    const a = { id: `a${Date.now().toString(36)}`, name, role, dept, city: city === 'moscow' ? 'moscow' : 'shanghai', hq: lead?.hq || 'importex', floor: 'Новые сотрудники' };
    roster.push(a); save('agents.json', roster);
    return tg(bot, 'sendMessage', { chat_id: chatId, text: `Нанят: ${sig(a)} в ${BOTS[dept].name}. Он уже сидит на карте и получает задачи своего отдела.` });
  }
  if (text.startsWith('/fire') && uid === state.owner) {
    const i = roster.findIndex((a) => a.id === text.split(/\s+/)[1] && !a.lead);
    if (i < 0) return tg(bot, 'sendMessage', { chat_id: chatId, text: 'Не нашёл такого сотрудника (руководителей уволить нельзя).' });
    const [a] = roster.splice(i, 1); save('agents.json', roster);
    return tg(bot, 'sendMessage', { chat_id: chatId, text: `${sig(a)} больше не в команде.` });
  }
  if (text === '/cabinet' && uid === state.owner) {
    if (!state.cabinetKey) { state.cabinetKey = crypto.randomBytes(18).toString('base64url'); save('state.json', state); }
    const api = process.env.PUBLIC_URL || '';
    return tg(bot, 'sendMessage', { chat_id: chatId, text: api ? `Ваш личный кабинет AI-города (никому не пересылайте):\nhttps://nxpayhub.github.io/importex-city-site/?api=${encodeURIComponent(api)}&k=${state.cabinetKey}` : 'Кабинет ещё не настроен на сервере: выполните команду обновления.' });
  }
  if (text.startsWith('/crosscheck') && uid === state.owner) {
    const arg = text.split(/\s+/)[1];
    if (arg === 'off' || arg === 'on') { state.crosscheck = arg === 'on'; save('state.json', state); }
    const model = await pickGptModel();
    return tg(bot, 'sendMessage', { chat_id: chatId, text: !gptKey() ? 'Ключ OpenAI на сервере не найден. Добавьте его командой обновления с параметром openai.' : `Перекрёстная проверка ChatGPT: ${state.crosscheck === false ? 'выключена' : 'включена'}${model ? ` (модель ${model})` : ', но модель не найдена: проверьте ключ'}.\n/crosscheck on — включить, /crosscheck off — выключить.` });
  }
  if (text === '/accounts' && uid === state.owner) {
    const lines = Object.entries(accounts).map(([l, a]) => `${a.name}: логин ${l}${a.mustChange ? `, временный пароль ${a.temp}` : ', пароль уже свой'}`);
    return tg(bot, 'sendMessage', { chat_id: chatId, text: `Входы в город (${process.env.SITE_URL || 'https://nxpayhub.github.io/importex-city-site/'}). Временный пароль действует до первого входа, потом человек ставит свой.\n\n${lines.join('\n')}\n\nСбросить пароль: /resetpass логин` });
  }
  if (text.startsWith('/resetpass') && uid === state.owner) {
    const l = (text.split(/\s+/)[1] || '').toLowerCase();
    if (!accounts[l]) return tg(bot, 'sendMessage', { chat_id: chatId, text: `Нет такого логина. Логины: ${Object.keys(accounts).join(', ')}` });
    const pw = tempPass(); setPass(l, pw, true);
    for (const [k, v] of Object.entries(sessions)) if (v.login === l) delete sessions[k];
    save('sessions.json', sessions);
    return tg(bot, 'sendMessage', { chat_id: chatId, text: `${accounts[l].name}: новый временный пароль ${pw}` });
  }
  if (text.startsWith('/learn') && uid === state.owner) {
    const add = text.replace(/^\/learn(@\w+)?\s*/, '').trim();
    if (!add) return tg(bot, 'sendMessage', { chat_id: chatId, text: 'Пришлите /learn и текст: проекты, сделки, правила. Можно частями, каждое сообщение добавится в базу знаний всех ботов. /knowledge — посмотреть объём, /forget — очистить.' });
    fs.appendFileSync(KFILE, `\n${add}\n`);
    return tg(bot, 'sendMessage', { chat_id: chatId, text: `Запомнил. В базе знаний ${knowledge().length} символов, её видят все три бота.` });
  }
  if (text === '/knowledge' && uid === state.owner) return tg(bot, 'sendMessage', { chat_id: chatId, text: `В базе знаний ${knowledge().length} символов.\n\n${knowledge().slice(0, 1500) || '(пусто)'}` });
  if (text === '/forget' && uid === state.owner) { fs.writeFileSync(KFILE, ''); return tg(bot, 'sendMessage', { chat_id: chatId, text: 'База знаний очищена.' }); }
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
    if (t) { t.status = 'done'; save('tasks.json', tasks); audit('Telegram', 'task.approve', t.id, 'готово'); }
    return tg(bot, 'sendMessage', { chat_id: chatId, text: t ? `${t.id} закрыта.` : 'Не нашёл задачу.' });
  }
  const task = text.startsWith('/') ? null : newTask(botKey, text, msg.from.first_name || String(uid));
  const key = `${botKey}:${chatId}`;
  const h = (history[key] ||= []);
  h.push({ role: 'user', content: text });
  addLog(botKey, 'dm', msg.from.first_name || String(uid), text, task?.id);
  while (h.length > 20) h.shift();
  await tg(bot, 'sendChatAction', { chat_id: chatId, action: 'typing' }).catch(() => {});
  let answer;
  const agent = task ? await pickAgent(botKey, text) : agentById(botKey);
  if (task) { task.agent = agent.id; }
  try { answer = await claude(persona(agent), h); } catch (e) { answer = `Не получилось ответить: ${e.message}`; }
  if (!agent.lead) answer = `${sig(agent)}:\n${answer}`;
  h.push({ role: 'assistant', content: answer });
  if (task) answer += await crossCheck(text, answer);
  save('history.json', history);
  addLog(botKey, 'dm', sig(agent), answer, task?.id, agent.id);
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

// History book: append-only merge by stable id (cabinet upload and the daily pull share it).
function mergeBook(up, via) {
  const book = load('projects-book.json', { tables: {}, imports: [] });
  const KEY = { projects: 'id', quotes: 'uid', events: 'id', tasks: 'id', sources: 'id' };
  const added = {};
  for (const [t, k] of Object.entries(KEY)) {
    const have = new Set((book.tables[t] ||= []).map((r) => r[k]));
    added[t] = 0;
    for (const r of up.tables[t] || []) if (r && r[k] && !have.has(r[k])) { book.tables[t].push(r); have.add(r[k]); added[t]++; }
  }
  book.imports.push(...(up.imports || []).slice(-3), { at: new Date().toISOString(), via, added });
  book.snapshot_date = up.snapshot_date || book.snapshot_date;
  if (up.extras) book.extras = up.extras; // vessel specs and RFQ comparison: a snapshot, replaced as a whole
  save('projects-book.json', book);
  return added;
}
// Daily pull of private-data/history.json from the private repo (filled every day from the Google Drive inbox).
// Needs BOOK_GITHUB_TOKEN (read-only, Contents of importex-city) in .env; BOOK_REF picks the branch.
async function pullBook() {
  const tok = (process.env.BOOK_GITHUB_TOKEN || '').trim();
  if (!tok) return null;
  const ref = process.env.BOOK_REF || 'claude/project-thread-j1v8of';
  const r = await fetch(`https://api.github.com/repos/nxpayhub/importex-city/contents/private-data/history.json?ref=${encodeURIComponent(ref)}`,
    { headers: { authorization: `Bearer ${tok}`, accept: 'application/vnd.github.raw+json', 'user-agent': 'importex-core' } });
  if (!r.ok) throw new Error(`GitHub ${r.status}`);
  const up = await r.json();
  if (!up.tables) throw new Error('нет tables');
  const added = mergeBook(up, 'github');
  state.lastBookPull = new Date().toISOString(); save('state.json', state);
  const n = Object.values(added).reduce((a, b) => a + b, 0);
  if (n && state.owner) tg(BOTS.office, 'sendMessage', { chat_id: state.owner, text: `База города пополнена из Google Диска: +${added.projects} проектов, +${added.quotes} цен/КП, +${added.events} событий, +${added.tasks} задач.` }).catch(() => {});
  return added;
}
setTimeout(() => pullBook().catch((e) => console.error('book pull', e.message)), 20e3);
setInterval(() => pullBook().catch((e) => console.error('book pull', e.message)), 3 * 3600e3);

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

// private API for the city cabinet: every call needs the owner's cabinet key
function body(req, max = 2e4) { return new Promise((ok) => { let d = ''; req.on('data', (c) => { d += c; if (d.length > max) req.destroy(); }); req.on('end', () => { try { ok(JSON.parse(d || '{}')); } catch { ok({}); } }); }); }
http.createServer(async (req, res) => {
  res.setHeader('access-control-allow-origin', '*');
  res.setHeader('access-control-allow-headers', 'content-type, x-key, x-token');
  if (req.method === 'OPTIONS') return res.end();
  const json = (o, code = 200) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(o)); };
  if (!req.url.startsWith('/api/')) return res.end('Importex AI office');
  if (req.url.startsWith('/api/login') && req.method === 'POST') {
    const ip = req.headers['x-forwarded-for'] || req.socket.remoteAddress, now = Date.now();
    const tr = (tries.get(ip) || []).filter((t) => now - t < 15 * 60e3);
    if (tr.length >= 10) return json({ error: 'Слишком много попыток. Подождите 15 минут.' }, 429);
    const { login, password } = await body(req);
    const a = accounts[String(login || '').trim().toLowerCase()];
    if (!a || hashPass(password || '', a.salt) !== a.hash) { tr.push(now); tries.set(ip, tr); return json({ error: 'Неверный логин или пароль' }, 401); }
    const token = crypto.randomBytes(24).toString('base64url');
    sessions[token] = { login: String(login).trim().toLowerCase(), exp: now + 30 * 864e5 };
    for (const [k, v] of Object.entries(sessions)) if (v.exp < now) delete sessions[k];
    save('sessions.json', sessions);
    audit(a.name, 'login', '-', 'вход');
    return json({ token, name: a.name, mustChange: !!a.mustChange });
  }
  const me = session(req);
  const owner = state.cabinetKey && req.headers['x-key'] === state.cabinetKey;
  if (!owner && !me) return json({ error: 'нет доступа' }, 401);
  const actor = me ? me.name : 'Кабинет';
  if (req.url.split('?')[0] === '/api/me') return json(me || { login: 'owner', name: 'Владелец', mustChange: false });
  if (req.url.startsWith('/api/password') && req.method === 'POST' && me) {
    const { password } = await body(req);
    if (String(password || '').length < 8) return json({ error: 'Пароль должен быть не короче 8 символов' }, 400);
    if (accounts[me.login].temp === password) return json({ error: 'Придумайте новый пароль, не временный' }, 400);
    setPass(me.login, password, false);
    audit(me.name, 'password', '-', 'пароль изменён');
    return json({ ok: true });
  }
  if (req.url.startsWith('/api/logout') && me) { delete sessions[req.headers['x-token']]; save('sessions.json', sessions); return json({ ok: true }); }
  if (me?.mustChange) return json({ error: 'Сначала смените временный пароль' }, 403);
  // urgency and delivery time per project, set from the register
  if (req.url.startsWith('/api/meta') && req.method === 'POST') {
    const { id, urgency, delivery } = await body(req);
    if (!id) return json({ error: 'нет проекта' }, 400);
    const meta = load('projects-meta.json', {});
    const m = (meta[id] ||= {});
    if (urgency !== undefined) m.urgency = ['very', 'urgent', 'normal', ''].includes(urgency) ? urgency : '';
    if (delivery !== undefined) m.delivery = String(delivery).slice(0, 120);
    m.by = actor; m.at = new Date().toISOString();
    save('projects-meta.json', meta);
    audit(actor, 'project.meta', id, JSON.stringify({ urgency: m.urgency, delivery: m.delivery }));
    return json({ ok: true, meta: m });
  }
  if (req.url.startsWith('/api/state')) {
    return json({
      tasks: tasks.slice(-150),
      agents: Object.entries(BOTS).map(([key, b]) => ({ key, name: b.name, company: b.company || 'Импортекс' })),
      roster,
      log: log.slice(-200),
      knowledge: knowledge().length,
      control: { agents: control.agents, audit: control.audit.slice(-200), version: 1 }
    });
  }
  if (req.url.startsWith('/api/send') && req.method === 'POST') {
    const { bot: botKey, text } = await body(req);
    const bot = BOTS[botKey];
    if (!bot || !text) return json({ error: 'bot и text обязательны' }, 400);
    const task = newTask(botKey, text, 'Кабинет');
    const agent = await pickAgent(botKey, text);
    task.agent = agent.id;
    addLog(botKey, 'cabinet', 'Вы', text, task.id);
    const h = (history[`${botKey}:cabinet`] ||= []);
    h.push({ role: 'user', content: text });
    while (h.length > 20) h.shift();
    let answer;
    try { answer = await claude(persona(agent), h); } catch (e) { answer = `Ошибка: ${e.message}`; }
    h.push({ role: 'assistant', content: answer }); save('history.json', history);
    answer += await crossCheck(text, answer);
    addLog(botKey, 'cabinet', sig(agent), answer, task.id, agent.id);
    task.status = 'review'; save('tasks.json', tasks);
    return json({ task: task.id, answer });
  }
  // Owner actions. None of them sends anything outside: approving a draft only marks the task;
  // messages to clients and suppliers are still sent by people.
  if (req.url.startsWith('/api/control') && req.method === 'POST') {
    const b = await body(req);
    const t = b.task && tasks.find((x) => x.id === b.task);
    const a = b.agent && agentById(b.agent);
    const PRI = ['high', 'normal', 'low'];
    let result;
    if (b.action === 'task.approve' && t) { t.status = 'done'; t.approvedAt = new Date().toISOString(); result = 'черновик принят, задача закрыта'; }
    else if (b.action === 'task.reject' && t) { t.status = 'rejected'; t.note = String(b.note || '').slice(0, 500); result = `отклонено${t.note ? ': ' + t.note : ''}`; }
    else if (b.action === 'task.priority' && t && PRI.includes(b.value)) { t.priority = b.value; result = `приоритет ${b.value}`; }
    else if (b.action === 'task.assign' && t && a) { t.agent = a.id; t.bot = a.dept; result = `назначено: ${sig(a)}`; }
    else if (b.action === 'agent.pause' && a) { (control.agents[a.id] ||= {}).paused = !!b.value; result = b.value ? 'агент на паузе' : 'агент снова принимает задачи'; }
    else if (b.action === 'agent.limit' && a) { const n = Math.max(0, Math.min(500, parseInt(b.value, 10) || 0)); (control.agents[a.id] ||= {}).limit = n; result = n ? `лимит ${n} задач в день` : 'без лимита'; }
    else return json({ error: 'неверное действие или нет такой задачи/агента' }, 400);
    if (t) save('tasks.json', tasks);
    save('control.json', control);
    audit(actor, b.action, t?.id || a?.id, result);
    return json({ ok: true, result });
  }
  // Project history book (prices, КП versions, events, tasks). Lives only on this server, behind the key.
  // Upload is append-only: a record with a known id is never overwritten, so КП versions are kept.
  if (req.url.startsWith('/api/book') && req.method === 'GET') { const b = load('projects-book.json', null); return b ? json({ ...b, meta: load('projects-meta.json', {}) }) : json({ error: 'история ещё не загружена' }, 404); }
  if (req.url.startsWith('/api/book') && req.method === 'POST') {
    const up = await body(req, 8e6);
    if (!up.tables) return json({ error: 'нужен файл истории (tables)' }, 400);
    const added = mergeBook(up, 'cabinet');
    audit(actor, 'book.upload', '-', JSON.stringify(added));
    return json({ ok: true, added });
  }
  // A generated document goes to the owner's own Telegram chat only (office bot). The owner forwards it.
  if (req.url.startsWith('/api/doc') && req.method === 'POST') {
    const d = await body(req, 8e6);
    if (!state.owner) return json({ error: 'владелец не отправил боту /start' }, 400);
    if (!d.name || !d.b64) return json({ error: 'нет файла' }, 400);
    const fd = new FormData();
    fd.append('chat_id', String(state.owner));
    fd.append('caption', String(d.caption || '').slice(0, 900));
    fd.append('document', new Blob([Buffer.from(d.b64, 'base64')]), String(d.name).replace(/[\\/]/g, '_').slice(0, 120));
    const r = await fetch(`https://api.telegram.org/bot${BOTS.office.token}/sendDocument`, { method: 'POST', body: fd }).then((x) => x.json()).catch((e) => ({ ok: false, description: e.message }));
    audit(actor, 'doc.telegram', '-', `${d.name}: ${r.ok ? 'отправлено владельцу' : r.description}`);
    return r.ok ? json({ ok: true }) : json({ error: r.description || 'Telegram не принял файл' }, 502);
  }
  json({ error: 'нет такого метода' }, 404);
}).listen(8080, '127.0.0.1');

for (const k of Object.keys(BOTS)) poll(k).catch((e) => console.error(k, e.message));
