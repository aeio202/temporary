import { useEffect, useId, useRef, useState } from 'react';

// Pill-shaped dropdown with an animated menu (replaces native <select> so the open list
// matches the app). Keyboard: Enter/Space/ArrowDown opens, arrows move, Enter picks, Esc closes.
// options: [{ value, label, group?, dot?, hint? }]
//   dot  = CSS color for a small status dot before the label
//   hint = muted text on the right of the option
export default function PillSelect({ value, options, onChange, ariaLabel, icon, className = '', align = 'right', tone }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const rootRef = useRef(null);
  const listRef = useRef(null);
  const id = useId();
  const current = options.find((o) => o.value === value) || options[0];

  useEffect(() => {
    if (!open) return;
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    const onDoc = (e) => {
      if (!rootRef.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDoc);
    return () => document.removeEventListener('pointerdown', onDoc);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the active option in view when the menu opens or the keyboard moves it. Pointer/touch
  // moves must not scroll: on phones that fought the finger and the list could not reach the end.
  const byPointer = useRef(false);
  useEffect(() => {
    if (open && !byPointer.current) listRef.current?.querySelector(`[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' });
    byPointer.current = false;
  }, [open, active]);

  const pick = (o) => {
    onChange(o.value);
    setOpen(false);
    rootRef.current?.querySelector('button')?.focus();
  };

  const onKey = (e) => {
    // Stop the demo shortcuts (D/C/I/N/R/P) from firing while the menu has focus.
    e.stopPropagation();
    if (!open && ['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(e.key)) {
      e.preventDefault();
      setOpen(true);
      return;
    }
    if (!open) return;
    if (e.key === 'Escape') { e.preventDefault(); setOpen(false); }
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(options.length - 1, a + 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(options[active]); }
    if (e.key === 'Tab') setOpen(false);
  };

  let lastGroup = null;

  return (
    <div ref={rootRef} className={`pselect ${open ? 'open' : ''} ${className} ${tone ? `tone-${tone}` : ''}`} onKeyDown={onKey}>
      <button
        type="button"
        className="pselect-btn"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-label={`${ariaLabel}: ${current?.label}`}
        onClick={() => setOpen((o) => !o)}
      >
        {icon}
        {current?.dot && <i className="pselect-dot" style={{ background: current.dot }} />}
        <span className="pselect-val">{current?.label}</span>
        <svg className="pselect-chev" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
          <path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open && (
        <div className={`pselect-menu align-${align}`} role="listbox" id={`${id}-list`} aria-label={ariaLabel} ref={listRef}>
          {options.map((o, i) => {
            const header = o.group && o.group !== lastGroup ? o.group : null;
            lastGroup = o.group;
            return (
              <div key={o.value} role="presentation">
                {header && <div className="pselect-group">{header}</div>}
                <div
                  role="option"
                  data-i={i}
                  aria-selected={o.value === value}
                  className={`pselect-opt ${i === active ? 'active' : ''} ${o.value === value ? 'selected' : ''}`}
                  style={{ animationDelay: `${Math.min(i, 8) * 18}ms` }}
                  onPointerEnter={(e) => {
                    if (e.pointerType !== 'mouse') return;
                    byPointer.current = true;
                    setActive(i);
                  }}
                  onClick={() => pick(o)}
                >
                  {o.dot && <i className="pselect-dot" style={{ background: o.dot }} />}
                  <span>{o.label}</span>
                  {o.hint && <small>{o.hint}</small>}
                  {o.value === value && (
                    <svg className="pselect-check" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                      <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
