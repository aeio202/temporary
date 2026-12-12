import { useEffect, useState } from 'react';
import PillSelect from '../ui/PillSelect.jsx';
import { Icon } from '../ui/icons.jsx';

// Demo remote. Only rendered with the mock source (all effects are simulated data).
// Lives in the top-left corner of the map, so it never covers the bottom time slider.
// Shortcuts: D = toggle panel, C = toggle cam_03, I = trigger medical incident,
// P = pressure/counterflow alert, N = +5 min, R = reset.
export default function DemoPanel({ controls, offlineIds, onTriggerIncident }) {
  const [open, setOpen] = useState(false);
  const [camId, setCamId] = useState('cam_03');
  const [flash, setFlash] = useState(null); // key of the last action, for a short press highlight
  const isOff = offlineIds.includes(camId);

  const run = (key, fn) => {
    fn();
    setFlash(key);
    setTimeout(() => setFlash((f) => (f === key ? null : f)), 450);
  };

  useEffect(() => {
    const onKey = (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA') return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 'd') setOpen((o) => !o);
      if (k === 'c') run('c', () => controls.setCameraOffline('cam_03', !controls.isOffline('cam_03')));
      if (k === 'n') run('n', () => controls.jumpMinutes(5));
      if (k === 'r') run('r', () => controls.reset());
      if (k === 'i') run('i', onTriggerIncident);
      if (k === 'p') run('p', () => controls.triggerPressure('Main Stage'));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [controls, onTriggerIncident]); // eslint-disable-line react-hooks/exhaustive-deps

  const Action = ({ k, tone, icon, title, sub, onClick, wide }) => (
    <button type="button" className={`demo-act ${tone} ${wide ? 'wide' : ''} ${flash === k ? 'flash' : ''}`} onClick={() => run(k, onClick)}>
      <span className="demo-ico">{icon}</span>
      <span className="demo-txt">
        <b>{title}</b>
        {sub && <small>{sub}</small>}
      </span>
      <kbd>{k.toUpperCase()}</kbd>
    </button>
  );

  return (
    <div className="demo-dock">
      <button
        className={`demo-pill ${open ? 'open' : ''}`}
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        title="Show/hide the demo remote (D)"
      >
        <Icon.remote />
        Demo
        {offlineIds.length > 0 && <em>{offlineIds.length} offline</em>}
        <svg className="chev" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
          <path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      {open && (
        <div className="demo" role="group" aria-label="Demo remote">
          <div className="demo-head">
            <b>Demo remote</b>
            <span className="demo-sim">Simulated data</span>
          </div>

          <div className="demo-grid">
            <Action k="i" tone="red" icon={<Icon.medical />} title="Medical incident" sub="Urgent, Main Stage" onClick={onTriggerIncident} wide />
            <Action k="p" tone="orange" icon={<Icon.pressure />} title="Crowd pressure" sub="Counterflow, Main Stage" onClick={() => controls.triggerPressure('Main Stage')} wide />
          </div>

          <div className={`demo-cam ${isOff ? 'off' : ''}`}>
            <span className="demo-ico">{isOff ? <Icon.cameraOff /> : <Icon.camera />}</span>
            <PillSelect
              className="mini"
              value={camId}
              options={controls.cameraIds.map((id) => ({ value: id, label: id, dot: offlineIds.includes(id) ? '#ff453a' : '#74ca3b' }))}
              onChange={setCamId}
              ariaLabel="Camera"
              align="left"
            />
            <button
              type="button"
              role="switch"
              aria-checked={!isOff}
              aria-label={`${camId} ${isOff ? 'offline' : 'online'}`}
              className={`switch ${isOff ? '' : 'on'}`}
              onClick={() => run('c', () => controls.setCameraOffline(camId, !isOff))}
            >
              <i />
            </button>
            {camId === 'cam_03' && <kbd>C</kbd>}
          </div>

          <div className="demo-grid two">
            <Action k="n" tone="quiet" icon={<Icon.forward />} title="+5 min" onClick={() => controls.jumpMinutes(5)} />
            <Action k="r" tone="quiet" icon={<Icon.reset />} title="Reset" onClick={() => controls.reset()} />
          </div>

          <small className="demo-foot">
            Press <kbd>D</kbd> to hide this panel
          </small>
        </div>
      )}
    </div>
  );
}
