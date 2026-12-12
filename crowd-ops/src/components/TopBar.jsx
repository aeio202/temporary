import { clockAt, fmtInt } from '../lib/format.js';
import { useCountUp } from '../ui/useCountUp.js';

const STATUS = {
  live: { label: 'Live data', cls: 'ok' },
  mock: { label: 'Simulated data', cls: 'mock' },
  connecting: { label: 'Connecting…', cls: 'warn' },
  reconnecting: { label: 'Reconnecting…', cls: 'warn' },
};

export default function TopBar({ tick, status, coverage, onlineCount, cameraCount }) {
  const st = STATUS[status] || STATUS.connecting;
  const total = tick?.total_estimat;
  const checkin = tick?.checkin_total_zi;
  const ratio = total && checkin ? total / checkin : null;
  const covPct = Math.round(coverage * 100);
  const totalShown = useCountUp(total);
  const checkinShown = useCountUp(checkin);

  return (
    <header className="topbar">
      <div className="brand" aria-label="Nibiru Crowd Ops">
        <span className="wordmark">NIBIRU</span>
        <span className="brand-mark">Crowd Ops</span>
      </div>

      <div className="clock-block">
        <span className="clock">{clockAt(tick?.ts)}</span>
        <span className={`source ${st.cls}`}>
          <i aria-hidden="true" />
          {st.label}
        </span>
      </div>

      <div className="kpis">
        <div className="kpi">
          <label>Estimated crowd</label>
          <strong>{fmtInt(totalShown)}</strong>
        </div>
        <div className="kpi">
          <label>Check-ins today</label>
          <strong>{fmtInt(checkinShown)}</strong>
        </div>
        <div className="kpi ratio">
          <label>On site / check-ins</label>
          <strong>{ratio ? `${Math.round(ratio * 100)}%` : '–'}</strong>
          <div className="bar">
            <span style={{ width: `${Math.min(100, (ratio || 0) * 100)}%` }} />
          </div>
          <small>{ratio ? `${fmtInt(checkin - total)} outside the area` : '–'}</small>
        </div>
        <div className={`kpi ${covPct < 90 ? 'bad' : ''}`}>
          <label>Camera coverage</label>
          <strong>{cameraCount ? `${covPct}%` : '–'}</strong>
          <small>
            {onlineCount}/{cameraCount} online
          </small>
        </div>
      </div>

      <a className="staff-link" href="/staff" target="_blank" rel="noopener" title="Open the mobile staff app in a new window">
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
          <rect x="6.5" y="2.5" width="11" height="19" rx="2.5" fill="none" stroke="currentColor" strokeWidth="2" />
          <circle cx="12" cy="18" r="1.2" fill="currentColor" />
        </svg>
        <span>Open staff app</span>
      </a>
    </header>
  );
}
