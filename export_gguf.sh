#!/usr/bin/env bash
set -euo pipefail

# Export fused MLX LoRA model to a spec-compliant, mobile-ready quantized GGUF for Android / llama.cpp.
# Note: Uses llama.cpp's official convert_hf_to_gguf.py instead of `mlx_lm.fuse --export-gguf`,
# because mlx_lm's built-in GGUF exporter writes legacy Llama 1/2 SentencePiece metadata and uint32
# token_type (which modern llama.cpp rejects for Llama 3.2).
#
# Usage:
#   ./export_gguf.sh                 # Qwen3-0.6B (adapters_qwen3 -> fused_qwen3), Q4_K_M
#   ./export_gguf.sh Q5_K_M          # custom quantization (e.g. Q4_0, Q4_K_M, Q5_K_M, Q8_0)
#   PRESET=llama ./export_gguf.sh    # the previous Llama-3.2-1B model (adapters -> fused_model)
#   REFUSE=1 ./export_gguf.sh        # force re-fusing adapters before converting
# MODEL, ADAPTER_PATH, SAVE_PATH, NAME, CHAT_TEMPLATE and DEQUANTIZE override the preset.

PRESET="${PRESET:-qwen3}"
case "$PRESET" in
  qwen3)
    # Full-precision base (see lora_qwen3.yaml), so no dequantize step: the GGUF is quantized once.
    : "${MODEL:=base_models/Qwen3-0.6B-chatml}" "${ADAPTER_PATH:=./adapters_qwen3}" \
      "${SAVE_PATH:=./fused_qwen3}" "${NAME:=trivia-qwen3-0.6b}" \
      "${CHAT_TEMPLATE:=./qwen_trivia_chat_template.jinja}" "${DEQUANTIZE:=0}"
    ;;
  llama)
    : "${MODEL:=mlx-community/Llama-3.2-1B-Instruct-4bit}" "${ADAPTER_PATH:=./adapters}" \
      "${SAVE_PATH:=./fused_model}" "${NAME:=trivia-llama-1b}" \
      "${CHAT_TEMPLATE:=./trivia_chat_template.jinja}" "${DEQUANTIZE:=1}"
    ;;
  *)
    echo "Error: unknown PRESET '$PRESET' (use qwen3 or llama)." >&2
    exit 1
    ;;
esac
QUANT="${1:-Q4_K_M}"
REFUSE="${REFUSE:-0}"
QUANT_LOWER="$(printf '%s' "$QUANT" | tr '[:upper:]' '[:lower:]')"

F16_PATH="${SAVE_PATH}/${NAME}-f16.gguf"
OUT_PATH="${SAVE_PATH}/${NAME}-${QUANT_LOWER}.gguf"

if [[ ! -f "$CHAT_TEMPLATE" ]]; then
  echo "Error: Chat template not found: $CHAT_TEMPLATE" >&2
  exit 1
fi

# Resolve mlx_lm.fuse from local .venv if present
if [[ -x ".venv/bin/mlx_lm.fuse" ]]; then
  MLX_FUSE=".venv/bin/mlx_lm.fuse"
elif command -v mlx_lm.fuse >/dev/null 2>&1; then
  MLX_FUSE="mlx_lm.fuse"
else
  echo "Error: mlx_lm.fuse not found (.venv/bin/mlx_lm.fuse or PATH)." >&2
  exit 1
fi

for bin in llama-quantize llama-cli uv git; do
  if ! command -v "$bin" >/dev/null 2>&1; then
    echo "Error: '$bin' not found in PATH." >&2
    exit 1
  fi
done

if [[ ! -d "$ADAPTER_PATH" ]]; then
  echo "Error: Adapter directory not found: $ADAPTER_PATH" >&2
  exit 1
fi

