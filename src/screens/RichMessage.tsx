import { useEffect, useRef, useState } from "react";
import { Animated, Easing, Image, Linking, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { type LiveStatus } from "../api";
import { type Colors } from "../theme";

const BASE = "https://ai.kingops.eu";
const abs = (u: string) => (u.startsWith("/") ? BASE + u : u);

// Attached documents/files are embedded in the user's message as big text blocks (same format as the web chat).
const DOC_BLOCK = /(^|\n)Plik ([A-Z]{3,4}): ([^\n·]*[^\n· ])(?: · [^\n]*?stron: (\d+))?[^\n]*(\nPola formularza[^\n]*)?\n```document\n[\s\S]*?\n```/g;
const FILE_BLOCK = /(^|\n)Plik: ([^\n]+)\n```[\w+#.-]*\n[\s\S]*?\n```/g;

/** Splits a user message into what the user typed and the attached files. */
export function splitAttachments(content: string): { text: string; files: { name: string; kind: string; pages?: number }[] } {
  const files: { name: string; kind: string; pages?: number }[] = [];
  let text = content.replace(DOC_BLOCK, (_m, _a, kind: string, name: string, pages?: string) => { files.push({ name: name.trim(), kind, pages: pages ? Number(pages) : undefined }); return "\n"; });
  text = text.replace(FILE_BLOCK, (_m, _a, name: string) => { files.push({ name: name.trim(), kind: "plik" }); return "\n"; });
  return { text: text.trim(), files };
}

export function FileChips({ files, c, onUser }: { files: { name: string; kind: string; pages?: number }[]; c: Colors; onUser?: boolean }) {
  if (!files.length) return null;
  return (
    <View style={{ gap: 6, marginBottom: 6 }}>
      {files.map((f, i) => (
        <View key={i} style={[st.fileChip, { backgroundColor: onUser ? "rgba(255,255,255,0.18)" : c.card, borderColor: onUser ? "rgba(255,255,255,0.25)" : c.border }]}>
          <Ionicons name={f.kind === "PDF" ? "document-text-outline" : f.kind === "DOCX" ? "document-outline" : "code-slash-outline"} size={16} color={onUser ? "#fff" : c.accent} />
          <Text style={{ color: onUser ? "#fff" : c.text, fontSize: 13, flexShrink: 1 }} numberOfLines={1}>{f.name}{f.pages ? ` · ${f.pages} str.` : ""}</Text>
        </View>
      ))}
    </View>
  );
}

type Part = { t: "text"; v: string } | { t: "img"; alt: string; url: string } | { t: "link"; label: string; url: string };

/** Markdown-lite: images ![a](url), links [t](url) and bare URLs; **bold** markers removed. */
function parse(md: string): Part[] {
  const out: Part[] = [];
  const re = /!\[([^\]]*)\]\(([^)\s]+)\)|\[([^\]]+)\]\(([^)\s]+)\)|(https?:\/\/[^\s)]+)/g;
  let last = 0; let m: RegExpExecArray | null;
  while ((m = re.exec(md))) {
    if (m.index > last) out.push({ t: "text", v: md.slice(last, m.index) });
    if (m[2]) out.push({ t: "img", alt: m[1], url: abs(m[2]) });
    else if (m[4]) out.push({ t: "link", label: m[3], url: abs(m[4]) });
    else if (m[5]) out.push({ t: "link", label: m[5], url: m[5] });
    last = m.index + m[0].length;
  }
  if (last < md.length) out.push({ t: "text", v: md.slice(last) });
  return out;
}

const linkIcon = (url: string): keyof typeof Ionicons.glyphMap =>
  /\/api\/docs\//.test(url) || /\.pdf($|\?)/i.test(url) ? "document-text-outline" : /\/api\/video\//.test(url) || /\.(mp4|gif)($|\?)/i.test(url) ? "film-outline" : /\/api\/images\//.test(url) ? "download-outline" : "link-outline";

function AutoImage({ url, onPress }: { url: string; onPress: () => void }) {
  const [ratio, setRatio] = useState(1);
  useEffect(() => { Image.getSize(url, (w, h) => h > 0 && setRatio(w / h), () => {}); }, [url]);
  return (
    <Pressable onPress={onPress}>
      <Image source={{ uri: url }} style={{ width: "100%", aspectRatio: ratio, borderRadius: 12, marginVertical: 6, backgroundColor: "rgba(127,127,127,0.12)" }} resizeMode="cover" />
    </Pressable>
  );
}

