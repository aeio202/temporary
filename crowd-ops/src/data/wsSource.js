// Real data source: the backend WebSocket (Tutea). Same message format as the mock.
// Optional: VITE_CAMERAS_URL / VITE_BLIND_ZONES_URL for static data served over REST,
// returning {"camere":[...]} and {"zone_oarbe":[...]}.
export function createWsSource({ url, camerasUrl, blindZonesUrl }) {
  return {
    kind: 'ws',
    controls: null,
    subscribe(onMessage, onStatus = () => {}) {
      let ws = null;
      let closed = false;
      let retry = 0;
      let timer = null;

      for (const staticUrl of [camerasUrl, blindZonesUrl]) {
        if (!staticUrl) continue;
        fetch(staticUrl)
          .then((r) => r.json())
          .then((json) => !closed && onMessage(json))
          .catch((err) => console.warn('[data] static fetch failed', staticUrl, err));
      }

      const connect = () => {
        onStatus(retry ? 'reconnecting' : 'connecting');
        ws = new WebSocket(url);
        ws.onopen = () => {
          retry = 0;
          onStatus('live');
        };
        ws.onmessage = (e) => {
          try {
            onMessage(JSON.parse(e.data));
          } catch (err) {
            console.warn('[ws] invalid JSON message', err);
          }
        };
        ws.onclose = () => {
          if (closed) return;
          onStatus('reconnecting');
          timer = setTimeout(connect, Math.min(1000 * 2 ** retry++, 15000));
        };
        ws.onerror = () => ws.close();
      };
      connect();

      return () => {
        closed = true;
        clearTimeout(timer);
        ws?.close();
      };
    },
  };
}
