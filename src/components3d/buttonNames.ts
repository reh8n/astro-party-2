// What the controller's buttons are called in the cockpit's texts: PlayStation names by default, Xbox names for an Xbox pad.
// Both use the same standard Gamepad layout (0 ✕/A, 1 ○/B, 2 □/X, 3 △/Y, 4–7 L1 R1 L2 R2 / LB RB LT RT, 9 OPTIONS/MENU).
// "phone": a phone used as a controller (/pad); it has PlayStation-style buttons plus a VIEW button where the touchpad would be.
export type PadKind = "ps" | "xbox" | "phone";
// Which button switches the camera: the PS touchpad, R3 (where the browser doesn't report the touchpad), or the Xbox VIEW button.
export type ViewButton = "TOUCHPAD" | "R3" | "VIEW";

export const padKindOf = (id: string): PadKind => /phone controller/i.test(id) ? "phone" : /xbox|microsoft|045e|xinput/i.test(id) ? "xbox" : "ps";

export type Names = {
  cross: string; circle: string; square: string; triangle: string; l1: string; r1: string; l2: string; r2: string;
  options: string; rightClick: string;
  // The button that switches the view, as the HUD should call it.
  view: string;
  controller: string;
};
const PS: Names = { cross: "✕", circle: "○", square: "□", triangle: "△", l1: "L1", r1: "R1", l2: "L2", r2: "R2", options: "OPTIONS", rightClick: "R3", view: "TOUCHPAD", controller: "PS" };
const XBOX: Names = { cross: "A", circle: "B", square: "X", triangle: "Y", l1: "LB", r1: "RB", l2: "LT", r2: "RT", options: "MENU", rightClick: "RS CLICK", view: "VIEW", controller: "XBOX" };

const PHONE: Names = { ...PS, view: "VIEW", controller: "PHONE" };

export function buttonNames(kind: PadKind = "ps", view?: ViewButton): Names {
  const base = kind === "xbox" ? XBOX : kind === "phone" ? PHONE : PS;
  return { ...base, view: view === "R3" ? base.rightClick : base.view };
}
