import { NativeModules, Platform } from 'react-native';

export const MODEL_FILENAME = 'trivia-qwen3-0.6b-q4_k_m.gguf';
/** Shown in the UI; keep in sync with MODEL_FILENAME. */
export const MODEL_DISPLAY_NAME = 'Qwen3 0.6B';

export interface CpuInfo {
  /** Number of CPU cores available to the app. */
  cores: number;
  /** Whether any core exposes a readable cpufreq max frequency (false on some emulators). */
  hasCpuFreq: boolean;
}

interface BundledModelNative {
  ensureModelExtracted(assetName: string): Promise<string>;
  getCpuInfo?(): Promise<CpuInfo>;
}

function getNativeModule(): BundledModelNative {
  if (Platform.OS !== 'android') {
    throw new Error('Bundled APK asset extraction is configured for Android builds.');
  }

  const nativeModule = NativeModules.BundledModel as BundledModelNative | undefined;
  if (!nativeModule?.ensureModelExtracted) {
    throw new Error(
      'Native BundledModel module not found. Rebuild the Android APK via `npx expo prebuild --platform android --clean`.',
    );
  }
  return nativeModule;
}

/**
 * Extracts the bundled GGUF from Android APK assets into app-private storage
 * (once per app install/update; instant afterwards) and returns its file:// URI.
 */
export async function ensureBundledModelReady(): Promise<string> {
  return getNativeModule().ensureModelExtracted(MODEL_FILENAME);
}

/**
 * Reports the CPU details llama.rn's thread pinning depends on. Falls back to the
 * conservative emulator-safe answer if the native build predates getCpuInfo().
 */
export async function getCpuInfo(): Promise<CpuInfo> {
  const nativeModule = getNativeModule();
  if (!nativeModule.getCpuInfo) {
    return { cores: 4, hasCpuFreq: false };
  }
  return nativeModule.getCpuInfo();
}
