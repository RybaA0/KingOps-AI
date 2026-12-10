import { type ReactNode, useEffect, useState } from "react";
import { Image, Linking, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { type Colors } from "../theme";

/**
 * Markdown for the assistant's answers – the same subset the web chat shows:
 * headings, **bold** / *italic* / `code`, lists, tables (cards on the phone), code blocks, ```stats cards,
 * ```chart bars, > quotes and > [!NOTE] boxes, ---, images and our file links (PDF / video / downloads).
 * LaTeX the model sometimes writes ($lt = 12\,437$, \to) is turned into plain text.
 */

const BASE = "https://ai.kingops.eu";
const abs = (u: string) => (u.startsWith("/") ? BASE + u : u);
const open = (u: string) => { Linking.openURL(u).catch(() => {}); };

/** $…$ and common LaTeX commands → plain text. */
export function deLatex(s: string): string {
  return s
    .replace(/\$\$([\s\S]+?)\$\$/g, "$1")
    .replace(/\$([^$\n]{1,200}?)\$/g, "$1")
    .replace(/\\(to|rightarrow)\b/g, "→").replace(/\\leftarrow\b/g, "←").replace(/\\times\b/g, "×").replace(/\\cdot\b/g, "·")
    .replace(/\\(approx)\b/g, "≈").replace(/\\(le|leq)\b/g, "≤").replace(/\\(ge|geq)\b/g, "≥").replace(/\\pm\b/g, "±").replace(/\\Omega\b/g, "Ω").replace(/\\(mu)\b/g, "µ")
    .replace(/\\[,;: ]/g, " ").replace(/\\(text|mathrm|textbf|mathbf)\{([^}]*)\}/g, "$2").replace(/\\%/g, "%");
}

// ---------- inline ----------
type Inline = { t: "text"; v: string; b?: boolean; i?: boolean; code?: boolean } | { t: "link"; label: string; url: string };

function inline(src: string): Inline[] {
  const out: Inline[] = [];
  const re = /\*\*(.+?)\*\*|__(.+?)__|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)|(https?:\/\/[^\s)<]+)|(?<![\w*])\*(?!\s)([^*\n]+?)\*(?!\w)|(?<![\w_])_(?!\s)([^_\n]+?)_(?!\w)/g;
  let last = 0; let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    if (m.index > last) out.push({ t: "text", v: src.slice(last, m.index) });
    if (m[1] ?? m[2]) {
      for (const p of inline(m[1] ?? m[2])) out.push(p.t === "text" ? { ...p, b: true } : p);
    } else if (m[3]) out.push({ t: "text", v: m[3], code: true });
    else if (m[5]) out.push({ t: "link", label: m[4], url: abs(m[5]) });
    else if (m[6]) out.push({ t: "link", label: m[6], url: m[6] });
    else if (m[7] ?? m[8]) out.push({ t: "text", v: m[7] ?? m[8], i: true });
    last = m.index + m[0].length;
  }
  if (last < src.length) out.push({ t: "text", v: src.slice(last) });
  return out;
}

function InlineText({ src, c, style }: { src: string; c: Colors; style?: object }) {
  return (
    <Text style={[{ color: c.text, fontSize: 15.5, lineHeight: 22 }, style]} selectable>
      {inline(src).map((p, k) =>
        p.t === "link" ? (
          <Text key={k} style={{ color: c.accent, textDecorationLine: "underline" }} onPress={() => open(p.url)}>{p.label}</Text>
        ) : (
          <Text key={k} style={[p.b && { fontWeight: "700" }, p.i && { fontStyle: "italic" }, p.code && { fontFamily: "Menlo", fontSize: 13.5, color: c.accent, backgroundColor: c.card }]}>{p.v}</Text>
        ),
      )}
    </Text>
  );
}

// ---------- blocks ----------
type Block =
  | { t: "p"; v: string }
  | { t: "h"; level: number; v: string }
  | { t: "list"; ordered: boolean; items: { v: string; n?: string; depth: number }[] }
  | { t: "table"; head: string[]; rows: string[][] }
  | { t: "code"; lang: string; v: string }
  | { t: "quote"; kind?: string; v: string }
  | { t: "hr" }
  | { t: "img"; alt: string; url: string }
  | { t: "file"; label: string; url: string };

const cells = (l: string) => l.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((x) => x.trim());
const OWN_FILE = /^https:\/\/ai\.kingops\.eu\/api\/(docs|video|images)\/file\//;

