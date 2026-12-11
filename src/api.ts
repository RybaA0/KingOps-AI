import * as SecureStore from "expo-secure-store";

export const BASE = "https://ai.kingops.eu";
const TOKEN_KEY = "kingai_token";
let token: string | null = null;

export async function loadToken(): Promise<string | null> {
  try { token = await SecureStore.getItemAsync(TOKEN_KEY); } catch { token = null; }
  return token;
}
export async function setToken(t: string | null): Promise<void> {
  token = t;
  try { if (t) await SecureStore.setItemAsync(TOKEN_KEY, t); else await SecureStore.deleteItemAsync(TOKEN_KEY); } catch { /* keychain unavailable */ }
}
export function getToken(): string | null { return token; }

function authHeaders(json = true): Record<string, string> {
  const h: Record<string, string> = { "User-Agent": "KingAi-iOS" };
  if (json) h["Content-Type"] = "application/json";
  if (token) h["Authorization"] = `Bearer ${token}`;
  return h;
}

async function jsonOrNull(r: Response): Promise<any> { try { return await r.json(); } catch { return null; } }

// ---------- types ----------
export type User = { name: string | null; email: string; role: string };
export type Me = {
  name: string | null; email: string; role: string;
  tokensUsed: number; tokenLimit: number;
  wallet?: { credit: number; spent: number; remaining: number };
  allowedModels?: string[];
};
export type Model = { id: string; label: string; provider: "cloud" | "local"; vision: boolean; tools: boolean; reasoning: boolean; adminOnly?: boolean };
export type Conversation = { id: string; title: string; updatedAt: string };
/** Live stage of the answer before the first word (queue / reading the document % / thinking). */
export type LiveStatus = { stage: "prep" | "queue" | "read" | "think" | "start" | "server"; ahead?: number; pct?: number; tokens?: number; doc?: { name: string; pages: number | null; more: number } | null };
export type Message = {
  id?: string; role: "user" | "assistant"; content: string; model?: string | null; thinkMs?: number | null; images?: string[]; tools?: { name: string; query: string }[]; status?: LiveStatus;
  /** Local only: "Dokończ" in progress (waiting for the continuation) / the bubble holds an error text, not an answer. */
  resuming?: boolean; localError?: boolean;
};
/** PDF/Word read by the server – `content` is the block to put into the message (same as the web chat). */
export type UploadedDoc = { id: string; name: string; format: "pdf" | "docx"; pages: number | null; content: string };

// ---------- auth ----------
export async function login(email: string, password: string): Promise<{ ok: true; user: User } | { ok: false; code?: string; message: string }> {
  const r = await fetch(`${BASE}/api/desktop/login`, { method: "POST", headers: authHeaders(), body: JSON.stringify({ email: email.trim(), password, device: "iPhone" }) });
  const j = await jsonOrNull(r);
  if (r.ok && j?.token) { await setToken(j.token); return { ok: true, user: j.user }; }
  return { ok: false, code: j?.error?.code, message: j?.error?.message ?? "Nie udało się zalogować." };
}
export async function register(data: { name: string; email: string; password: string; confirm: string }): Promise<{ ok: boolean; message?: string }> {
  const r = await fetch(`${BASE}/api/register`, { method: "POST", headers: authHeaders(), body: JSON.stringify(data) });
  const j = await jsonOrNull(r);
  return r.ok ? { ok: true } : { ok: false, message: j?.message ?? j?.error?.message ?? "Nie udało się założyć konta." };
}
export async function logout(): Promise<void> {
  try { await fetch(`${BASE}/api/desktop/logout`, { method: "POST", headers: authHeaders(false) }); } catch { /* offline */ }
  await setToken(null);
}
export async function getMe(): Promise<Me | null> {
  const r = await fetch(`${BASE}/api/desktop/me`, { headers: authHeaders(false) });
  if (!r.ok) return null;
  return (await jsonOrNull(r)) as Me;
}
export async function registerPushToken(token: string, platform: string): Promise<void> {
  try { await fetch(`${BASE}/api/desktop/push-token`, { method: "POST", headers: authHeaders(), body: JSON.stringify({ token, platform }) }); } catch { /* offline */ }
}

