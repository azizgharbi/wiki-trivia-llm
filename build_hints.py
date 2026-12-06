"""Write a hint for every checked question in the app's facts, with the teacher run through agy.

Steps (each cached under --cache-dir, so a rerun only does what is missing):
  1. write  The teacher writes one short, fun hint per question that helps a stuck player without
            giving the answer away. The first question of every fact goes first, then the extras,
            so a partial run covers the questions players see first.
  2. rules  Code checks: length, neither the answer nor a distinctive word of it in the hint, no
            "starts with" / letter-count / option-letter tricks.
  3. check  A second model sees the question, the options, the answer, the fact and the hint, and
            rejects hints that give the answer away, are wrong, or don't help.
  -> --out (hints.jsonl): {"key", "hint"} per accepted hint. mobile/scripts/sync_facts.sh adds them
     to the app's facts; questions without one get a clue from their fact in the app instead.

Usage:
  .venv/bin/python build_hints.py              # everything
  .venv/bin/python build_hints.py --first-only # each fact's first question only (what players see first)
  .venv/bin/python build_hints.py --limit 40   # quick trial on the first 40 questions
  .venv/bin/python build_hints.py --offline    # rebuild hints.jsonl from the cache only
"""

import argparse
import hashlib
import json
import random
import re
import time
from collections import Counter
from pathlib import Path
from typing import Any, Dict, List, Optional

from build_dataset_v2 import JsonlCache, norm_words, run_agy, run_batches

WRITE_INSTRUCTIONS = """\
You are writing hints for a multiple-choice trivia game. A player who is stuck on a question can ask for its hint.

For EACH item in the list at the end, write one hint that follows ALL of these rules:
1. It nudges; it does not hand over the answer. After reading it, a player who doesn't know the answer must still think. Best: an association or riddle-like clue the player has to connect to the right option, or a vivid detail about the right answer. Also fine: context that rules out ONE or TWO of the wrong options. Bad: a near-definition of the answer; a clue that only one option fits at a glance (for example "France's capital" when Paris is an option, or naming the answer's country, state or city when no other option shares it); ruling out all three wrong options, whether by name or by description.
2. It never gives the answer away. Do not write the answer or any distinctive word of it, nor a translation, synonym, abbreviation, nickname or anagram of it. Do not say what letter it starts or ends with, how many letters or words it has, or what it rhymes with. Do not refer to options by letter or position.
3. It is true: consistent with the fact, and with well-known common knowledge if you go beyond the fact. Never invent anything.
4. It is short: one sentence, at most 20 words.
5. It is smart and fun: a clever angle, a vivid detail or a playful wink, not a dry restatement of the question or a plain list of what the answer isn't. Vary how the hints start; don't start them with "Skip", "Forget", "Pass over", "Bypass", "Avoid" or "Rule out".

Answer directly from the items below. Do not use any tools, do not read or write files, do not run commands.
Return one item per input item, with the same "id", in the JSON format required by the output schema.

Items (one JSON object per line):
"""

CHECK_INSTRUCTIONS = """\
You are checking hints written for a multiple-choice trivia game. The player sees the question, the four options and the hint, and must still work out the answer.

For EACH item in the list at the end:
- "gives_away": true if the hint names the answer or a distinctive part of it, describes its letters, length or sound, or points to an option by letter or position; also true if it rules out all three wrong options (by name or by description), or is a near-definition or plain description that only one option fits at a glance (for example "France's capital" when Paris is an option), so that almost anyone would pick the answer without thinking. A clue that needs some knowledge or an association to connect to the answer does not give it away. Otherwise false.
- "accurate": true if everything the hint says is correct according to the fact or well-known common knowledge; false if any part of it is wrong, made up or doubtful.
- "helpful": true if the hint makes the correct answer easier to pick for a player who doesn't know it; false if it is vague, irrelevant, or points toward a wrong option.

Answer directly from the items below. Do not use any tools, do not read or write files, do not run commands.
Return one item per input item, with the same "id", in the JSON format required by the output schema.

Items (one JSON object per line):
"""


def items_schema(properties: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "type": "object",
        "properties": {
            "items": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {"id": {"type": "string"}, **properties},
                    "required": ["id", *properties],
                    "additionalProperties": False,
                },
            }
        },
        "required": ["items"],
        "additionalProperties": False,
    }


WRITE_SCHEMA = items_schema({"hint": {"type": "string"}})
CHECK_SCHEMA = items_schema({
    "gives_away": {"type": "boolean"},
    "accurate": {"type": "boolean"},
    "helpful": {"type": "boolean"},
})

