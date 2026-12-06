/**
 * The stores that keep the player's settings and stats in app storage, with expo-file-system
 * replaced by an in-memory one.
 */
jest.mock('expo-file-system', () => {
  const files = new Map<string, string>();
  return {
    documentDirectory: 'file:///docs/',
    __files: files,
    getInfoAsync: jest.fn(async (path: string) => ({ exists: files.has(path) })),
    readAsStringAsync: jest.fn(async (path: string) => {
      const data = files.get(path);
      if (data === undefined) throw new Error(`No file at ${path}`);
      return data;
    }),
    writeAsStringAsync: jest.fn(async (path: string, data: string) => {
      files.set(path, data);
    }),
  };
});

type MemoryFileSystem = { __files: Map<string, string> };
type StatsModule = typeof import('../statsStore');
type SettingsModule = typeof import('../settings');

const STATS_FILE = 'file:///docs/stats.json';
const SETTINGS_FILE = 'file:///docs/settings.json';

/** A fresh copy of the modules, as after an app restart, sharing one in-memory file system. */
function freshApp(): { fs: MemoryFileSystem; stats: StatsModule['statsStore']; settings: SettingsModule } {
  let fs!: MemoryFileSystem;
  let stats!: StatsModule['statsStore'];
  let settings!: SettingsModule;
  jest.isolateModules(() => {
    fs = require('expo-file-system');
    stats = (require('../statsStore') as StatsModule).statsStore;
    settings = require('../settings') as SettingsModule;
  });
  return { fs, stats, settings };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('statsStore', () => {
  it('counts answers overall and per topic, and the best streak', () => {
    const { stats } = freshApp();
    stats.record('History', true, 1);
    stats.record('History', true, 2);
    stats.record('Music', false, 0);
    expect(stats.get()).toEqual({
      answered: 3,
      correct: 2,
      bestStreak: 2,
      topics: { History: { answered: 2, correct: 2 }, Music: { answered: 1, correct: 0 } },
    });
  });

  it('tells subscribers about every answer', () => {
    const { stats } = freshApp();
    const seen: number[] = [];
    const unsubscribe = stats.subscribe((s) => seen.push(s.answered));
    stats.record('Food', true, 1);
    unsubscribe();
    stats.record('Food', true, 2);
    expect(seen).toEqual([1]);
  });

  it('saves to stats.json and reads it back after a restart', async () => {
    const first = freshApp();
    first.stats.record('Arts', true, 1);
    first.stats.record('Arts', false, 0);
    await first.stats.flush();

    const { fs } = first;
    expect(JSON.parse(fs.__files.get(STATS_FILE)!)).toMatchObject({ answered: 2, correct: 1 });

    let restarted!: StatsModule['statsStore'];
    jest.isolateModules(() => {
      // Same file system, new store.
      jest.doMock('expo-file-system', () => fs);
      restarted = (require('../statsStore') as StatsModule).statsStore;
    });
    await restarted.load();
    expect(restarted.get()).toMatchObject({ answered: 2, correct: 1, topics: { Arts: { answered: 2, correct: 1 } } });
  });

  it('keeps answers given while the saved stats were loading, and never overwrites them first', async () => {
    const { fs, stats } = freshApp();
    fs.__files.set(
      STATS_FILE,
      JSON.stringify({ answered: 10, correct: 7, bestStreak: 4, topics: { Arts: { answered: 10, correct: 7 } } }),
    );
    const loading = stats.load();
    stats.record('Arts', true, 5); // Before the file was read.
    await loading;
    await stats.flush();

    const expected = { answered: 11, correct: 8, bestStreak: 5, topics: { Arts: { answered: 11, correct: 8 } } };
    expect(stats.get()).toEqual(expected);
    expect(JSON.parse(fs.__files.get(STATS_FILE)!)).toEqual(expected);
  });

  it('starts from zero when stats.json is corrupt', async () => {
    const { fs, stats } = freshApp();
    fs.__files.set(STATS_FILE, '{not json');
    await stats.load();
    expect(stats.get()).toEqual({ answered: 0, correct: 0, bestStreak: 0, topics: {} });
  });

  it('ignores impossible numbers in a saved file', async () => {
    const { fs, stats } = freshApp();
    fs.__files.set(STATS_FILE, JSON.stringify({ answered: -3, correct: 'x', bestStreak: 2.7, topics: { Nope: {} } }));
    await stats.load();
    expect(stats.get()).toEqual({ answered: 0, correct: 0, bestStreak: 2, topics: {} });
  });
});

describe('settings', () => {
  it('defaults to no timer and no hints', async () => {
    const { settings } = freshApp();
    expect(await settings.loadSettings()).toEqual({ timeLimit: 0, hints: false });
  });

  it('saves and reads back the player\'s choices', async () => {
    const { fs, settings } = freshApp();
    settings.saveSettings({ timeLimit: 30, hints: true });
    await tick();
    await tick();
    expect(JSON.parse(fs.__files.get(SETTINGS_FILE)!)).toEqual({ timeLimit: 30, hints: true });
    expect(await settings.loadSettings()).toEqual({ timeLimit: 30, hints: true });
  });

  it('falls back to the defaults for values it does not know', async () => {
    const { fs, settings } = freshApp();
    fs.__files.set(SETTINGS_FILE, JSON.stringify({ timeLimit: 15, hints: 'yes' }));
    expect(await settings.loadSettings()).toEqual({ timeLimit: 0, hints: false });
  });

  it('falls back to the defaults when the file is corrupt', async () => {
    const { fs, settings } = freshApp();
    fs.__files.set(SETTINGS_FILE, '][');
    expect(await settings.loadSettings()).toEqual({ timeLimit: 0, hints: false });
  });
});
