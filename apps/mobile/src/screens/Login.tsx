import { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Btn, Input, T } from "../components/ui.tsx";
import { DEFAULT_SERVER, useAuth } from "../lib/auth.tsx";
import { C } from "../theme.ts";

export function Login() {
  const { login } = useAuth();
  const insets = useSafeAreaInsets();
  const [server, setServer] = useState(DEFAULT_SERVER);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [advanced, setAdvanced] = useState(false);

  const submit = async () => {
    setBusy(true);
    setErr(null);
    try {
      await login({ server, username, password });
    } catch (e) {
      setErr((e as Error).message || "Nu mă pot conecta la server.");
    }
    setBusy(false);
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1, backgroundColor: C.night }}>
      <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: "center", padding: 24, paddingTop: insets.top + 24, gap: 14 }} keyboardShouldPersistTaps="handled">
        <View style={{ marginBottom: 12 }}>
          <T bold size={34}>NIBIRU <T bold size={34} color={C.pink}>Live Copilot</T></T>
          <T dim style={{ marginTop: 6 }}>Autentifică-te cu utilizatorul și parola site-ului.</T>
        </View>
        <Input placeholder="Utilizator" autoCapitalize="none" autoCorrect={false} value={username} onChangeText={setUsername} textContentType="username" />
        <Input placeholder="Parolă" secureTextEntry value={password} onChangeText={setPassword} textContentType="password" onSubmitEditing={submit} />
        {advanced && <Input placeholder="Server" autoCapitalize="none" autoCorrect={false} keyboardType="url" value={server} onChangeText={setServer} />}
        {err && <T color={C.pinkSoft}>⚠️ {err}</T>}
        <Btn title={busy ? "Se conectează…" : "Intră"} onPress={submit} disabled={busy || !username || !password} />
        {!advanced && <Btn small kind="ghost" title="Alt server…" onPress={() => setAdvanced(true)} />}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
