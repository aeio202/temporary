import { useEffect, useMemo, useRef, useState } from 'react';
import { useChat } from '../chat/ChatContext.jsx';
import { useIncidents } from '../incidents/IncidentsContext.jsx';
import { COORDINATOR } from '../chat/mockChat.js';
import { senderName, unreadIn, visibleChannels } from '../chat/chatLogic.js';

// One chat UI for both screens. viewerId = 'COORD' on the dashboard, a staff id on /staff.

const GROUPS = [
  ['broadcast', 'Broadcast'],
  ['zone', 'Zones'],
  ['department', 'Departments'],
  ['incident', 'Incidents'],
];

const hhmm = (ts) => new Date(ts).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

export default function ChatPanel({ viewerId }) {
  const { state, post, markRead, markSeen } = useChat();
  const { staff, staffById, incidents } = useIncidents();
  const [openId, setOpenId] = useState(null);
  const [draft, setDraft] = useState('');
  const listEnd = useRef(null);
  const isCoord = viewerId === COORDINATOR.id;

  const channels = useMemo(
    () => visibleChannels(state.channels, viewerId, staffById, incidents),
    [state.channels, viewerId, staffById, incidents],
  );
  const open = channels.find((c) => c.id === openId) || null;
  const msgs = open ? state.messages.filter((m) => m.channel === open.id) : [];

  // Leave a channel that is no longer visible (e.g. staff profile switched).
  useEffect(() => {
    if (openId && !open) setOpenId(null);
  }, [openId, open]);

  // Opening a channel (or new messages arriving in it) marks it as seen,
  // except Broadcast for staff, which needs an explicit "Mark as Read".
  useEffect(() => {
    if (!open) return;
    if (!(open.kind === 'broadcast' && !isCoord)) markSeen(viewerId, open.id);
    listEnd.current?.scrollIntoView({ block: 'end' });
  }, [open?.id, msgs.length, viewerId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!open) {
    return (
      <div className="chat">
        {GROUPS.map(([kind, label]) => {
          const list = channels.filter((c) => c.kind === kind);
          if (!list.length) return null;
          return (
            <div key={kind} className="chat-group">
              <div className="chat-group-label">{label}</div>
              {list
                .slice()
                .sort((a, b) => Number(a.archived) - Number(b.archived))
                .map((c) => {
                  const unread = unreadIn(state, c, viewerId);
                  const last = state.messages.filter((m) => m.channel === c.id).at(-1);
                  return (
                    <button key={c.id} className={`chat-row ${c.archived ? 'archived' : ''}`} onClick={() => setOpenId(c.id)}>
                      <div className="chat-row-top">
                        <b>{c.name}</b>
                        {c.archived && <span className="badge archived">Archived</span>}
                        {unread > 0 && <span className="count">{unread}</span>}
                      </div>
                      {last && (
                        <div className="chat-row-last">
                          {senderName(last.from, staffById)}: {last.text}
                        </div>
                      )}
                    </button>
                  );
                })}
            </div>
          );
        })}
      </div>
    );
  }

  const canPost = !open.archived && (open.kind !== 'broadcast' || isCoord);
  const recipients = staff.map((s) => s.id);

  return (
    <div className="chat">
      <div className="chat-head">
        <button className="chat-back" onClick={() => setOpenId(null)} aria-label="Back to channels">
          ‹ Channels
        </button>
        <b>{open.name}</b>
        {open.archived && <span className="badge archived">Archived</span>}
      </div>

      <div className="chat-msgs">
        {!msgs.length && <p className="muted">No messages yet.</p>}
        {msgs.map((m) => {
          const mine = m.from === viewerId;
          const system = m.from === 'SYSTEM';
          const readers = recipients.filter((id) => m.readBy.includes(id));
          const missing = recipients.filter((id) => !m.readBy.includes(id));
          return (
            <div key={m.id} className={`msg ${mine ? 'mine' : ''} ${system ? 'system' : ''}`}>
              {!system && (
                <div className="msg-meta">
                  {senderName(m.from, staffById)} · {hhmm(m.ts)}
                </div>
              )}
              <div className="msg-text">{m.text}</div>

              {open.kind === 'broadcast' && isCoord && (
                <div className="receipts">
                  <b>
                    Read {readers.length}/{recipients.length}
                  </b>
                  {missing.length > 0 && <span> · Not yet: {missing.map((id) => staffById[id]?.name || id).join(', ')}</span>}
                </div>
              )}
              {open.kind === 'broadcast' && !isCoord && (
                m.readBy.includes(viewerId) ? (
                  <div className="receipts ok">✓ Read</div>
                ) : (
                  <button className="mark-read" onClick={() => markRead(m.id, viewerId)}>
                    Mark as Read
                  </button>
                )
              )}
            </div>
          );
        })}
        <div ref={listEnd} />
      </div>

      {canPost ? (
        <form
          className="chat-input"
          onSubmit={(e) => {
            e.preventDefault();
            post(open.id, viewerId, draft);
            setDraft('');
          }}
        >
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={open.kind === 'broadcast' ? 'Announcement to all staff…' : `Message ${open.name}`}
            aria-label="Message"
          />
          <button type="submit" disabled={!draft.trim()}>
            Send
          </button>
        </form>
      ) : (
        <div className="chat-readonly">
          {open.archived ? 'Archived · read-only' : 'Only coordinators can post announcements.'}
        </div>
      )}
    </div>
  );
}
