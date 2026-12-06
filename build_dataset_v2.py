"""Build the trivia fine-tuning set with a strong teacher run through the Antigravity CLI (agy).

Steps (each cached under --cache-dir, so a rerun only does what is missing):
  1. generate  The teacher writes one question per fact (in batches) and judges the fact itself:
               does it fit its category, and how interesting is it (1-5)?
  2. verify    A second model answers every question from the fact alone, without seeing the
               answer key. Questions it gets wrong or flags as ambiguous are dropped.
  3. filter    Rule checks: schema, 4 unique options, the answer not leaked in the question, ...
  4. split     Held-out test facts (never trained on, unseen by the previous model too),
               validation and training sets in MLX chat format under --out-dir.
  5. curate    --curated-facts: the facts the app should use (those that fit their category),
               each with its checked questions (the original one, then any accepted extras).

--app-facts adds facts for the app only: they get checked questions (and extras) the same way,
but never enter the train/valid/test splits, so the model's data and its test set don't change.

Usage:
  .venv/bin/python build_dataset_v2.py                     # everything, default models
  .venv/bin/python build_dataset_v2.py --limit 42          # quick trial on a few facts
  .venv/bin/python build_dataset_v2.py --extra-per-fact 2 --app-facts wiki_facts_more.jsonl
"""

import argparse
import concurrent.futures as futures
import hashlib
import json
import os
import random
import re
import subprocess
import tempfile
import threading
import time
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

# Must match STUDENT_SYSTEM_PROMPT in mobile/src/services/triviaParsing.ts exactly (tests/test_consistency.py checks it).
STUDENT_SYSTEM_PROMPT = (
    "Generate a multiple-choice trivia question in strict JSON from the given category and fact. "
    "Return ONLY valid JSON with keys: question, options (4 unique strings), answer (exact match to one option)."
)

AGY = os.environ.get("AGY_BIN", str(Path.home() / ".local/bin/agy"))

GENERATE_INSTRUCTIONS = """\
You are writing training data for a small on-device model that turns one Wikipedia fact into one multiple-choice trivia question.

For EACH fact in the list at the end, write exactly one question that follows ALL of these rules:
1. The question is answerable from that fact alone: the correct answer must be stated in, or directly implied by, the fact. Never rely on outside knowledge for the correct answer.
2. The question is self-contained: a player who has NOT read the fact must understand it. Name the subject explicitly (for example "the 1934 film Here Comes the Groom", never "this film"). Never mention "the fact", "the text", "the passage" or "the article".
3. Ask about the most distinctive or interesting detail, not a trivial one. Prefer who/what/where/which details; ask for a year or a number only when it is the notable part.
4. The question must not contain or give away the answer.
5. Exactly 4 options: the correct answer plus 3 wrong ones of the same kind and format as the answer (all people, all years, all countries, all album titles, ...), of similar length, plausible to a non-expert, and clearly wrong according to the fact. No "All of the above" or "None of the above", no joke options, no near-duplicates, and no wrong option that could also be argued to be correct.
6. Every option is at most 8 words. "answer" is copied character for character from one of the options.
7. Vary the wording of questions; do not start every question with "Which".

Also judge each fact itself:
- "category_fit": true if the fact genuinely belongs to its category, false otherwise (for example a mineral filed under Geometry, or a politician filed under Sports).
- "interest": an integer from 1 to 5 for how good a trivia question this fact can make for a general audience (1 = dull or too obscure to be any fun, 3 = fine, 5 = great).

Answer directly from the facts below. Do not use any tools, do not read or write files, do not run commands.
Return one item per fact, with the same "id", in the JSON format required by the output schema.

Facts (one JSON object per line):
"""

_RULES = GENERATE_INSTRUCTIONS[
    GENERATE_INSTRUCTIONS.index("1. The question"):GENERATE_INSTRUCTIONS.index("\n\nAlso judge each fact")
]

