import React from 'react';
import { StyleProp, StyleSheet, ViewStyle } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { categoryStyles, colors, IconName, radius, spacing, touchTarget } from '../theme';
import { AppText } from './AppText';
import { PressableScale } from './PressableScale';

interface ButtonProps {
  title: string;
  onPress: () => void;
  /** primary: filled with `tint`; secondary: neutral surface. */
  variant?: 'primary' | 'secondary';
  /** Fill color of a primary button, usually the active category's accent. */
  tint?: string;
  /** An icon before the title. */
  icon?: IconName;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}

/** A pill-shaped button that springs when pressed. */
export function Button({
  title,
  onPress,
  variant = 'primary',
  tint = categoryStyles.All.accent,
  icon,
  disabled,
  style,
}: ButtonProps) {
  const primary = variant === 'primary';
  const contentColor = primary ? colors.onAccent : colors.text;

  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      containerStyle={style}
      style={({ pressed }) => [
        styles.base,
        primary ? { backgroundColor: tint } : styles.secondary,
        pressed && (primary ? styles.primaryPressed : styles.secondaryPressed),
        disabled && styles.disabled,
      ]}
    >
      {icon && <MaterialCommunityIcons name={icon} size={20} color={contentColor} />}
      <AppText variant="headline" style={{ color: contentColor }}>
        {title}
      </AppText>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: touchTarget + 8,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
    borderRadius: radius.full,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  secondary: {
    backgroundColor: colors.surfaceRaised,
  },
  primaryPressed: {
    opacity: 0.9,
  },
  secondaryPressed: {
    backgroundColor: colors.surfacePressed,
  },
  disabled: {
    opacity: 0.4,
  },
});
