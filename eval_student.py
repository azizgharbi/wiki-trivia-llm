"""Score a trivia GGUF on held-out facts: generate the way the app does, then grade with a judge.

Generation runs on llama-server with the app's prompt, sampling, JSON schema and retry rules.
Grading runs through the Antigravity CLI (agy) with a model from a different family than the
teacher, so the judge does not simply prefer the teacher's style.

Usage:
  .venv/bin/python eval_student.py --label llama-1b --model fused_model/trivia-llama-1b-q4_k_m.gguf
  .venv/bin/python eval_student.py --label qwen3-0.6b --model fused_qwen3/trivia-qwen3-0.6b-q4_k_m.gguf
  .venv/bin/python eval_student.py --label teacher --teacher-reference   # grade the teacher's own questions
  .venv/bin/python eval_student.py --label llama@gemini --from-results eval_results/llama-1b.jsonl \
      --judge-model gemini-4-neon-medium                                    # re-grade with another judge
"""

import argparse
import json
import random
import subprocess
import sys
import time
import urllib.request
from collections import Counter, defaultdict
from pathlib import Path

from build_dataset_v2 import STUDENT_SYSTEM_PROMPT, run_agy

PORT = 8089
URL = f"http://127.0.0.1:{PORT}/v1/chat/completions"
STOP = ["<|eot_id|>", "<|end_of_text|>", "<|im_end|>", "<|endoftext|>", "</s>"]
APP_SCHEMA = {  # TRIVIA_JSON_SCHEMA in mobile/src/services/triviaEngine.ts
    "type": "object",
    "properties": {
        "question": {"type": "string"},
        "options": {"type": "array", "items": {"type": "string"}, "minItems": 4, "maxItems": 4},
        "answer": {"type": "string"},
    },
    "required": ["question", "options", "answer"],
    "additionalProperties": False,
}

JUDGE_INSTRUCTIONS = """\
You are grading multiple-choice trivia questions that a small model wrote from Wikipedia facts.

For EACH item in the list at the end, judge the question against its fact:
- "answer_correct": true if the marked answer is correct according to the fact.
- "single_correct_option": true if the marked answer is the ONLY option that is correct (according to the fact and well-established knowledge). false if another option is also correct, or if the marked answer is wrong.
- "self_contained": true if a player who has not read the fact can understand the question unambiguously (it names its subject, no "this film", not vague).
- "distractor_quality": integer 1-5. Are the wrong options plausible, of the same kind as the answer, and clearly wrong? 1 = absurd, off-type, obviously wrong or near-duplicates; 5 = excellent.
- "overall": integer 1-5, overall quality as a trivia question for a general audience.

Grade strictly but fairly. Answer directly; do not use any tools, do not read or write files, do not run commands.
Return one item per input item, with the same "id", in the JSON format required by the output schema.

Items (one JSON object per line):
"""

JUDGE_SCHEMA = {
    "type": "object",
    "properties": {
        "items": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "id": {"type": "string"},
                    "answer_correct": {"type": "boolean"},
                    "single_correct_option": {"type": "boolean"},
                    "self_contained": {"type": "boolean"},
                    "distractor_quality": {"type": "integer", "minimum": 1, "maximum": 5},
                    "overall": {"type": "integer", "minimum": 1, "maximum": 5},
                },
                "required": ["id", "answer_correct", "single_correct_option", "self_contained",
                             "distractor_quality", "overall"],
                "additionalProperties": False,
            },
        }
    },
    "required": ["items"],
    "additionalProperties": False,
}


def validate(obj):
    """Mirror of validateTrivia() in mobile/src/services/triviaEngine.ts."""
    if not isinstance(obj, dict):
        return None
    q, opts, ans = obj.get("question"), obj.get("options"), obj.get("answer")
    if not isinstance(q, str) or not isinstance(opts, list) or not isinstance(ans, str):
        return None
    q = " ".join(q.split())
    if len(q) < 10 or len(opts) != 4 or not all(isinstance(o, str) for o in opts):
        return None
    opts = [" ".join(o.split()) for o in opts]
    if any(not o for o in opts) or len({o.lower() for o in opts}) != 4:
        return None
    ans = " ".join(ans.split())
    if ans not in opts:
        match = [o for o in opts if o.lower() == ans.lower()]
        if not match:
            return None
        ans = match[0]
    return {"question": q, "options": opts, "answer": ans}


