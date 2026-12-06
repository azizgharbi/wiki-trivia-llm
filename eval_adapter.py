"""Evaluate strict-JSON trivia compliance on data/test.jsonl (base vs LoRA adapter)."""

import argparse
import json
from collections import Counter
from pathlib import Path
from typing import Dict, List, Optional, Tuple

from tqdm import tqdm

from build_dataset import validate_and_normalize


def evaluate_model(
    model_id: str,
    adapter_path: Optional[str],
    samples: List[Dict],
    max_tokens: int,
    show_samples: int,
) -> Dict[str, float]:
    from mlx_lm import generate, load
    from mlx_lm.sample_utils import make_sampler

    label = f"{model_id} + {adapter_path}" if adapter_path else f"{model_id} (base)"
    print(f"\nEvaluating: {label}")
    model, tokenizer = load(model_id, adapter_path=adapter_path)
    sampler = make_sampler(temp=0.0)

    strict_json_ok = 0
    schema_ok = 0
    reasons: Counter = Counter()
    examples_to_show: List[Tuple[str, str, Optional[str]]] = []

    for row in tqdm(samples, desc="Evaluating", unit="sample"):
        # Drop the reference assistant message for inference
        prompt_messages = [m for m in row["messages"] if m["role"] != "assistant"]
        prompt = tokenizer.apply_chat_template(
            prompt_messages, tokenize=False, add_generation_prompt=True
        )
        raw = generate(
            model,
            tokenizer,
            prompt=prompt,
            max_tokens=max_tokens,
            sampler=sampler,
        ).strip()

        err = None
        try:
            parsed = json.loads(raw)
            strict_json_ok += 1
            clean, reason = validate_and_normalize(parsed, rng=None)
            if clean is not None:
                schema_ok += 1
            else:
                err = reason or "schema_failed"
                reasons[err] += 1
        except json.JSONDecodeError:
            err = "invalid_strict_json"
            reasons[err] += 1

        if len(examples_to_show) < show_samples:
            user_text = prompt_messages[-1]["content"]
            examples_to_show.append((user_text, raw, err))

    total = len(samples)
    strict_rate = 100.0 * strict_json_ok / total
    schema_rate = 100.0 * schema_ok / total

    print(f"Strict JSON valid:    {strict_json_ok}/{total} ({strict_rate:.1f}%)")
    print(f"Full schema valid:    {schema_ok}/{total} ({schema_rate:.1f}%)")
    if reasons:
        print("Failure breakdown:   ", dict(reasons))

    if examples_to_show:
        print("\nSample outputs:")
        for idx, (user_text, raw, err) in enumerate(examples_to_show, 1):
            status = "OK" if err is None else f"FAIL ({err})"
            first_line = user_text.splitlines()[0]
            print(f"  [{idx}] {first_line} -> {status}")
            print(f"      {raw}")

    return {"strict_json_pct": strict_rate, "schema_valid_pct": schema_rate}


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Evaluate trained LoRA adapter on strict-JSON trivia generation."
    )
    parser.add_argument(
        "--model",
        type=str,
        default="mlx-community/Llama-3.2-1B-Instruct-4bit",
        help="Base MLX model path or HF repo.",
    )
    parser.add_argument(
        "--adapter-path",
        type=str,
        default="./adapters",
        help="Path to LoRA adapters directory (default: ./adapters).",
    )
    parser.add_argument(
        "--data",
        type=str,
        default="data/test.jsonl",
        help="JSONL split to evaluate on (default: data/test.jsonl).",
    )
    parser.add_argument(
        "--max-samples",
        type=int,
        default=50,
        help="Maximum number of samples to evaluate (default: 50, <=0 for all).",
    )
    parser.add_argument(
        "--max-tokens",
        type=int,
        default=256,
        help="Maximum tokens to generate per sample (default: 256).",
    )
    parser.add_argument(
        "--show-samples",
        type=int,
        default=3,
        help="Number of sample outputs to print (default: 3).",
    )
    parser.add_argument(
        "--compare-base",
        action="store_true",
        help="Also evaluate the unadapted base model for before/after comparison.",
    )
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    data_path = Path(args.data)
    if not data_path.exists():
        raise SystemExit(f"Evaluation file not found: {data_path}")

    with open(data_path, "r", encoding="utf-8") as f:
        samples = [json.loads(line) for line in f if line.strip()]

    if args.max_samples > 0:
        samples = samples[: args.max_samples]

    if not samples:
        raise SystemExit(f"No samples found in {data_path}")

    if args.compare_base:
        evaluate_model(
            model_id=args.model,
            adapter_path=None,
            samples=samples,
            max_tokens=args.max_tokens,
            show_samples=args.show_samples,
        )

    evaluate_model(
        model_id=args.model,
        adapter_path=args.adapter_path,
        samples=samples,
        max_tokens=args.max_tokens,
        show_samples=args.show_samples,
    )


if __name__ == "__main__":
    main()
