// Shared presentation helpers: safe text, Spanish formats and the icon set.
export const $ = (selector, parent = document) => parent.querySelector(selector);
export const $$ = (selector, parent = document) => [...parent.querySelectorAll(selector)];
export const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
export const num = (value, digits = 1) => Number(value || 0).toLocaleString('es-ES', { maximumFractionDigits: digits });
/** Weights keep their quarter kilos: 61.25 is a real plate combination, 61,3 is not. */
export const kilos = value => num(value, 2);
/** A number as someone types it: the comma and the point are the same. Nothing typed is null; what is not a number is NaN. */
export const typed = text => { const clean = text.trim().replace(',', '.'); return clean === '' ? null : /^(\d+\.?\d*|\.\d+)$/.test(clean) ? Number(clean) : NaN; };
/** The number back in its field: with a comma and without dots between the thousands, so that it can be typed over. */
export const inField = value => String(value ?? '').replace('.', ',');
/** «75 kg × 7», with spaces that never break across two lines. */
export const setText = set => `${set.weight ? `${kilos(set.weight)}\u00a0kg` : 'Sin\u00a0peso'}\u00a0×\u00a0${set.reps}`;
export const dateLabel = (value, options = {}) => new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T12:00:00` : value).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', ...options }).replace(/^(\p{L}+), /u, '$1 '); // «jueves 24 de diciembre»
export const uid = () => globalThis.crypto?.randomUUID?.() || `id-${Date.now()}-${Math.random().toString(36).slice(2)}`;
export const timeLabel = seconds => `${Math.floor(seconds / 60)}:${String(Math.max(0, Math.floor(seconds % 60))).padStart(2, '0')}`;
export const durationLabel = seconds => seconds >= 3600 ? `${Math.floor(seconds / 3600)} h ${Math.floor(seconds % 3600 / 60)} min` : `${Math.max(0, Math.floor(seconds / 60))} min`;
export const muscleLabels = { pecho: 'Pecho', espalda: 'Espalda', hombros: 'Hombros', biceps: 'Bíceps', triceps: 'Tríceps', cuadriceps: 'Cuádriceps', isquios: 'Isquios', gluteos: 'Glúteos', gemelos: 'Gemelos', core: 'Core', otros: 'Otros' };

const paths = {
  dumbbell: '<path d="M7 7.5v9M3.8 9.5v5M17 7.5v9M20.2 9.5v5M7 12h10"/>',
  chart: '<path d="M4 19.5h16M6.5 15.5l4-5 3.5 2.8L19 6.5"/><path d="M15.2 6.5H19v3.8"/>',
  calendar: '<rect x="4" y="5.2" width="16" height="14.8" rx="4"/><path d="M8.2 3.2v4M15.8 3.2v4M4 10.4h16"/>',
  list: '<path d="M10 6.5h10M10 12h10M10 17.5h10"/><circle cx="5" cy="6.5" r="1"/><circle cx="5" cy="12" r="1"/><circle cx="5" cy="17.5" r="1"/>',
  user: '<circle cx="12" cy="8.2" r="3.9"/><path d="M4.8 20.2c.9-3.7 3.7-5.6 7.2-5.6s6.3 1.9 7.2 5.6"/>',
  check: '<path d="m5.2 12.6 4.3 4.3L18.8 7.4"/>',
  close: '<path d="m6.5 6.5 11 11M17.5 6.5l-11 11"/>',
  plus: '<path d="M12 5.5v13M5.5 12h13"/>',
  minus: '<path d="M5.5 12h13"/>',
  arrow: '<path d="M5 12h14m-5.5-5.5L19 12l-5.5 5.5"/>',
  back: '<path d="m14.5 5.5-6.5 6.5 6.5 6.5"/>',
  chevron: '<path d="m9.5 5.5 6.5 6.5-6.5 6.5"/>',
  down: '<path d="m5.5 9.5 6.5 6.5 6.5-6.5"/>',
  more: '<circle cx="5.5" cy="12" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="18.5" cy="12" r="1.3" fill="currentColor"/>',
  share: '<path d="M12 14.5V3.5m-3.8 3.6L12 3.5l3.8 3.6M7.5 10.5H6.3A2.3 2.3 0 0 0 4 12.8v5.4a2.3 2.3 0 0 0 2.3 2.3h11.4a2.3 2.3 0 0 0 2.3-2.3v-5.4a2.3 2.3 0 0 0-2.3-2.3h-1.2"/>',
  image: '<rect x="3.5" y="4" width="17" height="16" rx="4.5"/><circle cx="8.7" cy="9.2" r="1.5"/><path d="m4 17 4.8-4.4 3.7 3.2 2.7-2.3 5 4.3"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
  moon: '<path d="M20 14.2A8.3 8.3 0 0 1 9.8 4a8.3 8.3 0 1 0 10.2 10.2Z"/>',
  edit: '<path d="M4.5 19.5l.9-4L16 4.9a2.2 2.2 0 0 1 3.1 3.1L8.5 18.6l-4 .9ZM14.3 6.6l3.1 3.1"/>',
  trophy: '<path d="M7.8 4h8.4v5.8a4.2 4.2 0 0 1-8.4 0V4ZM7.8 5.5H4.5v1.6a3.5 3.5 0 0 0 3.5 3.5M16.2 5.5h3.3v1.6a3.5 3.5 0 0 1-3.5 3.5M12 14v3.5M8.5 20.5c0-1.7 1.5-3 3.5-3s3.5 1.3 3.5 3Z"/>',
  download: '<path d="M12 4v10.5m-4-3.8 4 3.8 4-3.8M4.5 16.5v1.7a2.3 2.3 0 0 0 2.3 2.3h10.4a2.3 2.3 0 0 0 2.3-2.3v-1.7"/>',
  upload: '<path d="M12 14.5V4m-4 3.8L12 4l4 3.8M4.5 16.5v1.7a2.3 2.3 0 0 0 2.3 2.3h10.4a2.3 2.3 0 0 0 2.3-2.3v-1.7"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.3V12l3 2"/>',
  bell: '<path d="M6.3 16.5h11.4c.7 0 1-.8.6-1.3-.8-1-1.3-2-1.3-4.7a5 5 0 0 0-10 0c0 2.7-.5 3.7-1.3 4.7-.4.5-.1 1.3.6 1.3ZM10 19.3a2.2 2.2 0 0 0 4 0"/>',
  play: '<path d="M8 5.8v12.4c0 .8.9 1.3 1.6.8l9-6.2a1 1 0 0 0 0-1.6l-9-6.2A1 1 0 0 0 8 5.8Z" fill="currentColor"/>',
  note: '<path d="M6.5 4h11A2.5 2.5 0 0 1 20 6.5v7.7L14.2 20H6.5A2.5 2.5 0 0 1 4 17.5v-11A2.5 2.5 0 0 1 6.5 4ZM8 9h8M8 13h4.5M14 20v-3.5a2.5 2.5 0 0 1 2.5-2.5H20"/>',
  book: '<path d="M12 6.5C10.3 5.2 8 4.7 4.5 4.8v13c3.5-.1 5.8.4 7.5 1.7 1.7-1.3 4-1.8 7.5-1.7v-13c-3.5-.1-5.8.4-7.5 1.7ZM12 6.5v13"/>',
  layers: '<path d="m12 4 8 4.2-8 4.2-8-4.2L12 4ZM4 12.3l8 4.2 8-4.2M4 16.3l8 4.2 8-4.2"/>',
  up: '<path d="M12 19V5m-5.5 5.5L12 5l5.5 5.5"/>',
  swap: '<path d="M4.5 8.8h14m-3.6-3.6 3.6 3.6-3.6 3.6M19.5 15.6h-14m3.6-3.6-3.6 3.6 3.6 3.6"/>',
  undo: '<path d="M8.5 5 4.5 9l4 4M4.5 9H14a5.5 5.5 0 0 1 0 11H9"/>',
  trash: '<path d="M4.5 6.8h15M9.5 6.8V5a1.5 1.5 0 0 1 1.5-1.5h2A1.5 1.5 0 0 1 14.5 5v1.8M6.5 6.8l.8 11.5a2.2 2.2 0 0 0 2.2 2.1h5a2.2 2.2 0 0 0 2.2-2.1l.8-11.5M10.3 10.8v5.5M13.7 10.8v5.5"/>',
  help: '<circle cx="12" cy="12" r="8.5"/><path d="M9.7 9.6a2.4 2.4 0 1 1 3.4 2.3c-.7.4-1.1.8-1.1 1.6M12 16.4h.01"/>',
  phone: '<rect x="7" y="3" width="10" height="18" rx="2.8"/><path d="M10.8 17.8h2.4"/>',
  search: '<circle cx="11" cy="11" r="6.3"/><path d="m15.8 15.8 4.2 4.2"/>',
  spark: '<path d="M12 3.5c.5 4.7 3.3 7.9 8 8.5-4.7.6-7.5 3.8-8 8.5-.5-4.7-3.3-7.9-8-8.5 4.7-.6 7.5-3.8 8-8.5Z"/>',
};

export function icon(name) {
  return `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || paths.dumbbell}</svg>`;
}
