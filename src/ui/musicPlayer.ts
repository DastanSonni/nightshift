import type { Music } from '../audio/Music';
import { SONGS } from '../data/songs';
import { h, svg } from './dom';

const ICONS = { prev: 'M18 5v14L8 12zM5 5v14', next: 'M6 5v14l10-7zM19 5v14', play: 'M7 4v16l13-8z', pause: 'M7 5v14M17 5v14' };
const icon = (d: string) => svg(`<svg viewBox="0 0 24 24"><path d="${d}"/></svg>`) as unknown as Node;

/** Song name with previous, play or pause, and next. `list` adds every song to choose from. */
export function musicPlayer(music: Music, list = false): { el: HTMLElement; update(): void } {
  const name = h('b', { 'aria-live': 'polite' }), style = h('span', null), toggle = h('button', { 'data-key': 'song-toggle', onclick: () => music.toggle() });
  const rows = list ? SONGS.map((s) => h('button', { class: 'song', 'data-key': `song-${s.id}`, onclick: () => music.pick(s.id) }, h('b', null, s.name), h('span', null, `${s.style}, ${s.bpm} bpm`))) : [];
  const update = () => {
    const { song, playing } = music;
    name.textContent = song.name;
    style.textContent = playing ? song.style : 'Paused';
    toggle.replaceChildren(icon(playing ? ICONS.pause : ICONS.play));
    toggle.setAttribute('aria-label', playing ? 'Pause music' : 'Play music');
    rows.forEach((r, i) => r.setAttribute('aria-pressed', String(SONGS[i].id === song.id)));
  };
  update();
  const el = h('div', { class: `player${list ? ' wide' : ''}`, role: 'group', 'aria-label': 'Music' },
    h('div', { class: 'deck' }, h('button', { 'data-key': 'song-prev', 'aria-label': 'Previous song', onclick: () => music.skip(-1) }, icon(ICONS.prev)), toggle,
      h('button', { 'data-key': 'song-next', 'aria-label': 'Next song', onclick: () => music.skip(1) }, icon(ICONS.next)), h('p', null, name, style)),
    list ? h('div', { class: 'songs' }, rows) : null);
  return { el, update };
}