def generate_all(facts, model_path, chat_template, log_path):
    cmd = ["llama-server", "-m", model_path, "--host", "127.0.0.1", "--port", str(PORT),
           "-c", "2048", "-ngl", "99", "--jinja"]
    if chat_template:
        cmd += ["--chat-template-file", chat_template]
    server = subprocess.Popen(cmd, stdout=open(log_path, "w"), stderr=subprocess.STDOUT)
    try:
        for _ in range(240):
            try:
                with urllib.request.urlopen(f"http://127.0.0.1:{PORT}/health", timeout=2) as r:
                    if b'"ok"' in r.read():
                        break
            except Exception:
                time.sleep(0.5)
        else:
            raise RuntimeError(f"llama-server did not start; see {log_path}")

        results = []
        for i, f in enumerate(facts):
            item, tries, started = None, 0, time.time()
            for attempt in range(3):  # Same retry schedule as the app.
                tries += 1
                body = {
                    "messages": [
                        {"role": "system", "content": STUDENT_SYSTEM_PROMPT},
                        {"role": "user", "content": f"Category: {f['category']}\nFact: {f['fact']}"},
                    ],
                    "max_tokens": 220,
                    "temperature": 0.25 if attempt == 0 else 0.45 + attempt * 0.1,
                    "top_p": 0.9,
                    "repeat_penalty": 1.15,
                    "seed": 1000 + i * 10 + attempt,
                    "stop": STOP,
                    "response_format": {"type": "json_schema",
                                        "json_schema": {"strict": True, "schema": APP_SCHEMA}},
                }
                req = urllib.request.Request(URL, json.dumps(body).encode(),
                                             {"Content-Type": "application/json"})
                with urllib.request.urlopen(req, timeout=180) as resp:
                    raw = json.load(resp)["choices"][0]["message"]["content"]
                try:
                    item = validate(json.loads(raw))
                except json.JSONDecodeError:
                    item = None
                if item:
                    break
            results.append({**f, "student": item, "tries": tries, "seconds": time.time() - started})
            print(f"  generated {i + 1}/{len(facts)}", end="\r", flush=True)
        print()
        return results
    finally:
        server.terminate()
        server.wait()


def judge_all(results, judge_model, workdir, batch_size=20):
    rng = random.Random(7)
    pending = [(i, r) for i, r in enumerate(results) if r["student"]]
    for start in range(0, len(pending), batch_size):
        chunk = pending[start:start + batch_size]
        lines = []
        for i, r in chunk:
            options = list(r["student"]["options"])
            rng.shuffle(options)
            lines.append(json.dumps({"id": f"j{i}", "fact": r["fact"], "question": r["student"]["question"],
                                     "options": options, "marked_answer": r["student"]["answer"]},
                                    ensure_ascii=False))
        for attempt in range(3):
            try:
                out = run_agy(judge_model, JUDGE_INSTRUCTIONS + "\n".join(lines) + "\n", JUDGE_SCHEMA,
                              workdir, 900)
                break
            except Exception as exc:
                if attempt == 2:
                    raise
                print(f"  judge retry after: {exc}")
                time.sleep(15)
        grades = {g["id"]: g for g in out["items"]}
        for i, r in chunk:
            r["grade"] = grades.get(f"j{i}")
        print(f"  judged {min(start + batch_size, len(pending))}/{len(pending)}", flush=True)


def _norm(text):
    return " " + " ".join("".join(c if c.isalnum() else " " for c in text.lower()).split()) + " "


def proxy_metrics(label, results):
    """Judge-free signals: answer found in the fact, a wrong option copied from the fact (often
    a second correct answer), the answer given away in the question."""
    n = len(results)
    valid = [r for r in results if r["student"]]
    pct = lambda k: round(100 * k / n, 1)
    return {
        "model": label,
        "valid_first_try_%": pct(sum(1 for r in valid if r["tries"] == 1)),
        "valid_%": pct(len(valid)),
        "answer_in_fact_%": pct(sum(1 for r in valid if _norm(r["student"]["answer"]) in _norm(r["fact"]))),
        "distractor_in_fact_%": pct(sum(1 for r in valid if any(
            _norm(o) in _norm(r["fact"]) for o in r["student"]["options"] if o != r["student"]["answer"]))),
        "answer_in_question_%": pct(sum(1 for r in valid
                                        if _norm(r["student"]["answer"]) in _norm(r["student"]["question"]))),
    }


