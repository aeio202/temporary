import { LAYERS, alertLabel, clockAt, hotspotKey, layerByKey } from '../lib/format.js';
import { landmarkName } from '../data/venue.js';
import { HEAT_GRADIENT } from './HeatLayer.jsx';
import IncidentList from './IncidentList.jsx';
import { useIncidents } from '../incidents/IncidentsContext.jsx';
import ChatPanel from './ChatPanel.jsx';
import { useUnread } from '../chat/useUnread.js';
import { suggestPlacement, PERIMETER_AREA_M2 } from '../lib/placement.js';
import Ring from '../ui/Ring.jsx';
import { Icon } from '../ui/icons.jsx';
import { useCountUp } from '../ui/useCountUp.js';

const gradientCss = `linear-gradient(90deg, ${Object.entries(HEAT_GRADIENT)
  .sort((a, b) => a[0] - b[0])
  .map(([k, c]) => `${c} ${k * 100}%`)
  .join(', ')})`;

const LAYER_TILES = [
  { k: 'heat', label: 'Density', sub: 'Heatmap', icon: Icon.heat, swatch: gradientCss },
  { k: 'confidence', label: 'Confidence', sub: 'Low areas', icon: Icon.fog, swatch: 'rgba(191, 174, 208, 0.6)' },
  { k: 'cameras', label: 'Cameras', sub: 'Fields of view', icon: Icon.fov, swatch: '#bce7ff' },
  { k: 'blind', label: 'Blind zones', sub: 'Not covered', icon: Icon.blind, swatch: 'rgba(193, 165, 252, 0.7)' },
  { k: 'incidents', label: 'Incidents', sub: 'Pins + routes', icon: Icon.pin, swatch: '#ff453a' },
];

// Danger metric with a small bar: value / max, red above the threshold.
function Metric({ label, value, unit, ratio, hot }) {
  return (
    <div className={`metric ${hot ? 'hot' : ''}`}>
      <small>{label}</small>
      <b>
        {value}
        {unit && <em>{unit}</em>}
      </b>
      <span className="metric-bar">
        <i style={{ width: `${Math.round(Math.min(1, ratio) * 100)}%` }} />
      </span>
    </div>
  );
}

// Four-slot strip showing which horizon a forecast hotspot falls in.
function HorizonStrip({ cand }) {
  const idx = LAYERS.findIndex((l) => l.key === cand);
  return (
    <div className="horizon" aria-hidden="true">
      {LAYERS.map((l, i) => (
        <span key={l.key} className={i === idx ? 'hit' : i < idx ? 'before' : ''}>
          {l.label}
        </span>
      ))}
    </div>
  );
}

