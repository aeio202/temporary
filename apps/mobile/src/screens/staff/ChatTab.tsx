// Staff chat: channel list (unread counts, DMs), channel view (broadcast "Am citit" receipts, read-only for
// non-members) and the AI staff assistant pinned on top.
import { useEffect, useMemo, useRef, useState } from "react";
import { FlatList, KeyboardAvoidingView, Platform, Pressable, ScrollView, TextInput, View } from "react-native";
import type { ScrollViewInstance } from "react-native";
import { Btn, RichText, Select, T } from "../../components/ui.tsx";
import {
  DEPT_COLOR, clockTime, staffApi, useChannelMessages,
  type AssistantAction, type StaffChannel, type StaffOps, type StaffPerson,
} from "../../lib/staff.ts";
import { C } from "../../theme.ts";

export const ASSISTANT_ID = "__assistant__";
const KIND_ORDER: StaffChannel["kind"][] = ["broadcast", "incident", "zone", "department", "dm"];
const KIND_LABEL: Record<StaffChannel["kind"], string> = { broadcast: "Anunțuri", incident: "Incidente", zone: "Zone", department: "Departamente", dm: "Mesaje directe" };

const authorName = (id: string, byId: Map<string, StaffPerson>) =>
  id === "system" ? "Sistem" : id.startsWith("fan:") ? "Fan (raport)" : byId.get(id)?.name ?? id;

export function ChatTab({ ops, me, channels, open, setOpen, reloadChannels }: {
  ops: StaffOps | null; me: string; channels: StaffChannel[]; open: string | null; setOpen: (id: string | null) => void; reloadChannels: () => void;
}) {
  const byId = useMemo(() => new Map((ops?.people ?? []).map((p) => [p.id, p])), [ops]);
  if (open === ASSISTANT_ID) return <AssistantView me={me} meP={byId.get(me)} onBack={() => setOpen(null)} onOpenChannel={setOpen} />;
  if (open) return <ChannelView id={open} known={channels.find((c) => c.id === open) ?? null} me={me} byId={byId} onBack={() => { setOpen(null); reloadChannels(); }} />;
  return <ChannelList channels={channels} me={me} ops={ops} byId={byId} onOpen={setOpen} />;
}