def summarize(label, results):
    n = len(results)
    graded = [r for r in results if r.get("grade")]
    good = [r for r in graded if r["grade"]["answer_correct"] and r["grade"]["single_correct_option"]
            and r["grade"]["self_contained"]]
    by_cat = defaultdict(lambda: [0, 0])
    for r in results:
        by_cat[r["category"]][1] += 1
    for r in good:
        by_cat[r["category"]][0] += 1
    pct = lambda k: round(100 * k / n, 1)
    summary = {
        "model": label,
        "facts": n,
        "valid_first_try_%": pct(sum(1 for r in results if r["student"] and r["tries"] == 1)),
        "valid_%": pct(sum(1 for r in results if r["student"])),
        "answer_correct_%": pct(sum(1 for r in graded if r["grade"]["answer_correct"])),
        "single_correct_%": pct(sum(1 for r in graded if r["grade"]["single_correct_option"])),
        "self_contained_%": pct(sum(1 for r in graded if r["grade"]["self_contained"])),
        "good_%": pct(len(good)),
        "distractors_avg": round(sum(r["grade"]["distractor_quality"] for r in graded) / max(1, len(graded)), 2),
        "overall_avg": round(sum(r["grade"]["overall"] for r in graded) / max(1, len(graded)), 2),
        "good_by_category": {c: f"{g}/{t}" for c, (g, t) in sorted(by_cat.items())},
    }
    return summary


def main():
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--label", required=True)
    p.add_argument("--model", help="GGUF to evaluate")
    p.add_argument("--chat-template", help="Override the GGUF's chat template (Jinja file)")
    p.add_argument("--teacher-reference", action="store_true",
                   help="Grade the teacher's reference questions instead of generating")
    p.add_argument("--from-results", help="Re-grade the questions saved in this results file (no generation)")
    p.add_argument("--test-facts", default="data_v2/test_facts.jsonl")
    p.add_argument("--judge-model", default="claude-opus-5-5-medium")
    p.add_argument("--no-judge", action="store_true",
                   help="Skip grading; print judge-free proxy metrics only")
    p.add_argument("--out-dir", default="eval_results")
    args = p.parse_args()

    facts = [json.loads(line) for line in open(args.test_facts, encoding="utf-8") if line.strip()]
    out_dir = Path(args.out_dir)
    out_dir.mkdir(exist_ok=True)
    workdir = out_dir / "agy-workdir"
    workdir.mkdir(exist_ok=True)

    if args.from_results:
        results = [json.loads(line) for line in open(args.from_results, encoding="utf-8") if line.strip()]
        for r in results:
            r.pop("grade", None)
    elif args.teacher_reference:
        results = [{**f, "student": f.get("reference") and {k: f["reference"][k] for k in ("question", "options", "answer")},
                    "tries": 1, "seconds": 0.0} for f in facts]
    else:
        if not args.model:
            sys.exit("--model is required unless --teacher-reference is given")
        print(f"[{args.label}] generating {len(facts)} questions with {args.model}")
        results = generate_all(facts, args.model, args.chat_template, out_dir / f"{args.label}.server.log")
        # Saved before grading, so a judge failure doesn't waste the generation work.
        with open(out_dir / f"{args.label}.jsonl", "w", encoding="utf-8") as f:
            for r in results:
                f.write(json.dumps(r, ensure_ascii=False) + "\n")

    if args.no_judge:
        print(json.dumps(proxy_metrics(args.label, results), indent=2))
        return
    print(f"[{args.label}] judging with {args.judge_model}")
    judge_all(results, args.judge_model, workdir)
    with open(out_dir / f"{args.label}.jsonl", "w", encoding="utf-8") as f:
        for r in results:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
    summary = summarize(args.label, results)
    json.dump(summary, open(out_dir / f"{args.label}.summary.json", "w"), indent=2)
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
