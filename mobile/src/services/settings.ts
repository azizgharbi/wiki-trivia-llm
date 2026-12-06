import * as FileSystem from 'expo-file-system';

/** Seconds to answer each question; 0 means no timer. */
export const TIME_LIMITS = [0, 20, 30] as const;
export type TimeLimit = (typeof TIME_LIMITS)[number];

export interface Settings {
  timeLimit: TimeLimit;
  /** Offer a clue and a 50:50 on each question. */
  hints: boolean;
}

export const DEFAULT_SETTINGS: Settings = { timeLimit: 0, hints: false };

const SETTINGS_FILE = `${FileSystem.documentDirectory}settings.json`;

let saving: Promise<void> = Promise.resolve();

/** The settings saved last time, or the defaults. */
export async function loadSettings(): Promise<Settings> {
  try {
    const info = await FileSystem.getInfoAsync(SETTINGS_FILE);
    if (!info.exists) return DEFAULT_SETTINGS;
    const saved = JSON.parse(await FileSystem.readAsStringAsync(SETTINGS_FILE));
    const timeLimit = TIME_LIMITS.find((limit) => limit === saved?.timeLimit);
    return {
      timeLimit: timeLimit ?? DEFAULT_SETTINGS.timeLimit,
      hints: typeof saved?.hints === 'boolean' ? saved.hints : DEFAULT_SETTINGS.hints,
    };
  } catch {
    // A missing or corrupt file just means the defaults.
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: Settings): void {
  const snapshot = JSON.stringify(settings);
  // Chained so an older choice never overwrites a newer one.
  saving = saving.then(() => FileSystem.writeAsStringAsync(SETTINGS_FILE, snapshot)).catch(() => undefined);
}
