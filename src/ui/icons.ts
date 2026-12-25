import { GameMode } from '../types';

const svg = (body: string) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const ICONS = {
  back: svg('<path d="M15 5l-7 7 7 7"/>'),
  next: svg('<path d="M9 5l7 7-7 7"/>'),
  pause: svg('<path d="M8 5v14M16 5v14" stroke-width="3.5"/>'),
  check: svg('<path d="M5 13l4.5 4.5L19 7" stroke-width="3"/>'),
  crown: svg('<path d="M4 18h16l1-10-5 4-4-7-4 7-5-4z" fill="currentColor" stroke-width="1.5"/>'),
  wifi: svg('<path d="M3 9.5a13 13 0 0 1 18 0M6.5 13a8 8 0 0 1 11 0M10 16.5a3 3 0 0 1 4 0"/><circle cx="12" cy="20" r=".6"/>'),
  lock: svg('<rect x="5" y="11" width="14" height="9" rx="2" fill="currentColor"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'),
  star: svg('<path d="M12 3l2.7 5.8 6.3.8-4.6 4.4 1.2 6.2L12 17.2 6.4 20.2l1.2-6.2L3 9.6l6.3-.8z" fill="currentColor"/>'),
  refresh: svg('<path d="M20 11a8 8 0 1 0-2.3 6.3M20 4v7h-7"/>'),
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  globe: svg('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>'),
};

export const MODE_ICONS: Record<GameMode, string> = {
  race: svg('<path d="M6 21V4"/><path d="M6 4h12l-3 4 3 4H6z" fill="currentColor"/>'),
  survival: svg('<path d="M12 20S4 15 4 9a4 4 0 0 1 8-1 4 4 0 0 1 8 1c0 6-8 11-8 11z" fill="currentColor"/>'),
  puzzle: svg('<path d="M3 6h18" stroke-dasharray="3 3"/><path d="M4 20v-5h5v-5h5v5h6v5z" fill="currentColor"/>'),
  endless: svg('<path d="M9 21V11h6v10z" fill="currentColor"/><path d="M7 7l5-5 5 5M12 3v5"/>'),
  scales: svg('<path d="M12 4v16M8 20h8M4 8l16-2"/><path d="M1.5 14L4 8l2.5 6zM17.5 12L20 6l2.5 6z" fill="currentColor"/>'),
};