// ---------- remote servers (SSH) — the assistant can run commands on them ----------
export type SshServer = { id: string; name: string; host: string; port: number; username: string; hasSecret: boolean; createdAt: string };
export async function getServers(): Promise<SshServer[]> {
  const r = await fetch(`${BASE}/api/desktop/ssh`, { headers: authHeaders(false) });
  const j = await jsonOrNull(r);
  return (j?.servers ?? []) as SshServer[];
}
export async function createServer(data: { name: string; host: string; port?: number; username: string; password?: string; privateKey?: string }): Promise<{ ok: boolean; message?: string; server?: SshServer }> {
  const r = await fetch(`${BASE}/api/desktop/ssh`, { method: "POST", headers: authHeaders(), body: JSON.stringify(data) });
  const j = await jsonOrNull(r);
  return r.ok ? { ok: true, server: j?.server } : { ok: false, message: j?.error ?? "Nie udało się zapisać serwera." };
}
export async function deleteServer(id: string): Promise<void> {
  try { await fetch(`${BASE}/api/desktop/ssh/${id}`, { method: "DELETE", headers: authHeaders(false) }); } catch { /* ignore */ }
}
export async function testServer(id: string): Promise<{ ok: boolean; message: string }> {
  try {
    const r = await fetch(`${BASE}/api/desktop/ssh/${id}/test`, { method: "POST", headers: authHeaders(false) });
    const j = await jsonOrNull(r);
    return { ok: !!j?.ok, message: j?.message ?? (r.ok ? "Połączono." : "Nie udało się połączyć.") };
  } catch { return { ok: false, message: "Błąd połączenia." }; }
}

export async function getModels(): Promise<Model[]> {
  const r = await fetch(`${BASE}/api/v1/models`, { headers: authHeaders(false) });
  const j = await jsonOrNull(r);
  return (j?.data ?? []).map((m: Model) => ({ id: m.id, label: m.label, provider: m.provider, vision: m.vision, tools: m.tools, reasoning: m.reasoning, adminOnly: m.adminOnly }));
}

// ---------- conversations ----------
export async function getConversations(): Promise<Conversation[]> {
  const r = await fetch(`${BASE}/api/chat/conversations`, { headers: authHeaders(false) });
  const j = await jsonOrNull(r);
  return j?.conversations ?? [];
}
export async function getConversation(id: string): Promise<{ title: string; model?: string; messages: Message[] }> {
  const r = await fetch(`${BASE}/api/chat/conversations/${id}`, { headers: authHeaders(false) });
  const j = await jsonOrNull(r);
  return { title: j?.conversation?.title ?? "", model: j?.conversation?.model, messages: (j?.messages ?? []) as Message[] };
}
export async function deleteConversation(id: string): Promise<void> {
  try { await fetch(`${BASE}/api/chat/conversations/${id}`, { method: "DELETE", headers: authHeaders(false) }); } catch { /* ignore */ }
}

