import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import 'leaflet/dist/leaflet.css';
import './styles.css';
import App from './App.jsx';
import StaffApp from './staff/StaffApp.jsx';
import { IncidentsProvider } from './incidents/IncidentsContext.jsx';
import { ChatProvider } from './chat/ChatContext.jsx';

// Minimal path routing (no router dependency):
//   /            -> coordinator dashboard
//   /dashboard   -> coordinator dashboard
//   /staff       -> mobile staff screen
const path = window.location.pathname.replace(/\/+$/, '') || '/';
const Screen = path === '/staff' ? StaffApp : App;

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <IncidentsProvider>
      <ChatProvider>
        <Screen />
      </ChatProvider>
    </IncidentsProvider>
  </StrictMode>,
);
