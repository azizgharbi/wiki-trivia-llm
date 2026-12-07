import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { AppText } from '../../components/AppText';
import { Button } from '../../components/Button';
import { FadeIn } from '../../components/FadeIn';
import { haptics } from '../../services/haptics';
import { Clue, clueFor, optionsToRemove } from '../../services/hints';
import { onlineFacts } from '../../services/onlineFacts';
import { AllQuestionsUsedError, nextQuestion } from '../../services/questionSource';
import { ROUND_SIZE, RoundAnswer } from '../../services/round';
import { seenStore } from '../../services/seenStore';
import { TimeLimit } from '../../services/settings';
import { GenerationCancelledError, GenerationTask, NoNewQuestionError } from '../../services/triviaEngine';
import { categoryStyles, colors, radius, spacing } from '../../theme';
import { ModelState } from '../../types/session';
import { Category, CategoryFilter, TriviaQuestion } from '../../types/trivia';
import { errorMessage } from '../../utils/format';
import { Countdown } from './Countdown';
import { FactCard } from './FactCard';
import { FeedbackBar, Verdict } from './FeedbackBar';
import { HintBar } from './HintBar';
import { OptionRow, OptionState } from './OptionRow';
import { QuestionSkeleton } from './QuestionSkeleton';
import { QuizTopBar } from './QuizTopBar';
import { ReportSheet } from './ReportSheet';
import { RoundSummary } from './RoundSummary';

const LETTERS = ['A', 'B', 'C', 'D'] as const;

type Phase =
  | { kind: 'waiting' }
  | {
      kind: 'question';
      question: TriviaQuestion;
      picked: string | null;
      /** The timer ran out before an option was picked (counts as a wrong answer). */
      timedOut: boolean;
      /** With hints on: the question's clue (null if it has none), whether it was shown, and the
       *  options the 50:50 took away. */
      clue: Clue | null;
      clueShown: boolean;
      removed: string[];
    }
  /** The round's results. */
  | { kind: 'summary' }
  /** Every question for the topic has been asked, and nothing new could be downloaded. */
  | { kind: 'done' }
  | { kind: 'error'; title: string; message: string };

function errorPhase(err: unknown): Phase {
  if (err instanceof AllQuestionsUsedError) return { kind: 'done' };
  if (err instanceof NoNewQuestionError) {
    return {
      kind: 'error',
      title: "Couldn't find a new question",
      message: 'The model kept asking things you have already answered. Try again, or pick another topic.',
    };
  }
  return { kind: 'error', title: "Couldn't write a question from that fact", message: errorMessage(err) };
}

function optionState(
  option: string,
  question: TriviaQuestion,
  picked: string | null,
  timedOut: boolean,
  removed: string[],
): OptionState {
  if (picked === null && !timedOut) return removed.includes(option) ? 'removed' : 'idle';
  if (option === question.answer) return 'correct';
  return option === picked ? 'wrong' : 'dimmed';
}