EXTRA_INSTRUCTIONS = (
    "You are writing more training data for a small on-device model that turns one Wikipedia fact "
    "into one multiple-choice trivia question.\n\n"
    "For EACH fact in the list at the end, write {n} NEW questions. Each new question must ask about a "
    "different detail of the fact than the question already written for it (\"existing_question\") and "
    "than the other new questions, so that each one has a different answer.\n\n"
    "Every question must follow ALL of these rules:\n"
    + _RULES
    + "\n\nAnswer directly from the facts below. Do not use any tools, do not read or write files, do not run commands.\n"
    "Return one item per fact, with the same \"id\" and a \"questions\" list of exactly {n} questions, "
    "in the JSON format required by the output schema.\n\n"
    "Facts (one JSON object per line):\n"
)

VERIFY_INSTRUCTIONS = """\
You are checking multiple-choice trivia questions that were written from Wikipedia facts.

For EACH item in the list at the end:
- "choice": using ONLY the item's fact, pick the option that the fact says is correct. Copy it character for character from the options.
- "ambiguous": true if more than one option could be correct according to the fact or common knowledge, if no option is correct, or if the question cannot be understood without reading the fact (for example it says "this film" without naming it). Otherwise false.

Answer directly from the items below. Do not use any tools, do not read or write files, do not run commands.
Return one item per input item, with the same "id", in the JSON format required by the output schema.

Items (one JSON object per line):
"""

GENERATE_SCHEMA = {
    "type": "object",
    "properties": {
        "items": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "id": {"type": "string"},
                    "question": {"type": "string"},
                    "options": {"type": "array", "items": {"type": "string"}, "minItems": 4, "maxItems": 4},
                    "answer": {"type": "string"},
                    "category_fit": {"type": "boolean"},
                    "interest": {"type": "integer", "minimum": 1, "maximum": 5},
                },
                "required": ["id", "question", "options", "answer", "category_fit", "interest"],
                "additionalProperties": False,
            },
        }
    },
    "required": ["items"],
    "additionalProperties": False,
}

VERIFY_SCHEMA = {
    "type": "object",
    "properties": {
        "items": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "id": {"type": "string"},
                    "choice": {"type": "string"},
                    "ambiguous": {"type": "boolean"},
                },
                "required": ["id", "choice", "ambiguous"],
                "additionalProperties": False,
            },
        }
    },
    "required": ["items"],
    "additionalProperties": False,
}

BANNED_QUESTION_PHRASES = (
    "the fact", "the text", "the passage", "the article", "provided", "mentioned above",
)
BANNED_OPTION_PHRASES = (
    "all of the above", "none of the above", "both a and b", "all of these", "none of these",
)


def fact_key(row: Dict[str, Any]) -> str:
    raw = f"{row['category']}|{row['title']}|{row['fact']}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:16]


def norm_words(text: str) -> str:
    return " ".join(re.sub(r"[^a-z0-9]+", " ", text.lower()).split())


class JsonlCache:
    """Append-only JSONL cache keyed by fact key (thread-safe)."""

    def __init__(self, path: Path):
        self.path = path
        self.lock = threading.Lock()
        self.data: Dict[str, Dict[str, Any]] = {}
        if path.exists():
            for line in path.read_text(encoding="utf-8").splitlines():
                if line.strip():
                    rec = json.loads(line)
                    self.data[rec["key"]] = rec

    def put_many(self, records: List[Dict[str, Any]]) -> None:
        with self.lock:
            with open(self.path, "a", encoding="utf-8") as f:
                for rec in records:
                    self.data[rec["key"]] = rec
                    f.write(json.dumps(rec, ensure_ascii=False) + "\n")


def run_agy(model: str, prompt: str, schema: Dict[str, Any], workdir: Path, timeout_s: int) -> Dict[str, Any]:
    """Runs one non-interactive agy turn and returns its schema-validated structured output."""
    with tempfile.NamedTemporaryFile("w", suffix=".json", dir=workdir, delete=False) as f:
        json.dump(schema, f)
        schema_path = f.name
    try:
        proc = subprocess.run(
            [
                AGY, "-p", prompt,
                "--model", model,
                "--output-format", "json",
                "--json-schema", schema_path,
                "--sandbox",
                "--disable-slash-commands",
                "--print-timeout", f"{timeout_s}s",
            ],
            cwd=workdir, capture_output=True, text=True, timeout=timeout_s + 120,
        )
    finally:
        os.unlink(schema_path)
    if proc.returncode != 0:
        raise RuntimeError(f"agy exited {proc.returncode}: {proc.stderr.strip()[-300:]}")
    data = json.loads(proc.stdout)
    if data.get("status") != "SUCCESS" or not isinstance(data.get("structured_output"), dict):
        raise RuntimeError(f"agy status {data.get('status')}: {str(data)[:300]}")
    return data["structured_output"]


