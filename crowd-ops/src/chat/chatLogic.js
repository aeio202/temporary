import { COORDINATOR, STAFF_ZONE } from './mockChat.js';
import { typeLabel, priorityLabel } from '../incidents/labels.js';
import { isResolved } from '../incidents/incidentLogic.js';
import { landmarkName } from '../data/venue.js';

// Pure helpers for the chat store. Kept free of React so a WebSocket adapter can reuse them.

export const incidentChannelId = (incidentId) => `inc-${String(incidentId).toLowerCase().replace(/^inc-/, '')}`;

// Merge two chat states without losing anything: union of channels and messages,
// read receipts unioned, "archived" is sticky, last-read takes the latest time.
export function mergeChat(a, b) {
  const channels = new Map(a.channels.map((c) => [c.id, c]));
  for (const c of b.channels) {
    const old = channels.get(c.id);
    channels.set(c.id, old ? { ...old, ...c, archived: old.archived || c.archived } : c);
  }
  const messages = new Map(a.messages.map((m) => [m.id, m]));
  for (const m of b.messages) {
    const old = messages.get(m.id);
    messages.set(
      m.id,
      old ? { ...old, ts: Math.min(old.ts, m.ts), readBy: [...new Set([...old.readBy, ...m.readBy])] } : m,
    );
  }
  const lastRead = { ...a.lastRead };
  for (const [viewer, map] of Object.entries(b.lastRead || {})) {
    lastRead[viewer] = { ...(lastRead[viewer] || {}) };
    for (const [ch, t] of Object.entries(map)) lastRead[viewer][ch] = Math.max(lastRead[viewer][ch] || 0, t);
  }
  return {
    channels: [...channels.values()],
    messages: [...messages.values()].sort((x, y) => x.ts - y.ts),
    lastRead,
  };
}

// Create a channel for every incident, archive it when the incident is resolved.
// Returns null when nothing changes. Ids are deterministic, so two tabs doing this agree.
export function syncIncidentChannels(state, incidents, staffById) {
  let changed = false;
  const channels = [...state.channels];
  const messages = [...state.messages];
  const now = Date.now();
  for (const inc of incidents) {
    const id = incidentChannelId(inc.incident_id);
    const idx = channels.findIndex((c) => c.id === id);
    const done = isResolved(inc);
    if (idx === -1) {
      changed = true;
      channels.push({
        id,
        name: `#${id}-${String(inc.tip).replace(/_/g, '-')}`,
        kind: 'incident',
        incident_id: inc.incident_id,
        archived: done,
      });
      const who = (inc.atribuit_la || []).map((s) => staffById[s]?.name || s).join(', ');
      messages.push({
        id: `sys-${id}-open`,
        channel: id,
        from: 'SYSTEM',
        ts: now,
        readBy: [],
        text: `${typeLabel(inc.tip)} · ${priorityLabel(inc.prioritate)} at ${landmarkName(inc.reper)}. ${who ? `Assigned: ${who}.` : 'Queued, waiting for free staff.'}`,
      });
    } else if (done && !channels[idx].archived) {
      changed = true;
      channels[idx] = { ...channels[idx], archived: true };
      messages.push({ id: `sys-${id}-closed`, channel: id, from: 'SYSTEM', ts: now, readBy: [], text: 'Incident resolved. Channel archived (read-only).' });
    }
  }
  return changed ? { ...state, channels, messages } : null;
}

// Channels a viewer may see. Coordinator sees everything.
export function visibleChannels(channels, viewerId, staffById, incidents) {
  if (viewerId === COORDINATOR.id) return channels;
  const me = staffById[viewerId];
  if (!me) return channels.filter((c) => c.kind === 'broadcast');
  const zone = STAFF_ZONE[me.id];
  return channels.filter((c) => {
    if (c.kind === 'broadcast') return true;
    if (c.kind === 'zone') return c.zone === zone;
    if (c.kind === 'department') return c.role === me.role;
    if (c.kind === 'incident') return incidents.some((i) => i.incident_id === c.incident_id && (i.atribuit_la || []).includes(me.id));
    return false;
  });
}

// Unread count for one viewer in one channel.
export function unreadIn(state, channel, viewerId) {
  const msgs = state.messages.filter((m) => m.channel === channel.id && m.from !== viewerId);
  if (channel.kind === 'broadcast') {
    // Staff confirm broadcasts explicitly with "Mark as Read".
    return viewerId === COORDINATOR.id ? 0 : msgs.filter((m) => !m.readBy.includes(viewerId)).length;
  }
  const seen = state.lastRead[viewerId]?.[channel.id] || 0;
  return msgs.filter((m) => m.ts > seen).length;
}

export const senderName = (from, staffById) =>
  from === COORDINATOR.id ? COORDINATOR.name : from === 'SYSTEM' ? 'System' : staffById[from]?.name || from;