export function QuizScreen({
  category,
  model,
  streak,
  timeLimit,
  hints,
  onAnswered,
  onExit,
}: {
  category: CategoryFilter;
  model: ModelState;
  /** The current run of right answers (kept across rounds). */
  streak: number;
  /** Seconds to answer each question; 0 means no timer. */
  timeLimit: TimeLimit;
  /** Offer a clue and a 50:50 on each question. */
  hints: boolean;
  onAnswered: (category: Category, correct: boolean) => void;
  onExit: () => void;
}) {
  const { accent, label } = categoryStyles[category];
  const modelReady = model.status === 'ready';

  const [phase, setPhase] = useState<Phase>({ kind: 'waiting' });
  /** Answers so far in this round. */
  const [answers, setAnswers] = useState<RoundAnswer[]>([]);
  const [questionNumber, setQuestionNumber] = useState(0);
  /** The report sheet for the shown question is open. */
  const [reporting, setReporting] = useState(false);
  const scrollRef = useRef<ScrollView>(null);
  const mounted = useRef(true);
  /** The generation the screen is currently waiting on. */
  const active = useRef<GenerationTask | null>(null);
  /** The next question, generated in the background while the current one is answered. */
  const prefetched = useRef<GenerationTask | null>(null);
  /**
   * Set as soon as the shown question is answered or its time runs out, so a tap and the timer
   * landing at the same moment count only once.
   */
  const resolved = useRef(false);

  /** The next question: a checked one (instant), else a new one the model writes. */
  const startGeneration = useCallback((): GenerationTask => nextQuestion(category), [category]);

  const showNextQuestion = useCallback(async () => {
    if (active.current) return; // Already waiting for a question (e.g. a double tap).
    setPhase({ kind: 'waiting' });
    scrollRef.current?.scrollTo({ y: 0, animated: false });

    let task = prefetched.current;
    prefetched.current = null;
    try {
      if (!task) task = startGeneration();
    } catch (err) {
      setPhase(errorPhase(err));
      return;
    }
    active.current = task;

    try {
      const question = await task.promise;
      if (!mounted.current || active.current !== task) return;
      active.current = null;
      seenStore.recordShown(question);
      resolved.current = false;
      setQuestionNumber((n) => n + 1);
      setPhase({
        kind: 'question',
        question,
        picked: null,
        timedOut: false,
        clue: hints ? clueFor(question) : null,
        clueShown: false,
        removed: [],
      });

      try {
        const next = startGeneration();
        next.promise.catch(() => undefined); // Reported when the task is consumed.
        prefetched.current = next;
      } catch {
        // No prefetch; the next question is generated on demand instead.
      }
    } catch (err) {
      if (!mounted.current || active.current !== task) return;
      active.current = null;
      if (err instanceof GenerationCancelledError) return;
      setPhase(errorPhase(err));
    }
  }, [startGeneration, hints]);

  // Start right away: verified questions need no model, and a generated one waits for the
  // model to finish loading (triviaEngine queues it).
  useEffect(() => {
    showNextQuestion();
  }, [showNextQuestion]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      active.current?.cancel();
      prefetched.current?.cancel();
    };
  }, []);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onExit();
      return true;
    });
    return () => sub.remove();
  }, [onExit]);

  /** Records the answer to the shown question, once. */
  const resolve = (picked: string | null) => {
    if (phase.kind !== 'question' || resolved.current) return;
    resolved.current = true;
    const correct = picked === phase.question.answer;
    const timedOut = picked === null;
    setPhase({ ...phase, picked, timedOut });
    setAnswers((list) => [
      ...list,
      { question: phase.question, picked, correct, timedOut, helped: phase.clueShown || phase.removed.length > 0 },
    ]);
    if (correct) haptics.right();
    else haptics.wrong();
    onAnswered(phase.question.sourceFact.category, correct);
  };

  const showClue = () => {
    if (phase.kind !== 'question' || resolved.current || phase.clueShown) return;
    setPhase({ ...phase, clueShown: true });
  };

  const fiftyFifty = () => {
    if (phase.kind !== 'question' || resolved.current || phase.removed.length > 0) return;
    setPhase({ ...phase, removed: optionsToRemove(phase.question) });
  };

  /** After the feedback: the next question, or the round's results after the last one. */
  const continueRound = () => {
    if (answers.length >= ROUND_SIZE) {
      scrollRef.current?.scrollTo({ y: 0, animated: false });
      setPhase({ kind: 'summary' });
    } else {
      showNextQuestion();
    }
  };

  const playAgain = () => {
    setAnswers([]);
    showNextQuestion();
  };

  /** After a problem: try again, downloading from Wikipedia right away if that failed before. */
  const retry = () => {
    onlineFacts.resumeDownloads();
    showNextQuestion();
  };

  const answered = phase.kind === 'question' && (phase.picked !== null || phase.timedOut);
  const verdict: Verdict | null =
    phase.kind !== 'question' || !answered
      ? null
      : phase.timedOut
        ? 'timeout'
        : phase.picked === phase.question.answer
          ? 'right'
          : 'wrong';

  return (
    <View style={styles.screen}>
      <QuizTopBar answers={answers} accent={accent} streak={streak} onClose={onExit} />

      <ScrollView ref={scrollRef} style={styles.scroll} contentContainerStyle={styles.content}>
        {phase.kind === 'summary' ? (
          <RoundSummary category={category} answers={answers} hintsOn={hints} />
        ) : phase.kind === 'waiting' && model.status === 'error' && answers.length === 0 ? (
          <Problem
            title="The built-in model didn't start"
            message={model.message}
            actionTitle="Back to topics"
            onAction={onExit}
          />
        ) : phase.kind === 'waiting' ? (
          <QuestionSkeleton
            accent={accent}
            caption={
              !modelReady
                ? 'Getting the model ready'
                : category === 'All'
                  ? 'Writing a question'
                  : `Writing a ${label} question`
            }
          />
        ) : phase.kind === 'done' ? (
          <AllDone topic={category === 'All' ? null : label} accent={accent} onRetry={retry} onExit={onExit} />
        ) : phase.kind === 'error' ? (
          <Problem title={phase.title} message={phase.message} actionTitle="Try again" onAction={retry} />
        ) : (
          <FadeIn key={questionNumber} style={styles.question}>
            <View style={styles.header}>
              <QuestionMeta question={phase.question} onReport={() => setReporting(true)} />
              {timeLimit > 0 && (
                <Countdown
                  seconds={timeLimit}
                  running={!answered}
                  accent={accent}
                  onExpire={() => resolve(null)}
                />
              )}
            </View>

            <AppText variant="question" accessibilityRole="header">
              {phase.question.question}
            </AppText>

            {hints && (
              <HintBar
                clue={phase.clue}
                clueShown={phase.clueShown}
                fiftyUsed={phase.removed.length > 0}
                answered={answered}
                accent={accent}
                onShowClue={showClue}
                onFiftyFifty={fiftyFifty}
              />
            )}

            <View style={styles.options}>
              {phase.question.options.map((option, idx) => (
                <OptionRow
                  key={`${idx}-${option}`}
                  letter={LETTERS[idx]}
                  text={option}
                  state={optionState(option, phase.question, phase.picked, phase.timedOut, phase.removed)}
                  onPress={() => resolve(option)}
                />
              ))}
            </View>

            {answered && <FactCard fact={phase.question.sourceFact} accent={accent} />}
          </FadeIn>
        )}
      </ScrollView>

      {phase.kind === 'question' && verdict && (
        <FeedbackBar
          key={questionNumber}
          verdict={verdict}
          answer={phase.question.answer}
          helped={phase.clueShown || phase.removed.length > 0}
          streak={streak}
          last={answers.length >= ROUND_SIZE}
          onContinue={continueRound}
        />
      )}

      <ReportSheet
        visible={reporting && phase.kind === 'question'}
        question={phase.kind === 'question' ? phase.question : null}
        accent={accent}
        onClose={() => setReporting(false)}
      />

      {phase.kind === 'summary' && (
        <View style={styles.actionBar}>
          <Button title="Topics" variant="secondary" onPress={onExit} style={styles.actionSecondary} />
          <Button title="Play another round" tint={accent} onPress={playAgain} style={styles.actionPrimary} />
        </View>
      )}
    </View>
  );
}

