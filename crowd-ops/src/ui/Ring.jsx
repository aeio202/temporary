// Circular gauge. value 0..1. The stroke animates through a CSS transition on dashoffset.
export default function Ring({ value = 0, size = 92, stroke = 9, tone = 'pink', children }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(1, value));
  return (
    <div className={`ring ring-${tone}`} style={{ width: size, height: size }}>
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} aria-hidden="true">
        <defs>
          <linearGradient id={`ring-grad-${tone}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" className="ring-s1" />
            <stop offset="100%" className="ring-s2" />
          </linearGradient>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r} className="ring-track" strokeWidth={stroke} fill="none" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          stroke={`url(#ring-grad-${tone})`}
          strokeDasharray={c}
          strokeDashoffset={c * (1 - v)}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          className="ring-val"
        />
      </svg>
      <div className="ring-center">{children}</div>
    </div>
  );
}
