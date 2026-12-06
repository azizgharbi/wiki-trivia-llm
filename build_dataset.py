"""Generate and validate an MLX LoRA chat dataset for strict-JSON trivia generation.

Produces data/train.jsonl, data/valid.jsonl, and data/test.jsonl formatted for:
  mlx_lm.lora \
    --model mlx-community/Llama-3.2-1B-Instruct-4bit \
    --train \
    --data ./data \
    --adapter-path ./adapters \
    --iters 400 \
    --batch-size 2 \
    --num-layers 8 \
    --learning-rate 1e-5 \
    --max-seq-length 512 \
    --grad-checkpoint \
    --mask-prompt
"""

import argparse
import hashlib
import json
import random
import re
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from tqdm import tqdm


# Concise prompt stored in data/*.jsonl and used at inference with the 1B student.
STUDENT_SYSTEM_PROMPT = (
    "Generate a multiple-choice trivia question in strict JSON from the given category and fact. "
    "Return ONLY valid JSON with keys: question, options (4 unique strings), answer (exact match to one option)."
)

# Richer instructions for the teacher model during distillation.
TEACHER_SYSTEM_PROMPT = (
    "You create high-quality multiple-choice trivia questions from a given category and fact.\n"
    "Rules:\n"
    "1. Write one clear, self-contained factual question grounded strictly in the provided fact.\n"
    "2. Do NOT reference 'the fact', 'the text', or 'the passage' in the question.\n"
    "3. Provide exactly 4 unique, concise, plausible answer options of similar style and length.\n"
    "4. Do NOT use meta-options like 'All of the above' or 'None of the above'.\n"
    "5. Set 'answer' to the EXACT string matching the single correct option (not a letter like 'A').\n"
    "6. Return ONLY a single valid JSON object with keys: \"question\", \"options\", \"answer\". "
    "No markdown code fences, no extra keys, no commentary."
)

BANNED_QUESTION_PHRASES = (
    "according to the fact",
    "based on the fact",
    "in the given fact",
    "from the fact",
    "according to the text",
    "according to the passage",
    "in the passage",
    "in the text",
    "above text",
    "provided fact",
)

BANNED_OPTION_PHRASES = (
    "all of the above",
    "none of the above",
    "both a and b",
    "both of the above",
    "all of these",
    "none of these",
)

OPTION_PREFIX_RE = re.compile(r"^[A-Da-d][\.\):]\s+")
CODE_FENCE_RE = re.compile(r"^```(?:json)?\s*|\s*```$", re.IGNORECASE)


def make_user_message(category: str, fact: str) -> str:
    return f"Category: {category}\nFact: {fact}"


def fact_cache_key(row: Dict[str, Any]) -> str:
    raw = f"{row.get('category', '')}|{row.get('title', '')}|{row.get('fact', '')}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:16]


def extract_json_object(raw_output: str) -> Optional[Any]:
    """Extract the first JSON object from raw model output, handling markdown fences."""
    text = raw_output.strip()
    if not text:
        return None

    # Strip surrounding markdown code fences if present
    if text.startswith("```"):
        text = CODE_FENCE_RE.sub("", text).strip()

    try:
        return json.loads(text)
    except json.JSONDecodeError:
        pass

    # Fallback: scan for the first valid JSON object in the string
    decoder = json.JSONDecoder()
    start = text.find("{")
    while start != -1:
        try:
            obj, _ = decoder.raw_decode(text[start:])
            return obj
        except json.JSONDecodeError:
            start = text.find("{", start + 1)

    return None


def _strip_consistent_letter_prefixes(
    options: List[str], answer: str
) -> Tuple[List[str], str]:
    """Strip leading 'A. ' / 'A) ' prefixes if all 4 options use them."""
    if all(OPTION_PREFIX_RE.match(opt) for opt in options):
        cleaned_options = [OPTION_PREFIX_RE.sub("", opt).strip() for opt in options]
        cleaned_answer = OPTION_PREFIX_RE.sub("", answer).strip()
        return cleaned_options, cleaned_answer
    return options, answer


