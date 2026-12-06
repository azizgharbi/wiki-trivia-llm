import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { AppText } from '../../components/AppText';
import { PressableScale } from '../../components/PressableScale';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { colors, radius, spacing, touchTarget } from '../../theme';

/** removed: taken away by the 50:50 hint before answering. */
export type OptionState = 'idle' | 'correct' | 'wrong' | 'dimmed' | 'removed';

const A11Y_SUFFIX: Record<OptionState, string> = {
  idle: '',
  correct: ', correct answer',
  wrong: ', your answer, incorrect',
  dimmed: '',
  removed: ', removed by 50:50',
};

export function OptionRow({
  letter,
  text,
  state,
  onPress,
}: {
  letter: string;
  text: string;
  state: OptionState;
  onPress: () => void;
}) {
  const answered = state !== 'idle';
  const scale = useRef(new Animated.Value(1)).current;
  const shift = useRef(new Animated.Value(0)).current;
  const previous = useRef(state);
  const reducedMotion = useReducedMotion();

  // React to the reveal: the right answer pulses, a wrong pick shakes.
  useEffect(() => {
    const was = previous.current;
    previous.current = state;
    if (reducedMotion || was === state) return;
    if (state === 'correct') {
      Animated.sequence([
        Animated.timing(scale, { toValue: 1.04, duration: 120, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.spring(scale, { toValue: 1, useNativeDriver: true, speed: 20, bounciness: 10 }),
      ]).start();
    } else if (state === 'wrong') {
      Animated.sequence(
        [-10, 10, -7, 7, -3, 0].map((toValue) =>
          Animated.timing(shift, { toValue, duration: 50, easing: Easing.linear, useNativeDriver: true }),
        ),
      ).start();
    }
  }, [state, scale, shift, reducedMotion]);

  return (
    <Animated.View style={{ transform: [{ scale }, { translateX: shift }] }}>
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel={`${letter}: ${text}${A11Y_SUFFIX[state]}`}
        accessibilityState={{ disabled: answered }}
        disabled={answered}
        onPress={onPress}
        scaleTo={0.98}
        style={({ pressed }) => [
          styles.row,
          state === 'correct' && styles.rowCorrect,
          state === 'wrong' && styles.rowWrong,
          state === 'dimmed' && styles.rowDimmed,
          state === 'removed' && styles.rowRemoved,
          pressed && styles.rowPressed,
        ]}
      >
        <View
          style={[styles.badge, state === 'correct' && styles.badgeCorrect, state === 'wrong' && styles.badgeWrong]}
        >
          {state === 'correct' || state === 'wrong' ? (
            <MaterialCommunityIcons name={state === 'correct' ? 'check' : 'close'} size={18} color={colors.onAccent} />
          ) : (
            <AppText variant="caption" style={styles.letter}>
              {letter}
            </AppText>
          )}
        </View>
        <AppText variant="bodyStrong" style={[styles.text, state === 'removed' && styles.textRemoved]}>
          {text}
        </AppText>
      </PressableScale>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: touchTarget + 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1.5,
    borderColor: colors.hairline,
    backgroundColor: colors.surface,
  },
  rowPressed: {
    backgroundColor: colors.surfacePressed,
  },
  rowCorrect: {
    borderColor: colors.success,
    backgroundColor: colors.successSurface,
  },
  rowWrong: {
    borderColor: colors.danger,
    backgroundColor: colors.dangerSurface,
  },
  rowDimmed: {
    opacity: 0.45,
  },
  rowRemoved: {
    opacity: 0.3,
    borderStyle: 'dashed',
  },
  badge: {
    width: 32,
    height: 32,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceRaised,
  },
  badgeCorrect: {
    backgroundColor: colors.success,
  },
  badgeWrong: {
    backgroundColor: colors.danger,
  },
  letter: {
    color: colors.textSecondary,
    fontWeight: '800',
  },
  text: {
    flex: 1,
  },
  textRemoved: {
    textDecorationLine: 'line-through',
  },
});
