import type { Music } from '../audio/Music';
import { SONGS } from '../data/songs';
import { h } from './dom';
import { icon } from './icons';


/** Song name with previous, play or pause, and next. `list` adds every song to choose from. */
export function musicPlayer(music: Music, list = false): { el: HTMLElement; update(): void } {
  const name = h('b', { 'aria-live': 'polite' }), style = h('span', null), toggle = h('button', { 'data-key': 'song-toggle', onclick: () => music.toggle() });
  const rows = list ? SONGS.map((s) => h('button', { class: 'song', 'data-key': `song-${s.id}`, onclick: () => music.pick(s.id) }, h('b', null, s.name), h('span', null, `${s.style}, ${s.bpm} bpm`))) : [];
  const update = () => {
    const { song, playing } = music;
    name.textContent = song.name;
    style.textContent = playing ? song.style : 'Paused';
    toggle.replaceChildren(icon(playing ? 'pause' : 'play'));
    toggle.setAttribute('aria-label', playing ? 'Pause music' : 'Play music');
    rows.forEach((r, i) => r.setAttribute('aria-pressed', String(SONGS[i].id === song.id)));
  };
  update();
  const el = h('div', { class: `player${list ? ' wide' : ''}`, role: 'group', 'aria-label': 'Music' },
    h('div', { class: 'deck' }, h('button', { 'data-key': 'song-prev', 'aria-label': 'Previous song', onclick: () => music.skip(-1) }, icon('prev')), toggle,
      h('button', { 'data-key': 'song-next', 'aria-label': 'Next song', onclick: () => music.skip(1) }, icon('next')), h('p', null, name, style)),
    list ? h('div', { class: 'songs' }, rows) : null);
  return { el, update };
}
