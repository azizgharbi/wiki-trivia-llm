import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { AppText } from '../../components/AppText';
import { CategoryIcon } from '../../components/CategoryIcon';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { RoundAnswer, verdictFor } from '../../services/round';
import { categoryStyles, colors, radius, spacing } from '../../theme';
import { CategoryFilter } from '../../types/trivia';

/**
 * The end of a round: the score, one dot per question, and a review of every answer. What to do
 * next (play again, back to topics) is pinned below it by the quiz screen.
 */
export function RoundSummary({
  category,
  answers,
  hintsOn,
}: {
  category: CategoryFilter;
  answers: RoundAnswer[];
  hintsOn: boolean;
}) {
  const { label } = categoryStyles[category];
  const correct = answers.filter((a) => a.correct).length;
  const helped = answers.filter((a) => a.helped).length;
  const longest = answers.reduce(
    (acc, a) => {
      const run = a.correct ? acc.run + 1 : 0;
      return { run, best: Math.max(acc.best, run) };
    },
    { run: 0, best: 0 },
  ).best;

  return (
    <View style={styles.container}>
      <View style={styles.hero} accessible accessibilityLabel={`Round complete: ${correct} of ${answers.length} right. ${verdictFor(correct, answers.length)}`}>
        <View style={styles.topic}>
          <CategoryIcon category={category} size="sm" />
          <AppText variant="label">{category === 'All' ? 'Mixed round' : `${label} round`}</AppText>
        </View>
        <ScoreLine correct={correct} total={answers.length} />
        <AppText variant="bodyStrong" style={styles.verdict}>
          {verdictFor(correct, answers.length)}
        </AppText>
        <Dots answers={answers} />
      </View>

      <View style={styles.facts}>
        <Fact label="Longest streak" value={String(longest)} />
        {hintsOn && <Fact label="Hints used" value={String(helped)} />}
      </View>

      <View style={styles.review}>
        <AppText variant="label" accessibilityRole="header">
          Your answers
        </AppText>
        {answers.map((a, i) => (
          <ReviewRow key={`${i}-${a.question.question}`} answer={a} />
        ))}
      </View>
    </View>
  );
}

/** "8 of 10", the number springing in. */
function ScoreLine({ correct, total }: { correct: number; total: number }) {
  const scale = useRef(new Animated.Value(0.6)).current;
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    if (reducedMotion) {
      scale.setValue(1);
      return;
    }
    Animated.spring(scale, { toValue: 1, useNativeDriver: true, speed: 10, bounciness: 12 }).start();
  }, [scale, reducedMotion]);

  return (
    <View style={styles.scoreLine}>
      <Animated.View style={{ transform: [{ scale }] }}>
        <AppText variant="score">{correct}</AppText>
      </Animated.View>
      <AppText variant="heading" style={styles.outOf}>
        of {total} right
      </AppText>
    </View>
  );
}

/** One dot per question, right or wrong, appearing one after another. */
function Dots({ answers }: { answers: RoundAnswer[] }) {
  const reducedMotion = useReducedMotion();
  const scales = useRef(answers.map(() => new Animated.Value(reducedMotion ? 1 : 0))).current;

  useEffect(() => {
    if (reducedMotion) {
      scales.forEach((s) => s.setValue(1));
      return;
    }
    Animated.stagger(
      70,
      scales.map((s) => Animated.spring(s, { toValue: 1, useNativeDriver: true, speed: 16, bounciness: 10 })),
    ).start();
  }, [scales, reducedMotion]);

  return (
    <View style={styles.dots} importantForAccessibility="no-hide-descendants">
      {answers.map((a, i) => (
        <Animated.View
          key={i}
          style={[
            styles.dot,
            { backgroundColor: a.correct ? colors.success : colors.danger, transform: [{ scale: scales[i] ?? 1 }] },
          ]}
        />
      ))}
    </View>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.fact} accessible accessibilityLabel={`${label}: ${value}`}>
      <AppText variant="caption">{label}</AppText>
      <AppText variant="title">{value}</AppText>
    </View>
  );
}

function ReviewRow({ answer }: { answer: RoundAnswer }) {
  const icon = answer.correct ? 'check-circle' : answer.timedOut ? 'timer-off-outline' : 'close-circle';
  const color = answer.correct ? colors.success : colors.danger;
  return (
    <View style={styles.row}>
      <MaterialCommunityIcons name={icon} size={22} color={color} style={styles.rowIcon} />
      <View style={styles.rowText}>
        <AppText variant="subhead" numberOfLines={3}>
          {answer.question.question}
        </AppText>
        <AppText variant="bodyStrong">{answer.question.answer}</AppText>
        {!answer.correct && (
          <AppText variant="caption" style={{ color: colors.danger }}>
            {answer.timedOut ? 'Time ran out' : `You picked ${answer.picked}`}
          </AppText>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.xl,
  },
  hero: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xl,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.xxl,
    backgroundColor: colors.surface,
  },
  topic: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  scoreLine: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: spacing.sm,
  },
  outOf: {
    color: colors.textSecondary,
  },
  verdict: {
    color: colors.textSecondary,
  },
  dots: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  dot: {
    width: 14,
    height: 14,
    borderRadius: radius.full,
  },
  facts: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  fact: {
    flex: 1,
    gap: spacing.xxs,
    padding: spacing.lg,
    borderRadius: radius.xl,
    backgroundColor: colors.surface,
  },
  review: {
    gap: spacing.md,
  },
  row: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  rowIcon: {
    marginTop: 1,
  },
  rowText: {
    flex: 1,
    gap: spacing.xxs,
  },
});
