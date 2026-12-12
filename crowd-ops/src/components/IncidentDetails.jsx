import { historyOf } from '../incidents/incidentLogic.js';
import { typeLabel, priorityLabel, statusLabel, priorityClass, resultLabel, resultClass } from '../incidents/labels.js';
import { landmarkName } from '../data/venue.js';
import { clockAt } from '../lib/format.js';

// Chronological dispatch attempt history (istoric_delegare). Safe when the field is missing.
export function DelegationHistory({ incident, compact = false }) {
  const history = historyOf(incident);
  if (!history.length) return <p className="hist-empty">No delegation history reported.</p>;
  return (
    <ol className={`hist ${compact ? 'compact' : ''}`}>
      {history.map((h, i) => (
        <li key={`${h.ts}-${i}`} className={resultClass(h.rezultat)}>
          <span className="hist-n">#{i + 1}</span>
          <div className="hist-body">
            <div className="hist-top">
              <b>{h.staff || '—'}</b>
              <span className={`hist-res ${resultClass(h.rezultat)}`}>{resultLabel(h.rezultat)}</span>
              <span className="hist-ts">{h.ts || ''}</span>
            </div>
            {h.motiv && <div className="hist-why">{h.motiv}</div>}
          </div>
        </li>
      ))}
    </ol>
  );
}

// All task fields + history. Used in the map popup.
export default function IncidentDetails({ incident: inc, staffById }) {
  const names = (inc.atribuit_la || []).map((id) => staffById[id]?.name || id);
  return (
    <div className="inc-detail">
      <div className="inc-detail-top">
        <span className="inc-warn-icon">⚠</span>
        <b>{typeLabel(inc.tip)}</b>
        <span className={`prio ${priorityClass(inc.prioritate)}`}>{priorityLabel(inc.prioritate)}</span>
      </div>
      <dl className="inc-fields">
        <div><dt>ID</dt><dd>{inc.incident_id}</dd></div>
        <div><dt>Location</dt><dd>{landmarkName(inc.reper)}</dd></div>
        <div><dt>Status</dt><dd>{statusLabel(inc.status)}{inc.in_coada ? ' · in queue' : ''}</dd></div>
        <div><dt>Assigned</dt><dd>{names.length ? names.join(', ') : 'Nobody yet'}</dd></div>
        <div><dt>Coordinator</dt><dd>{inc.coordonator || '–'}</dd></div>
        <div>
          <dt>Reassignments</dt>
          <dd>
            {inc.mutari_concurenta || 0}
            {inc.tag === 'redistribuit_concurenta' && <span className="badge moved">Reassigned · {inc.mutari_concurenta || 1}x</span>}
          </dd>
        </div>
        <div><dt>Reported</dt><dd>{clockAt(inc.creat_la)}</dd></div>
      </dl>
      <div className="inc-detail-h">Dispatch attempt history</div>
      <DelegationHistory incident={inc} />
    </div>
  );
}