def validate_and_normalize(
    parsed: Any, rng: Optional[random.Random] = None
) -> Tuple[Optional[Dict[str, Any]], Optional[str]]:
    """Validate trivia JSON schema and return normalized dict or rejection reason."""
    if not isinstance(parsed, dict):
        return None, "not_a_dict"

    for key in ("question", "options", "answer"):
        if key not in parsed:
            return None, f"missing_{key}"

    question = parsed["question"]
    options = parsed["options"]
    answer = parsed["answer"]

    if not isinstance(question, str):
        return None, "question_not_str"
    question = re.sub(r"\s+", " ", question).strip()
    if len(question) < 15 or len(question) > 260:
        return None, "question_length"
    if not question.endswith("?"):
        return None, "question_missing_qmark"

    q_lower = question.lower()
    if any(phrase in q_lower for phrase in BANNED_QUESTION_PHRASES):
        return None, "question_meta_reference"

    if not isinstance(options, list) or len(options) != 4:
        return None, "options_not_4_list"
    if not all(isinstance(opt, str) for opt in options):
        return None, "option_not_str"

    if not isinstance(answer, str):
        return None, "answer_not_str"

    options = [re.sub(r"\s+", " ", opt).strip() for opt in options]
    answer = re.sub(r"\s+", " ", answer).strip()
    options, answer = _strip_consistent_letter_prefixes(options, answer)

    if any(len(opt) == 0 or len(opt) > 140 for opt in options):
        return None, "option_length"
    if any(any(p in opt.lower() for p in BANNED_OPTION_PHRASES) for opt in options):
        return None, "banned_meta_option"

    # Ensure 4 case-insensitively unique options
    if len({opt.lower() for opt in options}) != 4:
        return None, "duplicate_options"

    # Match answer strictly (or unambiguously case-insensitively) to one option
    if answer not in options:
        lower_map = {opt.lower(): opt for opt in options}
        if answer.lower() in lower_map:
            answer = lower_map[answer.lower()]
        else:
            return None, "answer_not_in_options"

    # Shuffle options to eliminate teacher answer-position bias (e.g. always index 0)
    if rng is not None:
        options = list(options)
        rng.shuffle(options)

    clean = {
        "question": question,
        "options": options,
        "answer": answer,
    }
    return clean, None


def load_student_tokenizer(model_id: str):
    """Load the student tokenizer (weights not downloaded) for exact seq-length checks."""
    try:
        from transformers import AutoTokenizer

        return AutoTokenizer.from_pretrained(model_id)
    except Exception as exc:
        print(
            f"[WARNING] Could not load student tokenizer '{model_id}' ({exc}). "
            "Falling back to approximate length check."
        )
        return None


def measure_chat_tokens(
    tokenizer, messages: List[Dict[str, str]]
) -> Tuple[int, int]:
    """Match mlx_lm.tuner.datasets.ChatDataset.process() token counting exactly."""
    full_tokens = tokenizer.apply_chat_template(messages, return_dict=False)
    prompt_tokens = tokenizer.apply_chat_template(
        messages[:-1], add_generation_prompt=True, return_dict=False
    )
    return len(full_tokens), len(prompt_tokens)


