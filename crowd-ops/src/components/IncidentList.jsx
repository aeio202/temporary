import { useEffect } from 'react';
import { useIncidents } from '../incidents/IncidentsContext.jsx';
import { isResolved, priorityRank, historyOf } from '../incidents/incidentLogic.js';
import { DelegationHistory } from './IncidentDetails.jsx';
import { typeLabel, priorityLabel, statusLabel, priorityClass, ageLabel } from '../incidents/labels.js';
import { landmarkName } from '../data/venue.js';

export default function IncidentList({ ts, focusId, onFocus }) {
  const { incidents, staffById, resolve } = useIncidents();

  const sorted = [...incidents].sort(
    (a, b) =>
      Number(isResolved(a)) - Number(isResolved(b)) ||
      priorityRank(a.prioritate) - priorityRank(b.prioritate) ||
      b.creat_la.localeCompare(a.creat_la),
  );

  // Keep the focused card in view (e.g. right after "Trigger Medical Incident").
  useEffect(() => {
    if (focusId) document.getElementById(`inc-${focusId}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [focusId]);

  if (!incidents.length) return <p className="muted">No incidents.</p>;

  return sorted.map((inc) => {
    const done = isResolved(inc);
    const names = (inc.atribuit_la || []).map((id) => staffById[id]?.name || id);
    const history = historyOf(inc);
    const skipped = history.filter((h) => h.rezultat === 'ocupat' || h.rezultat === 'respins_concurenta').length;
    return (
      <div
        key={inc.incident_id}
        id={`inc-${inc.incident_id}`}
        className={`incident ${priorityClass(inc.prioritate)} ${done ? 'done' : ''} ${focusId === inc.incident_id ? 'focused' : ''}`}
        onClick={() => onFocus(inc)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => e.key === 'Enter' && onFocus(inc)}
        title="Show on map"
      >
        <div className="inc-top">
          <b>{typeLabel(inc.tip)}</b>
          <span className={`prio ${priorityClass(inc.prioritate)}`}>{priorityLabel(inc.prioritate)}</span>
          <span className="inc-id">{inc.incident_id}</span>
        </div>
        <div className="inc-where">
          {landmarkName(inc.reper)} · {statusLabel(inc.status)} · <span className="muted-inline">{ageLabel(inc.creat_la, ts)}</span>
        </div>

        <div className="inc-badges">
          {inc.in_coada && !done && <span className="badge queued">Queued · waiting for free staff</span>}
          {inc.tag === 'redistribuit_concurenta' && (
            <span className="badge moved">Reassigned · {inc.mutari_concurenta || 1}x</span>
          )}
        </div>

        <div className="inc-meta">
          <span>
            <label>Assigned</label> {names.length ? names.join(', ') : '–'}
          </span>
          <span>
            <label>Coordinator</label> {inc.coordonator || '–'}
          </span>
        </div>

        <details className="inc-hist" onClick={(e) => e.stopPropagation()}>
          <summary>
            Delegation history · {history.length} step{history.length === 1 ? '' : 's'}
            {skipped > 0 && <span className="hist-skip"> · {skipped} skipped</span>}
          </summary>
          <DelegationHistory incident={inc} compact />
        </details>

        {!done && (
          <button
            className="resolve"
            onClick={(e) => {
              e.stopPropagation();
              resolve(inc.incident_id, ts);
            }}
          >
            Mark Resolved
          </button>
        )}
      </div>
    );
  });
}
