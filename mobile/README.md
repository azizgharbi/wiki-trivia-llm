# Wiki Trivia LLM — Standalone Offline Android APK

Self-contained React Native (`Expo` + `llama.rn`) Android app with **both** a fine-tuned **Qwen3-0.6B** GGUF model (`trivia-qwen3-0.6b-q4_k_m.gguf`, 397 MB) and 18,343 Wikipedia facts with 25,967 checked questions bundled **inside the APK** — install the APK and play immediately with zero setup or internet connection.

Topics: History, Science, Geometry, Technology, Sports, Arts, Literature, Music, Movies, Television, Pop Culture and Food, or all of them mixed. (Movies is called Films in the data, the training files and the code; only the name on screen changed.) The next question is generated in the background while you answer the current one, so most questions appear instantly.

**How a game goes.** The home screen leads with a **Mixed round** (all topics); the topics below show what you've played in each ("38 played, 74% right"), and a line under them sums up all your answers and your best streak (kept in `stats.json` in app storage). A round is 10 questions: a bar at the top fills one segment per question (green right, red wrong) next to your streak, and after each answer a strip slides up from the bottom with the verdict and a **Continue** button, with the question's Wikipedia fact below the options. After the tenth question come the **results**: the score, a dot per question, your longest streak and hints used, and every question with its answer; **Play another round** and **Topics** stay pinned at the bottom.

Design notes: questions, headlines and scores use Fraunces ([assets/fonts](assets/fonts), a static SemiBold instance of the variable font made with fontTools, SIL Open Font License) and everything else the system font; topic colors only identify topics, green and red only mean right and wrong. Motion only answers the player (a press spring, the right answer pulsing and a wrong one shaking, the feedback strip, the results reveal) and stops when Android's "Remove animations" is on; nothing animates continuously while the model writes, which would slow it down. The only haptics are a success or error pulse when an answer is revealed ([src/services/haptics.ts](src/services/haptics.ts)).

An optional timer gives 20 or 30 seconds per question ("Timer" on the home screen, remembered in `settings.json` in app storage; off by default). A bar counts down under the question and turns red for the last 5 seconds; when it runs out, the answer is shown and the question counts as wrong. The clock keeps running if you leave the app.

With hints on ("Hints" on the home screen, also remembered), each question offers two helps, each usable once: a **clue** and a **50:50** that takes away two wrong options. Clues for checked questions are written by the teacher and checked not to give the answer away ([../build_hints.py](../build_hints.py), merged in by `sync_facts.sh`); any other question gets a sentence from its Wikipedia fact that doesn't contain the answer, or only the 50:50 if no sentence qualifies ([src/services/hints.ts](src/services/hints.ts)). A right answer after a hint still counts, as "Correct, with a hint!". Using a hint doesn't pause the timer.

## How the Bundled Model Works
- **[plugins/withBundledModel.js](plugins/withBundledModel.js)** automatically:
  1. Places `../fused_qwen3/trivia-qwen3-0.6b-q4_k_m.gguf` into `android/app/src/main/assets/` (via hardlink/copy — never touches Metro bundler), removing any previously bundled `.gguf`.
  2. Adds `aaptOptions { noCompress "gguf" }` to `android/app/build.gradle` so the GGUF is stored uncompressed inside the APK.
  3. Sets `android:largeHeap="true"` and generates a small Kotlin native module (`BundledModelModule.kt`) that unpacks the GGUF to app storage on the first launch after each install/update (~3 seconds, after checking there is enough free space) and skips unpacking on every launch after that.
  4. Makes Gradle rebuild the JS bundle when a JSON file in `src/` changes. React Native's bundle task only watches `.js`/`.ts` files, so without this, an APK built after `sync_facts.sh` alone would still contain the old facts.
