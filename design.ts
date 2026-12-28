import { validate, type Design, type Shape } from "./check.ts";
export function palette(d: Design) {
  const weight = new Map<string, number>();
  function count(shapes: Shape[], n: number) {
    for (const [c] of shapes) weight.set(c, (weight.get(c) ?? 0) + n);
  }
  for (const [id, b] of Object.entries(d.parts)) {
    const n = Object.values(d.poses).filter(
      (p) => !["wear", "prop"].includes(b.role) || p.items.includes(id),
    ).length;
    count(b.shapes, n);
    count(b.front ?? [], n);
  }
  for (const layers of [d.faces, d.expressions?.eyes, d.expressions?.mouth])
    if (layers)
      for (const f of Object.values(layers))
        for (const shapes of Object.values(f)) count(shapes, 1);
  return Object.keys(d.colors).sort(
    (a, b) => (weight.get(b) ?? 0) - (weight.get(a) ?? 0),
  );
}
export function resize(
  original: Design,
  id: string,
  index: number,
  x: number,
  y: number,
) {
  const d = structuredClone(original),
    b = d.parts[id];
  if (x === 1 && y === 1) return d;
  function scale(s: Shape) {
    if (index < 0) {
      s[1] *= x;
      s[2] *= y;
    }
    if (typeof s[8] === "string") {
      s[9] ??= {};
      s[9].view ??= [s[3], s[4]];
    }
    const theta = index < 0 ? ((s[5] ?? 0) * Math.PI) / 180 : 0;
    const u = Math.cos(theta),
      v = Math.sin(theta);
    s[3] *= Math.hypot(x * u, y * v);
    s[4] *= Math.hypot(x * v, y * u);
    if (theta !== 0 && x !== y)
      s[5] = (Math.atan2(y * v, x * u) * 180) / Math.PI;
    if (s[6] && s[6] > 0) s[6] = Math.min(s[3], s[4], s[6] * Math.min(x, y));
  }
  if (index >= 0) scale(b.shapes[index]);
  else {
    b.shapes.forEach(scale);
    b.front?.forEach(scale);
    for (const group of [d.faces, d.expressions?.eyes, d.expressions?.mouth])
      if (group)
        for (const face of Object.values(group)) face[id]?.forEach(scale);
    for (const part of Object.values(d.parts))
      if (part.parent === id) {
        part.at[0] *= x;
        part.at[1] *= y;
      }
    if (b.length) b.length *= x;
  }
  return validate(d);
}