# Common words that don't give an answer away even when they are part of it.
STOPWORDS = set("""
a an the of and or in on at to for from by with as is was are were be been his her its their
this that these those it they he she who whom which what when where why how than then
first second third one two three four five six seven eight nine ten new old great little
""".split())

BANNED_HINT_PATTERNS = [
    re.compile(p, re.IGNORECASE)
    for p in (
        r"\b(starts?|begins?|ends?) with\b",
        r"\b(first|last|initial) letter\b",
        r"\b\d+[- ]letters?\b",
        r"\bletters? long\b",
        r"\brhym(e|es|ing) with\b",
        r"\boption [a-d]\b",
        r"\(\s*[a-d]\s*\)",
        r"\bthe answer is\b",
        r"^\s*hint\b",
    )
]


def hint_key(question: Dict[str, Any]) -> str:
    """Must match hintKey() in mobile/scripts/sync_facts.sh."""
    raw = f"{question['question']}|{question['answer']}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:16]


def distinctive_tokens(item: Dict[str, Any]) -> List[str]:
    """Words of the answer that would give it away: not common words, and not already in the
    question or in a wrong option (those the player can see anyway)."""
    visible = set(norm_words(item["question"]).split())
    for option in item["options"]:
        if option != item["answer"]:
            visible.update(norm_words(option).split())
    tokens = []
    for token in norm_words(item["answer"]).split():
        if token in STOPWORDS or token in visible:
            continue
        if len(token) >= 4 or (token.isdigit() and len(token) >= 2):
            tokens.append(token)
    return tokens


def rule_problem(hint: str, item: Dict[str, Any]) -> Optional[str]:
    hint = hint.strip()
    if not 12 <= len(hint) <= 170 or len(hint.split()) > 30:
        return "length"
    if any(p.search(hint) for p in BANNED_HINT_PATTERNS):
        return "banned_phrase"
    hint_words = norm_words(hint).split()
    answer = norm_words(item["answer"])
    if answer and f" {answer} " in f" {' '.join(hint_words)} ":
        return "answer_in_hint"
    for token in distinctive_tokens(item):
        # Whole word, or the start of a longer word for longer tokens ("Somerset" in "Somersetshire").
        if any(w == token or (len(token) >= 5 and w.startswith(token)) for w in hint_words):
            return "answer_word_in_hint"
    return None


def with_retries(call):
    for attempt in range(3):
        try:
            return call()
        except Exception:
            if attempt == 2:
                raise
            time.sleep(10 * (attempt + 1))
    return None


def write_hints(items, cache: JsonlCache, model, batch_size, workers, workdir, timeout_s):
    todo = [it for it in items if it["key"] not in cache.data]
    print(f"[write] {len(items) - len(todo)} cached, {len(todo)} to do with {model}")
    if not todo:
        return
    batches = [todo[i:i + batch_size] for i in range(0, len(todo), batch_size)]

    def worker(batch):
        ids = {f"h{i}": it for i, it in enumerate(batch)}
        lines = [
            json.dumps({
                "id": i, "category": it["category"], "title": it["title"], "fact": it["fact"],
                "question": it["question"], "options": it["options"], "answer": it["answer"],
            }, ensure_ascii=False)
            for i, it in ids.items()
        ]
        out = with_retries(lambda: run_agy(model, WRITE_INSTRUCTIONS + "\n".join(lines) + "\n",
                                           WRITE_SCHEMA, workdir, timeout_s))
        records = [
            {"key": ids[item["id"]]["key"], "hint": item["hint"].strip(), "teacher": model}
            for item in out.get("items", []) if item.get("id") in ids
        ]
        cache.put_many(records)

    run_batches("write", batches, worker, workers)