// ---------- documents (PDF / Word) – read on the server (text + OCR), then embedded in the message ----------
export function uploadDoc(uri: string, name: string, mime: string): Promise<UploadedDoc> {
  // XMLHttpRequest, not fetch: Expo's fetch rejects React Native file parts ({ uri, name, type }) with
  // "Unsupported FormDataPart implementation"; RN's XHR uploads them natively.
  return new Promise((resolve, reject) => {
    const fd = new FormData();
    fd.append("file", { uri, name, type: mime } as unknown as Blob);
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${BASE}/api/docs/upload`);
    xhr.setRequestHeader("User-Agent", "KingAi-iOS");
    if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.timeout = 180_000;
    xhr.onload = () => {
      let j: { id?: string; name?: string; format?: "pdf" | "docx"; pages?: number | null; content?: string; error?: string } | null = null;
      try { j = JSON.parse(xhr.responseText); } catch { /* not json */ }
      if (xhr.status >= 200 && xhr.status < 300 && j?.content && j.id) {
        resolve({ id: j.id, name: j.name ?? name, format: j.format ?? "pdf", pages: j.pages ?? null, content: j.content });
      } else reject(new Error(j?.error ?? `Błąd ${xhr.status}`));
    };
    xhr.onerror = () => reject(new Error("Błąd połączenia."));
    xhr.ontimeout = () => reject(new Error("Serwer zbyt długo czytał plik."));
    xhr.send(fd);
  });
}

/** Stop button: also ends an answer that the server keeps generating in the background. */
export async function stopChat(conversationId: string): Promise<void> {
  try { await fetch(`${BASE}/api/chat/stop`, { method: "POST", headers: authHeaders(), body: JSON.stringify({ conversationId }) }); } catch { /* offline */ }
}

// ---------- speech-to-text (records on-device, transcribed by the self-hosted Whisper via the API) ----------
export async function transcribe(audio: string, mime: string, lang = "pl"): Promise<string> {
  const r = await fetch(`${BASE}/api/v1/transcribe`, { method: "POST", headers: authHeaders(), body: JSON.stringify({ audio, mime, lang }) });
  const j = await jsonOrNull(r);
  return r.ok && typeof j?.text === "string" ? j.text : "";
}

// ---------- AI server status (local models on/off) ----------
export type AiStatus = { online: boolean; message: string | null; since: string; checkedAt: string | null };
/** Public endpoint: online:false = the server with the local models (Zeus) is off; cloud models still work. null = unknown (no network). */
export async function getStatus(): Promise<AiStatus | null> {
  try {
    const r = await fetch(`${BASE}/api/status`, { headers: { "User-Agent": "KingAi-iOS" } });
    if (!r.ok) return null;
    const j = await jsonOrNull(r);
    return j && typeof j.online === "boolean" ? (j as AiStatus) : null;
  } catch { return null; }
}
export const OFFLINE_CODE = "server_offline";
/** Note the server appends when an answer hit the time limit (removed again when it is continued). */
export const TRUNC_RE = /\n*_\(Odpowiedź została ucięta[^)]*\)_\s*$/;

// ---------- streaming chat (NDJSON over XHR — React Native's fetch has no stream reader) ----------
export type ChatEvent =
  | { type: "meta"; conversationId: string; title: string; model: string; auto?: boolean; reason?: string; resumeOf?: string }
  | { type: "reasoning"; text: string }
  | { type: "delta"; text: string }
  | { type: "done"; messageId?: string; model?: string; thinkMs?: number; truncated?: boolean }
  | { type: "error"; message: string; dropped?: boolean; resumable?: boolean; partial?: boolean; code?: string; conversationId?: string; title?: string; http?: number }
  | { type: string; [k: string]: unknown };

export function streamChat(
  body: { conversationId?: string; message: string; model: string; images?: string[]; serverId?: string; resume?: boolean },
  on: (ev: ChatEvent) => void,
): { abort: () => void } {
  const xhr = new XMLHttpRequest();
  xhr.open("POST", `${BASE}/api/chat`);
  for (const [k, v] of Object.entries(authHeaders())) xhr.setRequestHeader(k, v);
  let seen = 0; // bytes of responseText already parsed
  let ended = false; // a done / error event was delivered
  const emit = (ev: ChatEvent) => { if (ev.type === "done" || ev.type === "error") ended = true; on(ev); };
  const flush = (final: boolean) => {
    const text = xhr.responseText;
    let chunk = text.slice(seen);
    const lastNl = chunk.lastIndexOf("\n");
    if (lastNl === -1 && !final) return;
    const take = final ? chunk : chunk.slice(0, lastNl + 1);
    seen += take.length;
    for (const line of take.split("\n")) {
      const s = line.trim();
      if (!s) continue;
      let ev: ChatEvent | null = null;
      try { ev = JSON.parse(s); } catch { /* partial / non-json */ }
      if (ev) emit(ev);
    }
  };
  xhr.onprogress = () => { if (xhr.status < 400) flush(false); };
  xhr.onload = () => {
    if (xhr.status >= 400) {
      // Plain JSON error (limit, offline AI server = 503 server_offline, …) instead of the NDJSON stream.
      let j: { error?: unknown; code?: string; conversationId?: string; title?: string } | null = null;
      try { j = JSON.parse(xhr.responseText); } catch { /* not json */ }
      const msg = typeof j?.error === "string" ? j.error : (j?.error as { message?: string } | undefined)?.message;
      emit({ type: "error", message: msg || `Błąd ${xhr.status}`, code: j?.code, conversationId: j?.conversationId, title: j?.title, http: xhr.status });
      return;
    }
    flush(true);
    // The stream ended without done/error (connection cut) – treat it like a dropped connection (the server keeps going).
    if (!ended) emit({ type: "error", message: "Błąd połączenia." });
  };
  xhr.onerror = () => emit({ type: "error", message: "Błąd połączenia." });
  // background: the server finishes (and saves) the answer even if iOS suspends the app and the connection drops.
  xhr.send(JSON.stringify({ ...body, background: true }));
  return { abort: () => { try { xhr.abort(); } catch { /* noop */ } } };
}