def load_cache(cache_path: Path) -> Dict[str, Dict[str, Any]]:
    cache: Dict[str, Dict[str, Any]] = {}
    if not cache_path.exists():
        return cache
    with open(cache_path, "r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            try:
                rec = json.loads(line)
                if "key" in rec:
                    cache[rec["key"]] = rec
            except json.JSONDecodeError:
                continue
    return cache


def generate_with_teacher(
    rows: List[Dict[str, Any]],
    teacher_model_id: str,
    max_tokens: int,
    max_retries: int,
    retry_temp: float,
    retry_top_p: float,
    cache_path: Path,
    use_cache: bool,
    seed: int,
) -> Tuple[List[Dict[str, Any]], Counter]:
    """Run teacher distillation with retries, strict validation, and resumable caching."""
    cache = load_cache(cache_path) if use_cache else {}
    pending_rows = [r for r in rows if fact_cache_key(r) not in cache]

    if pending_rows:
        from mlx_lm import generate, load
        from mlx_lm.sample_utils import make_sampler

        print(
            f"Loading teacher model '{teacher_model_id}' "
            f"({len(pending_rows)} pending, {len(rows) - len(pending_rows)} cached)..."
        )
        teacher_model, teacher_tokenizer = load(teacher_model_id)
        greedy_sampler = make_sampler(temp=0.0)
        retry_sampler = make_sampler(temp=retry_temp, top_p=retry_top_p)

        cache_path.parent.mkdir(parents=True, exist_ok=True)
        cache_mode = "a" if (use_cache and cache_path.exists()) else "w"

        with open(cache_path, cache_mode, encoding="utf-8") as cache_f:
            for row in tqdm(pending_rows, desc="Generating trivia", unit="fact"):
                key = fact_cache_key(row)
                user_msg = make_user_message(row["category"], row["fact"])
                messages = [
                    {"role": "system", "content": TEACHER_SYSTEM_PROMPT},
                    {"role": "user", "content": user_msg},
                ]
                prompt = teacher_tokenizer.apply_chat_template(
                    messages, tokenize=False, add_generation_prompt=True
                )

                clean_obj = None
                last_reason = "unknown"

                for attempt in range(max_retries + 1):
                    sampler = greedy_sampler if attempt == 0 else retry_sampler
                    raw_output = generate(
                        teacher_model,
                        teacher_tokenizer,
                        prompt=prompt,
                        max_tokens=max_tokens,
                        sampler=sampler,
                    ).strip()

                    parsed = extract_json_object(raw_output)
                    if parsed is None:
                        last_reason = "invalid_json"
                        continue

                    clean_obj, reason = validate_and_normalize(parsed, rng=None)
                    if clean_obj is not None:
                        break
                    last_reason = reason or "validation_failed"

                record = {
                    "key": key,
                    "category": row["category"],
                    "title": row.get("title", ""),
                    "fact": row["fact"],
                    "trivia": clean_obj,
                    "error": None if clean_obj is not None else last_reason,
                }
                cache[key] = record
                cache_f.write(json.dumps(record, ensure_ascii=False) + "\n")
                cache_f.flush()
    else:
        print(f"All {len(rows)} facts found in cache ({cache_path}).")

    # Assemble validated items in input order
    valid_records = []
    rejections: Counter = Counter()
    for row in rows:
        key = fact_cache_key(row)
        rec = cache.get(key)
        if not rec or rec.get("trivia") is None:
            rejections[rec.get("error", "missing") if rec else "missing"] += 1
            continue

        # Re-validate cached trivia in case rules were tightened
        item_rng = random.Random(f"{seed}:{key}")
        clean_obj, reason = validate_and_normalize(rec["trivia"], rng=item_rng)
        if clean_obj is None:
            rejections[reason or "revalidation_failed"] += 1
            continue

        valid_records.append(
            {
                "category": row["category"],
                "title": row.get("title", ""),
                "user_msg": make_user_message(row["category"], row["fact"]),
                "trivia": clean_obj,
            }
        )

    return valid_records, rejections


def split_stratified(
    items: List[Dict[str, Any]],
    valid_ratio: float,
    test_ratio: float,
    seed: int,
) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]], List[Dict[str, Any]]]:
    """Stratify examples by category into train, valid, and test splits."""
    rng = random.Random(seed)
    by_cat: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
    for item in items:
        by_cat[item["category"]].append(item)

    train, valid, test = [], [], []
    for cat in sorted(by_cat.keys()):
        group = by_cat[cat]
        rng.shuffle(group)
        n = len(group)
        n_test = int(round(n * test_ratio)) if test_ratio > 0 else 0
        n_valid = int(round(n * valid_ratio)) if valid_ratio > 0 else 0
        # Ensure train gets the remainder and valid/test don't consume everything
        if n >= 3 and valid_ratio > 0 and n_valid == 0:
            n_valid = 1
        if n >= 4 and test_ratio > 0 and n_test == 0:
            n_test = 1
        n_train = max(1, n - n_valid - n_test)
        train.extend(group[:n_train])
        valid.extend(group[n_train : n_train + n_valid])
        test.extend(group[n_train + n_valid :])

    rng.shuffle(train)
    rng.shuffle(valid)
    rng.shuffle(test)
    return train, valid, test


