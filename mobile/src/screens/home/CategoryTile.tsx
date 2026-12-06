import React from 'react';
import { StyleSheet, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { AppText } from '../../components/AppText';
import { PressableScale } from '../../components/PressableScale';
import { Tally } from '../../services/statsStore';
import { categoryStyles, colors, radius, spacing } from '../../theme';
import { Category } from '../../types/trivia';
import { formatCount } from '../../utils/format';

/** A topic to play: its icon and name, and what the player has done in it so far. */
export function CategoryTile({
  category,
  factCount,
  played,
  disabled,
  onPress,
}: {
  category: Category;
  factCount: number;
  played?: Tally;
  disabled?: boolean;
  onPress: () => void;
}) {
  const { label, accent, accentSurface, icon } = categoryStyles[category];
  const detail =
    played && played.answered > 0
      ? `${formatCount(played.answered)} played, ${Math.round((100 * played.correct) / played.answered)}% right`
      : `${formatCount(factCount)} facts`;

  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${detail}`}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      containerStyle={styles.container}
      style={({ pressed }) => [
        styles.tile,
        { backgroundColor: accentSurface },
        pressed && styles.pressed,
        disabled && styles.disabled,
      ]}
    >
      <MaterialCommunityIcons name={icon} size={30} color={accent} />
      <View style={styles.text}>
        <AppText variant="headline" numberOfLines={1}>
          {label}
        </AppText>
        <AppText variant="caption" numberOfLines={1} style={styles.detail}>
          {detail}
        </AppText>
      </View>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  tile: {
    minHeight: 116,
    padding: spacing.lg,
    borderRadius: radius.xl,
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  text: {
    gap: spacing.xxs,
  },
  detail: {
    color: colors.textSecondary,
  },
  pressed: {
    opacity: 0.85,
  },
  disabled: {
    opacity: 0.4,
  },
});
