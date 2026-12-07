import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { HomeScreen } from './screens/home/HomeScreen';
import { QuizScreen } from './screens/quiz/QuizScreen';
import { factBank } from './services/factBank';
import { ensureBundledModelReady } from './services/modelStorage';
import { onlineFacts } from './services/onlineFacts';
import { reports } from './services/reports';
import { seenStore } from './services/seenStore';
import { DEFAULT_SETTINGS, loadSettings, saveSettings, Settings } from './services/settings';
import { LifetimeStats, statsStore } from './services/statsStore';
import { triviaEngine } from './services/triviaEngine';
import { colors } from './theme';
import { ModelState } from './types/session';
import { Category, CategoryFilter } from './types/trivia';
import { errorMessage } from './utils/format';

// Load which questions were already asked, the facts downloaded earlier and the player's stats;
// done long before the first topic is picked.
void seenStore.load();
void onlineFacts.load();
void statsStore.load();
// Reports saved while offline go out now, if there is a connection.
void reports.flush();

function TriviaApp() {
  const [model, setModel] = useState<ModelState>({ status: 'preparing' });
  /** The run of right answers in this session, across rounds and topics. */
  const [streak, setStreak] = useState(0);
  const streakRef = useRef(0);
  const [lifetime, setLifetime] = useState<LifetimeStats>(statsStore.get());
  /** The topic being played, or null on the home screen. */
  const [category, setCategory] = useState<CategoryFilter | null>(null);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  /** The player changed a setting before the saved ones finished loading: theirs wins. */
  const settingsChanged = useRef(false);

  useEffect(() => {
    loadSettings().then((saved) => {
      if (!settingsChanged.current) setSettings(saved);
    });
  }, []);

  useEffect(() => {
    setLifetime(statsStore.get());
    return statsStore.subscribe(setLifetime);
  }, []);

  const changeSettings = useCallback(
    (change: Partial<Settings>) => {
      settingsChanged.current = true;
      const next = { ...settings, ...change };
      setSettings(next);
      saveSettings(next);
    },
    [settings],
  );

  const bootModel = useCallback(async () => {
    setModel({ status: 'preparing' });
    try {
      const modelUri = await ensureBundledModelReady();
      setModel({ status: 'loading' });
      await triviaEngine.load(modelUri);
      setModel({ status: 'ready' });
    } catch (err) {
      setModel({ status: 'error', message: errorMessage(err) });
    }
  }, []);

  useEffect(() => {
    bootModel();
    return () => {
      triviaEngine.release().catch(() => undefined);
    };
  }, [bootModel]);

  const recordAnswer = useCallback((answerCategory: Category, correct: boolean) => {
    const next = correct ? streakRef.current + 1 : 0;
    streakRef.current = next;
    setStreak(next);
    statsStore.record(answerCategory, correct, next);
  }, []);

  const goHome = useCallback(() => setCategory(null), []);

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar style="light" />
      {category === null ? (
        <HomeScreen
          model={model}
          factCounts={factBank.getCounts()}
          lifetime={lifetime}
          settings={settings}
          onStart={setCategory}
          onRetryModel={bootModel}
          onChangeSettings={changeSettings}
        />
      ) : (
        <QuizScreen
          key={category}
          category={category}
          model={model}
          streak={streak}
          timeLimit={settings.timeLimit}
          hints={settings.hints}
          onAnswered={recordAnswer}
          onExit={goHome}
        />
      )}
    </SafeAreaView>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <TriviaApp />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
});
