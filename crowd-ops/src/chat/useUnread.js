import { useMemo } from 'react';
import { useChat } from './ChatContext.jsx';
import { useIncidents } from '../incidents/IncidentsContext.jsx';
import { unreadIn, visibleChannels } from './chatLogic.js';

// Total unread messages for a viewer ('COORD' or a staff id), for tab badges.
export function useUnread(viewerId) {
  const { state } = useChat();
  const { staffById, incidents } = useIncidents();
  return useMemo(
    () => visibleChannels(state.channels, viewerId, staffById, incidents).reduce((n, c) => n + unreadIn(state, c, viewerId), 0),
    [state, viewerId, staffById, incidents],
  );
}
