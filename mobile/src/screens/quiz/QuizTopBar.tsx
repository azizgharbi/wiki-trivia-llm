import React, { useEffect, useRef } from 'react';
import { Animated, Pressable, StyleSheet, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { AppText } from '../../components/AppText';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { ROUND_SIZE, RoundAnswer } from '../../services/round';
import { colors, motion, radius, spacing, touchTarget } from '../../theme';

/** Close, the round's progress (one segment per question: right, wrong, current, to come), and the streak. */
export function QuizTopBar({
  answers,
  accent,
  streak,
  onClose,
}: {
  answers: RoundAnswer[];
  accent: string;
  streak: number;
  onClose: () => void;
}) {
  const current = Math.min(answers.length + 1, ROUND_SIZE);

  return (
    <View style={styles.bar}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="End the round and go back to topics"
        onPress={onClose}
        hitSlop={spacing.xs}
        style={({ pressed }) => [styles.close, pressed && styles.closePressed]}
      >
        <MaterialCommunityIcons name="close" size={24} color={colors.textSecondary} />
      </Pressable>

      <View
        style={styles.progress}
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel={`Question ${current} of ${ROUND_SIZE}`}
        accessibilityValue={{ min: 0, max: ROUND_SIZE, now: answers.length }}
      >
        {Array.from({ length: ROUND_SIZE }, (_, i) => (
          <View
            key={i}
            style={[
              styles.segment,
              {
                backgroundColor:
                  i < answers.length
                    ? answers[i].correct
                      ? colors.success
                      : colors.danger
                    : i === answers.length
                      ? accent
                      : colors.surfaceRaised,
              },
            ]}
          />
        ))}
      </View>

      <StreakCounter streak={streak} />
    </View>
  );
}

/** The run of right answers; it bumps when it grows. */
function StreakCounter({ streak }: { streak: number }) {
  const scale = useRef(new Animated.Value(1)).current;
  const previous = useRef(streak);
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    if (streak > previous.current && !reducedMotion) {
      scale.setValue(1.35);
      Animated.spring(scale, { toValue: 1, useNativeDriver: true, ...motion.releaseSpring }).start();
    }
    previous.current = streak;
  }, [streak, scale, reducedMotion]);

  const hot = streak >= 2;
  return (
    <Animated.View
      style={[styles.streak, { transform: [{ scale }] }]}
      accessible
      accessibilityLabel={`Streak: ${streak} right in a row`}
    >
      <MaterialCommunityIcons name="fire" size={18} color={hot ? colors.warning : colors.textTertiary} />
      <AppText variant="bodyStrong" style={[styles.streakText, { color: hot ? colors.warning : colors.textTertiary }]}>
        {streak}
      </AppText>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingLeft: spacing.xs,
    paddingRight: spacing.lg,
    paddingVertical: spacing.xs,
  },
  close: {
    width: touchTarget,
    height: touchTarget,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closePressed: {
    backgroundColor: colors.surfacePressed,
  },
  progress: {
    flex: 1,
    flexDirection: 'row',
    gap: spacing.xs,
  },
  segment: {
    flex: 1,
    height: 8,
    borderRadius: radius.full,
  },
  streak: {
    minWidth: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: spacing.xxs,
  },
  streakText: {
    fontVariant: ['tabular-nums'],
  },
});
