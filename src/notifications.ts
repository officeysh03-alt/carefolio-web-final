import { Platform } from "react-native";
import { reminderEvents, type AppData, type Settings } from "./domain";
export async function syncNotifications(
  data: AppData,
  requestPermission = false,
): Promise<Settings> {
  if (Platform.OS === "web")
    return {
      ...data.settings,
      notificationState: data.settings.reminders ? "web" : "off",
      notificationIds: [],
    };
  const N = await import("expo-notifications");
  if (Platform.OS === "android")
    await N.setNotificationChannelAsync("warranty", {
      name: "보증 만료 알림",
      importance: N.AndroidImportance.DEFAULT,
    });
  const permissions = requestPermission
    ? await N.requestPermissionsAsync()
    : await N.getPermissionsAsync();
  for (const id of data.settings.notificationIds)
    await N.cancelScheduledNotificationAsync(id);
  if (!data.settings.reminders)
    return { ...data.settings, notificationIds: [], notificationState: "off" };
  if (!permissions.granted)
    return {
      ...data.settings,
      notificationIds: [],
      notificationState: "denied",
    };
  const ids: string[] = [];
  try {
    for (const e of reminderEvents(data.devices, data.settings.leadDays)) {
      const [y, m, d] = e.date.split("-").map(Number);
      const scheduledDate = new Date(y, m - 1, d, 9, 0);
      if (scheduledDate.getTime() <= Date.now()) continue;
      ids.push(
        await N.scheduleNotificationAsync({
          content: {
            title: e.title,
            body: e.body,
            data: { deviceId: e.deviceId },
          },
          trigger: {
            type: N.SchedulableTriggerInputTypes.DATE,
            date: scheduledDate,
            channelId: "warranty",
          },
        }),
      );
    }
  } catch (error) {
    for (const id of ids) await N.cancelScheduledNotificationAsync(id);
    throw error;
  }
  return {
    ...data.settings,
    notificationState: "scheduled",
    notificationIds: ids,
  };
}
