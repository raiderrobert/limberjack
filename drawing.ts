import { portable } from "./portable.ts";
import { paint, rad, type Design, type Pose, type Shape } from "./skeleton.ts";
import type { Expression } from "./check.ts";
export { expression, blend } from "./skeleton.ts";
export type { Expression, Design, Pose, Shape } from "./check.ts";
export type DrawShape = {
  id: string;
  path: string;
  transform: [number, number, number, number, number, number];
  color: string;
  opacity: number;
  material: NonNullable<Design["materials"]>[string];
  line?: { width: number; cap: "round" | "flat" };
  shape: Shape;
};
function source(s: Shape) {
  const [, , , w, h, , r = -1, , path] = s;
  if (typeof path === "string") return path;
  if (path)
    return "M" + path.map(([x, y]) => [x * w, y * h].join(" ")).join("L") + "Z";
  if (r === -2) return "M0 " + -h + "L" + w + " " + h + "H" + -w + "Z";
  if (r === -1)
    return `M${-w} 0A${w} ${h} 0 1 0 ${w} 0A${w} ${h} 0 1 0 ${-w} 0Z`;
  if (!r) return `M${-w} ${-h}H${w}V${h}H${-w}Z`;
  const a = w - r,
    b = h - r,
    arc = `A${r} ${r} 0 0 1 `;
  return `M${-a} ${-h}H${a}${arc}${w} ${-b}V${b}${arc}${a} ${h}H${-a}${arc}${-w} ${b}V${-b}${arc}${-a} ${-h}Z`;
}
function outline(s: Shape) {
  const path = source(s);
  return /[^MLHVCQZ\d.,+\s-]/.test(path) ? portable(path, !!s[9]?.width) : path;
}
export function inventory(d: Design) {
  const items: { path: string; shape: Shape }[] = [];
  function add(shapes: Shape[]) {
    for (const s of shapes) items.push({ path: outline(s), shape: s });
  }
  for (const b of Object.values(d.parts)) {
    add(b.shapes);
    add(b.front ?? []);
  }
  for (const group of [d.faces, d.expressions?.eyes, d.expressions?.mouth])
    if (group)
      for (const map of Object.values(group))
        for (const shapes of Object.values(map)) add(shapes);
  return items;
}
export function paths(d: Design): string[] {
  return [...new Set(inventory(d).map((s) => s.path))];
}
export function drawing(
  d: Design,
  p: Pose,
  face: string | Expression,
): DrawShape[] {
  const f = p.side === "left" ? -1 : 1;
  const [sx, sy, tx, ty] = p.frame ?? [1, 1, 0, 0];
  return paint(d, p, face).map(({ id, t, shape }) => {
    const [color, , , w, h, , , opacity = 1, , options] = shape;
    const [u, v] = options?.view ?? [w, h];
    const c = Math.cos(t.a * rad),
      s = Math.sin(t.a * rad);
    return {
      id,
      path: outline(shape),
      shape,
      transform: [
        (f * sx * c * w) / u,
        (sy * s * w) / u,
        (-f * sx * s * h) / v,
        (sy * c * h) / v,
        f * (sx * t.x + tx),
        sy * t.y + ty,
      ],
      color,
      opacity,
      material: d.materials?.[color] ?? {},
      line: options?.width
        ? { width: options.width, cap: options.cap ?? "round" }
        : undefined,
    };
  });
}
