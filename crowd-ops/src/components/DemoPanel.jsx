import { useEffect, useState } from 'react';

// Only rendered with the mock source. Lives in the top-left corner of the map, so it can
// never cover the bottom time slider. A floating pill opens/closes it; "D" does the same.
// Shortcuts: D = toggle panel, C = toggle cam_03, I = trigger medical incident, P = pressure/counterflow alert, N = +5 min, R = reset.
export default function DemoPanel({ controls, offlineIds, onTriggerIncident }) {
  const [open, setOpen] = useState(false);
  const [camId, setCamId] = useState('cam_03');
  const isOff = offlineIds.includes(camId);

  useEffect(() => {
    const onKey = (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA') return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 'd') setOpen((o) => !o);
      if (k === 'c') controls.setCameraOffline('cam_03', !controls.isOffline('cam_03'));
      if (k === 'n') controls.jumpMinutes(5);
      if (k === 'r') controls.reset();
      if (k === 'i') onTriggerIncident();
      if (k === 'p') controls.triggerPressure('Main Stage');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [controls, onTriggerIncident]);

  return (
    <div className="demo-dock">
      <button
        className={`demo-pill ${open ? 'open' : ''}`}
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        title="Show/hide demo controls (D)"
      >
        <span className="dot" /> Demo {offlineIds.length > 0 && <em>{offlineIds.length} offline</em>}
        <span className="chev">{open ? '▴' : '▾'}</span>
      </button>

      {open && (
        <div className="demo">
          <b>Demo controls (simulated data)</b>
          <div className="row">
            <select value={camId} onChange={(e) => setCamId(e.target.value)} aria-label="Camera">
              {controls.cameraIds.map((id) => (
                <option key={id}>{id}</option>
              ))}
            </select>
            <button className={isOff ? 'on' : 'danger'} onClick={() => controls.setCameraOffline(camId, !isOff)}>
              {isOff ? 'Restart Camera' : 'Stop Camera'}
            </button>
          </div>
          <div className="row">
            <button className="danger" onClick={onTriggerIncident} title="Spawn an urgent medical incident near Main Stage (I)">
              Trigger Medical Incident
            </button>
          </div>
          <div className="row">
            <button className="danger" onClick={() => controls.triggerPressure('Main Stage')} title="Instant pressure + counterflow alert at Main Stage (P)">
              Trigger Pressure / Counterflow Alert
            </button>
          </div>
          <div className="row">
            <button onClick={() => controls.jumpMinutes(5)}>+5 min</button>
            <button onClick={() => controls.reset()}>Reset</button>
          </div>
          <small>Keys: D panel · C cam_03 · I incident · P pressure · N +5 min · R reset</small>
        </div>
      )}
    </div>
  );
}
