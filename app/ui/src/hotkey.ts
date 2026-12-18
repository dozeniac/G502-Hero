// Records a hotkey from a key press and formats hotkeys for display.
// Stored format is what the Rust side parses: "Ctrl+Alt+1", "Shift+F5".

const MODIFIER_CODES = new Set([
  "ControlLeft", "ControlRight", "AltLeft", "AltRight", "ShiftLeft", "ShiftRight", "MetaLeft", "MetaRight",
]);
const DISPLAY: Record<string, string> = {
  Numpad: "Num ", Backquote: "`", Minus: "-", Equal: "=", Comma: ",", Period: ".", Slash: "/",
};

export type Recorded = { hotkey: string } | { error: string };

/** Main key name from KeyboardEvent.code: KeyA -> A, Digit1 -> 1, F5 -> F5, others as-is. */
function keyName(code: string): string {
  if (code.startsWith("Key")) return code.slice(3);
  if (code.startsWith("Digit")) return code.slice(5);
  return code;
}

/**
 * Turns a keydown into a hotkey, or null while only modifiers are held.
 * Needs at least one modifier, except for F-keys, so normal typing never becomes a hotkey.
 */
export function fromEvent(e: KeyboardEvent): Recorded | null {
  if (MODIFIER_CODES.has(e.code)) return null;
  const mods: string[] = [];
  if (e.ctrlKey) mods.push("Ctrl");
  if (e.altKey) mods.push("Alt");
  if (e.shiftKey) mods.push("Shift");
  const key = keyName(e.code);
  const isFKey = /^F\d{1,2}$/.test(key);
  if (!mods.length && !isFKey) return { error: "Add Ctrl, Alt or Shift so normal typing does not trigger it." };
  return { hotkey: [...mods, key].join("+") };
}

export function keysHtml(hotkey: string | null | undefined): string {
  if (!hotkey) return "";
  const parts = hotkey.split("+").map((p) => {
    const nice = Object.entries(DISPLAY).reduce((s, [from, to]) => s.replace(from, to), p);
    return `<kbd>${escapeHtml(nice)}</kbd>`;
  });
  return `<span class="keys">${parts.join("")}</span>`;
}

/** Same hotkey regardless of case and modifier order. */
export function same(a: string | null | undefined, b: string | null | undefined): boolean {
  const norm = (k: string | null | undefined) => (k ?? "").toUpperCase().split("+").map((s) => s.trim()).sort().join("+");
  return norm(a) === norm(b);
}

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

export function escapeHtml(s: unknown): string {
  return String(s).replace(/[&<>"']/g, (c) => ESCAPES[c]);
}
