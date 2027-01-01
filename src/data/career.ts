import type { RaceConfig } from '../core/types';

export interface CareerEvent {
  id: string;
  /** Clock time of the event; the career is one night, from 23:00 to 05:00, then overtime on the new roads. */
  time: string;
  title: string;
  text: string;
  config: RaceConfig;
  /** Finish at or above this position, or earn at least this medal (1 gold .. 3 bronze). */
  goal: { type: 'position' | 'medal'; value: number; label: string };
  credits: number;
  rep: number;
}

export const CAREER: CareerEvent[] = [
  { id: 'c1', time: '23:00', title: 'Clocking in', text: 'Two rivals, one lap of Shinjuku. Show them you can drive.', config: { mode: 'circuit', track: 'tokyo', weather: 'clear', laps: 1, opponents: 2, difficulty: 'rookie' }, goal: { type: 'position', value: 2, label: 'Finish in the top 2' }, credits: 3000, rep: 120 },
  { id: 'c2', time: '23:40', title: 'Sideways interview', text: 'The yard crew only respect smoke.', config: { mode: 'drift', track: 'industrial', weather: 'clear', laps: 1, opponents: 0, difficulty: 'rookie' }, goal: { type: 'medal', value: 3, label: 'Earn a bronze or better' }, credits: 3500, rep: 140 },
  { id: 'c3', time: '00:20', title: 'First train is gone', text: 'Empty roads, wet paint, a clock that will not wait.', config: { mode: 'timeattack', track: 'tokyo', weather: 'rain', laps: 1, opponents: 0, difficulty: 'pro' }, goal: { type: 'position', value: 1, label: 'Beat the clock' }, credits: 4500, rep: 180 },
  { id: 'c4', time: '01:00', title: 'Akuma Pass', text: 'One rival, one road up and one road down.', config: { mode: 'touge', track: 'touge', weather: 'clear', laps: 1, opponents: 1, difficulty: 'pro' }, goal: { type: 'position', value: 1, label: 'Win the battle' }, credits: 7000, rep: 260 },
  { id: 'c5', time: '01:50', title: 'Pier 9 pileup', text: 'Five hungry drivers and not much room between the containers.', config: { mode: 'circuit', track: 'industrial', weather: 'fog', laps: 2, opponents: 5, difficulty: 'pro' }, goal: { type: 'position', value: 3, label: 'Finish on the podium' }, credits: 8500, rep: 300 },
  { id: 'c6', time: '02:30', title: 'Mountain smoke', text: 'Drift the pass. The gaps in the rail are real.', config: { mode: 'drift', track: 'touge', weather: 'clear', laps: 1, opponents: 0, difficulty: 'pro' }, goal: { type: 'medal', value: 2, label: 'Earn a silver or better' }, credits: 9500, rep: 320 },
  { id: 'c7', time: '03:10', title: 'Neon in the rain', text: 'Three laps of standing water with the regulars.', config: { mode: 'circuit', track: 'tokyo', weather: 'rain', laps: 3, opponents: 5, difficulty: 'pro' }, goal: { type: 'position', value: 1, label: 'Win the race' }, credits: 14000, rep: 420 },
  { id: 'c8', time: '03:50', title: 'Fog line', text: 'You will hear the other car before you see it.', config: { mode: 'touge', track: 'touge', weather: 'fog', laps: 1, opponents: 1, difficulty: 'legend' }, goal: { type: 'position', value: 1, label: 'Win the battle' }, credits: 18000, rep: 520 },
  { id: 'c9', time: '05:00', title: 'Last shift', text: 'Everyone who is anyone. Sunrise is close.', config: { mode: 'circuit', track: 'industrial', weather: 'rain', laps: 3, opponents: 5, difficulty: 'legend' }, goal: { type: 'position', value: 1, label: 'Win the race' }, credits: 40000, rep: 900 },
  { id: 'c10', time: '05:30', title: 'Overtime: the bay', text: 'The bridge is empty and the tunnels are loud. Two laps before the trucks come.', config: { mode: 'circuit', track: 'shuto', weather: 'rain', laps: 2, opponents: 5, difficulty: 'pro' }, goal: { type: 'position', value: 2, label: 'Finish in the top 2' }, credits: 22000, rep: 600 },
  { id: 'c11', time: '06:10', title: 'Overtime: red leaves', text: 'One rival on a road barely wide enough for one car.', config: { mode: 'touge', track: 'momiji', weather: 'clear', laps: 1, opponents: 1, difficulty: 'pro' }, goal: { type: 'position', value: 1, label: 'Win the battle' }, credits: 26000, rep: 650 },
  { id: 'c12', time: '21:00', title: 'Invited to Spa', text: 'Someone noticed. A real circuit, a real grid, and the hill at Eau Rouge.', config: { mode: 'circuit', track: 'spa', weather: 'clear', laps: 2, opponents: 5, difficulty: 'legend' }, goal: { type: 'position', value: 1, label: 'Win the race' }, credits: 60000, rep: 1200 },
  { id: 'c13', time: '21:40', title: 'Quarter mile', text: 'Two lanes and one set of lights. It is over before you can think about it.', config: { mode: 'circuit', track: 'strip', weather: 'clear', laps: 1, opponents: 1, difficulty: 'pro' }, goal: { type: 'position', value: 1, label: 'Win the run' }, credits: 24000, rep: 600 },
  { id: 'c14', time: '22:20', title: 'Judged on smoke', text: 'Full stands on every side, and nobody came to see grip.', config: { mode: 'drift', track: 'arena', weather: 'clear', laps: 2, opponents: 0, difficulty: 'pro' }, goal: { type: 'medal', value: 2, label: 'Earn a silver or better' }, credits: 28000, rep: 700 },
  { id: 'c15', time: '23:10', title: 'Harbour lights', text: 'Concrete on both sides and a hairpin everyone remembers.', config: { mode: 'circuit', track: 'longbeach', weather: 'clear', laps: 2, opponents: 5, difficulty: 'pro' }, goal: { type: 'position', value: 2, label: 'Finish in the top 2' }, credits: 34000, rep: 800 },
  { id: 'c16', time: '00:30', title: 'Under the floodlights', text: 'Three laps on the banking with the whole grid in your mirrors.', config: { mode: 'circuit', track: 'daytona', weather: 'clear', laps: 3, opponents: 5, difficulty: 'legend' }, goal: { type: 'position', value: 1, label: 'Win the race' }, credits: 70000, rep: 1400 },
];
