import * as Haptics from 'expo-haptics';

/**
 * The app's only haptics: a short success or error pulse when an answer is revealed. Android's
 * guidance is that less is more, so taps, hints and navigation stay silent. Failures (no
 * vibrator, haptics turned off) are ignored.
 */
export const haptics = {
  right(): void {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
  },
  wrong(): void {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => undefined);
  },
};