function ChannelList({ channels, me, ops, byId, onOpen }: { channels: StaffChannel[]; me: string; ops: StaffOps | null; byId: Map<string, StaffPerson>; onOpen: (id: string) => void }) {
  const [dmWith, setDmWith] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  return (
    <ScrollView contentContainerStyle={{ padding: 10, gap: 4 }}>
      <Pressable onPress={() => onOpen(ASSISTANT_ID)} style={{ flexDirection: "row", alignItems: "center", gap: 10, borderRadius: 14, borderWidth: 1, borderColor: "rgba(236,28,140,0.4)", backgroundColor: "rgba(236,28,140,0.1)", padding: 12, marginBottom: 6 }}>
        <T size={22}>🤖</T>
        <View style={{ flex: 1 }}>
          <T bold>Asistent staff (AI)</T>
          <T dim size={11} numberOfLines={1}>Sarcini, colegi liberi, mesaje · raportează, rezolvă, anunță</T>
        </View>
      </Pressable>
      <View style={{ flexDirection: "row", gap: 6, marginBottom: 6 }}>
        <Select style={{ flex: 1 }} title="Mesaj direct către…" value={dmWith} onChange={setDmWith}
          options={[{ value: "", label: "Mesaj direct către…" }, ...(ops?.people ?? []).filter((p) => p.id !== me).map((p) => ({ value: p.id, label: p.name, group: p.department }))]} />
        <Btn small title="Deschide" disabled={!dmWith} onPress={async () => { const c = await staffApi.dm(me, dmWith).catch(() => null); if (c) { setDmWith(""); onOpen(c.id); } }} />
      </View>
      {KIND_ORDER.map((kind) => {
        const list = channels.filter((c) => c.kind === kind && (showArchived || !c.archived));
        const archived = channels.filter((c) => c.kind === kind && c.archived).length;
        if (!list.length && !archived) return null;
        return (
          <View key={kind} style={{ marginBottom: 6 }}>
            <View style={{ flexDirection: "row", alignItems: "center", paddingVertical: 4 }}>
              <T dim size={11} style={{ letterSpacing: 1, flex: 1 }}>{KIND_LABEL[kind].toUpperCase()}</T>
              {kind === "incident" && archived > 0 && (
                <Pressable onPress={() => setShowArchived(!showArchived)}><T dim size={11} style={{ textDecorationLine: "underline" }}>{showArchived ? "ascunde arhivate" : `+${archived} arhivate`}</T></Pressable>
              )}
            </View>
            {list.map((c) => (
              <Pressable key={c.id} onPress={() => onOpen(c.id)} style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 8, paddingHorizontal: 6, borderRadius: 10, backgroundColor: pressed ? "rgba(255,255,255,0.05)" : "transparent", opacity: c.archived ? 0.5 : 1 })}>
                <View style={{ flex: 1 }}>
                  <T bold={!!c.unread} numberOfLines={1}>{c.name}</T>
                  {c.last_message && <T dim size={11} numberOfLines={1}>{c.last_message.kind === "system" ? "" : `${authorName(c.last_message.author_id, byId)}: `}{c.last_message.text}</T>}
                </View>
                {c.last_message && <T dim size={10}>{clockTime(c.last_message.created_at)}</T>}
                {!!c.unread && <View style={{ backgroundColor: C.pink, borderRadius: 999, paddingHorizontal: 6 }}><T bold size={11}>{c.unread}</T></View>}
              </Pressable>
            ))}
          </View>
        );
      })}
    </ScrollView>
  );
}

