import { LAYERS, alertLabel, clockAt, hotspotKey, layerByKey } from '../lib/format.js';
import { landmarkName } from '../data/venue.js';
import { HEAT_GRADIENT } from './HeatLayer.jsx';
import IncidentList from './IncidentList.jsx';
import { useIncidents } from '../incidents/IncidentsContext.jsx';
import ChatPanel from './ChatPanel.jsx';
import { useUnread } from '../chat/useUnread.js';
import { suggestPlacement, PERIMETER_AREA_M2 } from '../lib/placement.js';

const gradientCss = `linear-gradient(90deg, ${Object.entries(HEAT_GRADIENT)
  .sort((a, b) => a[0] - b[0])
  .map(([k, c]) => `${c} ${k * 100}%`)
  .join(', ')})`;

export default function SidePanel({
  tick, layerKey, onPickLayer, focusedHotspot, onFocusHotspot,
  tab, onTab, focusedIncidentId, onPickIncident,
  cameras, blindZones, analysis, show, onToggle,
  dangerAlerts = [], acks = {}, onAck,
}) {
  const { activeCount } = useIncidents();
  const chatUnread = useUnread('COORD');
  const order = Object.fromEntries(LAYERS.map((l, i) => [l.key, i]));
  const hotspots = [...(tick?.hotspots || [])].sort((a, b) => order[a.cand] - order[b.cand]);
  const offline = tick?.camere_offline || [];
  const blindM2 = blindZones.reduce((s, z) => s + (z.suprafata_m2 || 0), 0);
  const unconfirmed = dangerAlerts.filter((a) => !acks[a.id]).length;
  const suggestions = blindZones.map((z) => ({ z, s: suggestPlacement(z) }));
  const recoverable = suggestions.reduce((n, x) => n + x.s.recovers, 0);
  const coverageIfAdded = Math.min(100, Math.round((analysis.coverage + recoverable / PERIMETER_AREA_M2) * 100));

  return (
    <aside className="side">
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'alerts'} className={tab === 'alerts' ? 'active' : ''} onClick={() => onTab('alerts')}>
          Alerts <span className={`count ${unconfirmed ? 'pulse' : ''}`}>{hotspots.length + unconfirmed}</span>
        </button>
        <button role="tab" aria-selected={tab === 'incidents'} className={tab === 'incidents' ? 'active' : ''} onClick={() => onTab('incidents')}>
          Incidents <span className="count">{activeCount}</span>
        </button>
        <button role="tab" aria-selected={tab === 'chat'} className={tab === 'chat' ? 'active' : ''} onClick={() => onTab('chat')}>
          Chat {chatUnread > 0 && <span className="count">{chatUnread}</span>}
        </button>
      </div>

      {tab === 'chat' && (
        <section className="tab-body">
          <ChatPanel viewerId="COORD" />
        </section>
      )}

      {tab === 'incidents' && (
        <section className="tab-body">
          <IncidentList ts={tick?.ts} focusId={focusedIncidentId} onFocus={onPickIncident} />
        </section>
      )}

      {tab === 'alerts' && (
      <section className="tab-body">
        <h4 className="tier danger">
          Instant danger alerts <small>camera worker · real time</small>
        </h4>
        {!dangerAlerts.length && <p className="muted">No pressure or counterflow events.</p>}
        {dangerAlerts.map((a) => (
          <div key={a.id} className={`danger-card ${acks[a.id] ? 'acked' : ''}`}>
            <div className="alert-top">
              <b>⚠ {landmarkName(a.reper)}</b>
              <span className={`ack-state ${acks[a.id] ? 'ok' : ''}`}>
                {acks[a.id] ? `Confirmed at ${acks[a.id]}` : 'Unconfirmed'}
              </span>
            </div>
            <div className="danger-type">
              {[a.presiune_max >= 0.8 && 'Crowd pressure', a.contraflux && 'Counterflow detected', a.densitate > 4 && 'Crush-risk density']
                .filter(Boolean)
                .join(' · ')}
            </div>
            <div className="danger-metrics">
              {a.densitate != null && <span>density <b>{a.densitate}/m²</b></span>}
              {a.presiune_max != null && <span>pressure <b>{a.presiune_max.toFixed(2)}</b></span>}
              {a.viteza_medie_ms != null && <span>speed <b>{a.viteza_medie_ms} m/s</b></span>}
              {a.ts && <span>at <b>{clockAt(a.ts)}</b></span>}
            </div>
            {!acks[a.id] && (
              <button className="ack-btn" onClick={() => onAck(a.id)}>
                Confirm / Acknowledge
              </button>
            )}
          </div>
        ))}

        <h4 className="tier">
          Forecast hotspots <small>LightGBM · every minute</small>
        </h4>
        {!hotspots.length && <p className="muted">No alerts in the next 30 min.</p>}
        {hotspots.map((h) => {
          const key = hotspotKey(h);
          const isFocused = key === focusedHotspot;
          return (
            <button
              key={key}
              className={`alert ${h.cand === layerKey ? 'active' : ''} ${h.cand === 'acum' ? 'now' : ''} ${isFocused ? 'focused' : ''}`}
              onClick={() => {
                onPickLayer(h.cand);
                onFocusHotspot(isFocused ? null : key);
              }}
              title="Show on map"
            >
              <div className="alert-top">
                <b>{landmarkName(h.reper)}</b>
                <span className="when">
                  {h.cand === 'acum' ? 'NOW' : `${layerByKey(h.cand).label} · ${clockAt(tick?.ts, layerByKey(h.cand).minutes)}`}
                </span>
              </div>
              <div className="alert-type">{alertLabel(h.alerta)}</div>
              <div className="alert-why">
                <span className="ai-tag">AI</span> {h.motiv}
              </div>
            </button>
          );
        })}
      </section>
      )}

      <section>
        <h3>Cameras</h3>
        <div className="cov">
          <div className="bar big">
            <span style={{ width: `${Math.round(analysis.coverage * 100)}%` }} />
          </div>
          <b>{Math.round(analysis.coverage * 100)}%</b>
        </div>
        <p className="muted">
          {analysis.onlineCount}/{cameras.length} online · {blindZones.length} blind zones ({Math.round(blindM2).toLocaleString('en-US')} m²)
        </p>
        {suggestions.length > 0 && (
          <div className="suggest-box">
            <b>Camera placement suggestions</b>
            {suggestions.map(({ z, s }) => (
              <div key={z.id} className="suggest-row">
                <span className="sz">{z.id}</span> {s.text} · ~{s.recovers} m²
              </div>
            ))}
            <div className="suggest-total">
              +{suggestions.length} cameras → coverage ~{coverageIfAdded}% (now {Math.round(analysis.coverage * 100)}%)
            </div>
          </div>
        )}
        {offline.map((id) => (
          <div key={id} className="cam-off">
            <b>{id} OFFLINE</b>
            {analysis.takeover[id]?.length ? (
              <span>Partially covered by {analysis.takeover[id].join(', ')} · low confidence in this area</span>
            ) : (
              <span>No neighboring camera covers this area</span>
            )}
          </div>
        ))}
      </section>

      <section>
        <h3>Layers</h3>
        {[
          ['heat', 'Density heatmap'],
          ['confidence', 'Low confidence'],
          ['cameras', 'Camera fields of view'],
          ['blind', 'Blind zones'],
          ['incidents', 'Incidents'],
        ].map(([k, label]) => (
          <label key={k} className="toggle">
            <input type="checkbox" checked={show[k]} onChange={() => onToggle(k)} /> {label}
          </label>
        ))}
        <div className="legend">
          <div className="grad" style={{ background: gradientCss }} />
          <div className="legend-labels">
            <span>clear</span>
            <span>crowded</span>
            <span>critical</span>
          </div>
          <ul>
            <li><i className="sw cam" /> camera online</li>
            <li><i className="sw help" /> covering for an offline camera</li>
            <li><i className="sw off" /> camera offline / lost area</li>
            <li><i className="sw blind" /> blind zone</li>
            <li><i className="sw fog" /> low confidence</li>
            <li><i className="sw inc" /> urgent incident · <i className="sw inc-n" /> other incident</li>
          </ul>
        </div>
      </section>

      <p className="footnote">Forecasts and reasons tagged AI are model-generated. The map shows crowd density only, no identifiable people.</p>
    </aside>
  );
}
