import { useMemo, useState } from 'react';
import { useIncidents } from '../incidents/IncidentsContext.jsx';
import { isResolved } from '../incidents/incidentLogic.js';
import { typeLabel, priorityLabel, statusLabel, priorityClass } from '../incidents/labels.js';
import { landmarkName } from '../data/venue.js';
import { clockAt } from '../lib/format.js';
import StaffMap from './StaffMap.jsx';
import ChatPanel from '../components/ChatPanel.jsx';
import { useUnread } from '../chat/useUnread.js';

// Mobile staff screen (/staff). Reads and updates the same incident state as the dashboard;
// changes sync across tabs through IncidentsProvider. All staff are simulated role codes.

const AVAILABILITY = [
  ['available', 'Available'],
  ['busy', 'Busy'],
  ['break', 'On Break'],
];

const WALK_M_PER_MIN = 75; // ~1.25 m/s through a crowd

function distM(a, b) {
  const dLat = (a[0] - b[0]) * 111320;
  const dLon = (a[1] - b[1]) * 111320 * Math.cos((a[0] * Math.PI) / 180);
  return Math.hypot(dLat, dLon);
}

const initialStaffId = () => new URLSearchParams(window.location.search).get('as') || 'MED-2';

export default function StaffApp() {
  const { incidents, staff, staffById, queuedCount, resolve, setStatus, setAvailability } = useIncidents();
  const [staffId, setStaffId] = useState(initialStaffId);
  const [view, setView] = useState('task'); // 'task' | 'chat'
  const me = staffById[staffId] || staff[0];
  const chatUnread = useUnread(me.id);

  const task = useMemo(
    () => incidents.find((i) => !isResolved(i) && (i.atribuit_la || []).includes(me.id)),
    [incidents, me.id],
  );

  const route = useMemo(() => {
    if (!task) return null;
    const m = distM(me.pos, [task.lat, task.lon]);
    return { m: Math.round(m / 10) * 10, min: Math.max(1, Math.ceil(m / WALK_M_PER_MIN)) };
  }, [task, me.pos]);

  const partners = task ? (task.atribuit_la || []).filter((id) => id !== me.id).map((id) => staffById[id]?.name || id) : [];
  const availability = me.availability || 'available';

  return (
    <div className="staff-app">
      <header className="staff-top">
        <div className="staff-brand">
          <span className="logo">◉</span> Nibiru Staff
        </div>
        <div className="staff-controls">
          <select value={me.id} onChange={(e) => setStaffId(e.target.value)} aria-label="Staff profile">
            {staff.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <select
            value={availability}
            onChange={(e) => setAvailability(me.id, e.target.value)}
            aria-label="Availability"
            className={`avail ${availability}`}
          >
            {AVAILABILITY.map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <div className="tabs staff-tabs" role="tablist">
          <button role="tab" aria-selected={view === 'task'} className={view === 'task' ? 'active' : ''} onClick={() => setView('task')}>
            Task {task && <span className="count">1</span>}
          </button>
          <button role="tab" aria-selected={view === 'chat'} className={view === 'chat' ? 'active' : ''} onClick={() => setView('chat')}>
            Chat {chatUnread > 0 && <span className="count">{chatUnread}</span>}
          </button>
        </div>
      </header>

      {view === 'chat' && (
        <main className="staff-main staff-chat">
          <ChatPanel key={me.id} viewerId={me.id} />
        </main>
      )}

      {view === 'task' && (
      <main className="staff-main">
        {task ? (
          <section className={`task-card ${priorityClass(task.prioritate)}`}>
            <div className="task-label">Active task</div>
            <div className="task-top">
              <h1>{typeLabel(task.tip)}</h1>
              <span className={`prio ${priorityClass(task.prioritate)}`}>{priorityLabel(task.prioritate)}</span>
            </div>
            <div className="task-where">{landmarkName(task.reper)}</div>
            <div className="task-badges">
              <span className="badge status">{statusLabel(task.status)}</span>
              {task.tag === 'redistribuit_concurenta' && (
                <span className="badge moved">Reassigned · {task.mutari_concurenta || 1}x</span>
              )}
            </div>
            <dl className="task-meta">
              <div>
                <dt>Coordinator</dt>
                <dd>{task.coordonator || '–'}</dd>
              </div>
              <div>
                <dt>With</dt>
                <dd>{partners.length ? partners.join(', ') : '–'}</dd>
              </div>
              <div>
                <dt>Reported</dt>
                <dd>
                  {clockAt(task.creat_la)} · {task.incident_id}
                </dd>
              </div>
            </dl>
          </section>
        ) : (
          <section className="task-card idle">
            <div className="task-label">No active task — standing by</div>
            <p>
              {queuedCount
                ? `${queuedCount} incident${queuedCount > 1 ? 's' : ''} in queue. You get the next match when you are available.`
                : 'Queue is empty.'}
            </p>
          </section>
        )}

        <section className="route">
          <StaffMap staff={me} incident={task} />
          <div className="route-info">
            {route ? (
              <>
                <b>
                  {route.m} m · ~{route.min} min walk
                </b>
                <span>to {landmarkName(task.reper)}</span>
              </>
            ) : (
              <span>Your position (simulated GPS)</span>
            )}
          </div>
        </section>
      </main>
      )}

      {view === 'task' && task && (
        <footer className="staff-actions">
          <div className="step-row">
            <button
              className={task.status === 'en_route' ? 'active' : ''}
              onClick={() => setStatus(task.incident_id, 'en_route')}
            >
              En Route
            </button>
            <button
              className={task.status === 'on_site' ? 'active' : ''}
              onClick={() => setStatus(task.incident_id, 'on_site')}
            >
              On Site
            </button>
          </div>
          <button className="resolve-big" onClick={() => resolve(task.incident_id)}>
            Mark Resolved
          </button>
        </footer>
      )}
    </div>
  );
}