# Step 1: Fuse the MLX LoRA adapters into standard Hugging Face safetensors
if [[ "$REFUSE" == "1" || ! -f "${SAVE_PATH}/model.safetensors" ]]; then
  echo "==> Step 1/4: Fusing ${ADAPTER_PATH} into ${MODEL} -> ${SAVE_PATH}..."
  FUSE_ARGS=(--model "$MODEL" --adapter-path "$ADAPTER_PATH" --save-path "$SAVE_PATH")
  if [[ "$DEQUANTIZE" == "1" ]]; then
    FUSE_ARGS+=(--dequantize)
  fi
  "$MLX_FUSE" "${FUSE_ARGS[@]}"
else
  echo "==> Step 1/4: Reusing existing fused Hugging Face weights in ${SAVE_PATH} (set REFUSE=1 to re-fuse)."
fi

# Step 2: Convert Hugging Face safetensors -> FP16 GGUF via llama.cpp's official converter
CONVERTER_DIR=".cache/llama_cpp_converter"
CONVERTER_SCRIPT="${CONVERTER_DIR}/convert_hf_to_gguf.py"

if [[ ! -f "$CONVERTER_SCRIPT" || ! -d "${CONVERTER_DIR}/conversion" || ! -d "${CONVERTER_DIR}/gguf-py" ]]; then
  echo "==> Fetching llama.cpp converter (sparse checkout: convert_hf_to_gguf.py, conversion/, gguf-py/)..."
  rm -rf "$CONVERTER_DIR"
  git init -q "$CONVERTER_DIR"
  git -C "$CONVERTER_DIR" remote add origin https://github.com/ggml-org/llama.cpp.git
  git -C "$CONVERTER_DIR" config core.sparseCheckout true
  printf "/convert_hf_to_gguf.py\n/conversion/\n/gguf-py/\n" > "${CONVERTER_DIR}/.git/info/sparse-checkout"
  git -C "$CONVERTER_DIR" fetch -q --depth 1 --filter=blob:none origin master
  git -C "$CONVERTER_DIR" checkout -q FETCH_HEAD
fi

echo "==> Step 2/4: Converting ${SAVE_PATH} to FP16 GGUF via llama.cpp converter..."
uv run --python 3.12 \
  --with "${CONVERTER_DIR}/gguf-py" \
  --with torch \
  --with transformers \
  --with safetensors \
  --with sentencepiece \
  --with pyyaml \
  "$CONVERTER_SCRIPT" "$SAVE_PATH" \
  --outfile "$F16_PATH" \
  --outtype f16

# Step 3: Quantize FP16 GGUF for Android
echo ""
echo "==> Step 3/4: Quantizing FP16 GGUF to ${QUANT}..."
llama-quantize "$F16_PATH" "$OUT_PATH" "$QUANT"

# Step 4: Embed the training-format chat template.
# Stock templates (Llama 3.2, Qwen3) have tool-calling/reasoning branches that throw inside
# llama.cpp's template probing, which crashed llama.rn on Android at model load
# ("Unknown: St13runtime_error"). These templates render the trained prompt without throwing.
echo ""
echo "==> Step 4/4: Embedding ${CHAT_TEMPLATE} as the GGUF chat template..."
uv run --python 3.12 \
  --with "${CONVERTER_DIR}/gguf-py" \
  python "${CONVERTER_DIR}/gguf-py/gguf/scripts/gguf_new_metadata.py" \
  "$OUT_PATH" "${OUT_PATH}.tmp" \
  --chat-template-file "$CHAT_TEMPLATE" \
  --force
mv "${OUT_PATH}.tmp" "$OUT_PATH"

echo ""
echo "Export complete!"
ls -lh "$F16_PATH" "$OUT_PATH"

echo ""
echo "==> Smoke testing ${OUT_PATH} with llama-cli..."
llama-cli \
  -m "$OUT_PATH" \
  --jinja \
  --temp 0.0 \
  -n 200 \
  --no-display-prompt \
  --single-turn \
  -sys "Generate a multiple-choice trivia question in strict JSON from the given category and fact. Return ONLY valid JSON with keys: question, options (4 unique strings), answer (exact match to one option)." \
  -p $'Category: Geometry\nFact: The Pythagorean theorem states that in a right triangle, the square of the hypotenuse equals the sum of the squares of the other two sides.'
