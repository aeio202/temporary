import { useEffect, useMemo, useRef, useState } from 'react';
import { useIncidents } from '../incidents/IncidentsContext.jsx';
import { isResolved } from '../incidents/incidentLogic.js';
import { typeLabel, priorityLabel, priorityClass } from '../incidents/labels.js';
import { landmarkName } from '../data/venue.js';
import { clockAt } from '../lib/format.js';
import StaffMap from './StaffMap.jsx';
import ChatPanel from '../components/ChatPanel.jsx';
import { useUnread } from '../chat/useUnread.js';
import PillSelect from '../ui/PillSelect.jsx';

// Mobile staff screen (/staff). Reads and updates the same incident state as the dashboard;
// changes sync across tabs and devices through IncidentsProvider. All staff are simulated role codes.

const AVAILABILITY = [
  { value: 'available', label: 'Available', dot: '#74ca3b', hint: 'Gets new tasks' },
  { value: 'busy', label: 'Busy', dot: '#ffc94d', hint: 'No new tasks' },
  { value: 'break', label: 'On break', dot: '#a896c0', hint: 'No new tasks' },
];
const DOT = Object.fromEntries(AVAILABILITY.map((a) => [a.value, a.dot]));
const ROLE_GROUP = { medical: 'Medical', security: 'Security', cleaning: 'Cleaning' };

// Task progress shown as a 4-step track. Contract statuses (EN or RO) map onto a step.
const STEPS = [
  { key: 'assigned', label: 'Assigned' },
  { key: 'en_route', label: 'En route' },
  { key: 'on_site', label: 'On site' },
  { key: 'resolved', label: 'Resolved' },
];
const STEP_OF = {
  new: 0, nou: 0, queued: 0, in_coada: 0, assigned: 0, atribuit: 0,
  en_route: 1, in_drum: 1,
  on_site: 2, la_fata_locului: 2, in_progress: 2, in_lucru: 2,
  resolved: 3, rezolvat: 3,
};

const WALK_M_PER_MIN = 75; // ~1.25 m/s through a crowd

function distM(a, b) {
  const dLat = (a[0] - b[0]) * 111320;
  const dLon = (a[1] - b[1]) * 111320 * Math.cos((a[0] * Math.PI) / 180);
  return Math.hypot(dLat, dLon);
}

const initialStaffId = () => new URLSearchParams(window.location.search).get('as') || 'MED-2';

// Drag the handle to the end to confirm. Enter or Space on the handle confirms too.
function SlideToConfirm({ label, doneLabel, onConfirm }) {
  const trackRef = useRef(null);
  const drag = useRef(null);
  const [x, setX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [done, setDone] = useState(false);
  const HANDLE = 56;
  const PAD = 4;
  const maxX = () => (trackRef.current ? trackRef.current.clientWidth - HANDLE - PAD * 2 : 1);

  const finish = () => {
    setDone(true);
    setX(maxX());
    if (navigator.vibrate) navigator.vibrate(30);
    setTimeout(onConfirm, 260);
  };

  const onPointerDown = (e) => {
    if (done) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { startX: e.clientX, from: x };
    setDragging(true);
  };
  const onPointerMove = (e) => {
    if (!drag.current) return;
    setX(Math.min(maxX(), Math.max(0, drag.current.from + e.clientX - drag.current.startX)));
  };
  const onPointerUp = () => {
    if (!drag.current) return;
    drag.current = null;
    setDragging(false);
    if (x >= maxX() * 0.82) finish();
    else setX(0);
  };

  const progress = Math.min(1, x / maxX());

  return (
    <div ref={trackRef} className={`slide ${done ? 'done' : ''} ${dragging ? 'dragging' : ''}`} style={{ '--p': progress }}>
      <span className="slide-fill" style={{ width: x + HANDLE + PAD }} />
      <span className="slide-label" aria-hidden="true">
        {done ? doneLabel : label}
      </span>
      <button
        type="button"
        className="slide-handle"
        style={{ transform: `translateX(${x}px)` }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            finish();
          }
        }}
        aria-label={label}
      >
        <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
          {done ? (
            <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
          ) : (
            <path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
          )}
        </svg>
      </button>
    </div>
  );
}

