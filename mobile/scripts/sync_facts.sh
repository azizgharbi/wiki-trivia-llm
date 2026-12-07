#!/usr/bin/env bash
set -euo pipefail

# Refresh mobile/src/data/wikiFacts.json from ../wiki_facts_curated.jsonl (written by
# build_dataset_v2.py: only facts that fit their category), or ../wiki_facts.jsonl if missing.
ROOT_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
PYTHON_BIN="${ROOT_DIR}/.venv/bin/python"
if [[ ! -x "$PYTHON_BIN" ]]; then
  PYTHON_BIN="python3"
fi

"$PYTHON_BIN" -c "
import json
from pathlib import Path
root = Path('${ROOT_DIR}')
src = root / 'wiki_facts_curated.jsonl'
if not src.exists():
    src = root / 'wiki_facts.jsonl'
with open(src, 'r', encoding='utf-8') as f:
    facts = [json.loads(line) for line in f if line.strip()]
# Same repair as fetch_wiki.restore_subject(): a lead that lost its subject in the dump
# ('is a Japanese judoka. ...') gets the article title back in front, for display and prompts.
import re
fragment = re.compile(r'^(?:[,;:]|(?:is|was|are|were|or|and|also|has|had)\\b)')
repaired = 0
for fact in facts:
    if fragment.match(fact['fact']):
        subject = re.sub(r'\\s*\\([^)]*\\)$', '', fact['title'])
        fact['fact'] = subject + ('' if fact['fact'][0] in ',;:' else ' ') + fact['fact']
        repaired += 1
# Hints for checked questions, from build_hints.py (key: same as build_hints.hint_key()).
import hashlib
hints = {}
hints_file = root / 'hints.jsonl'
if hints_file.exists():
    with open(hints_file, 'r', encoding='utf-8') as f:
        for line in f:
            if line.strip():
                rec = json.loads(line)
                hints[rec['key']] = rec['hint']
hinted = 0
for fact in facts:
    for q in fact.get('verified') or []:
        key = hashlib.sha256((q['question'] + '|' + q['answer']).encode('utf-8')).hexdigest()[:16]
        if key in hints:
            q['hint'] = hints[key]
            hinted += 1
# Facts unfit for ages 13 and up (fetch_wiki.MATURE_RE, exported to factRules.json) go with
# their checked questions, so the app's model never writes about them either.
rules = json.load(open(root / 'mobile/src/data/factRules.json', encoding='utf-8'))
mature = re.compile(rules['mature']['source'], re.IGNORECASE if rules['mature']['ignoreCase'] else 0)
def shown_texts(fact):
    yield fact['title']
    yield fact['fact']
    for q in fact.get('verified') or []:
        yield q['question']
        yield from q['options']
        yield q.get('hint') or ''
before = len(facts)
facts = [fact for fact in facts if not any(mature.search(t) for t in shown_texts(fact))]
unfit = before - len(facts)
hinted = sum(1 for fact in facts for q in fact.get('verified') or [] if q.get('hint'))
out = root / 'mobile/src/data/wikiFacts.json'
out.parent.mkdir(parents=True, exist_ok=True)
with open(out, 'w', encoding='utf-8') as f:
    json.dump(facts, f, ensure_ascii=False, separators=(',', ':'))
checked = sum(len(fact.get('verified') or []) for fact in facts)
print(f'Synced {len(facts)} facts from {src.name} -> {out} ({repaired} leads given back their subject, '
      f'{unfit} unfit for ages 13+ left out, {hinted}/{checked} checked questions with a hint)')
"
