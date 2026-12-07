import React, { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { AppText } from '../../components/AppText';
import { Button } from '../../components/Button';
import { REPORT_REASONS, ReportReason, reportFor, reports, SendResult } from '../../services/reports';
import { colors, radius, spacing, touchTarget, type } from '../../theme';
import { TriviaQuestion } from '../../types/trivia';

type SheetState = 'choosing' | 'sending' | SendResult;

/** A bottom sheet to report the shown question to the developer, without leaving the app. */
export function ReportSheet({
  visible,
  question,
  accent,
  onClose,
}: {
  visible: boolean;
  question: TriviaQuestion | null;
  accent: string;
  onClose: () => void;
}) {
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [comment, setComment] = useState('');
  const [state, setState] = useState<SheetState>('choosing');

  useEffect(() => {
    if (visible) {
      setReason(null);
      setComment('');
      setState('choosing');
    }
  }, [visible]);

  const send = async () => {
    if (!question || !reason || state !== 'choosing') return;
    setState('sending');
    setState(await reports.send(reportFor(question, reason, comment)));
  };

  const done = state === 'sent' || state === 'queued';

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} accessibilityLabel="Close" onPress={onClose} />
        <View style={styles.sheet}>
          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            <View style={styles.handle} />
            {done ? (
              <View style={styles.result} accessibilityLiveRegion="polite">
                <MaterialCommunityIcons name="check-circle" size={40} color={colors.success} />
                <AppText variant="heading">Thanks for the report</AppText>
                <AppText variant="subhead" style={styles.centered}>
                  {state === 'sent'
                    ? 'It went to the developer and helps fix or remove questions like this one.'
                    : "You're offline, so it's saved on your phone and will be sent next time you're online."}
                </AppText>
                <Button title="Done" tint={accent} onPress={onClose} style={styles.fullWidth} />
              </View>
            ) : (
              <>
                <AppText variant="heading" accessibilityRole="header">
                  Report this question
                </AppText>
                <AppText variant="subhead">
                  Reports go to the developer and help fix or remove questions. What's wrong with it?
                </AppText>
                <View style={styles.reasons} accessibilityRole="radiogroup">
                  {REPORT_REASONS.map((r) => {
                    const selected = reason === r.value;
                    return (
                      <Pressable
                        key={r.value}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: selected }}
                        onPress={() => setReason(r.value)}
                        style={({ pressed }) => [styles.reason, selected && { borderColor: accent }, pressed && styles.pressed]}
                      >
                        <MaterialCommunityIcons
                          name={selected ? 'radiobox-marked' : 'radiobox-blank'}
                          size={22}
                          color={selected ? accent : colors.textTertiary}
                        />
                        <AppText variant="bodyStrong" style={styles.reasonText}>
                          {r.label}
                        </AppText>
                      </Pressable>
                    );
                  })}
                </View>
                <TextInput
                  value={comment}
                  onChangeText={setComment}
                  placeholder="Anything else? (optional)"
                  placeholderTextColor={colors.textTertiary}
                  multiline
                  maxLength={500}
                  style={styles.comment}
                  accessibilityLabel="Anything else about the problem, optional"
                />
                <View style={styles.actions}>
                  <Button title="Cancel" variant="secondary" onPress={onClose} style={styles.action} />
                  <Button
                    title={state === 'sending' ? 'Sending…' : 'Send report'}
                    tint={accent}
                    disabled={!reason || state === 'sending'}
                    onPress={send}
                    style={styles.action}
                  />
                </View>
              </>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
  },
  sheet: {
    maxHeight: '88%',
    borderTopLeftRadius: radius.xxl,
    borderTopRightRadius: radius.xxl,
    backgroundColor: colors.surface,
  },
  content: {
    gap: spacing.md,
    padding: spacing.lg,
    paddingBottom: spacing.xxl,
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: radius.full,
    backgroundColor: colors.hairline,
    marginBottom: spacing.sm,
  },
  reasons: {
    gap: spacing.sm,
  },
  reason: {
    minHeight: touchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.hairline,
  },
  reasonText: {
    flex: 1,
  },
  pressed: {
    backgroundColor: colors.surfacePressed,
  },
  comment: {
    ...type.body,
    minHeight: 80,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.background,
    textAlignVertical: 'top',
  },
  actions: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  action: {
    flex: 1,
  },
  result: {
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.lg,
  },
  centered: {
    textAlign: 'center',
  },
  fullWidth: {
    alignSelf: 'stretch',
  },
});
