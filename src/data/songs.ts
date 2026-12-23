/**
 * Original songs written for this game, as scores: no recordings and no outside material.
 * Melodies are scale steps of the song's natural minor key: 0 is the root, 7 the root an octave up, '.' a rest,
 * '-' holds the note. One string is one bar of sixteenths.
 */
export interface Song {
  id: string;
  name: string;
  style: 'Eurobeat' | 'Eurodance' | '90s electronic' | 'Synthwave' | 'Trance' | 'Arcade racing';
  bpm: number;
  /** MIDI note of the key, in the bass octave. */
  key: number;
  /** Chord roots as scale steps, one per bar. */
  chords: number[];
  bass: 'offbeat' | 'gallop' | 'rolling' | 'steady' | 'sub' | 'chip';
  drums: 'floor' | 'dance' | 'break' | 'retro' | 'soft';
  lead: 'saw' | 'brass' | 'pluck' | 'chip' | 'bell' | 'piano';
  verse: string[];
  chorus: string[];
  /** Chord figure under the chorus. */
  comp: 'stabs' | 'gate' | 'arp' | 'pads';
  /** Suits the garage better than the road. */
  calm?: boolean;
}

export const SONGS: Song[] = [
  { id: 'cassette', name: 'Midnight Cassette', style: 'Synthwave', bpm: 104, key: 45, chords: [0, 5, 2, 6], bass: 'steady', drums: 'retro', lead: 'saw', comp: 'arp', calm: true,
    verse: ['7 - - . 6 - 4 - - - . . 2 - 4 -', '5 - - - - - . . 4 - 2 - 0 - . .', '4 - - . 6 - 7 - - - . . 6 - 4 -', '6 - - - - - - - . . . . 4 - 6 -'],
    chorus: ['9 - - - 7 - - . 6 - 7 - 4 - - -', '5 - - - 7 - - . 9 - - - 7 - - -', '11 - - - 9 - - . 7 - 9 - 6 - - -', '8 - - - 6 - - . 4 - 6 - 8 - - -'] },
  { id: 'overdrive', name: 'Neon Overdrive', style: 'Eurobeat', bpm: 156, key: 45, chords: [5, 6, 0, 0, 5, 6, 2, 4], bass: 'gallop', drums: 'floor', lead: 'brass', comp: 'stabs',
    verse: ['7 . 7 8 . 9 . 7 - . 5 . 7 . 9 .', '8 . 8 9 . 8 . 6 - . 4 . 6 . 8 .', '9 . 7 . 4 . 7 9 . 9 11 . 9 - 7 .', '7 - - . . . 4 . 6 . 7 . 9 - . .'],
    chorus: ['12 - 11 12 - 11 9 - 7 - . 7 9 - 11 -', '10 - 9 10 - 9 8 - 6 - . 6 8 - 10 -', '11 - 9 11 - 13 14 - 11 - 9 - 7 - 9 -', '11 - - - 9 - 7 - 9 - 11 - 13 - 14 -', '12 - 11 12 - 11 9 - 7 - . 7 9 - 11 -', '10 - 9 10 - 9 8 - 6 - . 8 10 - 13 -', '13 - 11 13 - 11 9 - 11 - . 9 7 - 6 -', '8 - - 8 9 - 8 - 6 - - 4 6 - 8 -'] },
  { id: 'express', name: 'Heartbeat Express', style: 'Eurodance', bpm: 138, key: 43, chords: [0, 5, 6, 4], bass: 'offbeat', drums: 'dance', lead: 'saw', comp: 'stabs',
    verse: ['7 . . 7 . . 6 . 7 . . 9 . . 8 .', '7 . . 7 . . 5 . 4 . . 5 . . 7 .', '8 . . 8 . . 6 . 8 . . 10 . . 9 .', '8 . . 8 . . 6 . 4 . . . . . . .'],
    chorus: ['11 . 11 . 9 . 11 . . 9 . 7 . . 9 .', '12 . 12 . 11 . 9 . . 11 . 9 . . 7 .', '10 . 10 . 9 . 10 . . 13 . 10 . . 9 .', '8 . 8 . 9 . 11 . . 8 . 11 . 13 - .'] },
  { id: 'warehouse', name: 'Warehouse 94', style: '90s electronic', bpm: 128, key: 41, chords: [0, 0, 3, 6], bass: 'offbeat', drums: 'break', lead: 'piano', comp: 'gate',
    verse: ['7 . . 7 . . 7 . . . 9 . 7 . . .', '7 . . 7 . . 6 . . . 4 . 6 . . .', '10 . . 10 . . 10 . . . 9 . 7 . . .', '8 . . 8 . . 6 . . . 8 . 9 . 6 .'],
    chorus: ['11 . 9 11 . 9 11 . 14 . . 11 . 9 . .', '11 . 9 11 . 9 7 . 9 . . 7 . 6 . .', '12 . 10 12 . 10 12 . 14 . . 12 . 10 . .', '10 . 8 10 . 8 10 . 13 . . 10 . 13 . .'] },
  { id: 'clouds', name: 'Above the Clouds', style: 'Trance', bpm: 140, key: 42, chords: [0, 5, 2, 6], bass: 'rolling', drums: 'floor', lead: 'pluck', comp: 'gate',
    verse: ['7 9 11 7 9 11 7 9 11 7 9 11 14 11 9 7', '7 9 12 7 9 12 7 9 12 7 9 12 14 12 9 7', '6 9 11 6 9 11 6 9 11 6 9 11 13 11 9 6', '6 8 10 6 8 10 6 8 10 6 8 10 13 10 8 6'],
    chorus: ['14 - - 11 - - 9 - 11 - - - 9 - 7 -', '9 - - 7 - - 5 - 7 - - - 9 - 11 -', '11 - - 9 - - 6 - 9 - - - 11 - 13 -', '13 - - 10 - - 8 - 10 - - - 13 - 15 -'] },
  { id: 'coin', name: 'Insert Coin', style: 'Arcade racing', bpm: 150, key: 40, chords: [0, 6, 5, 6], bass: 'chip', drums: 'break', lead: 'chip', comp: 'arp',
    verse: ['7 . 4 . 7 . 9 . 11 - 9 . 7 . 4 .', '6 . 3 . 6 . 8 . 10 - 8 . 6 . 3 .', '5 . 7 . 9 . 7 . 12 - 11 . 9 . 7 .', '6 . 8 . 10 . 8 . 13 - 11 . 10 . 8 .'],
    chorus: ['14 - 11 14 . 11 9 11 14 - 16 - 14 . 11 .', '13 - 10 13 . 10 8 10 13 - 15 - 13 . 10 .', '12 - 9 12 . 9 7 9 12 - 14 - 16 . 14 .', '13 - 15 13 . 10 13 . 15 - 17 - 15 . 13 .'] },
  { id: 'redline', name: 'Redline Heart', style: 'Eurobeat', bpm: 160, key: 47, chords: [0, 5, 6, 2, 3, 0, 4, 4], bass: 'gallop', drums: 'floor', lead: 'saw', comp: 'stabs',
    verse: ['7 7 . 9 7 . 6 . 4 . 6 . 7 - - .', '9 9 . 11 9 . 7 . 5 . 7 . 9 - - .', '8 8 . 10 8 . 6 . 8 . 10 . 8 - - .', '9 . 8 . 9 . 11 . 9 - - . . . . .'],
    chorus: ['11 - . 11 - . 9 - 11 . 14 . 11 . 9 .', '12 - . 12 - . 11 - 9 . 7 . 9 . 11 .', '13 - . 13 - . 11 - 10 . 8 . 10 . 13 .', '11 - . 9 - . 6 - 9 - - . 9 . 11 .', '10 - . 12 - . 14 - 12 . 10 . 9 . 10 .', '11 - . 9 - . 7 - 9 . 11 . 14 - - .', '13 - 11 . 8 - 11 . 13 - 15 . 13 - 11 .', '11 - - - - - - - 8 . 11 . 13 . 15 .'] },
  { id: 'glass', name: 'Rain on Glass', style: 'Synthwave', bpm: 88, key: 42, chords: [0, 5, 2, 6], bass: 'sub', drums: 'soft', lead: 'bell', comp: 'pads', calm: true,
    verse: ['7 . . . 9 . . . 11 . . . . . 9 .', '7 . . . 5 . . . 4 . . . . . . .', '6 . . . 9 . . . 11 . . . . . 13 .', '10 . . . 8 . . . 6 . . . . . . .'],
    chorus: ['11 . 9 . 7 . . . 9 . . . 14 . . .', '12 . 11 . 9 . . . 7 . . . 9 . . .', '11 . 9 . 6 . . . 9 . . . 13 . . .', '10 . 8 . 6 . . . 8 . . . 11 . . .'] },
];