/** The question's topic (its own, also in a mixed round) and where the question came from. */
function QuestionMeta({ question, onReport }: { question: TriviaQuestion; onReport: () => void }) {
  const topic = categoryStyles[question.sourceFact.category];
  const seconds = (question.generationMs / 1000).toFixed(1);
  return (
    <View style={styles.meta}>
      <View style={[styles.badge, styles.metaTopic]}>
        <MaterialCommunityIcons name={topic.icon} size={18} color={topic.accent} />
        <AppText variant="label" style={{ color: topic.accent }}>
          {topic.label}
        </AppText>
      </View>
      <SourceBadge question={question} seconds={seconds} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Report this question"
        hitSlop={spacing.sm}
        onPress={onReport}
        style={({ pressed }) => [styles.reportButton, pressed && styles.reportPressed]}
      >
        <MaterialCommunityIcons name="flag-outline" size={20} color={colors.textTertiary} />
      </Pressable>
    </View>
  );
}

/** Where the question came from: checked ahead of time, or written on the phone. */
function SourceBadge({ question, seconds }: { question: TriviaQuestion; seconds: string }) {
  return question.source === 'verified' ? (
    <View style={styles.badge}>
      <MaterialCommunityIcons name="check-decagram" size={16} color={colors.success} />
      <AppText variant="caption">Verified</AppText>
    </View>
  ) : question.sourceFact.origin === 'online' ? (
    <View style={styles.badge}>
      <MaterialCommunityIcons name="web" size={16} color={colors.textTertiary} />
      <AppText variant="caption">New from Wikipedia</AppText>
    </View>
  ) : (
    <View style={styles.badge}>
      <MaterialCommunityIcons name="cellphone" size={16} color={colors.textTertiary} />
      <AppText variant="caption">Written on your phone in {seconds}s</AppText>
    </View>
  );
}

