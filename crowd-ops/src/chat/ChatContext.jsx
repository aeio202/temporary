import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef } from 'react';
import { BASE_CHANNELS, buildInitialLastRead, buildInitialMessages } from './mockChat.js';
import { mergeChat, syncIncidentChannels } from './chatLogic.js';
import { createSync } from '../incidents/sync.js';
import { useIncidents } from '../incidents/IncidentsContext.jsx';

// Shared chat store for / and /staff. Same cross-tab pattern as incidents, but remote
// states are MERGED (not replaced), so messages posted at the same time in two tabs both survive.

const ChatContext = createContext(null);

function init() {
  const now = Date.now();
  return { channels: BASE_CHANNELS, messages: buildInitialMessages(now), lastRead: buildInitialLastRead(now), origin: 'init' };
}

let msgSeq = 0;
const newMessageId = () => `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}-${msgSeq++}`;

function apply(state, action) {
  switch (action.type) {
    case 'post':
      return {
        ...state,
        messages: [...state.messages, { id: newMessageId(), channel: action.channel, from: action.from, text: action.text, ts: Date.now(), readBy: [] }],
        lastRead: { ...state.lastRead, [action.from]: { ...(state.lastRead[action.from] || {}), [action.channel]: Date.now() } },
      };
    case 'markRead':
      return {
        ...state,
        messages: state.messages.map((m) =>
          m.id === action.messageId && !m.readBy.includes(action.staffId) ? { ...m, readBy: [...m.readBy, action.staffId] } : m,
        ),
      };
    case 'markSeen': {
      const seen = state.lastRead[action.viewer]?.[action.channel] || 0;
      const latest = Math.max(0, ...state.messages.filter((m) => m.channel === action.channel).map((m) => m.ts));
      if (seen >= latest) return null; // nothing new: avoid a sync loop
      return { ...state, lastRead: { ...state.lastRead, [action.viewer]: { ...(state.lastRead[action.viewer] || {}), [action.channel]: latest } } };
    }
    case 'incidents':
      return syncIncidentChannels(state, action.incidents, action.staffById);
    default:
      return null;
  }
}

function reducer(state, action) {
  if (action.type === 'remote') return { ...mergeChat(state, action.state), origin: 'remote' };
  const next = apply(state, action);
  return next ? { ...next, origin: 'local' } : state;
}

export function ChatProvider({ children }) {
  const { incidents, staffById } = useIncidents();
  const [state, dispatch] = useReducer(reducer, undefined, init);
  const stateRef = useRef(state);
  stateRef.current = state;
  const syncRef = useRef(null);

  useEffect(() => {
    const sync = createSync((msg) => {
      if (msg.type === 'state' && msg.state) dispatch({ type: 'remote', state: msg.state });
      if (msg.type === 'hello') {
        const { channels, messages, lastRead } = stateRef.current;
        sync.post({ type: 'state', state: { channels, messages, lastRead } });
      }
    }, 'nibiru-chat');
    syncRef.current = sync;
    sync.post({ type: 'hello' });
    return () => sync.close();
  }, []);

  useEffect(() => {
    if (state.origin !== 'local' || !syncRef.current) return;
    const { channels, messages, lastRead } = state;
    syncRef.current.post({ type: 'state', state: { channels, messages, lastRead } });
  }, [state]);

  // Incident channels follow the incident list (created on dispatch, archived on resolve).
  useEffect(() => {
    dispatch({ type: 'incidents', incidents, staffById });
  }, [incidents, staffById]);

  const post = useCallback((channel, from, text) => {
    const t = text.trim();
    if (t) dispatch({ type: 'post', channel, from, text: t });
  }, []);
  const markRead = useCallback((messageId, staffId) => dispatch({ type: 'markRead', messageId, staffId }), []);
  const markSeen = useCallback((viewer, channel) => dispatch({ type: 'markSeen', viewer, channel }), []);
  // For the real backend: merge a chat snapshot received over WebSocket.
  const applyRemote = useCallback((remote) => dispatch({ type: 'remote', state: remote }), []);

  const value = useMemo(
    () => ({ state, channels: state.channels, messages: state.messages, post, markRead, markSeen, applyRemote }),
    [state, post, markRead, markSeen, applyRemote],
  );
  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>;
}

export function useChat() {
  const ctx = useContext(ChatContext);
  if (!ctx) throw new Error('useChat must be used inside <ChatProvider>');
  return ctx;
}
