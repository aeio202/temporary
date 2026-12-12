// Bridge between the /embed/* pages and the Expo app that shows them in a WebView (apps/mobile).
// Page -> app: window.ReactNativeWebView.postMessage(JSON). App -> page: injectJavaScript("window.__nibiru(...)").
import { useEffect, useRef } from "react";

type RNWindow = Window & { ReactNativeWebView?: { postMessage: (s: string) => void }; __nibiru?: (cmd: unknown) => void };

export function postToApp(msg: Record<string, unknown>) {
  const w = window as RNWindow;
  if (w.ReactNativeWebView) w.ReactNativeWebView.postMessage(JSON.stringify(msg));
  else window.parent?.postMessage(msg, "*"); // plain browser / iframe: harmless
}

/** Commands from the app. */
export function useAppCommands(handler: (cmd: { type: string; [k: string]: unknown }) => void) {
  const ref = useRef(handler);
  ref.current = handler; // latest handler, but the bridge is installed (and "ready" sent) only once
  useEffect(() => {
    const w = window as RNWindow;
    w.__nibiru = (cmd) => ref.current(cmd as { type: string });
    postToApp({ type: "ready" });
    return () => { delete w.__nibiru; };
  }, []);
}

export const query = () => new URLSearchParams(window.location.search);
