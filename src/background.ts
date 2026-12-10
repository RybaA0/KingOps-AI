import { AppState } from "react-native";
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from "expo-audio";
import * as Notifications from "expo-notifications";

/**
 * iOS suspends an app ~10–30 s after it goes to the background, which kills the streaming answer.
 * While the AI is working we loop an inaudible sound (audio background mode, mixed with the user's own music),
 * so the stream keeps going with the app in the background or the phone locked. Stopped as soon as the answer ends.
 * (Push from the server needs APNs = paid Apple account; this works with a free Apple ID / Sideloadly build.)
 */
let player: AudioPlayer | null = null;
let users = 0;

export async function keepAliveStart(): Promise<void> {
  users++;
  if (player) return;
  try {
    await setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: true, interruptionMode: "mixWithOthers", allowsRecording: false });
    player = createAudioPlayer(require("../assets/silence.wav"));
    player.loop = true;
    player.volume = 0.01;
    player.play();
  } catch { player = null; }
}

export function keepAliveStop(): void {
  users = Math.max(0, users - 1);
  if (users > 0 || !player) return;
  try { player.pause(); player.remove(); } catch { /* already gone */ }
  player = null;
}

export const appInBackground = () => AppState.currentState !== "active";

/** Local notification (no server/APNs needed) – e.g. "the answer is ready" while the app is in the background. */
export async function notifyLocal(title: string, body: string, data: Record<string, unknown>): Promise<void> {
  try {
    const p = await Notifications.getPermissionsAsync();
    if (p.status !== "granted") return;
    await Notifications.scheduleNotificationAsync({ content: { title, body, data, sound: "default" }, trigger: null });
  } catch { /* notifications unavailable */ }
}

export const preview = (s: string, n = 140) => {
  const t = s.replace(/!\[[^\]]*\]\([^)]*\)/g, "[obraz]").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/[#*_`>]+/g, "").replace(/\s+/g, " ").trim();
  return t.length > n ? t.slice(0, n - 1) + "…" : t;
};
