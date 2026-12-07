import React from 'react';
import { Image, Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { AppText } from '../../components/AppText';
import { SegmentedControl, SegmentOption } from '../../components/SegmentedControl';
import { ROUND_SIZE } from '../../services/round';
import { Settings, TimeLimit } from '../../services/settings';
import { LifetimeStats } from '../../services/statsStore';
import { colors, radius, spacing } from '../../theme';
import { ModelState } from '../../types/session';
import { CATEGORIES, Category, CategoryFilter } from '../../types/trivia';
import { formatCount } from '../../utils/format';
import { CategoryTile } from './CategoryTile';
import { ModelStatus } from './ModelStatus';
import { PlayCard } from './PlayCard';

const brandMark = require('../../../assets/brand-mark.png');

// Google Play wants the privacy policy linked inside the app as well as on the store page.
const PRIVACY_POLICY_URL = 'https://github.com/azizgharbi/wiki-trivia-llm/blob/main/PRIVACY.md';

// Two topics per row.
const TOPIC_ROWS: Category[][] = [];
for (let i = 0; i < CATEGORIES.length; i += 2) {
  TOPIC_ROWS.push(CATEGORIES.slice(i, i + 2));
}

const TIME_OPTIONS: readonly SegmentOption<TimeLimit>[] = [
  { value: 0, label: 'Off', accessibilityLabel: 'No timer' },
  { value: 20, label: '20s', accessibilityLabel: '20 seconds' },
  { value: 30, label: '30s', accessibilityLabel: '30 seconds' },
];

const HINT_OPTIONS: readonly SegmentOption<boolean>[] = [
  { value: false, label: 'Off', accessibilityLabel: 'No hints' },
  { value: true, label: 'On', accessibilityLabel: 'With hints' },
];

export function HomeScreen({
  model,
  factCounts,
  lifetime,
  settings,
  onStart,
  onRetryModel,
  onChangeSettings,
}: {
  model: ModelState;
  factCounts: Record<CategoryFilter, number>;
  lifetime: LifetimeStats;
  settings: Settings;
  onStart: (category: CategoryFilter) => void;
  onRetryModel: () => void;
  onChangeSettings: (change: Partial<Settings>) => void;
}) {
  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
      <View style={styles.header}>
        <View style={styles.brandRow}>
          <Image source={brandMark} style={styles.brandMark} accessibilityIgnoresInvertColors />
          <AppText variant="label">wikitrivia</AppText>
        </View>
        <AppText variant="display" accessibilityRole="header">
          Ready for a round?
        </AppText>
        <AppText variant="subhead">
          {ROUND_SIZE} questions a round, from {formatCount(factCounts.All)} real Wikipedia facts.
          Works offline.
        </AppText>
      </View>

      <ModelStatus model={model} onRetry={onRetryModel} />

      <PlayCard
        topicCount={CATEGORIES.length}
        disabled={factCounts.All === 0}
        onPress={() => onStart('All')}
      />

      <View style={styles.settings}>
        <SegmentedControl
          title="Timer"
          icon="timer-outline"
          options={TIME_OPTIONS}
          value={settings.timeLimit}
          onChange={(timeLimit) => onChangeSettings({ timeLimit })}
          style={styles.timer}
        />
        <SegmentedControl
          title="Hints"
          icon="lightbulb-on-outline"
          options={HINT_OPTIONS}
          value={settings.hints}
          onChange={(hints) => onChangeSettings({ hints })}
          style={styles.hints}
        />
      </View>

      <View style={styles.topics}>
        <AppText variant="label" accessibilityRole="header">
          Or pick a topic
        </AppText>
        <View style={styles.grid}>
          {TOPIC_ROWS.map((row) => (
            <View key={row.join('-')} style={styles.gridRow}>
              {row.map((category) => (
                <CategoryTile
                  key={category}
                  category={category}
                  factCount={factCounts[category]}
                  played={lifetime.topics[category]}
                  disabled={factCounts[category] === 0}
                  onPress={() => onStart(category)}
                />
              ))}
            </View>
          ))}
        </View>
      </View>

      {lifetime.answered > 0 && (
        <AppText variant="subhead" style={styles.lifetime}>
          You've answered {formatCount(lifetime.answered)}{' '}
          {lifetime.answered === 1 ? 'question' : 'questions'} and got{' '}
          {Math.round((100 * lifetime.correct) / lifetime.answered)}% right. Best streak:{' '}
          {lifetime.bestStreak}.
        </AppText>
      )}

      <View style={styles.footer}>
        <AppText variant="caption" style={styles.footerText}>
          Facts from Wikipedia, licensed CC BY-SA 4.0.
        </AppText>
        <Pressable
          accessibilityRole="link"
          accessibilityHint="Opens the privacy policy in your browser"
          hitSlop={spacing.sm}
          onPress={() => Linking.openURL(PRIVACY_POLICY_URL).catch(() => undefined)}
          style={({ pressed }) => [styles.privacyLink, pressed && styles.privacyLinkPressed]}
        >
          <AppText variant="caption" style={styles.privacyText}>
            Privacy policy
          </AppText>
        </Pressable>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
  },
  content: {
    padding: spacing.lg,
    paddingBottom: spacing.xxl,
    gap: spacing.xl,
  },
  header: {
    gap: spacing.sm,
    paddingTop: spacing.sm,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.xs,
  },
  brandMark: {
    width: 28,
    height: 28,
    borderRadius: radius.sm,
  },
  settings: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  timer: {
    flex: 3,
  },
  hints: {
    flex: 2,
  },
  topics: {
    gap: spacing.md,
  },
  grid: {
    gap: spacing.md,
  },
  gridRow: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  lifetime: {
    color: colors.textSecondary,
  },
  footer: {
    alignItems: 'center',
  },
  footerText: {
    textAlign: 'center',
    fontWeight: '400',
  },
  privacyLink: {
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  privacyLinkPressed: {
    opacity: 0.6,
  },
  privacyText: {
    color: colors.textSecondary,
    textDecorationLine: 'underline',
  },
});
