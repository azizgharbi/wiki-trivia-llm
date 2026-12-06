# Wiki Trivia LLM

An offline trivia game for Android, built on 18,343 real Wikipedia facts across 12 topics. A large teacher model wrote and checked 25,967 questions ahead of time; after those, a fine-tuned Qwen3-0.6B writes new ones right on the phone (a 397 MB GGUF run with llama.rn), also from fresh Wikipedia articles when the phone is online. It never asks the same question twice.

You play rounds of 10 questions, with an optional 20- or 30-second timer and optional hints (a clue and a 50:50), and after each answer the app shows the Wikipedia fact the question came from.

<p align="center">
  <img src="docs/screenshots/home.png" width="30%" alt="Home screen: a mixed round, the timer and hints settings, and the topics">
  &nbsp;
  <img src="docs/screenshots/question.png" width="30%" alt="A Television question with the 20-second timer running and the clue and 50:50 buttons">
  &nbsp;
  <img src="docs/screenshots/hints.png" width="30%" alt="A Food question after using both hints: a clue from the article, and two wrong answers struck out">
</p>
<p align="center">
  <img src="docs/screenshots/answer.png" width="30%" alt="A right answer: the option turns green, the Wikipedia fact appears, and a Correct strip with a Continue button slides up">
  &nbsp;
  <img src="docs/screenshots/results.png" width="30%" alt="Round results: 9 of 10 right, a dot per question, the longest streak, hints used, and a review of every answer">
</p>

## What's in the repository

| Path | What it is |
|---|---|
| [`mobile/`](mobile) | The Android app (Expo, React Native, llama.rn) and its [full documentation](mobile/README.md) |
| `fetch_wiki.py` | Collects Wikipedia lead paragraphs, cleans them and files them by topic |
| `build_dataset_v2.py` | Has the teacher (Gemini, through the Antigravity CLI) write and check questions, then builds the training data and the app's facts |
| `build_hints.py` | Has the teacher write a hint for every checked question, and a second model check it |
| `lora_qwen3*.yaml`, `export_gguf.sh` | Fine-tuning Qwen3 with MLX, and exporting the GGUF the app bundles |
| `eval_student.py` | Writes test questions with a GGUF and has a judge model grade them |
| `wiki_facts*.jsonl`, `hints.jsonl`, `.cache/teacher_v2/` | The facts, the hints, and every teacher answer so far, so everything can be rebuilt without the teacher |
| `tests/`, `Taskfile.yml` | The pipeline's tests, and the everyday commands |

## Getting started

You need macOS (Apple Silicon for training), Node.js, Java 17, Android Studio with the SDK and NDK, Python 3 and [Task](https://taskfile.dev).

```bash
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
task setup   # the app's npm packages
task check   # types, lint, every test, checks on the app's facts
task play    # build the release APK and run it on a connected phone or emulator
```

The model isn't in the repository (397 MB, over GitHub's file size limit). Train and export it as [Training the Model](mobile/README.md#training-the-model) describes, which creates `fused_qwen3/trivia-qwen3-0.6b-q4_k_m.gguf`. Run `task` to list every command.

## License

- The code: [MIT](LICENSE).
- The facts, and the questions and hints written from them (`wiki_facts*.jsonl`, `hints.jsonl`, `.cache/teacher_v2/`, `mobile/src/data/wikiFacts.json`): text from [Wikipedia](https://en.wikipedia.org) by its contributors, shortened and cleaned, under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Share them under the same license.
- The Fraunces font in `mobile/assets/fonts/`: [SIL Open Font License 1.1](mobile/assets/fonts/Fraunces-OFL.txt).
- The base model, Qwen3-0.6B (not included), is under the Apache 2.0 license.
