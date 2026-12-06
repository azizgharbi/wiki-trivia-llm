import React from 'react';
import { StyleSheet, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { AppText } from '../../components/AppText';
import { PressableScale } from '../../components/PressableScale';
import { categoryStyles, colors, radius, spacing } from '../../theme';

const ACCENT = categoryStyles.All.accent;

/** The home screen's main action: a round of questions from every topic. */
export function PlayCard({
  topicCount,
  disabled,
  onPress,
}: {
  topicCount: number;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={`Mixed round, questions from all ${topicCount} topics`}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      scaleTo={0.98}
      style={({ pressed }) => [styles.card, pressed && styles.pressed, disabled && styles.disabled]}
    >
      <View style={styles.text}>
        <AppText variant="display" style={styles.title}>
          Mixed round
        </AppText>
        <AppText variant="bodyStrong" style={styles.subtitle}>
          Questions from all {topicCount} topics
        </AppText>
      </View>
      <View style={styles.play}>
        <MaterialCommunityIcons name="play" size={32} color={ACCENT} />
      </View>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  card: {
    minHeight: 128,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
    paddingVertical: spacing.xl,
    paddingLeft: spacing.xl,
    paddingRight: spacing.lg,
    borderRadius: radius.xxl,
    backgroundColor: ACCENT,
  },
  text: {
    flex: 1,
    gap: spacing.xs,
  },
  title: {
    color: colors.onAccent,
  },
  subtitle: {
    color: colors.onAccent,
    opacity: 0.72,
  },
  play: {
    width: 64,
    height: 64,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.onAccent,
  },
  pressed: {
    opacity: 0.92,
  },
  disabled: {
    opacity: 0.45,
  },
});
