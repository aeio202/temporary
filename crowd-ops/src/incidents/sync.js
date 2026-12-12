// Sync for shared state (incidents, chat) between the dashboard (/) and the staff screen (/staff).
// Two transports, used together (receivers merge idempotently, so duplicates are harmless):
//  1. Same device: BroadcastChannel, otherwise localStorage "storage" events.
//  2. Other devices (phone on the same Wi-Fi): Vite dev server relay over the HMR WebSocket
//     (see nibiruSyncRelay in vite.config.js). Only active under `npm run dev`.
// Messages: { type: 'hello', from } | { type: 'state', from, state }
// `name` separates independent stores (incidents, chat) on their own channels.
const RELAY_EVENT = 'nibiru:sync';

export function createSync(onMessage, name = 'nibiru-incidents') {
  const CHANNEL = name;
  const LS_KEY = `${name}-msg`;
  const tabId = Math.random().toString(36).slice(2);
  const posts = [];
  const closers = [];

  if (typeof BroadcastChannel !== 'undefined') {
    const bc = new BroadcastChannel(CHANNEL);
    bc.onmessage = (e) => e.data?.from !== tabId && onMessage(e.data);
    posts.push((msg) => bc.postMessage(msg));
    closers.push(() => bc.close());
  } else {
    const onStorage = (e) => {
      if (e.key !== LS_KEY || !e.newValue) return;
      try {
        const msg = JSON.parse(e.newValue);
        if (msg.from !== tabId) onMessage(msg);
      } catch {
        /* ignore malformed */
      }
    };
    window.addEventListener('storage', onStorage);
    posts.push((msg) => {
      try {
        // nonce makes every write a change, so the event always fires
        localStorage.setItem(LS_KEY, JSON.stringify({ ...msg, nonce: Math.random() }));
      } catch {
        /* storage full or blocked: sync off */
      }
    });
    closers.push(() => window.removeEventListener('storage', onStorage));
  }

  // Cross-device relay through the Vite dev server (absent in production builds).
  const hot = import.meta.hot;
  if (hot) {
    const onRelay = (data) => {
      if (data?.channel === CHANNEL && data.from !== tabId) onMessage(data);
    };
    hot.on(RELAY_EVENT, onRelay);
    posts.push((msg) => hot.send(RELAY_EVENT, { ...msg, channel: CHANNEL }));
    closers.push(() => hot.off?.(RELAY_EVENT, onRelay));
  }

  return {
    post: (msg) => {
      const out = { ...msg, from: tabId };
      posts.forEach((p) => p(out));
    },
    close: () => closers.forEach((c) => c()),
  };
}
