import { clockAt, fmtInt } from '../lib/format.js';
import { useCountUp } from '../ui/useCountUp.js';

const STATUS = {
  live: { label: 'Live data', cls: 'ok' },
  mock: { label: 'Simulated data', cls: 'mock' },
  connecting: { label: 'Connecting…', cls: 'warn' },
  reconnecting: { label: 'Reconnecting…', cls: 'warn' },
};

const isPhone = () => typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches;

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
          <label><span className="kl">Estimated crowd</span><span className="ks">Crowd</span></label>
          <strong>{fmtInt(totalShown)}</strong>
        </div>
        <div className="kpi">
          <label><span className="kl">Check-ins today</span><span className="ks">Check-ins</span></label>
          <strong>{fmtInt(checkinShown)}</strong>
        </div>
        <div className="kpi ratio">
          <label><span className="kl">On site / check-ins</span><span className="ks">On site</span></label>
          <strong>{ratio ? `${Math.round(ratio * 100)}%` : '–'}</strong>
          <div className="bar">
            <span style={{ width: `${Math.min(100, (ratio || 0) * 100)}%` }} />
          </div>
          <small>{ratio ? `${fmtInt(checkin - total)} outside the area` : '–'}</small>
        </div>
        <div className={`kpi ${covPct < 90 ? 'bad' : ''}`}>
          <label><span className="kl">Camera coverage</span><span className="ks">Coverage</span></label>
          <strong>{cameraCount ? `${covPct}%` : '–'}</strong>
          <small>
            {onlineCount}/{cameraCount} online
          </small>
        </div>
      </div>

      {/* Desktop: opens the staff app in a new window next to the dashboard. Phone: same tab. */}
      <a
        className="staff-link"
        href="/staff"
        target={isPhone() ? undefined : '_blank'}
        rel="noopener"
        title="Open the mobile staff app"
        onClick={(e) => {
          if (!isPhone()) return;
          e.preventDefault();
          window.location.assign('/staff');
        }}
      >
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
          <rect x="6.5" y="2.5" width="11" height="19" rx="2.5" fill="none" stroke="currentColor" strokeWidth="2" />
          <circle cx="12" cy="18" r="1.2" fill="currentColor" />
        </svg>
        <span className="sl-long">Open staff app</span>
        <span className="sl-short">Staff</span>
      </a>
    </header>
  );
}
