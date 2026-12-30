let phase = "initial";
let rendered = false;
export function missing() {
  if (phase === "initial") {
    phase = "failed";
  }
}
export function mountBasic() {
  if (phase === "initial") {
    phase = "basic";
    rendered = true;
  }
}
export function mountText() {
  if (phase === "initial") {
    phase = "textEnabled";
    rendered = true;
  }
}
/** @invariant */
export const consistent = () =>
  rendered === (phase === "basic" || phase === "textEnabled");
/** @invariant */
export const reachFailed = () => phase !== "failed";
/** @invariant */
export const reachBasic = () => phase !== "basic";
/** @invariant */
export const reachTextEnabled = () => phase !== "textEnabled";