function StepTrack({ step, onPick }) {
  return (
    <ol className="steps" aria-label="Task progress">
      {STEPS.map((s, i) => {
        const state = i < step ? 'past' : i === step ? 'now' : 'next';
        // En route and On site can be set by tapping the step; Resolved needs the slider.
        const pickable = s.key === 'en_route' || s.key === 'on_site';
        return (
          <li key={s.key} className={`step ${state}`}>
            <button type="button" disabled={!pickable || i === step} onClick={() => onPick(s.key)} aria-current={i === step ? 'step' : undefined}>
              <i aria-hidden="true" />
              <span>{s.label}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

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

  // A newly assigned task pulls the phone back to the Task view.
  const lastTaskId = useRef(task?.incident_id);
  useEffect(() => {
    if (task?.incident_id && task.incident_id !== lastTaskId.current) {
      setView('task');
      if (navigator.vibrate) navigator.vibrate([60, 40, 60]);
    }
    lastTaskId.current = task?.incident_id;
  }, [task?.incident_id]);

  const route = useMemo(() => {
    if (!task) return null;
    const m = distM(me.pos, [task.lat, task.lon]);
    return { m: Math.round(m / 10) * 10, min: Math.max(1, Math.ceil(m / WALK_M_PER_MIN)) };
  }, [task, me.pos]);

  const partners = task ? (task.atribuit_la || []).filter((id) => id !== me.id).map((id) => staffById[id]?.name || id) : [];
  // With an active task the status is Busy no matter what was picked by hand; only On break is kept.
  const picked = me.availability || 'available';
  const availability = task && picked !== 'break' ? 'busy' : picked;
  const step = task ? STEP_OF[task.status] ?? 0 : 0;
  const prio = task ? priorityClass(task.prioritate) : 'normal';

  return (
    <div className={`staff-app ${view === 'task' ? 'is-task' : 'is-chat'} ${task ? '' : 'is-idle'}`}>
      <header className="staff-top">
        <div className="staff-row">
          <div className="staff-brand" aria-label="Nibiru Crowd Ops, staff app">
            <span className="wordmark">NIBIRU</span>
            <span className="brand-tag">Staff</span>
          </div>
          <PillSelect
            className="avail"
            tone={availability}
            value={availability}
            options={task ? AVAILABILITY.map((a) => (a.value === 'available' ? { ...a, hint: 'After this task' } : a)) : AVAILABILITY}
            onChange={(v) => setAvailability(me.id, v)}
            ariaLabel="Availability"
          />
        </div>
        <div className="staff-row">
          <div className="seg" role="tablist" aria-label="Staff views">
            <button role="tab" aria-selected={view === 'task'} className={view === 'task' ? 'active' : ''} onClick={() => setView('task')}>
              Task {task && <span className="count">1</span>}
            </button>
            <button role="tab" aria-selected={view === 'chat'} className={view === 'chat' ? 'active' : ''} onClick={() => setView('chat')}>
              Chat {chatUnread > 0 && <span className="count">{chatUnread}</span>}
            </button>
          </div>
          <PillSelect
            className="profile"
            value={me.id}
            options={staff.map((s) => ({
              value: s.id,
              label: s.name,
              group: ROLE_GROUP[s.role] || 'Staff',
              dot: DOT[s.availability || 'available'],
              hint: s.busy_with || undefined,
            }))}
            onChange={setStaffId}
            ariaLabel="Staff profile (simulated)"
            icon={
              <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" className="pselect-icon">
                <circle cx="12" cy="8" r="4" fill="currentColor" />
                <path d="M4 20c1.5-4 4.5-6 8-6s6.5 2 8 6" fill="currentColor" />
              </svg>
            }
          />
        </div>
      </header>

      {view === 'chat' && (
        <main className="staff-main staff-chat">
          <ChatPanel key={me.id} viewerId={me.id} />
        </main>
      )}

      {view === 'task' && (
        <main className="staff-main staff-task">
          <section className="staff-mapwrap">
            <StaffMap staff={me} incident={task} />
            {route ? (
              <div className="route-chip">
                <b>{route.min} min</b>
                <span>
                  {route.m} m walk to {landmarkName(task.reper)}
                </span>
              </div>
            ) : (
              <div className="route-chip quiet">
                <span>Your position (simulated GPS)</span>
              </div>
            )}
          </section>

          {task ? (
            <section className={`sheet ${prio}`} aria-live="polite">
              <div className="sheet-head">
                <h1>{typeLabel(task.tip)}</h1>
                <span className={`prio ${prio}`}>{priorityLabel(task.prioritate)}</span>
              </div>
              <p className="sheet-where">
                {landmarkName(task.reper)}
                {task.tag === 'redistribuit_concurenta' && <span className="badge moved">Reassigned {task.mutari_concurenta || 1}x</span>}
              </p>

              <StepTrack step={step} onPick={(s) => setStatus(task.incident_id, s)} />

              <dl className="sheet-meta">
                <div>
                  <dt>With</dt>
                  <dd>{partners.length ? partners.join(', ') : 'Solo'}</dd>
                </div>
                <div>
                  <dt>Coordinator</dt>
                  <dd>{task.coordonator || '–'}</dd>
                </div>
                <div>
                  <dt>Reported</dt>
                  <dd>
                    {clockAt(task.creat_la)} <span className="muted-inline">{task.incident_id}</span>
                  </dd>
                </div>
              </dl>
            </section>
          ) : (
            <section className="sheet idle">
              <h1>Standing by</h1>
              <p>
                {availability !== 'available'
                  ? 'Set yourself to Available to get the next incident.'
                  : queuedCount
                    ? `${queuedCount} incident${queuedCount > 1 ? 's' : ''} in queue. You get the next match near you.`
                    : 'No incidents waiting. New tasks appear here automatically.'}
              </p>
            </section>
          )}
        </main>
      )}

      {view === 'task' && task && (
        <footer className="staff-actions">
          {step === 0 && (
            <button className="cta" onClick={() => setStatus(task.incident_id, 'en_route')}>
              I'm en route
            </button>
          )}
          {step === 1 && (
            <button className="cta" onClick={() => setStatus(task.incident_id, 'on_site')}>
              I'm on site
            </button>
          )}
          <SlideToConfirm key={task.incident_id} label="Slide to mark resolved" doneLabel="Resolved" onConfirm={() => resolve(task.incident_id)} />
        </footer>
      )}
    </div>
  );
}