/** Not an error: the player has answered everything this topic has without a connection. */
function AllDone({
  topic,
  accent,
  onRetry,
  onExit,
}: {
  topic: string | null;
  accent: string;
  onRetry: () => void;
  onExit: () => void;
}) {
  return (
    <View style={styles.done}>
      <MaterialCommunityIcons name="trophy-outline" size={40} color={accent} />
      <AppText variant="display" style={styles.centered}>
        {topic ? `You've answered every ${topic} question` : "You've answered every question"}
      </AppText>
      <AppText variant="subhead" style={styles.centered}>
        Connect to the internet to get new ones from Wikipedia, or pick another topic.
      </AppText>
      <View style={styles.doneActions}>
        <Button title="Try again" tint={accent} onPress={onRetry} />
        <Button title="Back to topics" variant="secondary" onPress={onExit} />
      </View>
    </View>
  );
}

function Problem({
  title,
  message,
  actionTitle,
  onAction,
}: {
  title: string;
  message: string;
  actionTitle: string;
  onAction: () => void;
}) {
  return (
    <View style={styles.problem} accessibilityRole="alert">
      <View style={styles.problemHeader}>
        <MaterialCommunityIcons name="alert-circle-outline" size={22} color={colors.danger} />
        <AppText variant="headline" style={[styles.problemTitle, styles.dangerText]}>
          {title}
        </AppText>
      </View>
      <AppText variant="subhead" selectable>
        {message}
      </AppText>
      <Button title={actionTitle} variant="secondary" onPress={onAction} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  scroll: {
    flex: 1,
  },
  content: {
    padding: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.xxl,
  },
  question: {
    gap: spacing.xl,
  },
  header: {
    gap: spacing.md,
  },
  meta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  metaTopic: {
    flex: 1,
  },
  reportButton: {
    width: 36,
    height: 36,
    marginRight: -spacing.sm,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reportPressed: {
    backgroundColor: colors.surfacePressed,
  },
  options: {
    gap: spacing.md,
  },
  actionBar: {
    flexDirection: 'row',
    gap: spacing.md,
    padding: spacing.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.hairline,
    backgroundColor: colors.background,
  },
  actionSecondary: {
    flex: 2,
  },
  actionPrimary: {
    flex: 3,
  },
  done: {
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.xxl,
  },
  doneActions: {
    alignSelf: 'stretch',
    gap: spacing.md,
    marginTop: spacing.md,
  },
  centered: {
    textAlign: 'center',
  },
  problem: {
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.xl,
    backgroundColor: colors.dangerSurface,
  },
  problemHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  problemTitle: {
    flex: 1,
  },
  dangerText: {
    color: colors.danger,
  },
});
