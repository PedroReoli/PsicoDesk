import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, TextInput } from 'react-native';
import { useAuth } from '../auth/AuthProvider';
import { AppButton } from '../components/AppButton';
import { Card } from '../components/Card';
import { colors, spacing } from '../theme/tokens';
import { usePrivacy } from './PrivacyProvider';
import { parseReminderTime } from './reminder';
import { cancelSyncReminder, readSyncReminder, scheduleSyncReminder } from './syncReminder';

export function PrivacySettings() {
  const { credentials, withDevice } = useAuth();
  const { enabled, setProtection, lock } = usePrivacy();
  const [reminder, setReminder] = useState(false);
  const [time, setTime] = useState('18:00');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const working = useRef(false);

  useEffect(() => {
    let mounted = true;
    void readSyncReminder()
      .then(({ scheduled, time: scheduledTime }) => {
        if (!mounted) return;
        setReminder(scheduled);
        if (scheduledTime) setTime(scheduledTime);
      })
      .catch(() => {
        if (mounted) setError('Não foi possível consultar o lembrete.');
      });
    return () => {
      mounted = false;
    };
  }, []);

  async function act(work: () => Promise<void>) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível salvar a preferência.');
    } finally {
      working.current = false;
      setBusy(false);
    }
  }

  return (
    <>
      <Card>
        <Text accessibilityRole="header" style={styles.title}>
          Bloqueio do aplicativo
        </Text>
        <Text style={styles.detail}>
          Use a biometria ou o código do aparelho ao abrir ou voltar ao PsicoDesk.
        </Text>
        <AppButton
          tone="secondary"
          label={enabled ? 'Desativar bloqueio' : 'Ativar bloqueio'}
          disabled={busy}
          onPress={() => void act(() => setProtection(!enabled))}
        />
        {enabled && (
          <AppButton tone="secondary" label="Bloquear agora" disabled={busy} onPress={lock} />
        )}
      </Card>
      <Card>
        <Text accessibilityRole="header" style={styles.title}>
          Lembrete de sincronização
        </Text>
        <Text style={styles.detail}>
          {reminder ? 'Lembrete diário ativo.' : 'Receba um lembrete diário neste aparelho.'}
        </Text>
        <TextInput
          accessibilityLabel="Horário do lembrete no formato horas e minutos"
          value={time}
          placeholder="HH:MM"
          keyboardType="numbers-and-punctuation"
          onChangeText={setTime}
          maxLength={5}
          style={styles.time}
        />
        <AppButton
          tone="secondary"
          label={reminder ? 'Atualizar lembrete' : 'Ativar lembrete'}
          disabled={busy || !credentials}
          onPress={() =>
            void act(async () => {
              if (!credentials) return;
              const parsed = parseReminderTime(time);
              if (!parsed) throw new Error('Informe um horário de 00:00 a 23:59.');
              await withDevice(credentials, (commit) => commit(() => scheduleSyncReminder(parsed)));
              setReminder(true);
            })
          }
        />
        {reminder && (
          <AppButton
            tone="secondary"
            label="Desativar lembrete"
            disabled={busy || !credentials}
            onPress={() =>
              void act(async () => {
                if (!credentials) return;
                await withDevice(credentials, (commit) => commit(cancelSyncReminder));
                setReminder(false);
              })
            }
          />
        )}
      </Card>
      {error && (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  title: { color: colors.text, fontWeight: '800' },
  detail: { color: colors.muted, lineHeight: 21, marginBottom: spacing.xs },
  time: {
    minHeight: 44,
    color: colors.text,
    borderWidth: 1,
    borderColor: colors.muted,
    paddingHorizontal: spacing.md,
  },
  error: { color: colors.danger },
});
