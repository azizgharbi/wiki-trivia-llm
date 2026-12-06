import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { AppText } from '../../components/AppText';
import { Button } from '../../components/Button';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { colors, IconName, spacing } from '../../theme';

export type Verdict = 'right' | 'wrong' | 'timeout';

const LOOK: Record<Verdict, { icon: IconName; color: string; surface: string }> = {
  right: { icon: 'check-circle', color: colors.success, surface: colors.successSurface },
  wrong: { icon: 'close-circle', color: colors.danger, surface: colors.dangerSurface },
  timeout: { icon: 'timer-off-outline', color: colors.danger, surface: colors.dangerSurface },
};

/**
 * Slides up from the bottom once a question is answered: the verdict, right next to the button
 * that moves on, in the thumb's reach.
 */
export function FeedbackBar({
  verdict,
  answer,
  helped,
  streak,
  last,
  onContinue,
}: {
  verdict: Verdict;
  answer: string;
  helped: boolean;
  streak: number;
  /** The round's last question: the button leads to the results. */
  last: boolean;
  onContinue: () => void;
}) {
  const look = LOOK[verdict];
  const offset = useRef(new Animated.Value(1)).current;
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    if (reducedMotion) {
      offset.setValue(0);
      return;
    }
    Animated.spring(offset, { toValue: 0, useNativeDriver: true, speed: 18, bounciness: 4 }).start();
  }, [offset, reducedMotion]);

  const title =
    verdict === 'right' ? (helped ? 'Correct, with a hint!' : 'Correct!') : verdict === 'wrong' ? 'Not quite' : "Time's up";

  return (
    <Animated.View
      style={[
        styles.base,
        { transform: [{ translateY: offset.interpolate({ inputRange: [0, 1], outputRange: [0, 160] }) }] },
      ]}
    >
      <View style={[styles.bar, { backgroundColor: look.surface, borderTopColor: look.color }]}>
        <View style={styles.verdict} accessibilityLiveRegion="polite">
          <MaterialCommunityIcons name={look.icon} size={28} color={look.color} />
          <View style={styles.verdictText}>
            <AppText variant="title" style={{ color: look.color }}>
              {title}
            </AppText>
            {verdict !== 'right' ? (
              <AppText variant="bodyStrong">The answer is {answer}.</AppText>
            ) : streak >= 3 ? (
              <AppText variant="bodyStrong">{streak} in a row</AppText>
            ) : null}
          </View>
        </View>
        <Button title={last ? 'See results' : 'Continue'} tint={look.color} onPress={onContinue} />
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  base: {
    backgroundColor: colors.background,
  },
  bar: {
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.lg,
    borderTopWidth: 2,
  },
  verdict: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  verdictText: {
    flex: 1,
    gap: spacing.xxs,
  },
});
