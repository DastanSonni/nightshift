import { formatTime } from '../core/math';
import { CARS } from '../data/cars';
import type { RaceEnd, Racer } from './RaceManager';

export interface Standing { position: number; name: string; car: string; me: boolean; best: number; /** Time, gap, or what is still left to drive. */ text: string }
interface Race { racers: Racer[]; byGap: boolean; totalDistance: number }

const LOST: Record<Exclude<RaceEnd, 'finish'>, string> = { dropped: 'Dropped', timeout: 'Out of time', wrecked: 'Wrecked' };

/** The finishing order. Rivals keep racing after the player is done, so it can be read again until everyone is home. */
export function standings(race: Race, failed: Exclude<RaceEnd, 'finish'> | null): Standing[] {
  const player = race.racers[0], order = [...race.racers].sort((a, b) => (failed ? Number(a === player) - Number(b === player) : 0) || a.position - b.position);
  const lead = order[0].finishTime;
  return order.map((r, i) => {
    const text = r === player && failed ? LOST[failed]
      : r.finishTime ? (i === 0 ? formatTime(r.finishTime) : `+${(r.finishTime - lead).toFixed(2)}`)
        : race.byGap ? LOST.dropped
          : `${Math.max(0, Math.round(race.totalDistance - r.progress)).toLocaleString('en-US')} m to go`;
    return { position: i + 1, name: r === player ? 'You' : r.name, car: CARS[r.vehicle.def.id].name, me: r === player, best: r.bestLap, text };
  });
}

/** How far the player was from the place above, in words; null when nobody was ahead. */
export function shortfall(race: Race): string | null {
  const me = race.racers[0], ahead = race.racers.find((r) => r.position === me.position - 1);
  return me.finishTime && ahead?.finishTime ? `${(me.finishTime - ahead.finishTime).toFixed(2)} s behind ${ahead.name}` : null;
}