def run_batches(
    name: str,
    batches: List[List[Dict[str, Any]]],
    worker,
    workers: int,
) -> None:
    done = failed = quota_failures = 0
    started = time.time()
    with futures.ThreadPoolExecutor(max_workers=workers) as pool:
        pending = {pool.submit(worker, batch): batch for batch in batches}
        for fut in futures.as_completed(pending):
            try:
                fut.result()
                done += 1
                quota_failures = 0
            except Exception as exc:  # noqa: BLE001 - report and keep going; rerun resumes
                failed += 1
                print(f"  [{name}] batch failed: {exc}")
                if "RESOURCE_EXHAUSTED" in str(exc) or "(code 429)" in str(exc):
                    quota_failures += 1
            print(
                f"  [{name}] {done + failed}/{len(batches)} batches "
                f"({failed} failed, {time.time() - started:.0f}s)",
                flush=True,
            )
            if quota_failures >= 6:
                # Out of quota: every remaining batch would fail too. A rerun resumes from the cache.
                for other in pending:
                    other.cancel()
                print(f"  [{name}] batch failed: quota exhausted; skipped the remaining batches", flush=True)
                break


def generate(rows, cache: JsonlCache, model, batch_size, workers, workdir, timeout_s):
    todo = [r for r in rows if fact_key(r) not in cache.data]
    print(f"[generate] {len(rows) - len(todo)} cached, {len(todo)} to do with {model}")
    if not todo:
        return
    batches = [todo[i:i + batch_size] for i in range(0, len(todo), batch_size)]

    def worker(batch):
        ids = {f"f{i}": r for i, r in enumerate(batch)}
        lines = [
            json.dumps({"id": i, "category": r["category"], "title": r["title"], "fact": r["fact"]}, ensure_ascii=False)
            for i, r in ids.items()
        ]
        out = None
        for attempt in range(3):
            try:
                out = run_agy(model, GENERATE_INSTRUCTIONS + "\n".join(lines) + "\n", GENERATE_SCHEMA, workdir, timeout_s)
                break
            except Exception:
                if attempt == 2:
                    raise
                time.sleep(10 * (attempt + 1))
        records = []
        for item in out.get("items", []):
            row = ids.get(item.get("id"))
            if row is None:
                continue
            records.append({
                "key": fact_key(row),
                "question": item["question"],
                "options": item["options"],
                "answer": item["answer"],
                "category_fit": item["category_fit"],
                "interest": item["interest"],
                "teacher": model,
            })
        cache.put_many(records)

    run_batches("generate", batches, worker, workers)


def verify_items(items, cache: JsonlCache, model, batch_size, workers, workdir, timeout_s, seed, name="verify"):
    """items: dicts with key, fact, question, options. A second model answers each question from
    the fact alone (options shuffled, answer key hidden) and says whether it is ambiguous."""
    todo = [it for it in items if it["key"] not in cache.data]
    print(f"[{name}] {len(items) - len(todo)} cached, {len(todo)} to do with {model}")
    if not todo:
        return
    batches = [todo[i:i + batch_size] for i in range(0, len(todo), batch_size)]

    def worker(batch):
        rng = random.Random(f"{seed}-{batch[0]['key']}")
        ids, lines = {}, []
        for i, it in enumerate(batch):
            options = list(it["options"])
            rng.shuffle(options)  # Hide the teacher's answer position.
            ids[f"v{i}"] = it
            lines.append(json.dumps(
                {"id": f"v{i}", "fact": it["fact"], "question": it["question"], "options": options},
                ensure_ascii=False,
            ))
        out = None
        for attempt in range(3):
            try:
                out = run_agy(model, VERIFY_INSTRUCTIONS + "\n".join(lines) + "\n", VERIFY_SCHEMA, workdir, timeout_s)
                break
            except Exception:
                if attempt == 2:
                    raise
                time.sleep(10 * (attempt + 1))
        records = []
        for item in out.get("items", []):
            it = ids.get(item.get("id"))
            if it is None:
                continue
            records.append({"key": it["key"], "choice": item["choice"], "ambiguous": item["ambiguous"],
                            "verifier": model})
        cache.put_many(records)

    run_batches(name, batches, worker, workers)