def check_hints(items, cache: JsonlCache, model, batch_size, workers, workdir, timeout_s, seed):
    todo = [it for it in items if it["key"] not in cache.data]
    print(f"[check] {len(items) - len(todo)} cached, {len(todo)} to do with {model}")
    if not todo:
        return
    batches = [todo[i:i + batch_size] for i in range(0, len(todo), batch_size)]

    def worker(batch):
        rng = random.Random(f"{seed}-{batch[0]['key']}")
        ids, lines = {}, []
        for i, it in enumerate(batch):
            options = list(it["options"])
            rng.shuffle(options)
            ids[f"c{i}"] = it
            lines.append(json.dumps({
                "id": f"c{i}", "fact": it["fact"], "question": it["question"], "options": options,
                "answer": it["answer"], "hint": it["hint"],
            }, ensure_ascii=False))
        out = with_retries(lambda: run_agy(model, CHECK_INSTRUCTIONS + "\n".join(lines) + "\n",
                                           CHECK_SCHEMA, workdir, timeout_s))
        records = [
            {"key": ids[item["id"]]["key"], "hint": ids[item["id"]]["hint"],
             "gives_away": item["gives_away"], "accurate": item["accurate"], "helpful": item["helpful"],
             "checker": model}
            for item in out.get("items", []) if item.get("id") in ids
        ]
        cache.put_many(records)

    run_batches("check", batches, worker, workers)


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--facts", default="wiki_facts_curated.jsonl")
    p.add_argument("--out", default="hints.jsonl")
    p.add_argument("--cache-dir", default=".cache/teacher_v2")
    p.add_argument("--teacher-model", default="gemini-4-neon-low")
    p.add_argument("--checker-model", default="gemini-4-hydrogen-low")
    p.add_argument("--batch-size", type=int, default=25)
    p.add_argument("--check-batch-size", type=int, default=30)
    p.add_argument("--workers", type=int, default=4)
    p.add_argument("--timeout", type=int, default=900, help="Seconds per agy call.")
    p.add_argument("--offline", action="store_true", help="Make no agy calls; build --out from the cache.")
    p.add_argument("--first-only", action="store_true",
                   help="Only each fact's first question: the one players see first (the app deals "
                        "every fact's first question before any second one).")
    p.add_argument("--limit", type=int, default=0, help="Only the first N questions (trial run).")
    p.add_argument("--seed", type=int, default=42)
    args = p.parse_args()

    cache_dir = Path(args.cache_dir)
    cache_dir.mkdir(parents=True, exist_ok=True)
    workdir = cache_dir / "agy-workdir"  # Empty working directory for the agent.
    workdir.mkdir(exist_ok=True)

    facts = [json.loads(line) for line in open(args.facts, encoding="utf-8") if line.strip()]
    items = []
    for fi, fact in enumerate(facts):
        for qi, q in enumerate(fact.get("verified") or []):
            items.append({
                "key": hint_key(q), "fi": fi, "qi": qi, "category": fact["category"],
                "title": fact["title"], "fact": fact["fact"],
                "question": q["question"], "options": q["options"], "answer": q["answer"],
            })
    items.sort(key=lambda it: (it["qi"], it["fi"]))  # Every fact's first question first.
    if args.first_only:
        items = [it for it in items if it["qi"] == 0]
    if args.limit:
        items = items[:args.limit]

    written = JsonlCache(cache_dir / "hints_written.jsonl")
    checked = JsonlCache(cache_dir / "hints_checked.jsonl")
    if not args.offline:
        write_hints(items, written, args.teacher_model, args.batch_size, args.workers, workdir, args.timeout)
    # Only hints that pass the rule checks are worth a checker call.
    to_check = [
        {**it, "hint": written.data[it["key"]]["hint"]}
        for it in items
        if it["key"] in written.data and rule_problem(written.data[it["key"]]["hint"], it) is None
    ]
    if not args.offline:
        check_hints(to_check, checked, args.checker_model, args.check_batch_size, args.workers,
                    workdir, args.timeout, args.seed)

    accepted: Dict[str, str] = {}
    rejected: Counter = Counter()
    for it in items:
        w = written.data.get(it["key"])
        if w is None:
            rejected["not_written"] += 1
            continue
        problem = rule_problem(w["hint"], it)
        if problem:
            rejected[problem] += 1
            continue
        c = checked.data.get(it["key"])
        if c is None or c["hint"] != w["hint"]:
            rejected["not_checked"] += 1
        elif c["gives_away"]:
            rejected["gives_away"] += 1
        elif not c["accurate"]:
            rejected["not_accurate"] += 1
        elif not c["helpful"]:
            rejected["not_helpful"] += 1
        else:
            accepted[it["key"]] = w["hint"]

    with open(args.out, "w", encoding="utf-8") as f:
        for key, hint in accepted.items():
            f.write(json.dumps({"key": key, "hint": hint}, ensure_ascii=False) + "\n")
    first = sum(1 for it in items if it["qi"] == 0 and it["key"] in accepted)
    print(f"[hints] accepted {len(accepted)}/{len(items)} ({first} of them for first questions) -> "
          f"{args.out}; rejected: {dict(rejected)}")


if __name__ == "__main__":
    main()
