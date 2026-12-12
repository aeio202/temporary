import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Demo sync relay: re-broadcasts 'nibiru:sync' messages to every browser connected to the
// dev server (laptop dashboard + phones on the same Wi-Fi). Uses Vite's own HMR WebSocket,
// so no extra package or server is needed. Replace with the backend WebSocket later.
function nibiruSyncRelay() {
  return {
    name: 'nibiru-sync-relay',
    configureServer(server) {
      server.ws.on('nibiru:sync', (data) => {
        server.ws.send('nibiru:sync', data);
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), nibiruSyncRelay()],
  // host: reachable from phones on the same Wi-Fi. allowedHosts: accept tunnel hostnames
  // (e.g. *.trycloudflare.com) so HTTPS testing on a real phone is not blocked by Vite.
  server: { host: true, port: 5173, allowedHosts: true },
  preview: { host: true, port: 4173, allowedHosts: true },
});