function ChannelView({ id, known, me, byId, onBack }: { id: string; known: StaffChannel | null; me: string; byId: Map<string, StaffPerson>; onBack: () => void }) {
  const isBroadcast = id === "ch-broadcast" || known?.kind === "broadcast";
  const { messages, channel, reload } = useChannelMessages(id, me, !isBroadcast);
  const ch: StaffChannel = channel ?? known ?? { id, kind: "dm", name: "…", member_ids: [], archived: false, created_at: "" };
  const [text, setText] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const list = useRef<FlatList>(null);
  const meP = byId.get(me);
  const canWrite = !ch.archived && ch.member_ids.includes(me) && (!isBroadcast || meP?.role === "coordinator");
  const onShift = [...byId.values()].filter((p) => p.on_shift).length;
  const members = ch.member_ids.map((mid) => byId.get(mid)?.name).filter(Boolean);

  const send = async () => {
    const t = text.trim();
    if (!t) return;
    setErr(null);
    try { await staffApi.post(ch.id, me, t); setText(""); await reload(); } catch (e) { setErr((e as Error).message); }
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }} keyboardVerticalOffset={120}>
      <Header title={ch.name} subtitle={`${ch.archived ? "arhivat · " : ""}${members.length} membri${members.length ? `: ${members.slice(0, 4).join(", ")}${members.length > 4 ? "…" : ""}` : ""}`} onBack={onBack} />
      <FlatList ref={list} data={messages} keyExtractor={(m) => m.id} contentContainerStyle={{ padding: 12, gap: 6 }}
        onContentSizeChange={() => list.current?.scrollToEnd({ animated: false })}
        ListEmptyComponent={<T dim style={{ textAlign: "center", padding: 16 }}>Niciun mesaj încă.</T>}
        renderItem={({ item: m }) => {
          if (m.kind === "system") return <T dim size={11} style={{ textAlign: "center", paddingHorizontal: 8 }}>{clockTime(m.created_at)} · {m.text}</T>;
          const mine = m.author_id === me;
          const author = byId.get(m.author_id);
          const reads = Object.keys(m.read_by).filter((rid) => rid !== m.author_id).length;
          return (
            <View style={{ alignSelf: mine ? "flex-end" : "flex-start", maxWidth: "85%", backgroundColor: mine ? "rgba(236,28,140,0.85)" : C.night3, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 7 }}>
              {!mine && <T bold size={11} color={author ? DEPT_COLOR[author.department] : C.text}>{authorName(m.author_id, byId)}{author?.role === "coordinator" ? " · coord." : ""}</T>}
              <T>{m.text}</T>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 2 }}>
                <T size={10} color="rgba(255,255,255,0.6)">{clockTime(m.created_at)}</T>
                {isBroadcast && <T size={10} color="rgba(255,255,255,0.6)">✓ citit de {reads}/{Math.max(0, onShift - 1)}</T>}
                {isBroadcast && !mine && !m.read_by[me] && <Btn small kind="ghost" title="Am citit" onPress={async () => { await staffApi.ack(m.id, me).catch(() => {}); reload(); }} />}
              </View>
            </View>
          );
        }} />
      {err && <T color={C.red} size={12} style={{ paddingHorizontal: 12 }}>{err}</T>}
      {canWrite ? (
        <View style={{ flexDirection: "row", gap: 8, padding: 8, borderTopWidth: 1, borderColor: C.line }}>
          <TextInput value={text} onChangeText={setText} placeholder={`Mesaj în ${ch.name}`} placeholderTextColor={C.faint} maxLength={2000}
            style={{ flex: 1, backgroundColor: C.night, color: C.text, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8, fontSize: 15 }} onSubmitEditing={send} />
          <Btn title="Trimite" disabled={!text.trim()} onPress={send} />
        </View>
      ) : (
        <T dim size={12} style={{ textAlign: "center", padding: 10, borderTopWidth: 1, borderColor: C.line }}>
          {ch.archived ? "Canal arhivat: incidentul a fost rezolvat." : isBroadcast ? "Doar coordonatorii pot scrie anunțuri." : channel ? "Doar citire: nu ești membru al acestui canal." : "Se încarcă…"}
        </T>
      )}
    </KeyboardAvoidingView>
  );
}

function Header({ title, subtitle, onBack, right }: { title: string; subtitle?: string; onBack: () => void; right?: React.ReactNode }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 8, paddingVertical: 8, borderBottomWidth: 1, borderColor: C.line }}>
      <Pressable onPress={onBack} style={{ paddingHorizontal: 10, paddingVertical: 4 }}><T bold size={18}>←</T></Pressable>
      <View style={{ flex: 1 }}>
        <T bold numberOfLines={1}>{title}</T>
        {subtitle ? <T dim size={11} numberOfLines={1}>{subtitle}</T> : null}
      </View>
      {right}
    </View>
  );
}

// ---------------------------------------------------------------- AI staff assistant
interface Entry { role: "user" | "assistant"; text: string; actions?: AssistantAction[]; error?: boolean }
const conversations = new Map<string, { sessionId: string; entries: Entry[] }>(); // per identity, for the app's lifetime
const newSid = () => `app-${Math.random().toString(36).slice(2, 10)}`;
const SUGGEST_COORD = ["Ce sarcini active avem?", "Cine e liber la Medical lângă Arena?", "Raportează: toaletă înfundată la Food Corner", "Ce e în coadă?", "Raportul de noapte, pe scurt"];
const SUGGEST_EMP = ["Ce sarcini am?", "Am mesaje necitite?", "Am rezolvat sarcina", "Intru în pauză", "Raportează: cineva a leșinat lângă mine"];

