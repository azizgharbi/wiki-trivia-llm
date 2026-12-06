import React from 'react';
import { StyleSheet, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { AppText } from '../../components/AppText';
import { FadeIn } from '../../components/FadeIn';
import { PressableScale } from '../../components/PressableScale';
import { Clue } from '../../services/hints';
import { colors, IconName, radius, spacing } from '../../theme';

/**
 * The help a player can ask for on a question, each once: a clue (when the question has one) and
 * a 50:50 that takes away two wrong options. Once the question is answered the buttons stay where
 * they are, inactive, so nothing below them jumps while the answer is revealed.
 */
export function HintBar({
  clue,
  clueShown,
  fiftyUsed,
  answered,
  accent,
  onShowClue,
  onFiftyFifty,
}: {
  clue: Clue | null;
  clueShown: boolean;
  fiftyUsed: boolean;
  answered: boolean;
  accent: string;
  onShowClue: () => void;
  onFiftyFifty: () => void;
}) {
  return (
    <View style={styles.container}>
      <View style={[styles.buttons, answered && styles.buttonsInactive]}>
        {clue && (
          <HintButton
            icon="lightbulb-on-outline"
            label="Clue"
            accessibilityLabel="Show a clue"
            used={clueShown}
            inactive={answered}
            accent={accent}
            onPress={onShowClue}
          />
        )}
        <HintButton
          icon="circle-half-full"
          label="50:50"
          accessibilityLabel="Remove two wrong answers"
          used={fiftyUsed}
          inactive={answered}
          accent={accent}
          onPress={onFiftyFifty}
        />
      </View>

      {clue && clueShown && (
        <FadeIn style={styles.clue}>
          <View style={styles.clueHeader} accessibilityLiveRegion="polite">
            <MaterialCommunityIcons name="lightbulb-on" size={16} color={accent} />
            <AppText variant="label" style={{ color: accent }}>
              {clue.source === 'written' ? 'Clue' : 'Clue from the article'}
            </AppText>
          </View>
          <AppText variant="body">{clue.text}</AppText>
        </FadeIn>
      )}
    </View>
  );
}

function HintButton({
  icon,
  label,
  accessibilityLabel,
  used,
  inactive,
  accent,
  onPress,
}: {
  icon: IconName;
  label: string;
  accessibilityLabel: string;
  used: boolean;
  /** The question is answered: nothing to help with any more. */
  inactive: boolean;
  accent: string;
  onPress: () => void;
}) {
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={used ? `${accessibilityLabel}, used` : accessibilityLabel}
      accessibilityState={{ disabled: used || inactive }}
      disabled={used || inactive}
      hitSlop={spacing.xs}
      onPress={onPress}
      style={({ pressed }) => [styles.button, pressed && styles.buttonPressed, used && styles.buttonUsed]}
    >
      <MaterialCommunityIcons name={used ? 'check' : icon} size={18} color={used ? colors.textTertiary : accent} />
      <AppText variant="bodyStrong" style={used ? styles.labelUsed : undefined}>
        {label}
      </AppText>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.md,
  },
  buttons: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  buttonsInactive: {
    opacity: 0.4,
  },
  button: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.hairline,
    backgroundColor: colors.surface,
  },
  buttonPressed: {
    backgroundColor: colors.surfacePressed,
  },
  buttonUsed: {
    opacity: 0.5,
  },
  labelUsed: {
    color: colors.textTertiary,
  },
  clue: {
    gap: spacing.sm,
    padding: spacing.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
  },
  clueHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
});