function parse(md: string): Block[] {
  const lines = md.replace(/\r/g, "").split("\n");
  const out: Block[] = [];
  let para: string[] = [];
  const flush = () => { if (para.length) { out.push({ t: "p", v: para.join("\n") }); para = []; } };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const fence = /^\s*```\s*([\w+#.-]*)\s*$/.exec(l);
    if (fence) {
      flush();
      const body: string[] = [];
      for (i++; i < lines.length && !/^\s*```\s*$/.test(lines[i]); i++) body.push(lines[i]);
      out.push({ t: "code", lang: fence[1].toLowerCase(), v: body.join("\n") });
      continue;
    }
    if (!l.trim()) { flush(); continue; }
    const h = /^(#{1,6})\s+(.*)$/.exec(l);
    if (h) { flush(); out.push({ t: "h", level: h[1].length, v: h[2].replace(/\s*#+\s*$/, "") }); continue; }
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(l)) { flush(); out.push({ t: "hr" }); continue; }
    // standalone image / own file link → block (image inline, file as a button)
    const img = /^\s*!\[([^\]]*)\]\(([^)\s]+)\)\s*$/.exec(l);
    if (img) { flush(); out.push({ t: "img", alt: img[1], url: abs(img[2]) }); continue; }
    const fl = /^\s*\[([^\]]+)\]\(([^)\s]+)\)\s*$/.exec(l);
    if (fl && OWN_FILE.test(abs(fl[2]))) { flush(); out.push({ t: "file", label: fl[1], url: abs(fl[2]) }); continue; }
    if (/^\s*\|.*\|\s*$/.test(l) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
      flush();
      const head = cells(l); const rows: string[][] = [];
      for (i += 2; i < lines.length && /^\s*\|.*\|?\s*$/.test(lines[i]) && lines[i].includes("|"); i++) rows.push(cells(lines[i]));
      i--;
      out.push({ t: "table", head, rows });
      continue;
    }
    if (/^\s*>/.test(l)) {
      flush();
      const body: string[] = [];
      for (; i < lines.length && /^\s*>/.test(lines[i]); i++) body.push(lines[i].replace(/^\s*>\s?/, ""));
      i--;
      const k = /^\[!(\w+)\]\s*/.exec(body[0] ?? "");
      if (k) body[0] = body[0].slice(k[0].length);
      out.push({ t: "quote", kind: k?.[1].toUpperCase(), v: body.join("\n").trim() });
      continue;
    }
    const li = /^(\s*)([-*+•]|\d+[.)])\s+(.*)$/.exec(l);
    if (li) {
      flush();
      const ordered = /\d/.test(li[2]);
      const items: { v: string; n?: string; depth: number }[] = [];
      for (; i < lines.length; i++) {
        const x = /^(\s*)([-*+•]|\d+[.)])\s+(.*)$/.exec(lines[i]);
        if (x) { items.push({ v: x[3], n: /\d/.test(x[2]) ? x[2].replace(")", ".") : undefined, depth: Math.min(3, Math.floor(x[1].replace(/\t/g, "  ").length / 2)) }); continue; }
        if (lines[i].trim() && /^\s{2,}/.test(lines[i]) && items.length) { items[items.length - 1].v += " " + lines[i].trim(); continue; }
        break;
      }
      i--;
      out.push({ t: "list", ordered, items });
      continue;
    }
    para.push(l);
  }
  flush();
  return out;
}

// ---------- special blocks ----------
function splitKV(l: string): [string, string] | null {
  const m = /^\s*[-*•]?\s*([^:]{1,80}?)\s*[:=]\s*(.+?)\s*$/.exec(l);
  return m ? [m[1].replace(/\*\*/g, ""), m[2].replace(/\*\*/g, "")] : null;
}

function Stats({ src, c }: { src: string; c: Colors }) {
  const items = src.split("\n").map(splitKV).filter(Boolean).slice(0, 10) as [string, string][];
  if (!items.length) return <CodeBlock lang="stats" code={src} c={c} />;
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginVertical: 4 }}>
      {items.map(([k, v], i) => {
        const m = /^(.*?)\s*\(([^)]{1,40})\)\s*$/.exec(v);
        return (
          <View key={i} style={[st.statCard, { backgroundColor: c.card, borderColor: c.border }]}>
            <Text style={{ color: c.sub, fontSize: 11.5, fontWeight: "600", textTransform: "uppercase", letterSpacing: 0.3 }} numberOfLines={2}>{k}</Text>
            <Text style={{ color: c.text, fontSize: 17, fontWeight: "700", marginTop: 3 }}>{m ? m[1] : v}</Text>
            {m && <Text style={{ color: /^[-−–]/.test(m[2]) ? c.red : c.emerald, fontSize: 12, marginTop: 2 }}>{m[2]}</Text>}
          </View>
        );
      })}
    </View>
  );
}

