// The maps (2D/3D, routes, ops map) run in a WebView on the site's /embed/* pages, reusing the web code.
// Messages: page -> app via onMessage (JSON); app -> page via send(cmd) -> window.__nibiru(cmd) (apps/web/src/lib/bridge.ts).
import { forwardRef, useImperativeHandle, useRef, useState, type ComponentType, type Ref } from "react";
import { ActivityIndicator, View } from "react-native";
import { WebView as RNWebView, type WebViewMessageEvent, type WebViewProps } from "react-native-webview";
import { authHeader, getCreds, serverUrl } from "../lib/api.ts";
import { C } from "../theme.ts";
import { T } from "./ui.tsx";

// The package's class typings default their generic to `undefined` (props collapse to never): type it explicitly.
interface WebViewRef { injectJavaScript: (script: string) => void }
const WebView = RNWebView as unknown as ComponentType<WebViewProps & { ref?: Ref<WebViewRef> }>;

export interface MapWebViewHandle { send: (cmd: Record<string, unknown>) => void }

export const MapWebView = forwardRef<MapWebViewHandle, {
  path: "/embed/map" | "/embed/ops" | "/staff/cameras";
  /** Called with the new path when the page navigates away (e.g. a "back" link inside the page). */
  onLeave?: (path: string) => void;
  params?: Record<string, string | number | undefined | null>;
  onMessage?: (msg: { type: string; [k: string]: unknown }) => void;
}>(function MapWebView({ path, params, onMessage, onLeave }, ref) {
  const web = useRef<WebViewRef>(null);
  const [error, setError] = useState<string | null>(null);
  useImperativeHandle(ref, () => ({
    send: (cmd) => web.current?.injectJavaScript(`window.__nibiru && window.__nibiru(${JSON.stringify(cmd)}); true;`),
  }));
  const c = getCreds();
  if (!c) return null;
  const qs = Object.entries(params ?? {})
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join("&");
  const uri = `${serverUrl(c)}${path}${qs ? `?${qs}` : ""}`;
  return (
    <View style={{ flex: 1, backgroundColor: C.night }}>
      <WebView
        ref={web}
        source={{ uri, headers: { Authorization: authHeader(c) } }}
        basicAuthCredential={{ username: c.username, password: c.password }}
        style={{ flex: 1, backgroundColor: C.night }}
        originWhitelist={["*"]}
        javaScriptEnabled
        domStorageEnabled
        geolocationEnabled
        setSupportMultipleWindows={false}
        startInLoadingState
        renderLoading={() => (
          <View style={{ position: "absolute", inset: 0, alignItems: "center", justifyContent: "center", backgroundColor: C.night }}>
            <ActivityIndicator color={C.pink} />
            <T dim style={{ marginTop: 8 }}>Se încarcă harta…</T>
          </View>
        )}
        onError={(e: { nativeEvent: { description: string } }) => setError(e.nativeEvent.description)}
        onHttpError={(e: { nativeEvent: { statusCode: number } }) => setError(`HTTP ${e.nativeEvent.statusCode}`)}
        onNavigationStateChange={(nav: { url: string }) => {
          const p = "/" + nav.url.split("://")[1]?.split("/").slice(1).join("/").split("?")[0];
          if (onLeave && p && p !== path && !p.startsWith("/_next")) onLeave(p);
        }}
        onMessage={(e: WebViewMessageEvent) => {
          try { onMessage?.(JSON.parse(e.nativeEvent.data)); } catch { /* not ours */ }
        }}
      />
      {error && (
        <View style={{ position: "absolute", left: 12, right: 12, top: 12, backgroundColor: "rgba(239,68,68,0.2)", borderRadius: 12, padding: 10 }}>
          <T color="#fecaca">Harta nu s-a încărcat ({error}).</T>
        </View>
      )}
    </View>
  );
});
