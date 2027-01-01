import { h, svg } from './dom';

/** One drawing style for every control: 24-unit grid, strokes only. */
const ICONS = {
  nitro: 'M9 8.5h6l2 2V21H7V10.5zM10 8.5V5h4v3.5M9 3h6M12.8 11l-2.6 4h3.6l-2.6 4',
  gas: 'M5 12l7-7 7 7M5 19l7-7 7 7', brake: 'M5 5l7 7 7-7M5 12l7 7 7-7',
  hand: 'M12 5.5a6.5 6.5 0 1 0 0 13a6.5 6.5 0 0 0 0-13zM10.3 15.5v-7h2.2a2 2 0 0 1 0 4h-2.2M4.2 5.5a10 10 0 0 0 0 13M19.8 5.5a10 10 0 0 1 0 13',
  left: 'M15 5l-7 7 7 7', right: 'M9 5l7 7-7 7', back: 'M20 12H5M11 5l-7 7 7 7',
  camera: 'M3 7.5h4L8.5 5h7L17 7.5h4V19H3zM12 9.5a3.5 3.5 0 1 0 0 7a3.5 3.5 0 0 0 0-7z',
  road: 'M8 4L4 20M16 4l4 16M12 4v3M12 10.5v3M12 17v3',
  restart: 'M19.5 13a7.5 7.5 0 1 1-2.2-6.3L20 9.4M20 4v5.4h-5.4',
  pause: 'M8 5v14M16 5v14', play: 'M7 4.5v15l12-7.5z', prev: 'M18 5v14L8 12zM5 5v14', next: 'M6 5v14l10-7zM19 5v14', replay: 'M11 6l-7 6 7 6zM20 6l-7 6 7 6z',
  home: 'M4 11l8-7 8 7v9h-5.5v-6h-5v6H4z', settings: 'M4 7h8M16 7h4M14 4.5v5M4 17h4M12 17h8M10 14.5v5',
  garage: 'M3 20V9l9-5 9 5v11M7 20v-8h10v8M7 16h10', car: 'M3 16v-4l2.5-1.5L8 6h8l2.5 4.5L21 12v4zM4.5 16v2.5M19.5 16v2.5M5.5 10.5h13',
  flag: 'M5 21V4h14l-3 4.5 3 4.5H5', moon: 'M19.5 14.5a8 8 0 0 1-10-10a8 8 0 1 0 10 10z',
  trophy: 'M7 4h10v5a5 5 0 0 1-10 0zM7 6H3.5v1.5A3.5 3.5 0 0 0 7 11M17 6h3.5v1.5A3.5 3.5 0 0 1 17 11M12 14v6M8 20h8',
  modes: 'M4 4h6.5v6.5H4zM13.5 4H20v6.5h-6.5zM4 13.5h6.5V20H4zM13.5 13.5H20V20h-6.5z', track: 'M4 20V8a4 4 0 0 1 8 0v8a4 4 0 0 0 8 0V4',
  hide: 'M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6zM4 20L20 4', save: 'M12 4v11M7 10.5l5 5 5-5M4 20h16',
  clock: 'M12 6a7.5 7.5 0 1 0 0 15a7.5 7.5 0 0 0 0-15zM12 9.5v4l2.5 1.5M10 3h4', ghost: 'M5 21V11a7 7 0 0 1 14 0v10l-2.3-2-2.4 2-2.3-2-2.3 2-2.4-2zM9.5 10.5V12M14.5 10.5V12',
  drift: 'M6 21c0-7 6-7 6-13V3M12 21c0-7 6-7 6-13V3', sun: 'M12 8a4 4 0 1 0 0 8a4 4 0 0 0 0-8zM12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4',
  film: 'M3 6h18v12H3zM7 6v12M17 6v12M3 12h4M17 12h4', side: 'M2.5 16v-3.5l3-1L9 8h6l3.5 3.5 3 1V16zM7.5 14a2 2 0 1 0 0 4a2 2 0 0 0 0-4zM16.5 14a2 2 0 1 0 0 4a2 2 0 0 0 0-4z', top: 'M8 5q4-3 8 0v14q-4 3-8 0zM8 9.5h8M8 16h8',
};
export type IconName = keyof typeof ICONS;

export const iconPath = (name: IconName): string => ICONS[name];
export const icon = (name: IconName): Node => svg(`<svg viewBox="0 0 24 24" class="icon" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`);

/** A button with no words on it. Its name is read aloud, and shown beside it while it has focus or the mouse. */
export const iconButton = (name: IconName, label: string, onclick: () => void, cls = '', props: Record<string, unknown> = {}): HTMLButtonElement =>
  h('button', { class: `icon-button ${cls}`, 'aria-label': label, onclick, ...props }, icon(name));
/** Change what an icon button shows and is called. */
export function relabel(el: HTMLElement, name: IconName, label: string): void {
  if (el.getAttribute('aria-label') === label) return;
  el.setAttribute('aria-label', label);
  el.replaceChildren(icon(name));
}