def verify(rows, gen: JsonlCache, cache: JsonlCache, model, batch_size, workers, workdir, timeout_s, seed):
    items = [
        {"key": fact_key(r), "fact": r["fact"], "question": gen.data[fact_key(r)]["question"],
         "options": gen.data[fact_key(r)]["options"]}
        for r in rows if fact_key(r) in gen.data
    ]
    verify_items(items, cache, model, batch_size, workers, workdir, timeout_s, seed)


def extra_schema(n: int) -> Dict[str, Any]:
    question = {
        "type": "object",
        "properties": {
            "question": {"type": "string"},
            "options": {"type": "array", "items": {"type": "string"}, "minItems": 4, "maxItems": 4},
            "answer": {"type": "string"},
        },
        "required": ["question", "options", "answer"],
        "additionalProperties": False,
    }
    return {
        "type": "object",
        "properties": {"items": {"type": "array", "items": {
            "type": "object",
            "properties": {"id": {"type": "string"},
                           "questions": {"type": "array", "items": question, "minItems": n, "maxItems": n}},
            "required": ["id", "questions"],
            "additionalProperties": False,
        }}},
        "required": ["items"],
        "additionalProperties": False,
    }


def generate_extra(rows, gen: JsonlCache, cache: JsonlCache, model, n, batch_size, workers, workdir, timeout_s):
    """n more questions per fact, each about a different detail than the existing question."""
    todo = [r for r in rows if f"{fact_key(r)}#0" not in cache.data]
    print(f"[generate-extra] {len(rows) - len(todo)} cached, {len(todo)} to do with {model} ({n} per fact)")
    if not todo:
        return
    batches = [todo[i:i + batch_size] for i in range(0, len(todo), batch_size)]
    instructions = EXTRA_INSTRUCTIONS.replace("{n}", str(n))

    def worker(batch):
        ids = {f"f{i}": r for i, r in enumerate(batch)}
        lines = [
            json.dumps({"id": i, "category": r["category"], "title": r["title"], "fact": r["fact"],
                        "existing_question": gen.data[fact_key(r)]["question"]}, ensure_ascii=False)
            for i, r in ids.items()
        ]
        out = None
        for attempt in range(3):
            try:
                out = run_agy(model, instructions + "\n".join(lines) + "\n", extra_schema(n), workdir, timeout_s)
                break
            except Exception:
                if attempt == 2:
                    raise
                time.sleep(10 * (attempt + 1))
        records = []
        for item in out.get("items", []):
            row = ids.get(item.get("id"))
            if row is None:
                continue
            for j, q in enumerate(item["questions"][:n]):
                records.append({"key": f"{fact_key(row)}#{j}", "fact_key": fact_key(row),
                                "question": q["question"], "options": q["options"], "answer": q["answer"],
                                "teacher": model})
        cache.put_many(records)

    run_batches("generate-extra", batches, worker, workers)


def check_rules(g: Dict[str, Any]) -> Tuple[Optional[Dict[str, Any]], Optional[str]]:
    """Normalizes a teacher item, or returns the reason it is rejected."""
    question = " ".join(str(g["question"]).split())
    options = [" ".join(str(o).split()) for o in g["options"]]
    answer = " ".join(str(g["answer"]).split())
    if not 15 <= len(question) <= 240 or not question.endswith("?"):
        return None, "question_shape"
    if any(p in question.lower() for p in BANNED_QUESTION_PHRASES):
        return None, "question_meta_reference"
    if len(options) != 4 or any(not o or len(o) > 80 or len(o.split()) > 12 for o in options):
        return None, "option_shape"
    if any(any(p in o.lower() for p in BANNED_OPTION_PHRASES) for o in options):
        return None, "meta_option"
    if len({o.lower() for o in options}) != 4:
        return None, "duplicate_options"
    if answer not in options:
        matches = [o for o in options if o.lower() == answer.lower()]
        if len(matches) != 1:
            return None, "answer_not_in_options"
        answer = matches[0]
    if norm_words(answer) and f" {norm_words(answer)} " in f" {norm_words(question)} ":
        return None, "answer_leaked_in_question"
    return {"question": question, "options": options, "answer": answer}, None


