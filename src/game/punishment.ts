// Loser's punishment: the last-place ship of a match owes pushups, counted by tapping the screen.
export const PUSHUP_OPTIONS = [0, 5, 10, 20];
// Ignore a second tap this soon after a counted rep (a nose and chin can both touch the glass).
export const REP_COOLDOWN = 0.35;

// Session tally per player name: pushups done, and pushups owed by losing.
export type Tally = Record<string, { done: number; owed: number }>;

// Every ship tied for the lowest score loses; the winner never does.
export function losingShips(scores: number[], winner: number | null): number[] {
  const rivals = scores.flatMap((score, ship) => ship === winner ? [] : [score]);
  if (!rivals.length) return [];
  const lowest = Math.min(...rivals);
  return scores.flatMap((score, ship) => ship !== winner && score === lowest ? [ship] : []);
}

export function addToTally(tally: Tally, name: string, change: Partial<Tally[string]>): Tally {
  const entry = tally[name] ?? { done: 0, owed: 0 };
  return { ...tally, [name]: { done: Math.max(0, entry.done + (change.done ?? 0)), owed: entry.owed + (change.owed ?? 0) } };
}

// Most pushups first.
export const tallyRows = (tally: Tally) => Object.entries(tally).sort((a, b) => b[1].done - a[1].done || a[0].localeCompare(b[0]));
