// Display labels for incident enum values. Romanian aliases are accepted too,
// in case the backend sends them, but everything on screen is English.
const TYPE = {
  medical: 'Medical',
  security: 'Security',
  securitate: 'Security',
  cleaning: 'Cleaning',
  curatenie: 'Cleaning',
  lost_child: 'Lost child',
  copil_pierdut: 'Lost child',
};
const PRIORITY = {
  urgent: 'Urgent', urgenta: 'Urgent',
  high: 'High', ridicata: 'High',
  normal: 'Normal', normala: 'Normal',
  low: 'Low', scazuta: 'Low',
};
const STATUS = {
  new: 'New', nou: 'New',
  assigned: 'Assigned', atribuit: 'Assigned',
  en_route: 'En route', in_drum: 'En route',
  in_progress: 'In progress', in_lucru: 'In progress',
  on_site: 'On site', la_fata_locului: 'On site',
  queued: 'Queued', in_coada: 'Queued',
  resolved: 'Resolved', rezolvat: 'Resolved',
};
const PRIORITY_CLASS = { urgent: 'urgent', urgenta: 'urgent', high: 'high', ridicata: 'high' };

const humanize = (v) => String(v || '').replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

export const typeLabel = (v) => TYPE[v] || humanize(v);
export const priorityLabel = (v) => PRIORITY[v] || humanize(v);
export const statusLabel = (v) => STATUS[v] || humanize(v);
export const priorityClass = (v) => PRIORITY_CLASS[v] || 'normal';
export const typeGlyph = (v) => ({ medical: '+', security: 'S', securitate: 'S', cleaning: 'C', curatenie: 'C' })[v] || '•';

// "2026-08-15T21:38" vs tick ts -> "4 min ago"
export function ageLabel(createdAt, nowTs) {
  if (!createdAt || !nowTs) return '';
  const toMin = (ts) => {
    const [d, t = '00:00'] = ts.split('T');
    const [h, m] = t.split(':').map(Number);
    return Date.parse(`${d}T00:00:00Z`) / 60000 + h * 60 + m;
  };
  const diff = Math.round(toMin(nowTs) - toMin(createdAt));
  if (diff <= 0) return 'just now';
  return `${diff} min ago`;
}

// Dispatch attempt results (istoric_delegare[].rezultat)
const RESULT = {
  atribuit: 'Assigned',
  respins_concurenta: 'Skipped · concurrency',
  ocupat: 'Skipped · busy',
  in_coada: 'Queued',
};
export const resultLabel = (v) => RESULT[v] || humanize(v);
export const resultClass = (v) => ({ atribuit: 'ok', respins_concurenta: 'conflict', ocupat: 'busy', in_coada: 'queued' })[v] || 'busy';
