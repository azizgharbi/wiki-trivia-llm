"""Interactive trivia CLI powered by your fine-tuned MLX LoRA model.

Modes:
  1. Quiz mode (default): Generates live questions from data/test.jsonl (or wiki_facts.jsonl)
     and lets you answer A/B/C/D while tracking your score.
  2. Single-fact mode: Pass --category and --fact to generate one trivia question (use --json
     for raw JSON output).
  3. Custom interactive mode: Pass --custom to enter your own categories and facts in a loop.
"""

import argparse
import json
import random
from pathlib import Path
from typing import Dict, List, Optional, Tuple

from build_dataset import (
    STUDENT_SYSTEM_PROMPT,
    extract_json_object,
    make_user_message,
    validate_and_normalize,
)

LETTERS = ("A", "B", "C", "D")


def load_fact_pool(
    source_path: Path, category_filter: Optional[str] = None
) -> List[Dict[str, str]]:
    """Load (category, fact) pairs from either data/*.jsonl (chat format) or wiki_facts.jsonl."""
    if not source_path.exists():
        raise SystemExit(f"Fact source not found: {source_path}")

    pool: List[Dict[str, str]] = []
    with open(source_path, "r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            row = json.loads(line)
            if "messages" in row:
                # Extract Category and Fact from the user message in chat JSONL
                user_msg = next(
                    (m["content"] for m in row["messages"] if m["role"] == "user"),
                    "",
                )
                cat, fact = parse_user_message(user_msg)
                if cat and fact:
                    pool.append({"category": cat, "fact": fact})
            elif "category" in row and "fact" in row:
                pool.append({"category": row["category"], "fact": row["fact"]})

    if category_filter:
        target = category_filter.strip().lower()
        pool = [item for item in pool if item["category"].lower() == target]

    if not pool:
        msg = f"No facts found in {source_path}"
        if category_filter:
            msg += f" matching category '{category_filter}'"
        raise SystemExit(msg + ".")

    return pool


def parse_user_message(user_msg: str) -> Tuple[Optional[str], Optional[str]]:
    """Parse 'Category: <cat>\\nFact: <fact>' back into (category, fact)."""
    lines = user_msg.strip().splitlines()
    if len(lines) < 2:
        return None, None
    first = lines[0].strip()
    rest = "\n".join(lines[1:]).strip()
    if not first.lower().startswith("category:") or not rest.lower().startswith("fact:"):
        return None, None
    cat = first.split(":", 1)[1].strip()
    fact = rest.split(":", 1)[1].strip()
    return cat, fact


def generate_trivia(
    model,
    tokenizer,
    category: str,
    fact: str,
    max_tokens: int = 256,
    temp: float = 0.0,
    retries: int = 1,
) -> Tuple[Optional[Dict], str]:
    """Generate a validated trivia dict from a category and fact."""
    from mlx_lm import generate
    from mlx_lm.sample_utils import make_sampler

    messages = [
        {"role": "system", "content": STUDENT_SYSTEM_PROMPT},
        {"role": "user", "content": make_user_message(category, fact)},
    ]
    prompt = tokenizer.apply_chat_template(
        messages, tokenize=False, add_generation_prompt=True
    )

    last_raw = ""
    for attempt in range(retries + 1):
        cur_temp = temp if attempt == 0 else max(temp, 0.4)
        sampler = make_sampler(temp=cur_temp, top_p=0.9 if cur_temp > 0 else 1.0)
        raw = generate(
            model,
            tokenizer,
            prompt=prompt,
            max_tokens=max_tokens,
            sampler=sampler,
        ).strip()
        last_raw = raw

        parsed = extract_json_object(raw)
        if parsed is None:
            continue
        clean, _ = validate_and_normalize(parsed, rng=None)
        if clean is not None:
            return clean, raw

    return None, last_raw


def prompt_user_choice() -> Optional[int]:
    """Read A/B/C/D (or 1/2/3/4) from stdin; return None if user quits."""
    mapping = {
        "a": 0, "1": 0,
        "b": 1, "2": 1,
        "c": 2, "3": 2,
        "d": 3, "4": 3,
    }
    while True:
        try:
            choice = input("Your answer (A/B/C/D or q to quit): ").strip().lower()
        except (EOFError, KeyboardInterrupt):
            print()
            return None
        if choice in ("q", "quit", "exit"):
            return None
        if choice in mapping:
            return mapping[choice]
        print("Please enter A, B, C, D (or q to quit).")


def run_quiz(
    model,
    tokenizer,
    pool: List[Dict[str, str]],
    rounds: int,
    max_tokens: int,
    temp: float,
    seed: Optional[int],
    show_fact: bool,
) -> None:
    rng = random.Random(seed)
    items = list(pool)
    rng.shuffle(items)

    total_rounds = min(rounds, len(items)) if rounds > 0 else len(items)
    score = 0
    played = 0
    streak = 0
    best_streak = 0

    print(f"\nStarting trivia quiz ({total_rounds} rounds). Type 'q' anytime to quit.\n")

    for item in items:
        if played >= total_rounds:
            break

        trivia, raw = generate_trivia(
            model,
            tokenizer,
            category=item["category"],
            fact=item["fact"],
            max_tokens=max_tokens,
            temp=temp,
        )
        if trivia is None:
            print(f"[Skipped invalid model output: {raw[:100]}...]")
            continue

        played += 1
        print("=" * 60)
        print(f"Question {played}/{total_rounds}  [{item['category']}]")
        print(trivia["question"])
        print()
        for letter, opt in zip(LETTERS, trivia["options"]):
            print(f"  {letter}) {opt}")
        print()

        idx = prompt_user_choice()
        if idx is None:
            played -= 1
            break

        chosen = trivia["options"][idx]
        correct = trivia["answer"]
        correct_letter = LETTERS[trivia["options"].index(correct)]

        if chosen == correct:
            score += 1
            streak += 1
            best_streak = max(best_streak, streak)
            print(f"Correct! (Score: {score}/{played}, Streak: {streak})")
        else:
            streak = 0
            print(f"Wrong. Correct answer: {correct_letter}) {correct} (Score: {score}/{played})")

        if show_fact:
            print(f"Fact: {item['fact']}")
        print()

    print("=" * 60)
    if played > 0:
        pct = 100.0 * score / played
        print(f"Final Score: {score}/{played} ({pct:.1f}%) | Best Streak: {best_streak}")
    else:
        print("No rounds completed.")


def run_custom_loop(model, tokenizer, max_tokens: int, temp: float, as_json: bool) -> None:
    print("\nCustom fact mode. Enter a category and fact (or empty category to quit).\n")
    while True:
        try:
            category = input("Category (e.g. History, Sports, Geometry, Arts): ").strip()
            if not category:
                break
            fact = input("Fact: ").strip()
            if not fact:
                print("Fact cannot be empty.\n")
                continue
        except (EOFError, KeyboardInterrupt):
            print()
            break

        trivia, raw = generate_trivia(
            model, tokenizer, category=category, fact=fact, max_tokens=max_tokens, temp=temp
        )
        if trivia is None:
            print(f"\n[Model output failed validation]\n{raw}\n")
        elif as_json:
            print("\n" + json.dumps(trivia, indent=2, ensure_ascii=False) + "\n")
        else:
            print(f"\nQ: {trivia['question']}")
            for letter, opt in zip(LETTERS, trivia["options"]):
                marker = " *" if opt == trivia["answer"] else ""
                print(f"  {letter}) {opt}{marker}")
            print()


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Play a live trivia quiz or generate questions with your fine-tuned MLX model."
    )
    parser.add_argument(
        "--model",
        type=str,
        default="mlx-community/Llama-3.2-1B-Instruct-4bit",
        help="Base MLX model (or path to ./fused_model).",
    )
    parser.add_argument(
        "--adapter-path",
        type=str,
        default="./adapters",
        help="Path to LoRA adapters (pass '' when using a fused model).",
    )
    parser.add_argument(
        "--source",
        type=str,
        default="data/test.jsonl",
        help="Fact source for quiz mode: data/test.jsonl or wiki_facts.jsonl (default: data/test.jsonl).",
    )
    parser.add_argument(
        "--category",
        type=str,
        default=None,
        help="Filter quiz by category, or set category in single-fact mode.",
    )
    parser.add_argument(
        "--fact",
        type=str,
        default=None,
        help="Provide a custom fact to generate a single trivia question and exit.",
    )
    parser.add_argument(
        "--custom",
        action="store_true",
        help="Interactive loop where you type your own categories and facts.",
    )
    parser.add_argument(
        "--rounds",
        type=int,
        default=5,
        help="Number of quiz rounds (default: 5; <=0 for all facts).",
    )
    parser.add_argument(
        "--max-tokens",
        type=int,
        default=256,
        help="Max tokens to generate per question (default: 256).",
    )
    parser.add_argument(
        "--temp",
        type=float,
        default=0.0,
        help="Sampling temperature (default: 0.0 for deterministic output).",
    )
    parser.add_argument(
        "--seed",
        type=int,
        default=None,
        help="Optional random seed for quiz fact order.",
    )
    parser.add_argument(
        "--show-fact",
        action="store_true",
        help="Reveal the source Wikipedia fact after each quiz answer.",
    )
    parser.add_argument(
        "--json",
        action="store_true",
        help="Print raw JSON output in --fact or --custom mode.",
    )
    return parser.parse_args()


