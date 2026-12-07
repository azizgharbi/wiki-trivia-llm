import type { TriviaQuestion } from '../../types/trivia';

jest.mock('expo-file-system', () => {
  const files = new Map<string, string>();
  return {
    documentDirectory: 'file:///docs/',
    __files: files,
    getInfoAsync: jest.fn(async (path: string) => ({ exists: files.has(path) })),
    readAsStringAsync: jest.fn(async (path: string) => files.get(path) ?? ''),
    writeAsStringAsync: jest.fn(async (path: string, data: string) => {
      files.set(path, data);
    }),
  };
});

type ReportsModule = typeof import('../reports');

const question: TriviaQuestion = {
  question: 'Which planet is known as the Red Planet?',
  options: ['Venus', 'Mars', 'Jupiter', 'Saturn'],
  answer: 'Mars',
  sourceFact: { category: 'Science', title: 'Mars', fact: 'Mars is the fourth planet.' },
  source: 'generated',
  generationMs: 900,
};

function freshModule(): ReportsModule {
  let mod!: ReportsModule;
  jest.isolateModules(() => {
    mod = require('../reports') as ReportsModule;
  });
  return mod;
}

function configure(mod: ReportsModule) {
  mod.REPORT_FORM.action = 'https://docs.google.com/forms/d/e/FORM/formResponse';
  Object.assign(mod.REPORT_FORM.fields, {
    question: 'entry.1',
    answer: 'entry.2',
    topic: 'entry.3',
    source: 'entry.4',
    reason: 'entry.5',
    comment: 'entry.6',
    appVersion: 'entry.7',
  });
}

afterEach(() => {
  (global as { fetch?: unknown }).fetch = undefined;
});

describe('reportFor', () => {
  it('describes the question, its options and where it came from', () => {
    const { reportFor } = freshModule();
    const report = reportFor(question, 'wrong', '  The answer is fine actually.  ');
    expect(report.question).toBe('Which planet is known as the Red Planet?\nOptions: Venus | Mars | Jupiter | Saturn');
    expect(report.answer).toBe('Mars');
    expect(report.topic).toBe('Science');
    expect(report.source).toBe('on-device');
    expect(report.reason).toBe('wrong');
    expect(report.comment).toBe('The answer is fine actually.');
    expect(report.appVersion).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('names checked questions and questions about downloaded articles', () => {
    const { reportFor } = freshModule();
    expect(reportFor({ ...question, source: 'verified' }, 'other', '').source).toBe('checked');
    expect(
      reportFor({ ...question, sourceFact: { ...question.sourceFact, origin: 'online' } }, 'other', '').source,
    ).toBe('on-device (online article)');
  });
});

describe('formBody', () => {
  it('encodes every field under its form entry id', () => {
    const mod = freshModule();
    configure(mod);
    const body = mod.formBody(mod.reportFor(question, 'offensive', 'a & b'));
    expect(body).toContain('entry.5=offensive');
    expect(body).toContain('entry.6=a%20%26%20b');
    expect(body.split('&')).toHaveLength(7);
  });
});

describe('reports outbox', () => {
  it('keeps reports on the phone while the form is not set up', async () => {
    const mod = freshModule();
    const fetchMock = jest.fn();
    (global as { fetch?: unknown }).fetch = fetchMock;
    expect(await mod.reports.send(mod.reportFor(question, 'confusing', ''))).toBe('queued');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(mod.reports.waiting).toBe(1);
  });

  it('sends to the form, and empties the queue', async () => {
    const mod = freshModule();
    configure(mod);
    const fetchMock = jest.fn(async () => ({ ok: true }));
    (global as { fetch?: unknown }).fetch = fetchMock;
    expect(await mod.reports.send(mod.reportFor(question, 'wrong', ''))).toBe('sent');
    expect(fetchMock).toHaveBeenCalledWith(
      'https://docs.google.com/forms/d/e/FORM/formResponse',
      expect.objectContaining({ method: 'POST' }),
    );
    expect(mod.reports.waiting).toBe(0);
  });

  it('keeps a report that could not be sent, and sends it later', async () => {
    const mod = freshModule();
    configure(mod);
    (global as { fetch?: unknown }).fetch = jest.fn(async () => {
      throw new Error('offline');
    });
    expect(await mod.reports.send(mod.reportFor(question, 'wrong', ''))).toBe('queued');
    expect(mod.reports.waiting).toBe(1);

    (global as { fetch?: unknown }).fetch = jest.fn(async () => ({ ok: true }));
    await mod.reports.flush();
    expect(mod.reports.waiting).toBe(0);
  });
});
