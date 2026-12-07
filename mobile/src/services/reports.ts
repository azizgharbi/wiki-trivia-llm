import * as FileSystem from 'expo-file-system';
import appConfig from '../../app.json';
import { TriviaQuestion } from '../types/trivia';

/**
 * "Report this question": players flag a question from inside the app (Google Play's
 * AI-Generated Content policy asks for in-app reporting). Reports are posted to a Google Form
 * whose responses only the developer sees. Without a connection they wait in app storage and are
 * sent on a later launch or with the next report.
 */

export type ReportReason = 'offensive' | 'wrong' | 'confusing' | 'other';

export const REPORT_REASONS: readonly { value: ReportReason; label: string }[] = [
  { value: 'offensive', label: 'Offensive or inappropriate' },
  { value: 'wrong', label: 'Wrong answer or wrong facts' },
  { value: 'confusing', label: 'Confusing or badly written' },
  { value: 'other', label: 'Something else' },
];

export interface Report {
  question: string;
  answer: string;
  topic: string;
  source: string;
  reason: ReportReason;
  comment: string;
  appVersion: string;
}

/**
 * The Google Form that receives reports: its formResponse address and the entry id of each
 * field (from the form's pre-filled link). Empty until the form exists; reports are then kept on
 * the phone and sent once it is filled in.
 */
export const REPORT_FORM = {
  action: '',
  fields: {
    question: '',
    answer: '',
    topic: '',
    source: '',
    reason: '',
    comment: '',
    appVersion: '',
  } satisfies Record<keyof Report, string>,
};

const QUEUE_FILE = `${FileSystem.documentDirectory}report-queue.json`;
const MAX_QUEUED = 50;
const SEND_TIMEOUT_MS = 10_000;

export type SendResult = 'sent' | 'queued';

/** The report for a question, as the form receives it. */
export function reportFor(question: TriviaQuestion, reason: ReportReason, comment: string): Report {
  return {
    question: `${question.question}\nOptions: ${question.options.join(' | ')}`,
    answer: question.answer,
    topic: question.sourceFact.category,
    source:
      question.source === 'verified'
        ? 'checked'
        : question.sourceFact.origin === 'online'
          ? 'on-device (online article)'
          : 'on-device',
    reason,
    comment: comment.trim(),
    appVersion: appConfig.expo.version,
  };
}

/** The form-encoded body Google Forms expects. */
export function formBody(report: Report): string {
  return (Object.keys(REPORT_FORM.fields) as (keyof Report)[])
    .map((key) => `${encodeURIComponent(REPORT_FORM.fields[key])}=${encodeURIComponent(report[key])}`)
    .join('&');
}

function formConfigured(): boolean {
  return REPORT_FORM.action !== '' && Object.values(REPORT_FORM.fields).every((id) => id !== '');
}

class ReportOutbox {
  private queue: Report[] = [];
  private loaded: Promise<void> | null = null;
  private saving: Promise<void> = Promise.resolve();

  load(): Promise<void> {
    if (!this.loaded) {
      this.loaded = (async () => {
        try {
          const info = await FileSystem.getInfoAsync(QUEUE_FILE);
          if (info.exists) {
            const saved = JSON.parse(await FileSystem.readAsStringAsync(QUEUE_FILE));
            if (Array.isArray(saved)) this.queue = [...saved, ...this.queue].slice(-MAX_QUEUED);
          }
        } catch {
          // A corrupt queue just starts empty.
        }
      })();
    }
    return this.loaded;
  }

  /** Sends the report now, or keeps it to send later. Also retries earlier reports. */
  async send(report: Report): Promise<SendResult> {
    await this.load();
    this.queue = [...this.queue, report].slice(-MAX_QUEUED);
    this.persist();
    await this.flush();
    return this.queue.includes(report) ? 'queued' : 'sent';
  }

  /** Tries to send every waiting report, oldest first; stops at the first failure. */
  async flush(): Promise<void> {
    await this.load();
    if (!formConfigured()) return;
    while (this.queue.length > 0) {
      const next = this.queue[0];
      if (!(await post(next))) break;
      this.queue = this.queue.slice(1);
      this.persist();
    }
  }

  get waiting(): number {
    return this.queue.length;
  }

  private persist(): void {
    const snapshot = JSON.stringify(this.queue);
    this.saving = this.saving.then(() => FileSystem.writeAsStringAsync(QUEUE_FILE, snapshot)).catch(() => undefined);
  }
}

async function post(report: Report): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SEND_TIMEOUT_MS);
  try {
    const response = await fetch(REPORT_FORM.action, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody(report),
      signal: controller.signal,
    });
    return response.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export const reports = new ReportOutbox();