- **[../qwen_trivia_chat_template.jinja](../qwen_trivia_chat_template.jinja)** is a plain ChatML template used both for training and inside the GGUF (embedded by `export_gguf.sh`), so the app's prompt is exactly the trained one. The stock Qwen3 template's reasoning and tool-calling branches crash llama.rn on Android (see [Troubleshooting](#troubleshooting)).
- **Where questions come from: never the same one twice** ([src/services/questionSource.ts](src/services/questionSource.ts)). For each topic, in this order:
  1. **Checked questions** ("Verified"). Each bundled fact carries up to three questions that the teacher model wrote about different details of it and a second model double-checked (`verified` in `src/data/wikiFacts.json`; the judge rated the teacher's first question per fact 100% "good" on the 140-fact test, and a sample of 140 of the extra questions 97.9%). They are dealt first, instantly and without the model, one per fact each time through the deck.
  2. **New Wikipedia articles** ("New from Wikipedia"), once a topic's checked questions are used up and the phone is online. [src/services/onlineFacts.ts](src/services/onlineFacts.ts) searches Wikipedia for one of the topic's keywords at a random depth (one request returns 20 article intros), keeps articles that more than 300 people read in the last 30 days, cleans each intro into a 140–550 character fact and files it by topic with the same rules as the bundled facts ([src/services/factText.ts](src/services/factText.ts), using `src/data/factRules.json`, exported by `fetch_wiki.py --export-rules`). The on-device model then writes the question. About 8 facts per topic are downloaded ahead and kept on the phone, so some are ready even after going offline. An article is never used twice, and after a failed request (no connection) the app waits a minute before trying again.
  3. **New questions about the bundled facts** ("Fresh · Xs on-device"), when offline with nothing downloaded. Each question the model writes is compared with everything already asked about that fact (same answer, or nearly the same wording); a repeat counts as a failed try, so the next try, at a higher temperature, asks something else. A fact the model finds nothing new about in 3 tries is skipped from then on.

  When even that runs out, the quiz says the topic is done and suggests connecting to the internet. What was asked is remembered across launches, in app storage: `seen-verified.json` (checked questions shown), `question-history.json` (what the model's questions asked, used-up facts and Wikipedia articles) and `online-facts.json` (downloaded facts not yet used). Updating the app keeps them; uninstalling it or clearing its storage starts over.
- **[patches/llama.rn+0.10.1.patch](patches/llama.rn+0.10.1.patch)** is applied automatically by `npm install` (`patch-package` runs in `postinstall`). It turns native llama.rn errors into rejected promises instead of crashing the whole app.

---

## Prerequisites (macOS)

1. **Java 17 (required by Android Gradle)**
   ```bash
   brew install --cask zulu@17
   export JAVA_HOME=$(/usr/libexec/java_home -v 17)
   ```
2. **Android Studio** (installs Android SDK, NDK, and `adb`):
   - Open Android Studio -> **Settings → Languages & Frameworks → Android SDK**:
     - SDK Platforms: **Android 15 (API 35)**
     - SDK Tools: **Android SDK Build-Tools**, **Android SDK Platform-Tools**, **NDK (Side by side)**, **CMake**
   - Add to `~/.zshrc`:
     ```bash
     export ANDROID_HOME="$HOME/Library/Android/sdk"
     export PATH="$ANDROID_HOME/platform-tools:$PATH"
     ```

---

## Everyday Commands (Taskfile)

[`../Taskfile.yml`](../Taskfile.yml) holds the commands to maintain, test, run and build the project ([Task](https://taskfile.dev): `brew install go-task`). Run them from the project root; `task` lists them all.

| Command | What it does |
|---|---|
| `task check` | Every check, in parallel: TypeScript, ESLint (Expo rules), the app's Jest tests, the Python tests, a syntax check of the scripts, and whether the llama.rn patch still applies |
| `task apk` | The release APK; runs `check` first, and `prebuild` when `app.json`, a plugin, a package or the model changed |
| `task release` | `apk`, then copies it to `dist/wiki-trivia-<version>-qwen3-0.6b.apk` |
| `task play` | `apk`, then installs and opens it on the connected phone or emulator (`task emulator` starts one) |
| `task device:logs` | Follows the running app's log |
| `task maintain` | Package health against the Expo SDK (`expo install --check`, `expo-doctor`), outdated packages, then `check` |
| `task facts:sync` | The curated facts and hints into the app; runs by itself before the tests and builds when they changed |
| `task hints:teacher` / `task dataset:teacher` | The Antigravity teacher jobs (rerun to resume after the quota runs out) |

The dependencies do the upkeep: a build can't skip the checks, the tests always see the current facts, and a step whose inputs haven't changed is skipped. What the tests cover:
- **App** (`src/services/__tests__/`, Jest with `jest-expo`): turning model output into a playable question, hints never containing their answer, the fact clean-up for downloaded articles, the keys that stop repeats, the 50:50, round verdicts, and the saved stats and settings (with app storage replaced by an in-memory one).
- **Pipeline** ([`../tests/`](../tests), Python `unittest`): the rule checks for teacher questions and hints, cleaning and filing Wikipedia leads, and things that must match between the pipeline and the app (the model's system prompt, the topics, `factRules.json`, the hint key).
- **Shipped data** (`../tests/test_app_data.py`): every fact and question in `src/data/wikiFacts.json` (12 topics, four different options with the answer among them, no hint containing its answer, no two facts with the same id, every written hint merged in).

## Build the Standalone Self-Contained APK

`task release` (above) does all of this. By hand: make sure `../fused_qwen3/trivia-qwen3-0.6b-q4_k_m.gguf` exists (created by `./export_gguf.sh`, see [Training the Model](#training-the-model)), then run:

```bash
cd mobile

# 1. Install dependencies
npm install

# 2. Generate Android project (bundles the 397 MB GGUF into android/app/src/main/assets/)
npx expo prebuild --platform android --clean

# 3. Build standalone release APK (~515 MB, includes the model!)
npm run apk:release
```

`npm run apk:release` runs `./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a,x86_64`: llama.rn only ships native libraries for 64-bit ARM (phones) and x86_64 (emulators), so building other CPU types would only produce an APK that crashes at model load on them.

Your self-contained APK will be at:
```
mobile/android/app/build/outputs/apk/release/app-release.apk
```

Install on your USB-connected Android phone:
```bash
adb install -r mobile/android/app/build/outputs/apk/release/app-release.apk
```
*(Or copy `app-release.apk` to your phone and tap to install.)*

---

## Updating Facts, Topics, Icon or Model Later
- After re-running `fetch_wiki.py`: re-run `build_dataset_v2.py` (it writes `wiki_facts_curated.jsonl`), then `./mobile/scripts/sync_facts.sh`
- **More facts for the app** (without changing what the model is trained and tested on): collect them into a second file, skipping the articles already used, then let the teacher write and check their questions:
  ```bash
  .venv/bin/python fetch_wiki.py --per-category 1600 --output wiki_facts_more.jsonl --exclude wiki_facts.jsonl --seed 7 --max-scanned 1500000
  .venv/bin/python build_dataset_v2.py --extra-per-fact 2 --app-facts wiki_facts_more.jsonl
  ./mobile/scripts/sync_facts.sh
  ```
  `--app-facts` facts get checked questions (3 per fact, like the others) but never enter `data_v2/`. The teacher needs a few thousand Antigravity calls for 10,000 facts; when the quota runs out, `build_dataset_v2.py` stops early, and rerunning it later resumes from its cache.
- **Hints for the checked questions** (after `build_dataset_v2.py` has written `wiki_facts_curated.jsonl`):
  ```bash
  .venv/bin/python build_hints.py --first-only   # each fact's first question: the ones players see first
  .venv/bin/python build_hints.py                # then the rest
  ./mobile/scripts/sync_facts.sh                 # adds hints.jsonl to the app's facts
  ```
  The teacher writes one short clue per question that nudges toward the answer without naming it; code checks then drop clues containing the answer (or a distinctive word of it) or tricks like "starts with", and a second model drops those that give the answer away, aren't true or don't help (about 9 in 10 pass). Like `build_dataset_v2.py`, it stops when the Antigravity quota runs out and resumes from its cache. `--limit 50` makes a quick trial.
- **After changing the topic rules** in `fetch_wiki.py`, also run `.venv/bin/python fetch_wiki.py --export-rules mobile/src/data/factRules.json`, so the app files downloaded articles the same way.
- **Add a topic:** add its keyword rules to `CATEGORY_RULES` in `../fetch_wiki.py`, then collect facts for it without touching the existing ones:
  ```bash
  .venv/bin/python fetch_wiki.py --append --categories <NewTopic>
  .venv/bin/python build_dataset_v2.py
  ./mobile/scripts/sync_facts.sh
  ```
  Then add the topic to `CATEGORIES` in `src/types/trivia.ts` and give it a label, accent color and icon in `categoryStyles` in `src/theme.ts`, and retrain (see below) so the model has seen the new topic.
- **App icon:** edit and run `python3 scripts/make_icons.py` (renders the PNGs in `assets/` with headless Chrome), then `npx expo prebuild --platform android`.
- After re-running `./export_gguf.sh`: re-run `npx expo prebuild --platform android --clean` and `./gradlew assembleRelease`.

---

## Training the Model

All commands run from the repo root. Each step caches its work, so reruns only redo what changed. Set up Python once with `python3 -m venv .venv && .venv/bin/pip install -r requirements.txt`; the teacher steps also need the Antigravity CLI (`agy`), the export needs `uv`, and evaluation needs `llama-server` (`brew install llama.cpp`).

1. **Facts:** `.venv/bin/python fetch_wiki.py` collects Wikipedia lead paragraphs per topic (`--append --categories …` adds facts without touching existing ones).
2. **Dataset:** `.venv/bin/python build_dataset_v2.py`. A large teacher model (Gemini 4 through the Antigravity CLI, `agy`) writes one question per fact and rates whether the fact fits its topic and how interesting it is. A second model then answers each question from the fact alone, and questions it gets wrong or finds ambiguous are dropped. It writes `data_v2/` (train/valid/test; the 140 test facts are never trained on) and `wiki_facts_curated.jsonl`, the facts the app uses: those that fit their topic and aren't rated dull, each with its checked questions. Options:
   - `--extra-per-fact 2` also has the teacher write 2 more questions per training fact, each about a different detail (checked the same way). They triple the training data, and the checked ones also go to the app.
   - `--app-facts wiki_facts_more.jsonl` adds facts for the app only: they get checked questions the same way but stay out of the train/valid/test splits.
   - `--offline` rebuilds everything from the cache without calling the teacher; `--accept-unverified-extra` keeps extra questions the verifier hasn't checked yet (for example when the Antigravity quota ran out between the two steps).
3. **Train:** `.venv/bin/python -m mlx_lm lora -c lora_qwen3.yaml`. This is LoRA on every layer of the full-precision Qwen3-0.6B, for 3 passes over the data: set `iters` in the YAML (and the same number in the learning-rate schedule) to 3 × the lines in `data_v2/train.jsonl` ÷ 8. Keep the **final** checkpoint. Validation loss is lowest after the first pass and rises afterwards, yet the judge rated the final checkpoint's questions clearly better (72.9% good instead of 65.7%), so validation loss is not a good guide here. The shipped model was trained this way on the 2,333 original questions (a build without `--extra-per-fact`: 875 iterations, about 40 minutes on an M1 Pro).
4. **Export:** `./export_gguf.sh` fuses the adapters, converts to GGUF, quantizes to Q4_K_M and embeds the chat template, producing `fused_qwen3/trivia-qwen3-0.6b-q4_k_m.gguf`.
5. **Evaluate:** `.venv/bin/python eval_student.py --label <name> --model <gguf>` generates questions for the 140 held-out facts with the app's exact settings, then a judge model from a different family than the teacher grades each one.

Results on the 140 held-out facts (Claude Opus 5.5 as judge):

| | Llama 3.2 1B (before) | Qwen3-0.6B, 1 pass | Qwen3-0.6B, 3 passes (shipped) | Teacher |
|---|---|---|---|---|
| Model size in the APK | 808 MB | 397 MB | **397 MB** | — |
| "Good" questions (answer correct, the only correct option, self-contained) | 45.0% | 65.7% | **72.9%** | 100% |
| Answer correct | 70.0% | 82.1% | **85.0%** | 100% |
| Only one correct option | 50.7% | 72.9% | **77.1%** | 100% |
| Wrong-option quality (1–5) | 2.18 | 2.68 | **2.77** | 3.94 |
| Overall quality (1–5) | 1.94 | 2.55 | **2.76** | 3.51 |

More training data did not help this model. With the teacher's 2 extra questions per fact (checked the same way), one pass scored *lower* than the shipped model with the Gemini 4 judge (`--judge-model gemini-4-neon-medium`, used for every model below so they compare fairly), and three passes only matched it:

| Model (Gemini 4 judge) | Training questions | Passes | "Good" |
|---|---|---|---|
| Llama 3.2 1B (before) | 621 | — | 49.3% |
| Qwen3-0.6B, lowest validation loss | 2,333 | 1 | 60.7% |
| **Qwen3-0.6B, final checkpoint (shipped)** | 2,333 | 3 | **68.6%** |
| Qwen3-0.6B + extras for half the topics | 4,744 | 1.2 | 63.6% |
| Qwen3-0.6B + extras for every topic | 6,975 | 1.2 | 62.1% |
| Qwen3-0.6B + extras for every topic | 6,975 | 3 | 67.9% |

With 140 test facts a single score is only accurate to about ±4 points, so the three 1-pass models are effectively tied, and so are the two 3-pass ones: three passes help, but three times the questions don't (and take three times as long to train). The model writes about 7 good questions in 10, which is why the app serves the teacher's checked questions first.

Retraining on all twelve topics didn't help either. Trained like the shipped model on the 4,016 original questions of all 12 topics (`lora_qwen3_12t.yaml`, 3 passes), it wrote 65.8% good questions on the 12-topic test set (240 facts), against 75.0% for the shipped model, which has never seen the five new topics. It was worse on the original seven (89 against 97 good, of 140) and on the new five (69 against 83, of 100), so the app keeps the shipped model.

A bigger model does help. Qwen3-1.7B, trained exactly like the shipped model (`lora_qwen3_1.7b.yaml`: the 2,333 original questions, 3 passes, final checkpoint), wrote 88.6% good questions with the same judge, and 17 or 18 of 20 in every topic. The cost is size and speed (timed on the 4-core emulator, with every question written by the model):

| | Qwen3-0.6B (shipped) | Qwen3-1.7B |
|---|---|---|
| "Good" questions (Gemini 4 judge) | 68.6% | **88.6%** |
| Answer correct | 77.1% | **91.4%** |
| APK size | **515 MB** | 1.23 GB |
| Time per question (average of 6) | **1.3 s** | 2.4 s |
| Writing speed | **~92 tok/s** | ~44 tok/s |
| From launch until the model is ready | **1–2 s** | 4–6 s |

The app keeps the 0.6B: it is less than half the size and about twice as fast, and most questions come from the checked set anyway. The 1.7B's weights, trained adapters, exported model and APK were deleted to free 13 GB; its training config (`lora_qwen3_1.7b.yaml`) and test results (`eval_results/qwen3-1.7b@gemini.*`) are kept. To switch anyway:

1. Download `Qwen/Qwen3-1.7B` from Hugging Face into `base_models/Qwen3-1.7B`, and set up `base_models/Qwen3-1.7B-chatml` like the 0.6B one: links to the downloaded weights, with `qwen_trivia_chat_template.jinja` as the tokenizer's chat template.
2. Train it with `.venv/bin/python -m mlx_lm lora -c lora_qwen3_1.7b.yaml`. For 3 passes, `iters` (and the same number in `lr_schedule.arguments`) should be the number of lines in `data_v2_orig/train.jsonl` × 3 ÷ 8. The 875 in the file was right for the original 7 topics and took about 2.5 hours on this Mac.
3. Export it with `MODEL=base_models/Qwen3-1.7B-chatml ADAPTER_PATH=./adapters_qwen3_1.7b SAVE_PATH=./fused_qwen3_1.7b NAME=trivia-qwen3-1.7b ./export_gguf.sh`.
4. Point `modelSource` and `assetName` in `app.json` at `trivia-qwen3-1.7b-q4_k_m.gguf`, set `MODEL_FILENAME` and `MODEL_DISPLAY_NAME` in `src/services/modelStorage.ts`, then prebuild and build as usual.

The previous model was a 4-bit Llama 3.2 1B, LoRA-trained on 621 questions from a small local teacher (Qwen2.5-3B), then quantized a second time for the phone. The new one is half the size, trained on 2,333 verified questions across all seven topics, and quantized only once.

---

## Performance

Each generation logs its timings, which you can watch with `adb logcat -s ReactNativeJS | grep TriviaEngine`:
```
[TriviaEngine] History try 1: prompt 82 tok/474ms, output 69 tok/944ms (73.1 tok/s), wall 1448ms, valid
```
What keeps questions fast (measured on a 4-core arm64 emulator):
- **No continuous animations while the model is writing.** Spinners and pulsing placeholders redraw every frame on the same CPU cores as the model's threads; they made the first question 3–5x slower (5–10s instead of 1–2s). The loading placeholder (`src/screens/quiz/QuestionSkeleton.tsx`) is static on purpose, with a seconds counter that changes once per second.
- **Warm-up after loading.** `triviaEngine.load()` runs the system prompt through the model in the background while the player picks a topic. llama.rn keeps it in its KV cache, so each question only has to read its own fact.
- **Prefetching.** The next question is generated while the current one is answered.
- **Model size.** Qwen3-0.6B reads 397 MB of weights per generated token, half as much as the previous 1B model, which matters most on phones, where memory bandwidth limits generation speed. `Q4_K_M` is used because, on the previous model, a pure `Q4_0` export was about 1.5x faster but got noticeably more answers wrong.

---

## Troubleshooting

**"There was a problem loading the project. Unknown: St13runtime_error" right after the model loads**

llama.rn 0.10.1 checks the GGUF's chat template on the JS thread after loading the model. Stock templates with tool-calling branches (Llama 3.2, Qwen3) raise an exception during that check, and llama.rn's prebuilt native core carries its own copy of the C++ runtime, so nothing can catch that exception by type: it escapes into React Native and tears the app down. Two fixes are in place:
- `patches/llama.rn+0.10.1.patch`: make sure `npm install` printed `llama.rn@0.10.1 ✔`, then rebuild the app.
- The GGUF must embed the training template, `qwen_trivia_chat_template.jinja` (`./export_gguf.sh` does this). If the app logs `[TriviaEngine] The bundled GGUF chat template failed validation`, the bundled GGUF still has the stock template.

**Android "16 KB page size" compatibility**

React Native 0.76 (Expo SDK 52) ships native libraries aligned for 4 KB memory pages, so devices with 16 KB pages run the app in compatibility mode. It works, but Google Play requires 16 KB support for new apps and updates targeting Android 15+. Full support needs Expo SDK 53+ (React Native 0.79+).
