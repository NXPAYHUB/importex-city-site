#!/usr/bin/env python3
"""Sync the full Agency Agents roster (https://github.com/msitarzewski/agency-agents, MIT) into this repository.

Safe copy, nothing from upstream is executed (its scripts/install.sh is NOT run):
  1. vendor/agency-agents/  - full upstream snapshot without .git (README, LICENSE, every folder and file).
  2. .claude/agents/agency--<slug>.md - every agent definition as a project-local Claude Code subagent.
     Same rule as upstream install.sh for Claude Code: every *.md under the division folders listed in
     upstream scripts/lint-agents.sh AGENT_DIRS whose first line is '---' and which has a name.
     Body and other frontmatter keys are byte-for-byte unchanged; only `name:` becomes the upstream slug
     (slugify of the name, as upstream lib.sh does), because Claude Code requires lowercase-hyphen names.
     The original name is kept as `agency_name:`. Files sit flat in .claude/agents (no subfolder, so every Claude Code
     version finds them); the `agency--` prefix lets a re-sync replace exactly these files and nothing else.
  3. Index: docs/agency-agents-index.md (not in .claude/agents, where any .md is read as an agent).

Usage:
  git clone --depth 1 https://github.com/msitarzewski/agency-agents /tmp/agency-agents
  python3 tools/sync-agency-agents.py /tmp/agency-agents
"""
import json, os, re, shutil, subprocess, sys

src = os.path.abspath(sys.argv[1]); repo = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
rev = subprocess.run(['git', '-C', src, 'rev-parse', 'HEAD'], capture_output=True, text=True).stdout.strip() or 'unknown'

# 1. snapshot
vend = os.path.join(repo, 'vendor', 'agency-agents')
shutil.rmtree(vend, ignore_errors=True)
shutil.copytree(src, vend, ignore=shutil.ignore_patterns('.git'), symlinks=True)
for root, dirs, files in os.walk(vend):
    for n in dirs + files:
        p = os.path.join(root, n)
        if os.path.islink(p): os.unlink(p)  # no links out of the snapshot
open(os.path.join(vend, 'UPSTREAM_COMMIT'), 'w').write(rev + '\n')

# 2. agents
lint = open(os.path.join(src, 'scripts', 'lint-agents.sh')).read()
dirs = re.search(r'AGENT_DIRS=\(\s*(.*?)\)', lint, re.S).group(1).split()
slugify = lambda s: re.sub(r'-+', '-', re.sub(r'[^a-z0-9]', '-', s.lower())).strip('-')
out = os.path.join(repo, '.claude', 'agents'); os.makedirs(out, exist_ok=True)
shutil.rmtree(os.path.join(out, 'agency'), ignore_errors=True)
for f in os.listdir(out):
    if f.startswith('agency--') and f.endswith('.md'): os.unlink(os.path.join(out, f))
index, seen, skipped = [], {}, []
for d in dirs:
    for root, _, files in sorted(os.walk(os.path.join(src, d))):
        for f in sorted(files):
            if not f.endswith('.md'): continue
            p = os.path.join(root, f); rel = os.path.relpath(p, src)
            text = open(p, encoding='utf-8').read()
            if not text.startswith('---\n'): skipped.append((rel, 'no frontmatter')); continue
            end = text.find('\n---', 4)
            fm = text[4:end]
            m = re.search(r'^name:[ \t]*(.+)$', fm, re.M)
            if not m: skipped.append((rel, 'no name')); continue
            name = m.group(1).strip()
            if len(name) > 1 and name[0] == name[-1] and name[0] in '"\'': name = name[1:-1]
            slug = slugify(name)
            if slug in seen: skipped.append((rel, f'slug collision with {seen[slug]}')); continue
            seen[slug] = rel
            fm2 = fm[:m.start()] + f'name: {slug}\nagency_name: {json.dumps(name, ensure_ascii=False)}\nagency_source: {rel}' + fm[m.end():]
            open(os.path.join(out, 'agency--' + slug + '.md'), 'w', encoding='utf-8').write('---\n' + fm2 + text[end:])
            dm = re.search(r'^description:[ \t]*(.+)$', fm, re.M)
            index.append((d, slug, name, rel, (dm.group(1).strip().strip('"\'') if dm else '')[:160]))

lines = [f'# Agency Agents: индекс проектных субагентов Claude Code\n',
         f'Upstream: https://github.com/msitarzewski/agency-agents, коммит `{rev}`, лицензия MIT (`vendor/agency-agents/LICENSE`).',
         f'Активные субагенты: `.claude/agents/agency--<slug>.md`, всего **{len(index)}**. Пропущено: {len(skipped)}.\n',
         '| Отдел | Субагент (name) | Название upstream | Файл upstream | Описание |', '|---|---|---|---|---|']
lines += [f'| {d} | `{s}` | {n} | `{r}` | {desc.replace("|", "/")} |' for d, s, n, r, desc in index]
if skipped: lines += ['\n## Пропущено\n'] + [f'- `{r}`: {why}' for r, why in skipped]
open(os.path.join(repo, 'docs', 'agency-agents-index.md'), 'w', encoding='utf-8').write('\n'.join(lines) + '\n')
print(f'upstream {rev}: {len(index)} agents -> .claude/agents/agency--*.md, skipped {len(skipped)}')
for r, why in skipped: print('  skipped', r, why)

# 4. server/roles.json: the catalog the bots and the city read (names, division, short description, file).
#    Prompts are NOT in it: the server loads only the prompt of the role it runs, from .claude/agents/<file>.
DIV_RU = {'academic': 'Наука', 'design': 'Дизайн', 'engineering': 'Разработка', 'finance': 'Финансы', 'game-development': 'Разработка игр',
          'gis': 'ГИС', 'healthcare': 'Медицина', 'marketing': 'Маркетинг', 'paid-media': 'Платная реклама', 'product': 'Продукт',
          'project-management': 'Управление проектами', 'research': 'Исследования', 'sales': 'Продажи', 'security': 'Безопасность',
          'spatial-computing': 'Пространственные вычисления', 'specialized': 'Специальные', 'support': 'Поддержка', 'testing': 'Тестирование', 'importex': 'Importex'}
roles = []
for f in sorted(os.listdir(out)):
    if not f.endswith('.md'): continue
    t = open(os.path.join(out, f), encoding='utf-8').read(); e = t.find('\n---', 4); fm = t[4:e]
    g = lambda k: (re.search(rf'^{k}:[ \t]*(.+)$', fm, re.M) or [None, ''])[1].strip().strip('"\'')
    src_rel = g('agency_source')
    roles.append({'id': g('name'), 'title': g('agency_name') or g('name'), 'division': src_rel.split('/')[0] if src_rel else 'importex',
                  'description': g('description')[:240], 'file': f, 'source': src_rel or f'.claude/agents/{f}', 'tools': g('tools') or None,
                  'importex': not src_rel})
cat = {'upstream': 'https://github.com/msitarzewski/agency-agents', 'upstream_commit': rev, 'license': 'MIT (vendor/agency-agents/LICENSE)',
       'divisions': {k: v for k, v in DIV_RU.items() if any(r['division'] == k for r in roles)}, 'count': len(roles), 'roles': roles}
os.makedirs(os.path.join(repo, 'server'), exist_ok=True)
open(os.path.join(repo, 'server', 'roles.json'), 'w', encoding='utf-8').write(json.dumps(cat, ensure_ascii=False, indent=0))
print(f'server/roles.json: {len(roles)} roles ({sum(r["importex"] for r in roles)} Importex)')
