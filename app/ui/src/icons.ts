// Icons drawn on a 24px grid in the Lucide style (ISC licence), inlined so the app works offline.
const PATHS = {
  mouse: '<rect x="5" y="2" width="14" height="20" rx="7"/><path d="M12 6v4"/>',
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  trash:
    '<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M10 11v6"/><path d="M14 11v6"/>',
  copy: '<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2"/>',
  zap: '<path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"/>',
  crosshair: '<circle cx="12" cy="12" r="10"/><path d="M22 12h-4"/><path d="M6 12H2"/><path d="M12 6V2"/><path d="M12 22v-4"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  keyboard:
    '<rect width="20" height="16" x="2" y="4" rx="2"/><path d="M6 8h.01"/><path d="M10 8h.01"/><path d="M14 8h.01"/><path d="M18 8h.01"/><path d="M8 12h.01"/><path d="M12 12h.01"/><path d="M16 12h.01"/><path d="M7 16h10"/>',
  settings: '<path d="M20 7h-9"/><path d="M14 17H5"/><circle cx="17" cy="17" r="3"/><circle cx="7" cy="7" r="3"/>',
  refresh:
    '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
  alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  folder:
    '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
  eye: '<path d="M2.06 12.35a1 1 0 0 1 0-.7 10.75 10.75 0 0 1 19.88 0 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-19.88 0"/><circle cx="12" cy="12" r="3"/>',
  undo: '<path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
  plug: '<path d="M12 22v-5"/><path d="M9 8V2"/><path d="M15 8V2"/><path d="M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z"/>',
  gauge: '<path d="m12 14 4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/>',
} as const;

export type IconName = keyof typeof PATHS;

/** SVG markup of one icon; `cls` adds size classes such as "icon-sm". */
export function icon(name: IconName, cls = ""): string {
  return `<svg class="icon ${cls}" viewBox="0 0 24 24" aria-hidden="true">${PATHS[name]}</svg>`;
}

/** Bare path markup, for SVGs styled outside the .icon class (the popup). */
export function iconPaths(name: IconName): string {
  return PATHS[name];
}

/** Battery charge at or below which the battery icon turns red / amber. */
const BATTERY_LOW = 15;
const BATTERY_WARN = 30;

/** Battery outline with a fill bar sized to the charge. */
export function batteryIcon(percent: number): string {
  const width = Math.max(1.5, Math.round((12 * Math.min(100, percent)) / 100));
  const color = percent <= BATTERY_LOW ? "var(--danger)" : percent <= BATTERY_WARN ? "var(--warning)" : "currentColor";
  return `<svg class="icon icon-sm" viewBox="0 0 24 24" aria-hidden="true">
    <rect width="18" height="11" x="2" y="6.5" rx="2.5"/><path d="M22 10.5v3"/>
    <rect x="5" y="9.5" width="${width}" height="5" rx="1" fill="${color}" stroke="none"/></svg>`;
}

/** The app logo: orange mouse on a dark tile, same as the tray and window icon. */
export const LOGO = `<svg class="brand-logo" viewBox="0 0 36 36" aria-hidden="true">
  <rect width="36" height="36" rx="9" fill="#141417"/>
  <rect x="12.2" y="7.4" width="11.6" height="21.2" rx="5.8" fill="#ff8a1f"/>
  <rect x="17.1" y="11" width="1.8" height="4.2" rx=".9" fill="#141417"/>
  <rect x="17.6" y="7.6" width=".8" height="3.6" fill="#141417"/>
  <rect x="17.6" y="15" width=".8" height="2.8" fill="#141417"/></svg>`;
