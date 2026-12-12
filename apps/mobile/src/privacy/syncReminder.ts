import {
  cancelScheduledNotificationAsync,
  getAllScheduledNotificationsAsync,
  getPermissionsAsync,
  requestPermissionsAsync,
  scheduleNotificationAsync,
  setNotificationChannelAsync,
  setNotificationHandler,
  AndroidNotificationVisibility,
  AndroidImportance,
  SchedulableTriggerInputTypes,
} from 'expo-notifications';
import { Platform } from 'react-native';

const REMINDER = 'psicodesk-local-sync-reminder';

setNotificationHandler({
  handleNotification: async ({ request }) => {
    const reminder = request.identifier === REMINDER;
    return {
      shouldShowBanner: reminder,
      shouldShowList: reminder,
      shouldPlaySound: false,
      shouldSetBadge: false,
    };
  },
});

export async function readSyncReminder() {
  const request = (await getAllScheduledNotificationsAsync()).find(
    (item) => item.identifier === REMINDER,
  );
  const savedTrigger = request?.trigger;
  const trigger = savedTrigger && 'type' in savedTrigger ? savedTrigger : undefined;
  const time =
    trigger?.type === 'daily'
      ? trigger
      : trigger?.type === 'calendar' && 'dateComponents' in trigger
        ? trigger.dateComponents
        : undefined;
  return {
    scheduled: Boolean(request),
    time:
      time &&
      typeof time === 'object' &&
      'hour' in time &&
      typeof time.hour === 'number' &&
      'minute' in time &&
      typeof time.minute === 'number'
        ? [time.hour, time.minute].map((part) => String(part).padStart(2, '0')).join(':')
        : null,
  };
}

export async function cancelSyncReminder() {
  await cancelScheduledNotificationAsync(REMINDER);
}

export async function scheduleSyncReminder(time: { hour: number; minute: number }) {
  if (Platform.OS === 'android') {
    await setNotificationChannelAsync(REMINDER, {
      name: 'Lembrete de sincronização',
      importance: AndroidImportance.DEFAULT,
      sound: null,
      lockscreenVisibility: AndroidNotificationVisibility.PRIVATE,
    });
  }
  const current = await getPermissionsAsync();
  const permission = current.granted ? current : await requestPermissionsAsync();
  if (!permission.granted)
    throw new Error('Permita notificações do PsicoDesk nos ajustes do aparelho.');
  await scheduleNotificationAsync({
    identifier: REMINDER,
    content: { title: 'PsicoDesk', body: 'Confira a sincronização no aplicativo.', sound: false },
    trigger: { type: SchedulableTriggerInputTypes.DAILY, channelId: REMINDER, ...time },
  });
}
