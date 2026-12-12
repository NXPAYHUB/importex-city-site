// Offline test of server/install.sh: curl is replaced by a stub, nothing goes to the network or to the real server.
// Checks that the script installs exactly the commit the GitHub API names (files by commit id, never /main/), prints it,
// and that an API error, a wrong answer, a failed or wrong download all stop it BEFORE setup.sh (service restart) runs.
//   node server/test/install.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const here = path.dirname(new URL(import.meta.url).pathname);
const script = path.join(here, '..', 'install.sh');
const SHA = 'a'.repeat(40), OTHER = 'b'.repeat(40);
const ok = (m) => console.log('ok  ', m);

function run({ api = SHA, files = {}, env = {}, apiFail = false }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'importex-install-'));
  const bin = path.join(dir, 'bin'), core = path.join(dir, 'core'), work = path.join(dir, 'work'), fx = path.join(dir, 'fx');
  for (const d of [bin, core, fx]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(core, '.env'), 'TG_OFFICE=x\n');
  const good = {
    'bot.mjs': '// Importex AI office: test\nconsole.log(1);\n',
    'setup.sh': '# systemctl restart importex-bots (test stand-in)\ncp bot.mjs "$IMPORTEX_HOME/bot.mjs"; echo ran > "$IMPORTEX_HOME/SETUP_RAN"\n',
    'importex-bots.service': '[Service]\nExecStart=/usr/bin/node bot.mjs\n'
  };
  for (const [sha, set] of Object.entries({ [SHA]: good, [OTHER]: { ...good, 'bot.mjs': '// Importex AI office: other\n' }, ...files })) {
    fs.mkdirSync(path.join(fx, sha), { recursive: true });
    for (const [f, body] of Object.entries(set)) if (body !== null) fs.writeFileSync(path.join(fx, sha, f), body);
  }
  // stub curl: logs every URL; the API answers with $API (or fails); raw files come from fx/<sha>/<file> or 404 (exit 22)
  fs.writeFileSync(path.join(bin, 'curl'), `#!/bin/bash
out=""; url=""; while [ $# -gt 0 ]; do case "$1" in -o) out="$2"; shift;; http*) url="$1";; esac; shift; done
echo "$url" >> "${dir}/urls"
if [[ "$url" == https://api.github.com/* ]]; then ${apiFail ? 'exit 22' : `printf '%s' '${api}'; exit 0`}; fi
if [[ "$url" =~ ^https://raw.githubusercontent.com/NXPAYHUB/importex-city-site/([^/]+)/server/(.+)$ ]]; then
  f="${fx}/\${BASH_REMATCH[1]}/\${BASH_REMATCH[2]}"; [ -f "$f" ] || exit 22; cp "$f" "$out"; exit 0; fi
exit 6
`, { mode: 0o755 });
  const r = spawnSync('bash', [script], { env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, IMPORTEX_HOME: core, IMPORTEX_WORK: work, ...env }, encoding: 'utf8' });
  const urls = fs.existsSync(path.join(dir, 'urls')) ? fs.readFileSync(path.join(dir, 'urls'), 'utf8').trim().split('\n') : [];
  const res = { code: r.status, out: r.stdout + r.stderr, urls, setupRan: fs.existsSync(path.join(core, 'SETUP_RAN')), version: fs.existsSync(path.join(core, 'VERSION')) ? fs.readFileSync(path.join(core, 'VERSION'), 'utf8').trim() : null, bot: fs.existsSync(path.join(core, 'bot.mjs')) ? fs.readFileSync(path.join(core, 'bot.mjs'), 'utf8') : null };
  fs.rmSync(dir, { recursive: true, force: true });
  return res;
}

let r = run({});
assert.equal(r.code, 0, r.out);
assert.ok(r.urls[0].startsWith('https://api.github.com/repos/NXPAYHUB/importex-city-site/commits/main'));
assert.ok(r.urls.slice(1).every((u) => u.includes(`/importex-city-site/${SHA}/server/`)), r.urls.join('\n'));
assert.equal(r.urls.some((u) => u.includes('/main/')), false);
assert.equal(r.version, SHA); assert.match(r.out, new RegExp(`Установлена версия: ${SHA}`)); assert.ok(r.setupRan); assert.match(r.bot, /test/);
ok('install: commit of main from the API, every file by that commit (never /main/), version printed and saved');

r = run({ env: { IMPORTEX_REF: OTHER } });
assert.equal(r.code, 0, r.out); assert.equal(r.urls.some((u) => u.includes('api.github.com')), false);
assert.equal(r.version, OTHER); assert.match(r.bot, /other/);
ok('install: IMPORTEX_REF given → exactly that commit, no API call');

for (const [name, opts, why] of [
  ['API error', { apiFail: true }, /GitHub API не ответил/],
  ['API answers not a commit', { api: '<html>rate limit</html>' }, /это не номер коммита/],
  ['short ref', { env: { IMPORTEX_REF: 'main' } }, /это не номер коммита/],
  ['missing file for the commit', { files: { ['c'.repeat(40)]: { 'importex-bots.service': null, 'bot.mjs': '// Importex AI office\n', 'setup.sh': '# systemctl restart importex-bots\n' } }, api: 'c'.repeat(40) }, /не скачался importex-bots.service/],
  ['wrong bot.mjs', { files: { ['d'.repeat(40)]: { 'bot.mjs': '<html>404</html>', 'setup.sh': '# systemctl restart importex-bots\necho ran > "$IMPORTEX_HOME/SETUP_RAN"\n', 'importex-bots.service': 'ExecStart=x' } }, api: 'd'.repeat(40) }, /bot.mjs не похож/],
  ['syntax error in bot.mjs', { files: { ['e'.repeat(40)]: { 'bot.mjs': '// Importex AI office\nconst = ;\n', 'setup.sh': '# systemctl restart importex-bots\necho ran > "$IMPORTEX_HOME/SETUP_RAN"\n', 'importex-bots.service': 'ExecStart=x' } }, api: 'e'.repeat(40) }, /синтаксическая ошибка/]
]) {
  r = run(opts);
  assert.notEqual(r.code, 0, name); assert.match(r.out, why, name); assert.match(r.out, /Сервис и данные не тронуты/, name);
  assert.equal(r.setupRan, false, `${name}: setup.sh must not run`); assert.equal(r.version, null, name); assert.equal(r.bot, null, name);
  ok(`install stops before the service is touched: ${name}`);
}
console.log('\nУстановщик проверен.');
