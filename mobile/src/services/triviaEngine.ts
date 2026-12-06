import { initLlama, LlamaContext } from 'llama.rn';
import { TriviaQuestion, WikiFact } from '../types/trivia';
import { CpuInfo, getCpuInfo } from './modelStorage';
import { allCoresMask, extractJson, STUDENT_SYSTEM_PROMPT, validateTrivia } from './triviaParsing';

export { STUDENT_SYSTEM_PROMPT };

const TRIVIA_JSON_SCHEMA = {
  type: 'object',
  properties: {
    question: { type: 'string' },
    options: {
      type: 'array',
      items: { type: 'string' },
      minItems: 4,
      maxItems: 4,
    },
    answer: { type: 'string' },
  },
  required: ['question', 'options', 'answer'],
  additionalProperties: false,
} as const;

// End-of-turn markers of the supported model families (Llama 3, Qwen/ChatML).
const STOP_TOKENS = ['<|eot_id|>', '<|end_of_text|>', '<|im_end|>', '<|endoftext|>', '</s>'];

/**
 * llama.rn pins inference threads to the fastest cores, ranked by cpufreq. If no core
 * reports a frequency (some emulators) that ranking is empty, so spread the threads over
 * every core instead. Otherwise keep llama.rn's choice: a fixed mask such as 0x0f would
 * pin inference to cores 0-3, which on most phones are the slow efficiency cores.
 */
function cpuAffinityParams(cpu: CpuInfo): { cpu_mask?: string; cpu_strict?: boolean } {
  if (cpu.hasCpuFreq) return {};
  return { cpu_mask: allCoresMask(cpu.cores), cpu_strict: false };
}

export class GenerationCancelledError extends Error {
  constructor() {
    super('Question generation was cancelled.');
    this.name = 'GenerationCancelledError';
  }
}

/** Every try gave invalid JSON or a question the player was already asked. */
export class NoNewQuestionError extends Error {
  constructor(detail: string) {
    super(`The model didn't write a new question about this fact (${detail}).`);
    this.name = 'NoNewQuestionError';
  }
}

/** True if the player was already asked this (see seenStore.isRepeat). */
export type RepeatCheck = (candidate: { question: string; answer: string }) => boolean;

/** A queued or running question generation. */
export interface GenerationTask {
  promise: Promise<TriviaQuestion>;
  /** Drops the task: a queued task never starts, a running one stops at the next token. */
  cancel: () => void;
}

interface CancelToken {
  cancelled: boolean;
}

class TriviaEngine {
  private context: LlamaContext | null = null;
  private loadedUri: string | null = null;
  /** Tail of the generation queue: the context can only run one completion at a time. */
  private queue: Promise<unknown> = Promise.resolve();
  private runningToken: CancelToken | null = null;
  /** Generations requested before the model finished loading wait here. */
  private loadWaiters: (() => void)[] = [];

  isReady(): boolean {
    return this.context !== null;
  }

  private whenLoaded(): Promise<void> {
    return this.context ? Promise.resolve() : new Promise((resolve) => this.loadWaiters.push(resolve));
  }

  /**
   * Queues a question generation behind any generation already running. A question `isRepeat`
   * rejects counts as a failed try, so the next try (at a higher temperature) asks something else.
   */
  generate(fact: WikiFact, isRepeat?: RepeatCheck): GenerationTask {
    const token: CancelToken = { cancelled: false };
    const promise = this.queue.then(async () => {
      await this.whenLoaded();
      if (token.cancelled) throw new GenerationCancelledError();
      this.runningToken = token;
      try {
        return await this.generateFromFact(fact, token, isRepeat);
      } finally {
        this.runningToken = null;
      }
    });
    this.queue = promise.catch(() => undefined);
    return {
      promise,
      cancel: () => {
        if (token.cancelled) return;
        token.cancelled = true;
        if (this.runningToken === token) this.stopRunningCompletion();
      },
    };
  }

  private stopRunningCompletion(): void {
    try {
      // llama.rn types this as Promise<void>, but the JSI function returns undefined.
      void Promise.resolve(this.context?.stopCompletion()).catch(() => undefined);
    } catch {
      // The context may already be released; nothing left to stop.
    }
  }

