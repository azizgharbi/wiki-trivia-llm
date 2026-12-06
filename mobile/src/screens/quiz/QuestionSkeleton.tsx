import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { AppText } from '../../components/AppText';
import { colors, radius, spacing, touchTarget } from '../../theme';

/**
 * Placeholder shaped like a question while the model writes one.
 *
 * Deliberately static: continuous animations (a pulsing skeleton, a spinner) keep the UI and
 * render threads busy on every frame, and they compete with the model's threads for the CPU.
 * Measured on a 4-core device, they made generation 3-5x slower. Only the counter below
 * changes, once per second.
 */
export function QuestionSkeleton({ caption, accent }: { caption: string; accent: string }) {
  return (
    <View style={styles.container}>
      <View style={styles.status} accessibilityLiveRegion="polite">
        <MaterialCommunityIcons name="timer-sand" size={18} color={accent} />
        <AppText variant="subhead" style={styles.caption}>
          {caption}
        </AppText>
        <ElapsedSeconds />
      </View>

      <View style={styles.block} importantForAccessibility="no-hide-descendants">
        <View style={styles.titleLines}>
          <View style={[styles.line, { width: '94%' }]} />
          <View style={[styles.line, { width: '70%' }]} />
        </View>
        <View style={styles.options}>
          {[0, 1, 2, 3].map((i) => (
            <View key={i} style={styles.option} />
          ))}
        </View>
      </View>
    </View>
  );
}

/** Whole seconds waited so far, so a slow phone visibly keeps working. */
function ElapsedSeconds() {
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    const startedAt = Date.now();
    const id = setInterval(() => setSeconds(Math.floor((Date.now() - startedAt) / 1000)), 1000);
    return () => clearInterval(id);
  }, []);

  return (
    <AppText variant="caption" style={styles.elapsed} importantForAccessibility="no">
      {seconds}s
    </AppText>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.xl,
  },
  status: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  caption: {
    flex: 1,
    color: colors.text,
  },
  elapsed: {
    fontVariant: ['tabular-nums'],
  },
  block: {
    gap: spacing.xl,
    opacity: 0.7,
  },
  titleLines: {
    gap: spacing.sm,
  },
  line: {
    height: 22,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceRaised,
  },
  options: {
    gap: spacing.md,
  },
  option: {
    height: touchTarget + 8,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
  },
});
