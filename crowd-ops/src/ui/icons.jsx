// Small stroke icons (24px grid). currentColor, so they follow the text color.
const S = { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' };

export const Icon = {
  medical: (p) => (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" {...p}><rect x="3" y="3" width="18" height="18" rx="5" {...S} /><path d="M12 8v8M8 12h8" {...S} /></svg>
  ),
  pressure: (p) => (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" {...p}><path d="M12 3l9.5 17h-19z" {...S} /><path d="M12 10v4M12 17.5v.01" {...S} /></svg>
  ),
  camera: (p) => (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" {...p}><path d="M3 8h11l4-3v14l-4-3H3z" {...S} /><circle cx="8.5" cy="12" r="2" {...S} /></svg>
  ),
  cameraOff: (p) => (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" {...p}><path d="M3 8h11l4-3v14l-4-3H3z" {...S} /><path d="M3 3l18 18" {...S} /></svg>
  ),
  forward: (p) => (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" {...p}><path d="M4 6l7 6-7 6zM13 6l7 6-7 6z" {...S} /></svg>
  ),
  reset: (p) => (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" {...p}><path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4h4" {...S} /></svg>
  ),
  heat: (p) => (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" {...p}><circle cx="12" cy="12" r="3" {...S} /><circle cx="12" cy="12" r="6.5" {...S} opacity="0.6" /><circle cx="12" cy="12" r="10" {...S} opacity="0.3" /></svg>
  ),
  fog: (p) => (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" {...p}><path d="M4 9h12M7 13h13M4 17h10" {...S} /></svg>
  ),
  fov: (p) => (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" {...p}><path d="M4 12L20 5v14z" {...S} /><circle cx="4" cy="12" r="1.5" fill="currentColor" /></svg>
  ),
  blind: (p) => (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" {...p}><path d="M5 5h14v14H5z" {...S} strokeDasharray="3 3" /><path d="M9 9l6 6M15 9l-6 6" {...S} /></svg>
  ),
  pin: (p) => (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" {...p}><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z" {...S} /><circle cx="12" cy="9.5" r="2.5" {...S} /></svg>
  ),
  remote: (p) => (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" {...p}><rect x="7" y="2.5" width="10" height="19" rx="3" {...S} /><circle cx="12" cy="8" r="2" {...S} /><path d="M10 13h.01M14 13h.01M10 16.5h.01M14 16.5h.01" {...S} /></svg>
  ),
};