  async load(modelUri: string): Promise<void> {
    if (this.context && this.loadedUri === modelUri) {
      return;
    }
    // Only release an already-loaded model: release() waits for the generation queue, and
    // generations requested before the first load are themselves waiting for this load.
    if (this.context) await this.release();

    const cpu = await getCpuInfo();
    // No chat_template override: the GGUF embeds the template the model was trained with
    // (qwen_trivia_chat_template.jinja, see export_gguf.sh), so prompts match training exactly.
    this.context = await initLlama({
      model: modelUri,
      n_ctx: 1024,
      n_batch: 256,
      n_parallel: 1, // Avoid llama.rn's default 8x KV-cache slots
      n_threads: 4,
      ...cpuAffinityParams(cpu),
      n_gpu_layers: 0,
      no_gpu_devices: true, // A 1B Q4 model runs fine on CPU; skips OpenCL/Hexagon probing
      use_mlock: false,
      use_mmap: true,
    });
    this.loadedUri = modelUri;
    this.loadWaiters.splice(0).forEach((resolve) => resolve());

    if (!this.context.isJinjaSupported()) {
      console.warn(
        '[TriviaEngine] The bundled GGUF chat template failed validation, so prompts fall back to ' +
          "llama.cpp's built-in chat format instead of the training format. Re-run " +
          './export_gguf.sh (it embeds the training chat template) and rebuild the APK.',
      );
    }

    this.warmUp();
  }

  /**
   * Runs the start that every prompt shares (system prompt + chat header) through the model
   * once, in the background, while the player is still picking a topic. The first pass after
   * loading runs several times slower than later ones, and llama.rn keeps the evaluated prefix
   * in its KV cache, so the first real question only has to read its own fact.
   */
  private warmUp(): void {
    const run = this.queue.then(async () => {
      const context = this.context;
      if (!context) return;
      const startedAt = Date.now();
      try {
        const result = await context.completion({
          messages: [
            { role: 'system', content: STUDENT_SYSTEM_PROMPT },
            { role: 'user', content: 'Category: ' },
          ],
          n_predict: 1,
          temperature: 0,
        });
        console.log(
          `[TriviaEngine] warm-up: prompt ${result.timings.prompt_n} tok/` +
            `${Math.round(result.timings.prompt_ms)}ms, wall ${Date.now() - startedAt}ms`,
        );
      } catch (err) {
        console.warn('[TriviaEngine] Warm-up failed; the first question will be slower.', err);
      }
    });
    this.queue = run;
  }

  async release(): Promise<void> {
    if (this.runningToken) {
      this.runningToken.cancelled = true;
      this.stopRunningCompletion();
    }
    await this.queue;
    if (this.context) {
      await this.context.release();
      this.context = null;
      this.loadedUri = null;
    }
  }

  private async generateFromFact(
    fact: WikiFact,
    token: CancelToken,
    isRepeat?: RepeatCheck,
    maxRetries = 2,
  ): Promise<TriviaQuestion> {
    const context = this.context;
    if (!context) {
      throw new Error('Model is not loaded yet.');
    }

    const userMessage = `Category: ${fact.category}\nFact: ${fact.fact}`;
    const startedAt = Date.now();
    let invalid = 0;
    let repeats = 0;

    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      if (token.cancelled) throw new GenerationCancelledError();
      const attemptStartedAt = Date.now();
      const temperature = attempt === 0 ? 0.25 : 0.45 + attempt * 0.1;
      const result = await context.completion({
        messages: [
          { role: 'system', content: STUDENT_SYSTEM_PROMPT },
          { role: 'user', content: userMessage },
        ],
        n_predict: 220,
        temperature,
        top_p: 0.9,
        penalty_repeat: 1.15,
        stop: STOP_TOKENS,
        response_format: {
          type: 'json_schema',
          json_schema: {
            strict: true,
            schema: TRIVIA_JSON_SCHEMA,
          },
        },
      });

      if (token.cancelled) throw new GenerationCancelledError();
      const validated = validateTrivia(extractJson(result.text ?? ''));
      const repeat = validated !== null && isRepeat !== undefined && isRepeat(validated);
      const t = result.timings;
      console.log(
        `[TriviaEngine] ${fact.category} try ${attempt + 1}: ` +
          `prompt ${t.prompt_n} tok/${Math.round(t.prompt_ms)}ms, ` +
          `output ${t.predicted_n} tok/${Math.round(t.predicted_ms)}ms ` +
          `(${t.predicted_per_second.toFixed(1)} tok/s), ` +
          `wall ${Date.now() - attemptStartedAt}ms, ${!validated ? 'invalid' : repeat ? 'repeat' : 'valid'}`,
      );
      if (validated && !repeat) {
        return {
          ...validated,
          sourceFact: fact,
          source: 'generated',
          generationMs: Date.now() - startedAt,
        };
      }
      if (repeat) repeats += 1;
      else invalid += 1;
    }

    throw new NoNewQuestionError(`${repeats} repeated, ${invalid} invalid`);
  }
}

export const triviaEngine = new TriviaEngine();
