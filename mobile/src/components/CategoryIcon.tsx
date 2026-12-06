import React from 'react';
import { View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { categoryStyles } from '../theme';
import { CategoryFilter } from '../types/trivia';

const SIZES = {
  sm: { box: 32, glyph: 18 },
  md: { box: 44, glyph: 24 },
} as const;

/** The category's icon on a tinted rounded square. */
export function CategoryIcon({
  category,
  size = 'md',
}: {
  category: CategoryFilter;
  size?: keyof typeof SIZES;
}) {
  const { icon, accent, accentSurface } = categoryStyles[category];
  const { box, glyph } = SIZES[size];
  return (
    <View
      style={{
        width: box,
        height: box,
        borderRadius: Math.round(box * 0.3),
        backgroundColor: accentSurface,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <MaterialCommunityIcons name={icon} size={glyph} color={accent} />
    </View>
  );
}
