// Small UI kit for the app (dark NIBIRU look, same palette as the web).
import { Fragment, useState, type ReactNode } from "react";
import { FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View, type StyleProp, type TextInputProps, type ViewStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { C } from "../theme.ts";

export function Btn({ title, onPress, kind = "pink", disabled, small, style }: {
  title: string; onPress: () => void; kind?: "pink" | "ghost" | "green" | "dark"; disabled?: boolean; small?: boolean; style?: StyleProp<ViewStyle>;
}) {
  const bg = kind === "pink" ? C.pink : kind === "green" ? "#059669" : kind === "dark" ? C.night : "rgba(255,255,255,0.1)";
  return (
    <Pressable onPress={onPress} disabled={disabled}
      style={({ pressed }) => [{ backgroundColor: bg, opacity: disabled ? 0.4 : pressed ? 0.75 : 1, borderRadius: 12, paddingHorizontal: small ? 10 : 14, paddingVertical: small ? 6 : 10, alignItems: "center", justifyContent: "center" }, style]}>
      <Text style={{ color: C.text, fontWeight: "700", fontSize: small ? 12 : 15 }}>{title}</Text>
    </Pressable>
  );
}

export function Pill({ text, color = "rgba(255,255,255,0.12)", fg = C.text }: { text: string; color?: string; fg?: string }) {
  return (
    <View style={{ backgroundColor: color, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 }}>
      <Text style={{ color: fg, fontSize: 11, fontWeight: "700" }}>{text}</Text>
    </View>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[s.card, style]}>{children}</View>;
}

export function Empty({ text }: { text: string }) {
  return (
    <View style={{ borderWidth: 1, borderStyle: "dashed", borderColor: "rgba(255,255,255,0.15)", borderRadius: 14, padding: 16 }}>
      <Text style={{ color: C.dim, textAlign: "center" }}>{text}</Text>
    </View>
  );
}

export function Input(props: TextInputProps) {
  return <TextInput placeholderTextColor={C.faint} {...props} style={[s.input, props.style]} />;
}

export function T({ children, dim, bold, size = 14, color, style, numberOfLines }: {
  children: ReactNode; dim?: boolean; bold?: boolean; size?: number; color?: string; style?: StyleProp<import("react-native").TextStyle>; numberOfLines?: number;
}) {
  return <Text numberOfLines={numberOfLines} style={[{ color: color ?? (dim ? C.dim : C.text), fontSize: size, fontWeight: bold ? "700" : "400" }, style]}>{children}</Text>;
}

/** Dropdown replacement: a button that opens a full-screen list (with optional group headers). */
export function Select<V extends string>({ value, options, onChange, title, style }: {
  value: V;
  options: { value: V; label: string; group?: string }[];
  onChange: (v: V) => void;
  title?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const [open, setOpen] = useState(false);
  const insets = useSafeAreaInsets();
  const current = options.find((o) => o.value === value);
  return (
    <>
      <Pressable onPress={() => setOpen(true)} style={[s.select, style]}>
        <Text style={{ color: C.text, flex: 1 }} numberOfLines={1}>{current?.label ?? value}</Text>
        <Text style={{ color: C.dim }}>▾</Text>
      </Pressable>
      <Modal visible={open} animationType="slide" transparent onRequestClose={() => setOpen(false)}>
        <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "flex-end" }}>
          <View style={{ maxHeight: "80%", backgroundColor: C.night2, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingBottom: insets.bottom + 8 }}>
            <View style={{ flexDirection: "row", alignItems: "center", padding: 14, borderBottomWidth: 1, borderColor: C.line }}>
              <T bold size={16} style={{ flex: 1 }}>{title ?? "Alege"}</T>
              <Btn small kind="ghost" title="Închide" onPress={() => setOpen(false)} />
            </View>
            <FlatList
              data={options}
              keyExtractor={(o) => o.value}
              renderItem={({ item, index }) => (
                <Fragment>
                  {item.group && item.group !== options[index - 1]?.group && <T dim size={11} style={{ paddingHorizontal: 14, paddingTop: 12, textTransform: "uppercase", letterSpacing: 1 }}>{item.group}</T>}
                  <Pressable onPress={() => { onChange(item.value); setOpen(false); }}
                    style={({ pressed }) => ({ paddingHorizontal: 14, paddingVertical: 12, backgroundColor: item.value === value ? "rgba(236,28,140,0.25)" : pressed ? "rgba(255,255,255,0.06)" : "transparent" })}>
                    <T>{item.label}</T>
                  </Pressable>
                </Fragment>
              )}
            />
          </View>
        </View>
      </Modal>
    </>
  );
}

/** Minimal markdown like the web RichText: **bold**, "- " bullets, line breaks. */
export function RichText({ text, color = C.text, size = 15 }: { text: string; color?: string; size?: number }) {
  const inline = (line: string, key: number) => (
    <Text key={key} style={{ color, fontSize: size, lineHeight: size * 1.4 }}>
      {line.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
        part.startsWith("**") && part.endsWith("**") ? <Text key={i} style={{ fontWeight: "700" }}>{part.slice(2, -2)}</Text> : part)}
    </Text>
  );
  return (
    <View style={{ gap: 2 }}>
      {text.split("\n").map((raw, i) => {
        const m = raw.match(/^\s*(?:[-*•]|\d+\.)\s+(.*)$/);
        if (m) {
          return (
            <View key={i} style={{ flexDirection: "row", gap: 6, paddingLeft: 4 }}>
              <Text style={{ color, fontSize: size }}>•</Text>
              <View style={{ flex: 1 }}>{inline(m[1], i)}</View>
            </View>
          );
        }
        return raw.trim() ? inline(raw, i) : <View key={i} style={{ height: 4 }} />;
      })}
    </View>
  );
}

export const s = StyleSheet.create({
  card: { backgroundColor: C.night3, borderRadius: 14, borderWidth: 1, borderColor: C.line, padding: 12 },
  input: { backgroundColor: C.night3, color: C.text, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 10, fontSize: 16 },
  select: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: C.night, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
});
