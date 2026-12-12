// NIBIRU Live Copilot: Expo app for staff. Login (site's Basic auth) -> Home -> Staff dashboard.
import { useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { AuthProvider, useAuth } from "./src/lib/auth.tsx";
import { Home } from "./src/screens/Home.tsx";
import { Login } from "./src/screens/Login.tsx";
import { Staff } from "./src/screens/Staff.tsx";
import { C } from "./src/theme.ts";

function Root() {
  const { creds, ready } = useAuth();
  const [screen, setScreen] = useState<"home" | "staff">("home");
  if (!ready) {
    return <View style={{ flex: 1, backgroundColor: C.night, alignItems: "center", justifyContent: "center" }}><ActivityIndicator color={C.pink} /></View>;
  }
  if (!creds) return <Login />;
  if (screen === "staff") return <Staff onHome={() => setScreen("home")} />;
  return <Home onOpen={setScreen} />;
}

export default function App() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <StatusBar style="light" />
        <Root />
      </AuthProvider>
    </SafeAreaProvider>
  );
}
