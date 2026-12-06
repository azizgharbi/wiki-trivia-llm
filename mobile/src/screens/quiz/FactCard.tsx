import React from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { AppText } from '../../components/AppText';
import { FadeIn } from '../../components/FadeIn';
import { colors, radius, spacing } from '../../theme';
import { WikiFact } from '../../types/trivia';

function articleUrl(title: string): string {
  return `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`;
}

/** After answering: the Wikipedia fact the question came from, to learn the rest of the story. */
export function FactCard({ fact, accent }: { fact: WikiFact; accent: string }) {
  return (
    <FadeIn style={styles.card}>
      <View style={styles.source}>
        <MaterialCommunityIcons name="wikipedia" size={16} color={colors.textSecondary} />
        <AppText variant="label">From Wikipedia</AppText>
      </View>
      <AppText variant="heading">{fact.title}</AppText>
      <AppText variant="body" style={styles.excerpt} selectable>
        {fact.fact}
      </AppText>
      <Pressable
        accessibilityRole="link"
        accessibilityHint="Opens the article in your browser; needs an internet connection"
        hitSlop={spacing.sm}
        onPress={() => Linking.openURL(articleUrl(fact.title)).catch(() => undefined)}
        style={({ pressed }) => [styles.link, pressed && styles.linkPressed]}
      >
        <AppText variant="bodyStrong" style={{ color: accent }}>
          Read the full article
        </AppText>
        <MaterialCommunityIcons name="open-in-new" size={16} color={accent} />
      </Pressable>
    </FadeIn>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: spacing.sm,
    padding: spacing.lg,
    borderRadius: radius.xl,
    backgroundColor: colors.surface,
  },
  source: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  excerpt: {
    color: colors.textSecondary,
  },
  link: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: spacing.xs,
    paddingVertical: spacing.xs,
  },
  linkPressed: {
    opacity: 0.6,
  },
});