def to_chat(row: Dict[str, Any], item: Dict[str, Any], rng: random.Random) -> Dict[str, Any]:
    options = list(item["options"])
    rng.shuffle(options)  # No answer-position bias in the targets.
    target = json.dumps({"question": item["question"], "options": options, "answer": item["answer"]}, ensure_ascii=False)
    return {
        "category": row["category"],
        "messages": [
            {"role": "system", "content": STUDENT_SYSTEM_PROMPT},
            {"role": "user", "content": f"Category: {row['category']}\nFact: {row['fact']}"},
            {"role": "assistant", "content": target},
        ],
    }


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--facts", default="wiki_facts.jsonl")
    p.add_argument("--app-facts", default="",
                   help="More facts for the app only (e.g. wiki_facts_more.jsonl): they get checked "
                        "questions but stay out of the train/valid/test splits.")
    p.add_argument("--out-dir", default="data_v2")
    p.add_argument("--cache-dir", default=".cache/teacher_v2")
    p.add_argument("--curated-facts", default="wiki_facts_curated.jsonl",
                   help="Facts for the app: those that fit their category and aren't rated dull.")
    p.add_argument("--min-interest", type=int, default=2,
                   help="Drop facts the teacher rated below this (1-5) from the app's facts.")
    p.add_argument("--teacher-model", default="gemini-4-neon-low")
    p.add_argument("--verifier-model", default="gemini-4-hydrogen-low")
    p.add_argument("--batch-size", type=int, default=21)
    p.add_argument("--workers", type=int, default=4)
    p.add_argument("--timeout", type=int, default=900, help="Seconds per agy call.")
    p.add_argument("--test-per-category", type=int, default=20)
    p.add_argument("--valid-per-category", type=int, default=20)
    p.add_argument("--heldout-from", type=int, default=800,
                   help="Test facts come from wiki_facts.jsonl lines at or after this index, which "
                        "the previous model (trained on the first 800 facts) never saw.")
    p.add_argument("--extra-per-fact", type=int, default=0,
                   help="Also write N more questions per training fact, each about another detail.")
    p.add_argument("--extra-batch-size", type=int, default=14)
    p.add_argument("--no-app-extras", action="store_true",
                   help="Give --app-facts facts only their one checked question, no extras "
                        "(about 60%% fewer teacher calls for them).")
    p.add_argument("--offline", action="store_true",
                   help="Make no teacher/verifier calls; build everything from the cache.")
    p.add_argument("--accept-unverified-extra", action="store_true",
                   help="Keep extra questions the verifier hasn't checked yet (they still pass the rule checks).")
    p.add_argument("--limit", type=int, default=0, help="Only process the first N facts (trial run).")
    p.add_argument("--seed", type=int, default=42)
    args = p.parse_args()

    rows = [json.loads(line) for line in open(args.facts, encoding="utf-8") if line.strip()]
    for i, r in enumerate(rows):
        r["_index"] = i
    # App-only facts: same teacher steps, but kept out of the splits below.
    app_rows: List[Dict[str, Any]] = []
    if args.app_facts:
        known = {fact_key(r) for r in rows}
        app_rows = [r for line in open(args.app_facts, encoding="utf-8") if line.strip()
                    if fact_key(r := json.loads(line)) not in known]
        for i, r in enumerate(app_rows):
            r["_index"] = len(rows) + i
            r["_app_only"] = True
    if args.limit:
        rows = rows[: args.limit]
        app_rows = app_rows[: args.limit]
    all_rows = rows + app_rows
    cache_dir = Path(args.cache_dir)
    cache_dir.mkdir(parents=True, exist_ok=True)
    workdir = cache_dir / "agy-workdir"  # Empty working directory for the agent.
    workdir.mkdir(exist_ok=True)

    gen = JsonlCache(cache_dir / "generated.jsonl")
    ver = JsonlCache(cache_dir / "verified.jsonl")
    if not args.offline:
        generate(all_rows, gen, args.teacher_model, args.batch_size, args.workers, workdir, args.timeout)
        verify(all_rows, gen, ver, args.verifier_model, args.batch_size, args.workers, workdir, args.timeout, args.seed)

    # Filter.
    reasons: Counter = Counter()
    accepted: Dict[str, Dict[str, Any]] = {}
    fits: Dict[str, bool] = {}
    for r in all_rows:
        k = fact_key(r)
        g = gen.data.get(k)
        if g is None:
            reasons["not_generated"] += 1
            continue
        fits[k] = bool(g["category_fit"])
        if not g["category_fit"]:
            reasons["category_misfit"] += 1
            continue
        item, why = check_rules(g)
        if item is None:
            reasons[why] += 1
            continue
        v = ver.data.get(k)
        if v is None:
            reasons["not_verified"] += 1
            continue
        if v["ambiguous"]:
            reasons["verifier_ambiguous"] += 1
            continue
        if " ".join(v["choice"].split()).lower() != item["answer"].lower():
            reasons["verifier_disagrees"] += 1
            continue
        item["interest"] = g["interest"]
        accepted[k] = item
    n_app = sum(1 for r in app_rows if fact_key(r) in accepted)
    print(f"[filter] accepted {len(accepted)}/{len(all_rows)} ({n_app}/{len(app_rows)} of the app-only facts); "
          f"rejected: {dict(reasons.most_common())}")

    # Split. Test facts: any fact that fits its category from the held-out range (whether or not
    # the teacher's question survived), so the test isn't biased toward easy facts.
    rng = random.Random(args.seed)
    test_facts: List[Dict[str, Any]] = []
    for cat in sorted({r["category"] for r in rows}):
        heldout = sorted(
            (r for r in rows if r["category"] == cat and r["_index"] >= args.heldout_from
             and fits.get(fact_key(r))),
            key=fact_key,
        )
        test_facts += heldout[: args.test_per_category]
    test_keys = {fact_key(r) for r in test_facts}

    splits: Dict[str, List[Dict[str, Any]]] = {"train": [], "valid": [], "test": []}
    for cat in sorted({r["category"] for r in rows}):
        items = sorted((r for r in rows if r["category"] == cat and fact_key(r) in accepted), key=fact_key)
        splits["test"] += [r for r in items if fact_key(r) in test_keys]
        rest = [r for r in items if fact_key(r) not in test_keys]
        splits["valid"] += rest[: args.valid_per_category]
        splits["train"] += rest[args.valid_per_category:]

    # (fact, question) pairs per split; extra questions only for training facts, so the
    # validation and test sets stay comparable between runs.
    pairs = {name: [(r, accepted[fact_key(r)]) for r in split_rows] for name, split_rows in splits.items()}
    extras_by_key: Dict[str, List[Dict[str, Any]]] = defaultdict(list)  # Also shipped to the app.
    if args.extra_per_fact > 0:
        # Training facts (their extras also train the model) and app-only facts (app only).
        extra_rows = splits["train"] + ([] if args.no_app_extras else
                                        [r for r in app_rows if fact_key(r) in accepted])
        xgen = JsonlCache(cache_dir / "generated_extra.jsonl")
        xver = JsonlCache(cache_dir / "verified_extra.jsonl")
        if not args.offline:
            generate_extra(extra_rows, gen, xgen, args.teacher_model, args.extra_per_fact,
                           args.extra_batch_size, args.workers, workdir, args.timeout)
        verify_items(
            [{"key": k, "fact": r["fact"], "question": x["question"], "options": x["options"]}
             for r in extra_rows for j in range(args.extra_per_fact)
             if (k := f"{fact_key(r)}#{j}") in xgen.data and (x := xgen.data[k])],
            xver, args.verifier_model, args.batch_size, args.workers, workdir, args.timeout, args.seed,
            name="verify-extra",
        ) if not args.offline else None
        xreasons: Counter = Counter()
        n_app_extra = 0
        for r in extra_rows:
            seen_questions = {norm_words(accepted[fact_key(r)]["question"])}
            seen_answers = {norm_words(accepted[fact_key(r)]["answer"])}
            for j in range(args.extra_per_fact):
                k = f"{fact_key(r)}#{j}"
                x = xgen.data.get(k)
                if x is None:
                    xreasons["not_generated"] += 1
                    continue
                item, why = check_rules(x)
                if item is None:
                    xreasons[why] += 1
                    continue
                v = xver.data.get(k)
                if v is None and not args.accept_unverified_extra:
                    xreasons["not_verified"] += 1
                    continue
                if v is not None and (v["ambiguous"] or " ".join(v["choice"].split()).lower() != item["answer"].lower()):
                    xreasons["verifier_rejected"] += 1
                    continue
                if norm_words(item["question"]) in seen_questions or norm_words(item["answer"]) in seen_answers:
                    xreasons["duplicate_of_another_question"] += 1
                    continue
                seen_questions.add(norm_words(item["question"]))
                seen_answers.add(norm_words(item["answer"]))
                if not r.get("_app_only"):
                    pairs["train"].append((r, item))
                if v is not None:  # Only checked extras go to the app.
                    extras_by_key[fact_key(r)].append(item)
                    n_app_extra += bool(r.get("_app_only"))
        n_extra = len(pairs["train"]) - len(splits["train"])
        print(f"[extra] accepted {n_extra} extra training questions and {n_app_extra} for app-only facts; "
              f"rejected: {dict(xreasons.most_common())}")

    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    for name, split_pairs in pairs.items():
        # One random stream per split, so adding training data doesn't reshuffle valid/test.
        split_rng = random.Random(f"{args.seed}-{name}")
        split_rng.shuffle(split_pairs)
        with open(out_dir / f"{name}.jsonl", "w", encoding="utf-8") as f:
            for r, item in split_pairs:
                f.write(json.dumps(to_chat(r, item, split_rng), ensure_ascii=False) + "\n")
        print(f"[split] {name}: {len(split_pairs)} {dict(Counter(r['category'] for r, _ in split_pairs))}")
    # All test facts (with the teacher's question as a reference when it was accepted), for
    # eval_student.py. data_v2/test.jsonl holds only those with an accepted reference.
    with open(out_dir / "test_facts.jsonl", "w", encoding="utf-8") as f:
        for r in test_facts:
            f.write(json.dumps({"category": r["category"], "title": r["title"], "fact": r["fact"],
                                "reference": accepted.get(fact_key(r))}, ensure_ascii=False) + "\n")
    print(f"[split] test facts for generation eval: {len(test_facts)}")

    # Curated facts for the app: drop facts that don't fit their category or that the teacher
    # rated too dull or obscure to be fun (they still train the model when they fit).
    if args.curated_facts and not args.limit:
        def interest(r):
            g = gen.data.get(fact_key(r))
            return g["interest"] if g else args.min_interest
        # App-only facts are kept only once the teacher has judged them.
        kept = [r for r in all_rows if fits.get(fact_key(r), True) and interest(r) >= args.min_interest
                and (not r.get("_app_only") or fact_key(r) in gen.data)]
        with open(args.curated_facts, "w", encoding="utf-8") as f:
            for r in kept:
                rec = {"category": r["category"], "title": r["title"], "fact": r["fact"]}
                verified = accepted.get(fact_key(r))
                if verified:  # The teacher's checked questions, shown before generating fresh ones.
                    rec["verified"] = [{k: q[k] for k in ("question", "options", "answer")}
                                       for q in [verified, *extras_by_key.get(fact_key(r), [])]]
                f.write(json.dumps(rec, ensure_ascii=False) + "\n")
        n_questions = sum(1 + len(extras_by_key.get(fact_key(r), [])) for r in kept if fact_key(r) in accepted)
        print(f"[curate] {len(kept)}/{len(all_rows)} facts kept for the app -> {args.curated_facts} "
              f"({sum(1 for r in kept if fact_key(r) in accepted)} with checked questions, "
              f"{n_questions} checked questions in all) {dict(Counter(r['category'] for r in kept))}")


if __name__ == "__main__":
    main()