def main() -> None:
    args = parse_args()

    # Load model lazily so --help works without GPU
    from mlx_lm import load

    adapter_path = args.adapter_path if args.adapter_path else None
    print(f"Loading model '{args.model}'" + (f" + adapters '{adapter_path}'..." if adapter_path else "..."))
    model, tokenizer = load(args.model, adapter_path=adapter_path)

    if args.fact:
        category = args.category or "General"
        trivia, raw = generate_trivia(
            model,
            tokenizer,
            category=category,
            fact=args.fact,
            max_tokens=args.max_tokens,
            temp=args.temp,
        )
        if trivia is None:
            print(raw)
            raise SystemExit("Model output did not pass trivia JSON validation.")
        if args.json:
            print(json.dumps(trivia, indent=2, ensure_ascii=False))
        else:
            print(f"\n[{category}] {trivia['question']}\n")
            for letter, opt in zip(LETTERS, trivia["options"]):
                print(f"  {letter}) {opt}")
            print(f"\nAnswer: {trivia['answer']}")
        return

    if args.custom:
        run_custom_loop(model, tokenizer, max_tokens=args.max_tokens, temp=args.temp, as_json=args.json)
        return

    pool = load_fact_pool(Path(args.source), category_filter=args.category)
    run_quiz(
        model=model,
        tokenizer=tokenizer,
        pool=pool,
        rounds=args.rounds,
        max_tokens=args.max_tokens,
        temp=args.temp,
        seed=args.seed,
        show_fact=args.show_fact,
    )


if __name__ == "__main__":
    main()