/** Assistant answer with inline generated images and tappable file/link buttons (PDF, video, downloads open in Safari). */
export function RichText({ content, c, style }: { content: string; c: Colors; style: object }) {
  const parts = parse(content.replace(/\*\*(.+?)\*\*/g, "$1"));
  const open = (u: string) => { Linking.openURL(u).catch(() => {}); };
  return (
    <View>
      {parts.map((p, i) => {
        if (p.t === "img") return <AutoImage key={i} url={p.url} onPress={() => open(p.url)} />;
        if (p.t === "link") {
          const own = p.url.startsWith(BASE + "/api/");
          if (!own) return <Text key={i} style={[style, { color: c.accent, textDecorationLine: "underline" }]} onPress={() => open(p.url)}>{p.label}</Text>;
          return (
            <Pressable key={i} onPress={() => open(p.url)} style={[st.fileBtn, { borderColor: c.border, backgroundColor: c.card }]}>
              <Ionicons name={linkIcon(p.url)} size={18} color={c.accent} />
              <Text style={{ color: c.text, fontSize: 14, flexShrink: 1 }} numberOfLines={2}>{p.label}</Text>
              <Ionicons name="open-outline" size={14} color={c.faint} />
            </Pressable>
          );
        }
        const v = p.v.replace(/^\n+|\n+$/g, (x) => (x.length > 1 ? "\n" : ""));
        return v.trim() ? <Text key={i} style={style} selectable>{v.trim()}</Text> : null;
      })}
    </View>
  );
}

const stron = (n: number) => (n === 1 ? "1 strona" : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? `${n} strony` : `${n} stron`);

function statusText(st?: LiveStatus): { title: string; detail?: string; pct?: number; step: number } {
  const doc = st?.doc ? `„${st.doc.name}”${st.doc.pages ? ` · ${stron(st.doc.pages)}` : ""}${st.doc.more ? ` + ${st.doc.more} inne` : ""}` : "";
  switch (st?.stage) {
    case "queue": return { title: "Czekam w kolejce na Zeusa", detail: st.ahead && st.ahead > 1 ? `przede mną ${st.ahead} zapytania innych osób` : "GPU kończy zapytanie innej osoby – zaraz moja kolej", step: 0 };
    case "read": return { title: st.doc ? "Czytam dokument" : "Analizuję rozmowę", detail: doc || undefined, pct: st.pct, step: 1 };
    case "think": return { title: "Myślę nad odpowiedzią", detail: doc ? `przeczytany: ${doc}` : undefined, step: 2 };
    case "start": return { title: st.doc ? "Kończę czytanie…" : "Zaraz zacznę pisać…", detail: doc || undefined, pct: 100, step: 3 };
    case "server": return { title: "AI kończy odpowiedź na serwerze…", detail: "Możesz wyjść z aplikacji – dostaniesz powiadomienie, gdy będzie gotowa.", step: 3 };
    default: return { title: "Myślę…", detail: doc || undefined, step: 0 };
  }
}

/** "Myślę… 12,3 s" with the live stage from the server and a progress bar while a document is being read. */
export function Thinking({ since, status, c }: { since: number; status?: LiveStatus; c: Colors }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 200); return () => clearInterval(t); }, []);
  const spin = useRef(new Animated.Value(0)).current;
  useEffect(() => { const a = Animated.loop(Animated.timing(spin, { toValue: 1, duration: 1100, easing: Easing.linear, useNativeDriver: true })); a.start(); return () => a.stop(); }, [spin]);
  const st = statusText(status);
  const steps = status?.doc ? ["Kolejka", "Czytanie", "Myślenie", "Pisanie"] : null;
  const secs = ((now - since) / 1000).toLocaleString("pl-PL", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return (
    <View style={{ paddingVertical: 2 }} accessibilityRole="progressbar" accessibilityLabel={st.title}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Animated.View style={{ transform: [{ rotate: spin.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] }) }] }}>
          <Ionicons name="sparkles" size={15} color={c.accent} />
        </Animated.View>
        <Text style={{ color: c.text, fontSize: 14, fontWeight: "600", flexShrink: 1 }}>{st.title}</Text>
        {typeof st.pct === "number" && <Text style={{ color: c.accent, fontSize: 12, fontVariant: ["tabular-nums"] }}>{st.pct}%</Text>}
        <Text style={{ color: c.faint, fontSize: 12, fontVariant: ["tabular-nums"] }}>{secs} s</Text>
      </View>
      {!!st.detail && <Text style={{ color: c.sub, fontSize: 12, marginTop: 4, marginLeft: 23 }} numberOfLines={2}>{st.detail}</Text>}
      {typeof st.pct === "number" && (
        <View style={{ height: 4, borderRadius: 2, backgroundColor: c.border, marginTop: 8, marginLeft: 23, overflow: "hidden" }}>
          <View style={{ height: 4, borderRadius: 2, backgroundColor: c.accent, width: `${st.pct}%` }} />
        </View>
      )}
      {steps && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 5, marginTop: 8, marginLeft: 23 }}>
          {steps.map((s, i) => (
            <View key={s} style={{ borderRadius: 10, paddingHorizontal: 8, paddingVertical: 2, backgroundColor: i < st.step ? "rgba(16,185,129,0.14)" : i === st.step ? c.accentSoft : c.card }}>
              <Text style={{ fontSize: 11, color: i < st.step ? c.emerald : i === st.step ? c.accent : c.faint }}>{i < st.step ? "✓ " : ""}{s}</Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

const st = StyleSheet.create({
  fileChip: { flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1, borderRadius: 10, paddingHorizontal: 9, paddingVertical: 6, alignSelf: "flex-start", maxWidth: "100%" },
  fileBtn: { flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderRadius: 12, paddingHorizontal: 11, paddingVertical: 9, marginVertical: 5 },
});