def write_jsonl(path: Path, examples: List[Dict[str, Any]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        for ex in examples:
            f.write(json.dumps({"messages": ex["messages"]}, ensure_ascii=False) + "\n")


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Distill Wikipedia facts into an MLX LoRA chat dataset."
    )
    parser.add_argument(
        "--input",
        type=str,
        default="wiki_facts.jsonl",
        help="Input Wikipedia facts JSONL file (default: wiki_facts.jsonl).",
    )
    parser.add_argument(
        "--output-dir",
        type=str,
        default="data",
        help="Output directory for train/valid/test JSONL files (default: data).",
    )
    parser.add_argument(
        "--teacher-model",
        type=str,
        default="mlx-community/Qwen2.5-3B-Instruct-4bit",
        help="Teacher MLX model for generating trivia JSON labels.",
    )
    parser.add_argument(
        "--student-model",
        type=str,
        default="mlx-community/Llama-3.2-1B-Instruct-4bit",
        help="Target student model used to verify exact token lengths.",
    )
    parser.add_argument(
        "--max-seq-length",
        type=int,
        default=512,
        help="Max sequence length for training; longer samples are filtered out (default: 512).",
    )
    parser.add_argument(
        "--max-tokens",
        type=int,
        default=256,
        help="Max generation tokens for teacher output (default: 256).",
    )
    parser.add_argument(
        "--max-retries",
        type=int,
        default=2,
        help="Number of sampled retries if greedy teacher output fails validation (default: 2).",
    )
    parser.add_argument(
        "--retry-temp",
        type=float,
        default=0.45,
        help="Sampling temperature for retries (default: 0.45).",
    )
    parser.add_argument(
        "--retry-top-p",
        type=float,
        default=0.9,
        help="Top-p for retries (default: 0.9).",
    )
    parser.add_argument(
        "--valid-ratio",
        type=float,
        default=0.10,
        help="Validation split fraction (default: 0.10).",
    )
    parser.add_argument(
        "--test-ratio",
        type=float,
        default=0.10,
        help="Test split fraction (default: 0.10).",
    )
    parser.add_argument(
        "--seed",
        type=int,
        default=42,
        help="Random seed for option shuffling and splits (default: 42).",
    )
    parser.add_argument(
        "--no-cache",
        action="store_true",
        help="Ignore cached teacher outputs and regenerate everything.",
    )
    parser.add_argument(
        "--skip-tokenizer-check",
        action="store_true",
        help="Skip loading the student tokenizer for exact --max-seq-length verification.",
    )
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    output_dir = Path(args.output_dir)
    cache_path = output_dir / ".teacher_cache.jsonl"

    with open(args.input, "r", encoding="utf-8") as f:
        rows = [json.loads(line) for line in f if line.strip()]

    if not rows:
        raise SystemExit(f"No rows found in {args.input}. Run fetch_wiki.py first.")

    valid_records, rejections = generate_with_teacher(
        rows=rows,
        teacher_model_id=args.teacher_model,
        max_tokens=args.max_tokens,
        max_retries=args.max_retries,
        retry_temp=args.retry_temp,
        retry_top_p=args.retry_top_p,
        cache_path=cache_path,
        use_cache=not args.no_cache,
        seed=args.seed,
    )

    student_tokenizer = (
        None if args.skip_tokenizer_check else load_student_tokenizer(args.student_model)
    )

    chat_examples = []
    seq_lengths: List[int] = []
    answer_positions: Counter = Counter()

    for rec in valid_records:
        trivia = rec["trivia"]
        messages = [
            {"role": "system", "content": STUDENT_SYSTEM_PROMPT},
            {"role": "user", "content": rec["user_msg"]},
            {"role": "assistant", "content": json.dumps(trivia, ensure_ascii=False)},
        ]

        if student_tokenizer is not None:
            total_toks, prompt_toks = measure_chat_tokens(student_tokenizer, messages)
            if total_toks > args.max_seq_length:
                rejections["exceeds_max_seq_length"] += 1
                continue
            if not (0 < prompt_toks < total_toks):
                rejections["invalid_mask_prompt_offset"] += 1
                continue
            seq_lengths.append(total_toks)
        else:
            # Conservative ~3.5 chars/token fallback
            approx_toks = sum(len(m["content"]) for m in messages) // 3 + 64
            if approx_toks > args.max_seq_length:
                rejections["exceeds_approx_seq_length"] += 1
                continue

        answer_positions[trivia["options"].index(trivia["answer"])] += 1
        chat_examples.append({"category": rec["category"], "messages": messages})

    if not chat_examples:
        raise SystemExit("No valid examples produced! Check rejection breakdown above.")

    train_set, valid_set, test_set = split_stratified(
        chat_examples,
        valid_ratio=args.valid_ratio,
        test_ratio=args.test_ratio,
        seed=args.seed,
    )

    write_jsonl(output_dir / "train.jsonl", train_set)
    write_jsonl(output_dir / "valid.jsonl", valid_set)
    if test_set:
        write_jsonl(output_dir / "test.jsonl", test_set)

    # Print comprehensive dataset report
    print("\n=== Dataset Build Summary ===")
    print(f"Input facts:      {len(rows)}")
    print(
        f"Valid examples:   {len(chat_examples)} "
        f"({100.0 * len(chat_examples) / len(rows):.1f}% yield)"
    )
    if rejections:
        print("Rejections:      ", dict(rejections))

    print(
        f"Splits:           train={len(train_set)}, "
        f"valid={len(valid_set)}, test={len(test_set)}"
    )
    for name, subset in (("train", train_set), ("valid", valid_set), ("test", test_set)):
        if subset:
            cat_counts = Counter(ex["category"] for ex in subset)
            print(f"  {name:5s} by cat:   {dict(sorted(cat_counts.items()))}")

    print("Answer idx dist: ", dict(sorted(answer_positions.items())))

    if seq_lengths:
        seq_lengths.sort()
        p95 = seq_lengths[int(0.95 * (len(seq_lengths) - 1))]
        print(
            f"Student tokens:   min={seq_lengths[0]}, "
            f"median={seq_lengths[len(seq_lengths) // 2]}, "
            f"p95={p95}, max={seq_lengths[-1]} (limit={args.max_seq_length})"
        )

    if len(valid_set) < 50:
        print(
            f"\n[NOTE] valid.jsonl has {len(valid_set)} examples (< 50 for default "
            "--val-batches 25 with --batch-size 2). Consider passing --val-batches -1 "
            "or increasing --per-category in fetch_wiki.py."
        )

    data_arg = (
        args.output_dir
        if args.output_dir.startswith((".", "/"))
        else f"./{args.output_dir}"
    )
    print(
        "\nReady to train:\n"
        f"mlx_lm.lora \\\n"
        f"  --model {args.student_model} \\\n"
        f"  --train \\\n"
        f"  --data {data_arg} \\\n"
        f"  --adapter-path ./adapters \\\n"
        f"  --iters 400 \\\n"
        f"  --batch-size 2 \\\n"
        f"  --num-layers 8 \\\n"
        f"  --learning-rate 1e-5 \\\n"
        f"  --max-seq-length {args.max_seq_length} \\\n"
        f"  --grad-checkpoint \\\n"
        f"  --mask-prompt"
    )


if __name__ == "__main__":
    main()