function Chart({ src, c }: { src: string; c: Colors }) {
  let title = ""; let unit = "";
  const items: { label: string; value: number; raw: string }[] = [];
  for (const l of src.split("\n")) {
    const kv = splitKV(l); if (!kv) continue;
    const k = kv[0].toLowerCase();
    if (k === "type" || k === "typ") continue;
    if (k === "title" || k === "tytuł" || k === "tytul") { title = kv[1]; continue; }
    if (k === "unit" || k === "jednostka") { unit = kv[1]; continue; }
    const v = Number(kv[1].replace(/\s/g, "").replace(",", ".").replace(/[^\d.-]/g, ""));
    if (Number.isFinite(v)) items.push({ label: kv[0], value: v, raw: kv[1] });
  }
  if (!items.length) return <CodeBlock lang="chart" code={src} c={c} />;
  const max = Math.max(...items.map((x) => Math.abs(x.value)), 1);
  return (
    <View style={[st.box, { backgroundColor: c.card, borderColor: c.border }]}>
      {!!title && <Text style={{ color: c.text, fontWeight: "700", marginBottom: 8 }}>{title}</Text>}
      {items.slice(0, 16).map((x, i) => (
        <View key={i} style={{ marginBottom: 7 }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
            <Text style={{ color: c.sub, fontSize: 12.5, flexShrink: 1 }} numberOfLines={1}>{x.label}</Text>
            <Text style={{ color: c.text, fontSize: 12.5, fontWeight: "600" }}>{x.raw}{unit && !x.raw.includes(unit) ? ` ${unit}` : ""}</Text>
          </View>
          <View style={{ height: 6, borderRadius: 3, backgroundColor: c.border, marginTop: 3 }}>
            <View style={{ height: 6, borderRadius: 3, backgroundColor: c.accent, width: `${Math.max(2, (Math.abs(x.value) / max) * 100)}%` }} />
          </View>
        </View>
      ))}
    </View>
  );
}

function CodeBlock({ lang, code, c }: { lang: string; code: string; c: Colors }) {
  return (
    <View style={[st.box, { backgroundColor: "rgba(0,0,0,0.35)", borderColor: c.border, padding: 0 }]}>
      <Text style={{ color: c.faint, fontSize: 11, paddingHorizontal: 10, paddingTop: 6 }}>{lang || "kod"}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <Text selectable style={{ fontFamily: "Menlo", fontSize: 12.5, color: "#d1fae5", padding: 10, paddingTop: 4 }}>{code}</Text>
      </ScrollView>
    </View>
  );
}

function Table({ head, rows, c }: { head: string[]; rows: string[][]; c: Colors }) {
  // phone: one card per row, "header: value" – readable without horizontal scrolling (same as the web on phones)
  return (
    <View style={{ gap: 8, marginVertical: 2 }}>
      {rows.map((r, i) => {
        const sum = r.some((x) => /\*\*.*(razem|suma)/i.test(x));
        return (
          <View key={i} style={[st.box, { backgroundColor: sum ? c.accentSoft : c.card, borderColor: c.border, marginVertical: 0 }]}>
            {r.map((v, j) => (!v && !head[j] ? null : (
              <View key={j} style={{ flexDirection: "row", gap: 8, marginTop: j ? 4 : 0 }}>
                {!!head[j] && <Text style={{ color: c.accent, fontSize: 12, fontWeight: "600", width: 92 }} numberOfLines={2}>{head[j].replace(/\*\*/g, "")}</Text>}
                <View style={{ flex: 1 }}><InlineText src={deLatex(v || "—")} c={c} style={{ fontSize: 14, lineHeight: 19 }} /></View>
              </View>
            )))}
          </View>
        );
      })}
    </View>
  );
}

function AutoImage({ url, c }: { url: string; c: Colors }) {
  const [ratio, setRatio] = useState(1);
  useEffect(() => { Image.getSize(url, (w, h) => h > 0 && setRatio(w / h), () => {}); }, [url]);
  return (
    <Pressable onPress={() => open(url)}>
      <Image source={{ uri: url }} style={{ width: "100%", aspectRatio: ratio, borderRadius: 12, marginVertical: 4, backgroundColor: c.card }} resizeMode="cover" />
    </Pressable>
  );
}

const fileIcon = (url: string): keyof typeof Ionicons.glyphMap =>
  /\/api\/docs\//.test(url) ? "document-text-outline" : /\/api\/video\//.test(url) ? "film-outline" : "download-outline";

const NOTE: Record<string, [keyof typeof Ionicons.glyphMap, string]> = {
  NOTE: ["information-circle-outline", "Uwaga"], TIP: ["bulb-outline", "Wskazówka"], IMPORTANT: ["alert-circle-outline", "Ważne"],
  WARNING: ["warning-outline", "Ostrzeżenie"], CAUTION: ["warning-outline", "Uwaga"],
};

export default function Markdown({ text, c }: { text: string; c: Colors }) {
  const blocks = parse(deLatex(text));
  const nodes: ReactNode[] = blocks.map((b, i) => {
    switch (b.t) {
      case "h": return <InlineText key={i} src={b.v} c={c} style={{ fontSize: b.level <= 2 ? 18 : 16.5, lineHeight: 24, fontWeight: "700", marginTop: i ? 6 : 0, color: b.level <= 2 ? c.accent : c.text }} />;
      case "p": return <InlineText key={i} src={b.v} c={c} />;
      case "hr": return <View key={i} style={{ height: StyleSheet.hairlineWidth, backgroundColor: c.border, marginVertical: 4 }} />;
      case "img": return <AutoImage key={i} url={b.url} c={c} />;
      case "file": return (
        <Pressable key={i} onPress={() => open(b.url)} style={[st.fileBtn, { borderColor: c.border, backgroundColor: c.card }]}>
          <Ionicons name={fileIcon(b.url)} size={18} color={c.accent} />
          <Text style={{ color: c.text, fontSize: 14, flexShrink: 1 }} numberOfLines={2}>{b.label}</Text>
          <Ionicons name="open-outline" size={14} color={c.faint} />
        </Pressable>
      );
      case "code":
        if (b.lang === "stats") return <Stats key={i} src={b.v} c={c} />;
        if (b.lang === "chart") return <Chart key={i} src={b.v} c={c} />;
        return <CodeBlock key={i} lang={b.lang} code={b.v} c={c} />;
      case "table": return <Table key={i} head={b.head} rows={b.rows} c={c} />;
      case "quote": {
        const n = b.kind ? NOTE[b.kind] ?? NOTE.NOTE : null;
        return (
          <View key={i} style={[st.quote, { borderLeftColor: b.kind === "WARNING" || b.kind === "CAUTION" ? "#f59e0b" : c.accent, backgroundColor: c.card }]}>
            {n && <View style={{ flexDirection: "row", alignItems: "center", gap: 5, marginBottom: 3 }}><Ionicons name={n[0]} size={15} color={c.accent} /><Text style={{ color: c.accent, fontWeight: "700", fontSize: 13 }}>{n[1]}</Text></View>}
            <InlineText src={b.v} c={c} style={{ color: c.sub, fontSize: 14.5 }} />
          </View>
        );
      }
      case "list": return (
        <View key={i} style={{ gap: 4 }}>
          {b.items.map((it, k) => (
            <View key={k} style={{ flexDirection: "row", paddingLeft: it.depth * 14 }}>
              <Text style={{ color: c.accent, width: b.ordered ? 24 : 16, fontSize: 15.5, lineHeight: 22, fontWeight: "600" }}>{it.n ?? (it.depth ? "◦" : "•")}</Text>
              <View style={{ flex: 1 }}><InlineText src={it.v} c={c} /></View>
            </View>
          ))}
        </View>
      );
    }
  });
  return <View style={{ gap: 8 }}>{nodes}</View>;
}

const st = StyleSheet.create({
  box: { borderWidth: 1, borderRadius: 12, padding: 11, marginVertical: 2, overflow: "hidden" },
  statCard: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 11, paddingVertical: 9, minWidth: "46%", flexGrow: 1, flexBasis: "46%" },
  quote: { borderLeftWidth: 3, borderRadius: 8, paddingVertical: 7, paddingHorizontal: 10 },
  fileBtn: { flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderRadius: 12, paddingHorizontal: 11, paddingVertical: 9 },
});