function AssistantView({ me, meP, onBack, onOpenChannel }: { me: string; meP?: StaffPerson; onBack: () => void; onOpenChannel: (id: string) => void }) {
  const [conv, setConv] = useState(() => conversations.get(me) ?? { sessionId: newSid(), entries: [] });
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState("");
  const scroll = useRef<ScrollViewInstance>(null);
  useEffect(() => { conversations.set(me, conv); }, [conv, me]);

  const send = async (raw: string) => {
    const t = raw.trim();
    if (!t || busy) return;
    setText("");
    setBusy(true);
    setConv((c) => ({ ...c, entries: [...c.entries, { role: "user", text: t }] }));
    try {
      const r = await staffApi.assistant(me, conv.sessionId, t);
      setConv((c) => ({ ...c, entries: [...c.entries, { role: "assistant", text: r.reply, actions: r.actions }] }));
    } catch (e) {
      setConv((c) => ({ ...c, entries: [...c.entries, { role: "assistant", text: (e as Error).message, error: true }] }));
    }
    setBusy(false);
  };
  const reset = () => { void staffApi.assistantReset(me, conv.sessionId).catch(() => {}); setConv({ sessionId: newSid(), entries: [] }); };
  const suggestions = meP?.role === "coordinator" ? SUGGEST_COORD : SUGGEST_EMP;

  return (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }} keyboardVerticalOffset={120}>
      <Header title="🤖 Asistent staff (AI)" subtitle={`Acționează ca ${meP?.name ?? me}`} onBack={onBack}
        right={conv.entries.length > 0 ? <Btn small kind="ghost" title="Nouă" onPress={reset} /> : null} />
      <ScrollView ref={scroll} contentContainerStyle={{ padding: 12, gap: 8 }} onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}>
        {conv.entries.length === 0 && (
          <View style={{ gap: 8, alignItems: "center" }}>
            <T dim style={{ textAlign: "center" }}>Întreabă orice despre tură, sarcini și echipă, sau cere-i să facă ceva.</T>
            <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 6 }}>
              {suggestions.map((q) => (
                <Pressable key={q} onPress={() => void send(q)} style={{ backgroundColor: C.night3, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 }}><T size={12}>{q}</T></Pressable>
              ))}
            </View>
          </View>
        )}
        {conv.entries.map((e, i) => (
          <View key={i} style={{ alignSelf: e.role === "user" ? "flex-end" : "flex-start", maxWidth: "88%", backgroundColor: e.role === "user" ? "rgba(236,28,140,0.85)" : e.error ? "rgba(239,68,68,0.2)" : C.night3, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 8, gap: 6 }}>
            {e.role === "assistant" ? <RichText text={e.text} size={14} color={e.error ? "#fecaca" : C.text} /> : <T>{e.text}</T>}
            {e.actions?.map((a, j) => (
              <View key={j} style={{ flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 5, backgroundColor: a.ok ? "rgba(16,185,129,0.15)" : "rgba(239,68,68,0.15)" }}>
                <T size={11} color={a.ok ? "#a7f3d0" : "#fecaca"}>{a.ok ? "✓" : "✗"}</T>
                <T size={11} color={a.ok ? "#a7f3d0" : "#fecaca"} style={{ flex: 1 }}>{a.summary}</T>
                {a.channel_id && <Btn small kind="ghost" title="💬" onPress={() => onOpenChannel(a.channel_id!)} />}
              </View>
            ))}
          </View>
        ))}
        {busy && <T dim size={12}>Asistentul lucrează…</T>}
      </ScrollView>
      <View style={{ flexDirection: "row", gap: 8, padding: 8, borderTopWidth: 1, borderColor: C.line }}>
        <TextInput value={text} onChangeText={setText} placeholder="Ex: cine e liber la Securitate lângă Arena?" placeholderTextColor={C.faint} maxLength={2000}
          style={{ flex: 1, backgroundColor: C.night, color: C.text, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8, fontSize: 15 }} onSubmitEditing={() => void send(text)} />
        <Btn title="Trimite" disabled={busy || !text.trim()} onPress={() => void send(text)} />
      </View>
    </KeyboardAvoidingView>
  );
}
