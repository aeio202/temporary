// Pure dispatch logic: nearest free staff per required role, queue when nobody is free,
// auto-assign the queue when someone becomes free. Every decision is written to the
// optional `istoric_delegare` array on the incident (contract keys are untouched).
// No React here, so the /staff route or the backend adapter can reuse it.

// Which roles an incident type needs (one person per role).
export const REQUIRED_ROLES = {
  medical: ['medical', 'security'],
  security: ['security'],
  cleaning: ['cleaning'],
  lost_child: ['security'],
};

const PRIORITY_RANK = { urgent: 0, urgenta: 0, high: 1, ridicata: 1, normal: 2, normala: 2, low: 3 };
export const priorityRank = (p) => PRIORITY_RANK[p] ?? 2;

export const isResolved = (inc) => inc.status === 'resolved' || inc.status === 'rezolvat';

// Backend may omit the field: always read it through this.
export const historyOf = (inc) => (Array.isArray(inc?.istoric_delegare) ? inc.istoric_delegare : []);

const ROLE_NOUN = { medical: 'medic', security: 'security staff', cleaning: 'cleaning staff' };

function distM(a, b) {
  const dLat = (a[0] - b[0]) * 111320;
  const dLon = (a[1] - b[1]) * 111320 * Math.cos((a[0] * Math.PI) / 180);
  return Math.hypot(dLat, dLon);
}

// "2026-08-15T21:40" + offset seconds -> "21:40:07"
export function stampFrom(ts, offsetSec = 0) {
  const time = String(ts || '').split('T')[1] || '00:00';
  const [h, m, s = 0] = time.split(':').map(Number);
  const total = (h * 3600 + m * 60 + s + offsetSec) % 86400;
  const p = (n) => String(n).padStart(2, '0');
  return `${p(Math.floor(total / 3600))}:${p(Math.floor((total % 3600) / 60))}:${p(total % 60)}`;
}

const isFree = (s) => !s.busy_with && (s.availability || 'available') === 'available';

function busyReason(s) {
  if (s.busy_with) return `Busy with ${s.busy_with}`;
  if (s.availability === 'break') return 'On break';
  return 'Marked busy';
}

// Picks one person per role and logs every candidate checked on the way.
// Returns { ids: [...] | null, log: [...] }.
function pickStaff(inc, staff, clock) {
  const roles = REQUIRED_ROLES[inc.tip] || ['security'];
  const here = [inc.lat, inc.lon];
  const picked = [];
  const log = [];
  let sec = 0;
  for (const role of roles) {
    const candidates = staff
      .filter((s) => s.role === role && !picked.includes(s.id))
      .map((s) => ({ s, d: distM(s.pos, here) }))
      .sort((a, b) => a.d - b.d);
    const best = candidates.find((c) => isFree(c.s));
    // everybody nearer than the chosen person (or everybody, if nobody is free) was skipped
    for (const c of candidates) {
      if (best && c === best) break;
      log.push({ staff: c.s.name, rezultat: 'ocupat', motiv: `${busyReason(c.s)} · ${Math.round(c.d)} m away`, ts: clock(sec++) });
    }
    if (!best) {
      log.push({ staff: '—', rezultat: 'in_coada', motiv: `No free ${ROLE_NOUN[role] || role} nearby, added to queue`, ts: clock(sec++) });
      return { ids: null, log };
    }
    picked.push(best.s.id);
    log.push({ staff: best.s.name, rezultat: 'atribuit', motiv: `Nearest free ${ROLE_NOUN[role] || role} · ${Math.round(best.d)} m away`, ts: clock(sec++) });
  }
  return { ids: picked, log };
}

function assign(inc, ids, staff) {
  return {
    incident: { ...inc, atribuit_la: ids, in_coada: false, status: 'assigned' },
    // auto status: assigned staff show as Busy (unless they were on break)
    staff: staff.map((s) =>
      ids.includes(s.id) ? { ...s, busy_with: inc.incident_id, availability: s.availability === 'break' ? 'break' : 'busy' } : s,
    ),
  };
}

// Dispatch one new incident. Returns { incidents, staff }.
export function dispatchIncident(state, inc, nowSeconds = 0) {
  const clock = (n) => stampFrom(inc.creat_la, nowSeconds + n);
  const { ids, log } = pickStaff(inc, state.staff, clock);
  const withLog = { ...inc, istoric_delegare: [...historyOf(inc), ...log] };
  if (!ids) {
    const queued = { ...withLog, atribuit_la: [], in_coada: true, status: 'queued' };
    return { ...state, incidents: [...state.incidents, queued] };
  }
  const r = assign(withLog, ids, state.staff);
  return { ...state, incidents: [...state.incidents, r.incident], staff: r.staff };
}

// Try to assign queued incidents, most urgent and oldest first.
export function processQueue(state, { reason = 'Staff became free', clock } = {}) {
  let { incidents, staff } = state;
  const queue = incidents
    .filter((i) => i.in_coada && !isResolved(i))
    .sort((a, b) => priorityRank(a.prioritate) - priorityRank(b.prioritate) || a.creat_la.localeCompare(b.creat_la));
  for (const q of queue) {
    const { ids } = pickStaff(q, staff, () => '');
    if (!ids) continue;
    const stamp = clock ? clock() : stampFrom(q.creat_la);
    const entries = ids.map((id) => ({
      staff: staff.find((s) => s.id === id)?.name || id,
      rezultat: 'atribuit',
      motiv: `Picked from queue · ${reason}`,
      ts: stamp,
    }));
    const r = assign({ ...q, istoric_delegare: [...historyOf(q), ...entries] }, ids, staff);
    staff = r.staff;
    incidents = incidents.map((i) => (i.incident_id === q.incident_id ? r.incident : i));
  }
  return { ...state, incidents, staff };
}

export function resolveIncident(state, incidentId, clock) {
  const incidents = state.incidents.map((i) =>
    i.incident_id === incidentId ? { ...i, status: 'resolved', in_coada: false } : i,
  );
  // freed staff go back to Available (On Break stays On Break)
  const staff = state.staff.map((s) =>
    s.busy_with === incidentId ? { ...s, busy_with: null, availability: s.availability === 'break' ? 'break' : 'available' } : s,
  );
  return processQueue({ ...state, incidents, staff }, { reason: `${incidentId} resolved`, clock });
}

// Statuses in which the assigned staff are still working on the incident (EN + RO contract values).
const ACTIVE_STATUSES = new Set(['assigned', 'atribuit', 'en_route', 'in_drum', 'on_site', 'la_fata_locului', 'in_progress', 'in_lucru']);
export const isActive = (inc) => !isResolved(inc) && !inc.in_coada && ACTIVE_STATUSES.has(inc.status);

// Keeps the roster consistent with the incidents: anyone assigned to an active incident is
// Busy with it (a manual On break is kept). Returns the same array when nothing changes.
export function syncStaffStatus(incidents, staff) {
  const taskOf = {};
  for (const inc of incidents) {
    if (!isActive(inc)) continue;
    for (const id of inc.atribuit_la || []) if (!taskOf[id]) taskOf[id] = inc.incident_id;
  }
  let changed = false;
  const next = staff.map((s) => {
    const task = taskOf[s.id];
    if (!task) return s;
    const availability = s.availability === 'break' ? 'break' : 'busy';
    const busy_with = s.busy_with && s.busy_with === task ? s.busy_with : s.busy_with || task;
    if (availability === s.availability && busy_with === s.busy_with) return s;
    changed = true;
    return { ...s, availability, busy_with };
  });
  return changed ? next : staff;
}