export default function SidePanel({
  tick, layerKey, onPickLayer, focusedHotspot, onFocusHotspot,
  tab, onTab, focusedIncidentId, onPickIncident,
  cameras, blindZones, analysis, show, onToggle,
  dangerAlerts = [], acks = {}, onAck,
  sheet = 'peek', onSheet = () => {},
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
  const covNow = Math.round(analysis.coverage * 100);
  const coverageIfAdded = Math.min(100, Math.round((analysis.coverage + recoverable / PERIMETER_AREA_M2) * 100));
  const covShown = useCountUp(covNow);
  const helpers = new Set(Object.values(analysis.takeover || {}).flat());

  return (
    <aside className={`side sheet-${sheet}`}>
      {/* Head (grip + tabs) and body are separate so that on phones the head stays fixed and
          only .side-scroll scrolls. On desktop both wrappers are display: contents. */}
      <div className="side-head">
      {/* Phone layout only: drag handle that expands/collapses the bottom sheet */}
      <button
        type="button"
        className="side-grip"
        aria-label={sheet === 'full' ? 'Collapse panel' : 'Expand panel'}
        aria-expanded={sheet === 'full'}
        onClick={() => onSheet(sheet === 'full' ? 'peek' : 'full')}
      >
        <i />
      </button>
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'alerts'} className={tab === 'alerts' ? 'active' : ''} onClick={() => { onTab('alerts'); onSheet('full'); }}>
          Alerts <span className={`count ${unconfirmed ? 'pulse' : ''}`}>{hotspots.length + unconfirmed}</span>
        </button>
        <button role="tab" aria-selected={tab === 'incidents'} className={tab === 'incidents' ? 'active' : ''} onClick={() => { onTab('incidents'); onSheet('full'); }}>
          Incidents <span className="count">{activeCount}</span>
        </button>
        <button role="tab" aria-selected={tab === 'chat'} className={tab === 'chat' ? 'active' : ''} onClick={() => { onTab('chat'); onSheet('full'); }}>
          Chat {chatUnread > 0 && <span className="count">{chatUnread}</span>}
        </button>
      </div>
      </div>

      <div className="side-scroll">
      {tab === 'chat' && (
        <section className="tab-body" key="chat">
          <ChatPanel viewerId="COORD" />
        </section>
      )}

      {tab === 'incidents' && (
        <section className="tab-body" key="incidents">
          <IncidentList ts={tick?.ts} focusId={focusedIncidentId} onFocus={onPickIncident} />
        </section>
      )}

      {tab === 'alerts' && (
        <section className="tab-body" key="alerts">
          <h4 className="tier danger">
            Instant danger <small>camera worker, real time</small>
          </h4>
          {!dangerAlerts.length && (
            <div className="calm">
              <i aria-hidden="true" />
              No pressure or counterflow events.
            </div>
          )}
          {dangerAlerts.map((a) => {
            const acked = !!acks[a.id];
            return (
              <div key={a.id} className={`danger-card ${acked ? 'acked' : ''}`}>
                <div className="alert-top">
                  <b>
                    <Icon.pressure /> {landmarkName(a.reper)}
                  </b>
                  <span className={`ack-state ${acked ? 'ok' : ''}`}>{acked ? `Confirmed ${acks[a.id]}` : 'Unconfirmed'}</span>
                </div>
                <div className="danger-type">
                  {[a.presiune_max >= 0.8 && 'Crowd pressure', a.contraflux && 'Counterflow detected', a.densitate > 4 && 'Crush-risk density']
                    .filter(Boolean)
                    .join(' · ')}
                </div>
                <div className="metrics">
                  {a.densitate != null && <Metric label="Density" value={a.densitate} unit="/m²" ratio={a.densitate / 5} hot={a.densitate > 4} />}
                  {a.presiune_max != null && <Metric label="Pressure" value={a.presiune_max.toFixed(2)} ratio={a.presiune_max} hot={a.presiune_max >= 0.8} />}
                  {a.viteza_medie_ms != null && <Metric label="Speed" value={a.viteza_medie_ms} unit="m/s" ratio={a.viteza_medie_ms / 1.4} hot={a.viteza_medie_ms < 0.3} />}
                </div>
                {a.ts && <div className="danger-at">Detected at {clockAt(a.ts)}</div>}
                {!acked && (
                  <button className="ack-btn" onClick={() => onAck(a.id)}>
                    Confirm / Acknowledge
                  </button>
                )}
              </div>
            );
          })}

          <h4 className="tier">
            Forecast hotspots <small>LightGBM, every minute</small>
          </h4>
          {!hotspots.length && (
            <div className="calm">
              <i aria-hidden="true" />
              No alerts in the next 30 min.
            </div>
          )}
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
                  <span className="when">{h.cand === 'acum' ? 'Now' : clockAt(tick?.ts, layerByKey(h.cand).minutes)}</span>
                </div>
                <div className="alert-type">{alertLabel(h.alerta)}</div>
                <HorizonStrip cand={h.cand} />
                <div className="alert-why">
                  <span className="ai-tag">AI</span> {h.motiv}
                </div>
              </button>
            );
          })}
        </section>
      )}

      <section className="widget">
        <h3>Cameras</h3>
        <div className="cam-widget">
          <Ring value={analysis.coverage} tone={covNow < 90 ? 'bad' : 'pink'}>
            <b>{Math.round(covShown)}%</b>
            <small>coverage</small>
          </Ring>
          <div className="cam-side">
            <div className="cam-dots" aria-label={`${analysis.onlineCount} of ${cameras.length} cameras online`}>
              {cameras.map((c) => {
                const st = offline.includes(c.camera_id) ? 'off' : helpers.has(c.camera_id) ? 'help' : 'on';
                return <i key={c.camera_id} className={st} title={`${c.camera_id}: ${st === 'off' ? 'offline' : st === 'help' ? 'covering an offline camera' : 'online'}`} />;
              })}
            </div>
            <p>
              <b>
                {analysis.onlineCount}/{cameras.length}
              </b>{' '}
              online
            </p>
            <p className="muted">
              {blindZones.length} blind zones, {Math.round(blindM2).toLocaleString('en-US')} m²
            </p>
          </div>
        </div>

        {offline.map((id) => (
          <div key={id} className="cam-off">
            <Icon.cameraOff />
            <div>
              <b>{id} offline</b>
              <span>
                {analysis.takeover[id]?.length
                  ? `Partly covered by ${analysis.takeover[id].join(', ')}. Low confidence here.`
                  : 'No neighbouring camera covers this area.'}
              </span>
            </div>
          </div>
        ))}

        {suggestions.length > 0 && (
          <div className="suggest-box">
            <div className="suggest-head">
              <b>Where to add cameras</b>
              <span className="suggest-gain">
                {covNow}% <span aria-hidden="true">→</span> {coverageIfAdded}%
              </span>
            </div>
            <div className="suggest-bar" aria-hidden="true">
              <i className="now" style={{ width: `${covNow}%` }} />
              <i className="gain" style={{ left: `${covNow}%`, width: `${Math.max(0, coverageIfAdded - covNow)}%` }} />
            </div>
            {suggestions.map(({ z, s }) => (
              <div key={z.id} className="suggest-row">
                <span className="sz">{z.id}</span>
                <span className="suggest-text">{s.text}</span>
                <span className="suggest-pct">+{s.pct.toFixed(1)}%</span>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="widget">
        <h3>Map layers</h3>
        <div className="layer-grid">
          {LAYER_TILES.map(({ k, label, sub, icon: I, swatch }) => (
            <button key={k} type="button" className={`layer-tile ${show[k] ? 'on' : ''}`} aria-pressed={!!show[k]} onClick={() => onToggle(k)}>
              <span className="lt-ico">
                <I />
              </span>
              <span className="lt-txt">
                <b>{label}</b>
                <small>{sub}</small>
              </span>
              <span className="lt-sw" style={{ background: swatch }} />
            </button>
          ))}
        </div>
        <div className="legend">
          <div className="grad" style={{ background: gradientCss }} />
          <div className="legend-labels">
            <span>clear</span>
            <span>crowded</span>
            <span>critical</span>
          </div>
          <ul className="legend-chips">
            <li><i className="sw cam" /> camera online</li>
            <li><i className="sw help" /> covering offline camera</li>
            <li><i className="sw off" /> offline / lost area</li>
            <li><i className="sw blind" /> blind zone</li>
            <li><i className="sw fog" /> low confidence</li>
            <li><i className="sw inc" /> urgent incident</li>
            <li><i className="sw inc-n" /> other incident</li>
          </ul>
        </div>
      </section>

      <p className="footnote">Forecasts and reasons tagged AI are model-generated. The map shows crowd density only, no identifiable people.</p>
      </div>
    </aside>
  );
}
