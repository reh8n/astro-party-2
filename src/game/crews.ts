import { emptyInput } from "./config";
import type { Input } from "./types";

// Which ship each player flies, and which of its controls they hold ("move" = steering, both turn directions).
export type Role = "both" | "shoot" | "move";
export type Seat = { ship: number; role: Role };

// Crews: two players share a ship — one steers, one shoots. With three players, P3 flies solo.
export function seatsFor(players: number, crews: boolean): Seat[] {
  if (!crews || players < 3) return Array.from({ length: players }, (_, ship) => ({ ship, role: "both" }));
  const pairs: Seat[] = [{ ship: 0, role: "move" }, { ship: 0, role: "shoot" }];
  return players === 3 ? [...pairs, { ship: 1, role: "both" }] : [...pairs, { ship: 1, role: "move" }, { ship: 1, role: "shoot" }];
}
export const shipCount = (seats: Seat[]) => Math.max(...seats.map(s => s.ship)) + 1;
export const crewOf = (seats: Seat[], ship: number) => seats.flatMap((seat, player) => seat.ship === ship ? [player] : []);

// Merge each player's buttons into their ship's controls. In a crew, either of your keys or buttons works your role.
export function shipInputs(seats: Seat[], playerInputs: Input[]): Input[] {
  const result = Array.from({ length: shipCount(seats) }, emptyInput);
  seats.forEach((seat, player) => {
    const input = playerInputs[player];
    if (!input) return;
    const target = result[seat.ship];
    const left = !!input.left;
    if (seat.role !== "shoot") {
      // The stick and its buttons (○, R2, L2) belong to whoever steers.
      if (input.stick) target.stick = input.stick;
      if (input.dash) target.dash = true;
      if (input.boost) target.boost = true;
      if (input.fine) target.fine = true;
    }
    if (seat.role === "both") { target.move ||= input.move; target.left ||= left; target.shoot ||= input.shoot; }
    else if (seat.role === "move") { target.move ||= input.move || input.shoot; target.left ||= left; }
    else target.shoot ||= input.move || input.shoot || left;
  });
  return result;
}
