import { clockAt, fmtInt } from '../lib/format.js';

const STATUS = {
  live: { label: 'LIVE', cls: 'ok' },
  mock: { label: 'SIMULATED DATA', cls: 'mock' },
  connecting: { label: 'Connecting…', cls: 'warn' },
  reconnecting: { label: 'Reconnecting…', cls: 'warn' },
};

export default function TopBar({ tick, status, coverage, onlineCount, cameraCount }) {
  const st = STATUS[status] || STATUS.connecting;
  const total = tick?.total_estimat;
  const checkin = tick?.checkin_total_zi;
  const ratio = total && checkin ? total / checkin : null;
  const covPct = Math.round(coverage * 100);

  return (
    <header className="topbar">
      <div className="brand">
        <span className="logo">◉</span> Nibiru Crowd Ops
        <span className={`pill ${st.cls}`}>{st.label}</span>
        <span className="clock">{clockAt(tick?.ts)}</span>
        <a className="staff-link" href="/staff" target="_blank" rel="noopener" title="Open the mobile staff screen in a new window">
          Staff View ↗
        </a>
      </div>

      <div className="kpis">
        <div className="kpi">
          <label>Estimated crowd</label>
          <strong>{fmtInt(total)}</strong>
        </div>
        <div className="kpi">
          <label>Check-ins today</label>
          <strong>{fmtInt(checkin)}</strong>
        </div>
        <div className="kpi ratio">
          <label>On site / check-ins</label>
          <div className="bar">
            <span style={{ width: `${Math.min(100, (ratio || 0) * 100)}%` }} />
          </div>
          <small>{ratio ? `${Math.round(ratio * 100)}% · ${fmtInt(checkin - total)} outside the area` : '–'}</small>
        </div>
        <div className={`kpi ${covPct < 90 ? 'bad' : ''}`}>
          <label>Camera coverage</label>
          <strong>{cameraCount ? `${covPct}%` : '–'}</strong>
          <small>
            {onlineCount}/{cameraCount} online
          </small>
        </div>
      </div>
    </header>
  );
}
