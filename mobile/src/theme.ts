import type { ComponentProps } from 'react';
import type { TextStyle } from 'react-native';
import type { MaterialCommunityIcons } from '@expo/vector-icons';
import type { CategoryFilter } from './types/trivia';

/**
 * The app's single source of design tokens. The app is dark-only (app.json sets
 * userInterfaceStyle: "dark"), so there is one fixed palette instead of light/dark pairs.
 * `colors.background` must stay in sync with backgroundColor / adaptiveIcon / splash in app.json.
 */
export const colors = {
  background: '#0B1020',
  surface: '#141B2F',
  surfaceRaised: '#1B2440',
  surfacePressed: '#243052',
  hairline: '#26314F',

  text: '#F3F5FA',
  textSecondary: '#A6B0C6',
  textTertiary: '#6F7B97',

  success: '#34D399',
  successSurface: 'rgba(52, 211, 153, 0.14)',
  danger: '#F87171',
  dangerSurface: 'rgba(248, 113, 113, 0.14)',
  warning: '#FBBF24',

  /** Text and icons drawn on top of a category accent (all accents are light). */
  onAccent: '#0B1020',
} as const;

export const spacing = {
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
  xxxl: 48,
} as const;

/** Bigger, rounder shapes for more important surfaces. */
export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 22,
  /** The one hero surface on a screen (the "Mixed round" card, the round result). */
  xxl: 28,
  full: 9999,
} as const;

/**
 * Two faces: Fraunces (bundled through the expo-font plugin in app.json, a static SemiBold
 * instance, so it is selected by name and never given a fontWeight) carries the questions,
 * headlines and scores; the system sans (Roboto) carries everything else.
 */
export const fonts = {
  display: 'Fraunces-SemiBold',
} as const;

export const type = {
  /** The round's score. */
  score: { fontFamily: fonts.display, fontSize: 64, lineHeight: 72, color: colors.text },
  display: { fontFamily: fonts.display, fontSize: 32, lineHeight: 39, color: colors.text },
  /** The question itself: the most important text in the app. */
  question: { fontFamily: fonts.display, fontSize: 25, lineHeight: 33, color: colors.text },
  /** A Wikipedia article title, a card title. */
  heading: { fontFamily: fonts.display, fontSize: 20, lineHeight: 26, color: colors.text },
  title: { fontSize: 20, lineHeight: 26, fontWeight: '700', color: colors.text },
  headline: { fontSize: 17, lineHeight: 22, fontWeight: '700', color: colors.text },
  body: { fontSize: 16, lineHeight: 24, fontWeight: '400', color: colors.text },
  bodyStrong: { fontSize: 16, lineHeight: 22, fontWeight: '600', color: colors.text },
  subhead: { fontSize: 14, lineHeight: 20, fontWeight: '400', color: colors.textSecondary },
  /** A short sentence-case label above a group of controls or a section. */
  label: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.textSecondary },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: '600', color: colors.textTertiary },
} as const satisfies Record<string, TextStyle>;

export type TypeVariant = keyof typeof type;

export const shadows = {
  raised: '0 6px 16px rgba(0, 0, 0, 0.35)',
} as const;

export const motion = {
  fast: 150,
  base: 250,
  slow: 400,
  /** Springs for Animated.spring (native driver): a press, and a reaction that settles. */
  pressSpring: { speed: 40, bounciness: 0 },
  releaseSpring: { speed: 24, bounciness: 8 },
} as const;

/** Minimum touch target (Material guidance: 48dp). */
export const touchTarget = 48;

export type IconName = ComponentProps<typeof MaterialCommunityIcons>['name'];

export interface CategoryStyle {
  label: string;
  accent: string;
  /** The accent at low opacity, for tinted backgrounds behind the icon. */
  accentSurface: string;
  icon: IconName;
}

export const categoryStyles: Record<CategoryFilter, CategoryStyle> = {
  All: {
    label: 'All topics',
    accent: '#A5B4FC',
    accentSurface: 'rgba(165, 180, 252, 0.16)',
    icon: 'shuffle-variant',
  },
  History: {
    label: 'History',
    accent: '#FBBF24',
    accentSurface: 'rgba(251, 191, 36, 0.16)',
    icon: 'bank',
  },
  Sports: {
    label: 'Sports',
    accent: '#4ADE80',
    accentSurface: 'rgba(74, 222, 128, 0.16)',
    icon: 'soccer',
  },
  Geometry: {
    label: 'Geometry',
    accent: '#38BDF8',
    accentSurface: 'rgba(56, 189, 248, 0.16)',
    icon: 'shape-outline',
  },
  Arts: {
    label: 'Arts',
    accent: '#F472B6',
    accentSurface: 'rgba(244, 114, 182, 0.16)',
    icon: 'palette-outline',
  },
  Music: {
    label: 'Music',
    accent: '#C084FC',
    accentSurface: 'rgba(192, 132, 252, 0.16)',
    icon: 'music-note',
  },
  // Shown as "Movies". The key stays "Films": the facts, the training data, the model's prompt
  // and the progress saved on the phone all use it.
  Films: {
    label: 'Movies',
    accent: '#FB923C',
    accentSurface: 'rgba(251, 146, 60, 0.16)',
    icon: 'movie-open-outline',
  },
  Technology: {
    label: 'Technology',
    accent: '#2DD4BF',
    accentSurface: 'rgba(45, 212, 191, 0.16)',
    icon: 'chip',
  },
  Science: {
    label: 'Science',
    accent: '#A3E635',
    accentSurface: 'rgba(163, 230, 53, 0.16)',
    icon: 'atom',
  },
  Literature: {
    label: 'Literature',
    accent: '#E879F9',
    accentSurface: 'rgba(232, 121, 249, 0.16)',
    icon: 'book-open-page-variant-outline',
  },
  Television: {
    label: 'Television',
    accent: '#60A5FA',
    accentSurface: 'rgba(96, 165, 250, 0.16)',
    icon: 'television-classic',
  },
  'Pop Culture': {
    label: 'Pop Culture',
    accent: '#FB7185',
    accentSurface: 'rgba(251, 113, 133, 0.16)',
    icon: 'star-shooting-outline',
  },
  Food: {
    label: 'Food',
    accent: '#FDE047',
    accentSurface: 'rgba(253, 224, 71, 0.16)',
    icon: 'food-apple-outline',
  },
};
