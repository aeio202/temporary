// Single switch between mock and real data. Set in .env.local:
//   VITE_DATA_SOURCE=ws
//   VITE_WS_URL=wss://your-vps/ws
import { createMockSource } from './mockSource.js';
import { createWsSource } from './wsSource.js';

export function createDataSource() {
  const env = import.meta.env;
  const forced = new URLSearchParams(window.location.search).get('source'); // ?source=mock for demo fallback
  const mode = forced || env.VITE_DATA_SOURCE || 'mock';
  if (mode === 'ws' && env.VITE_WS_URL) {
    return createWsSource({
      url: env.VITE_WS_URL,
      camerasUrl: env.VITE_CAMERAS_URL,
      blindZonesUrl: env.VITE_BLIND_ZONES_URL,
    });
  }
  return createMockSource({ tickMs: Number(env.VITE_MOCK_TICK_MS) || 5000 });
}
