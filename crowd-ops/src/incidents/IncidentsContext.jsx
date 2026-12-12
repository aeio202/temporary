import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef } from 'react';
import { INITIAL_INCIDENTS, INITIAL_STAFF } from './mockIncidents.js';
import { dispatchIncident, resolveIncident, processQueue, isResolved, stampFrom, syncStaffStatus } from './incidentLogic.js';
import { createSync } from './sync.js';
import { LANDMARKS } from '../data/venue.js';
import { offsetLatLng } from '../lib/geo.js';

// Shared incident state for the coordinator dashboard (/) and the staff screen (/staff).
// Usage: wrap the app in <IncidentsProvider>, then const { incidents, ... } = useIncidents().
// Every local change is broadcast to the other open tabs (see sync.js).

const IncidentsContext = createContext(null);

const INITIAL = { incidents: INITIAL_INCIDENTS, staff: syncStaffStatus(INITIAL_INCIDENTS, INITIAL_STAFF), updatedAt: 0, origin: 'init' };

function apply(state, action) {
  switch (action.type) {
    case 'create':
      return dispatchIncident(state, action.incident, new Date().getSeconds());
    case 'resolve':
      return resolveIncident(state, action.id, () => stampFrom(action.ts, new Date().getSeconds()));
    case 'setStatus':
      return {
        ...state,
        incidents: state.incidents.map((i) => (i.incident_id === action.id ? { ...i, status: action.status } : i)),
      };
    case 'setAvailability': {
      // staff.availability is UI/dispatcher state, not part of the incident contract
      const staff = state.staff.map((s) => (s.id === action.staffId ? { ...s, availability: action.availability } : s));
      return processQueue({ ...state, staff }, { reason: 'Staff became available' });
    }
    case 'replace':
      // For the real backend: replace the list with incidents received over WebSocket.
      return processQueue({ ...state, incidents: action.incidents });
    default:
      return null;
  }
}

function reducer(state, action) {
  if (action.type === 'remote') {
    // Newer state from another tab wins.
    if (action.state.updatedAt <= state.updatedAt) return state;
    const r = action.state;
    const incidents = Array.isArray(r.incidents) ? r.incidents : state.incidents;
    // keep the local roster if the sender has none
    const staff = Array.isArray(r.staff) && r.staff.length ? r.staff : state.staff;
    return {
      incidents,
      staff: syncStaffStatus(incidents, staff),
      updatedAt: r.updatedAt,
      origin: 'remote',
    };
  }
  const next = apply(state, action);
  if (!next) return state;
  // max(..., +1): stays newer than any remote state even if the phone's clock is behind the laptop's
  // staff on an active incident always show as Busy (manual On break is kept)
  const staff = syncStaffStatus(next.incidents, next.staff);
  return { ...next, staff, updatedAt: Math.max(Date.now(), state.updatedAt + 1), origin: 'local' };
}

const incidentNumber = (id) => Number(String(id).replace(/\D/g, '')) || 0;

export function IncidentsProvider({ children }) {
  const [state, dispatch] = useReducer(reducer, INITIAL);
  const stateRef = useRef(state);
  stateRef.current = state;
  const syncRef = useRef(null);

  // Cross-tab sync: ask the other tabs for their state on start, answer their "hello".
  useEffect(() => {
    const sync = createSync((msg) => {
      if (msg.type === 'state' && msg.state) dispatch({ type: 'remote', state: msg.state });
      if (msg.type === 'hello' && stateRef.current.updatedAt > 0) {
        const { incidents, staff, updatedAt } = stateRef.current;
        sync.post({ type: 'state', state: { incidents, staff, updatedAt } });
      }
    });
    syncRef.current = sync;
    sync.post({ type: 'hello' });
    return () => sync.close();
  }, []);

  // Broadcast every local change.
  useEffect(() => {
    if (state.origin !== 'local' || !syncRef.current) return;
    const { incidents, staff, updatedAt } = state;
    syncRef.current.post({ type: 'state', state: { incidents, staff, updatedAt } });
  }, [state]);

  // ts (optional) = current dashboard clock, used for the history timestamp
  const resolve = useCallback((id, ts) => {
    const inc = stateRef.current.incidents.find((i) => i.incident_id === id);
    dispatch({ type: 'resolve', id, ts: ts || inc?.creat_la });
  }, []);
  const setStatus = useCallback((id, status) => dispatch({ type: 'setStatus', id, status }), []);
  const setAvailability = useCallback((staffId, availability) => dispatch({ type: 'setAvailability', staffId, availability }), []);
  const replaceAll = useCallback((incidents) => dispatch({ type: 'replace', incidents }), []);

  // Creates an urgent medical incident near a landmark and auto-dispatches it.
  // Returns the new incident_id so the UI can focus it.
  const triggerMedical = useCallback((ts, reper = 'Main Stage') => {
    const maxNo = Math.max(1043, ...stateRef.current.incidents.map((i) => incidentNumber(i.incident_id)));
    const id = `INC-${maxNo + 1}`;
    const base = LANDMARKS[reper] || Object.values(LANDMARKS)[0];
    const angle = Math.random() * Math.PI * 2;
    const [lat, lon] = offsetLatLng(base, Math.cos(angle) * 30, Math.sin(angle) * 30);
    dispatch({
      type: 'create',
      incident: {
        incident_id: id,
        tip: 'medical',
        prioritate: 'urgent',
        lat: +lat.toFixed(6),
        lon: +lon.toFixed(6),
        reper,
        status: 'new',
        atribuit_la: [],
        coordonator: 'Ops Coordinator 1',
        tag: null,
        mutari_concurenta: 0,
        in_coada: false,
        creat_la: ts || '2026-08-15T21:40',
      },
    });
    return id;
  }, []);

  const value = useMemo(() => {
    const staffById = Object.fromEntries(state.staff.map((s) => [s.id, s]));
    return {
      incidents: state.incidents,
      staff: state.staff,
      staffById,
      activeCount: state.incidents.filter((i) => !isResolved(i)).length,
      queuedCount: state.incidents.filter((i) => i.in_coada && !isResolved(i)).length,
      resolve,
      setStatus,
      setAvailability,
      triggerMedical,
      replaceAll,
    };
  }, [state, resolve, setStatus, setAvailability, triggerMedical, replaceAll]);

  return <IncidentsContext.Provider value={value}>{children}</IncidentsContext.Provider>;
}

export function useIncidents() {
  const ctx = useContext(IncidentsContext);
  if (!ctx) throw new Error('useIncidents must be used inside <IncidentsProvider>');
  return ctx;
}
