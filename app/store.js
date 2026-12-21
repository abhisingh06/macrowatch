// Things the app remembers on your phone: the last debrief (for offline use),
// your reading streak, quiz history and the daily reminder setting.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";

async function read(key, fallback) {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

async function write(key, value) {
  try {
    await AsyncStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage can be unavailable (private browsing); the app still works without it
  }
}

// ---------- Last debrief, so the app opens instantly and works offline ----------
export const loadCachedDebrief = () => read("debrief", null);
export const saveCachedDebrief = (d) => write("debrief", d);

// ---------- Reading streak: debriefs opened on back-to-back market days ----------
function daysBetween(a, b) {
  const [y1, m1, d1] = a.split("-").map(Number);
  const [y2, m2, d2] = b.split("-").map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}

export async function updateStreak(debriefDate) {
  const s = await read("streak", { last: null, count: 0, best: 0 });
  if (!debriefDate || s.last === debriefDate) return s;
  const gap = s.last ? daysBetween(s.last, debriefDate) : 99;
  // 1 to 4 days covers weekends and market holidays
  const count = gap >= 1 && gap <= 4 ? s.count + 1 : 1;
  const next = { last: debriefDate, count, best: Math.max(s.best || 0, count) };
  await write("streak", next);
  return next;
}

// ---------- Quiz history by topic ----------
export async function recordQuiz(byTopic) {
  const all = await read("quizStats", {});
  Object.entries(byTopic).forEach(([topic, [right, total]]) => {
    const [r, n] = all[topic] || [0, 0];
    all[topic] = [r + right, n + total];
  });
  await write("quizStats", all);
  return all;
}

// ---------- Settings ----------
export const loadSettings = () => read("settings", { notesOn: false, reminder: false });
export const saveSettings = (s) => write("settings", s);

// ---------- Daily reminder at 4:45pm New York time, Monday to Friday ----------
// Worked out in the phone's own time zone, so it lands at the right moment anywhere.
function etReminderTimes() {
  const now = new Date();
  const et = new Date(now.toLocaleString("en-US", { timeZone: "America/New_York" }));
  const local = new Date(now.toLocaleString("en-US"));
  const diff = Math.round((et - local) / 60000);      // minutes New York is ahead of this phone
  const week = 7 * 1440;
  return [1, 2, 3, 4, 5].map((etDay) => {             // Monday..Friday (0 = Sunday)
    const m = (((etDay * 1440 + 16 * 60 + 45 - diff) % week) + week) % week;
    return { weekday: Math.floor(m / 1440) + 1, hour: Math.floor((m % 1440) / 60), minute: m % 60 };
  });
}

export const remindersSupported = Platform.OS !== "web";

export async function setReminder(on) {
  if (!remindersSupported) return false;
  const Notifications = await import("expo-notifications");
  await Notifications.cancelAllScheduledNotificationsAsync();
  if (!on) return false;
  const perm = await Notifications.requestPermissionsAsync();
  if (!perm.granted) return false;
  for (const t of etReminderTimes()) {
    await Notifications.scheduleNotificationAsync({
      content: { title: "Today's close is in", body: "Your MacroWatch debrief is ready. Five minutes to catch up on markets." },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.WEEKLY, ...t },
    });
  }
  return true;
}
