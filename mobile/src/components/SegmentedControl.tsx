import React from 'react';
import { Pressable, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { categoryStyles, colors, IconName, radius, spacing, touchTarget } from '../theme';
import { AppText } from './AppText';

export interface SegmentOption<T> {
  value: T;
  /** Short visible text ("20s"). */
  label: string;
  /** What a screen reader says ("20 seconds"), when it differs from the label. */
  accessibilityLabel?: string;
}

/** A labelled row of mutually exclusive choices (a radio group), for settings. */
export function SegmentedControl<T extends string | number | boolean>({
  title,
  icon,
  options,
  value,
  onChange,
  style,
}: {
  title: string;
  icon: IconName;
  options: readonly SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[styles.container, style]}>
      <View style={styles.header}>
        <MaterialCommunityIcons name={icon} size={16} color={colors.textSecondary} />
        <AppText variant="label">{title}</AppText>
      </View>
      <View style={styles.segments} accessibilityRole="radiogroup" accessibilityLabel={title}>
        {options.map((option) => {
          const selected = option.value === value;
          return (
            <Pressable
              key={String(option.value)}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              accessibilityLabel={option.accessibilityLabel ?? option.label}
              onPress={() => onChange(option.value)}
              style={({ pressed }) => [
                styles.segment,
                selected && styles.segmentSelected,
                pressed && !selected && styles.segmentPressed,
              ]}
            >
              <AppText
                variant="bodyStrong"
                numberOfLines={1}
                style={selected ? styles.textSelected : styles.text}
              >
                {option.label}
              </AppText>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.sm,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  segments: {
    flexDirection: 'row',
    gap: spacing.xs,
    padding: spacing.xs,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
  },
  segment: {
    flex: 1,
    minHeight: touchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xs,
    borderRadius: radius.full,
  },
  segmentSelected: {
    backgroundColor: categoryStyles.All.accent,
  },
  segmentPressed: {
    backgroundColor: colors.surfacePressed,
  },
  text: {
    color: colors.textSecondary,
  },
  textSelected: {
    color: colors.onAccent,
  },
});
