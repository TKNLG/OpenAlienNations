// Hash helper of the enhanced computer player's state (no imports, so every ai-plus module can use it).

/** mix every number of a plain JSON value (arrays and objects of numbers) in a fixed order */
export function mixValue(v: unknown, mix: (n: number) => void): void {
  if (typeof v === 'number') { mix(v); return; }
  if (typeof v === 'boolean') { mix(v ? 1 : 0); return; }
  if (Array.isArray(v)) { mix(v.length); for (const x of v) mixValue(x, mix); return; }
  if (v && typeof v === 'object') {
    const keys = Object.keys(v).sort();
    mix(keys.length);
    for (const k of keys) mixValue((v as Record<string, unknown>)[k], mix);
  }
}
