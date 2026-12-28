import {
  paint,
  world,
  point,
  clamp,
  type Shape,
  type Pose,
  type Design,
} from "./skeleton.ts";
import type { Expression } from "./check.ts";
import { caps, edges } from "./paths.ts";
export * from "./skeleton.ts";
export function inside(s: Shape, x: number, y: number, pad = 0) {
  if (s[7] === 0) return false;
  const [, u, v, w, h, a = 0, r = -1] = s;
  const q = point({ x: 0, y: 0, a: -a }, x - u, y - v);
  const X = Math.abs(q.x),
    Y = Math.abs(q.y);
  if (s[8]) {
    const path = edges(s),
      [a, b] = s[9]?.view ?? [w, h];
    const px = (q.x * a) / w,
      py = (q.y * b) / h,
      opts = s[9],
      margin = pad * Math.max(a / w, b / h);
    const [first, last] = caps(
      path,
      opts?.cap === "flat" ? (opts.width ?? 0) / 2 : 0,
    );
    function beyond(index: number, sign: number) {
      const [x, y, u, v] = path[index],
        dx = u - x,
        dy = v - y;
      return (
        sign *
          ((px - (sign > 0 ? u : x)) * dx + (py - (sign > 0 ? v : y)) * dy) >
        margin * Math.hypot(dx, dy)
      );
    }
    let inside = false;
    for (const [i, [x, y, u, v]] of path.entries()) {
      const dx = u - x,
        dy = v - y;
      const t = ((px - x) * dx + (py - y) * dy) / (dx * dx + dy * dy || 1);
      if (
        (i < first && beyond(0, -1)) ||
        (i > last && beyond(path.length - 1, 1))
      )
        continue;
      const f = clamp(t, 0, 1);
      if (
        Math.hypot(px - x - f * dx, py - y - f * dy) <=
        margin + (opts?.width ?? 0) / 2 + 1e-8
      )
        return true;
      if (y > py !== v > py && px < x + (dx * (py - y)) / dy) inside = !inside;
    }
    return !opts?.width && inside;
  }
  if (r === -1) return Math.hypot(X / (w + pad), Y / (h + pad)) <= 1;
  if (r === -2) return Y <= h + pad && X <= (w * (q.y / h + 1)) / 2 + pad;
  return Math.hypot(Math.max(0, X - w + r), Math.max(0, Y - h + r)) <= r + pad;
}
export function hit(
  d: Design,
  p: Pose,
  face: string | Expression,
  x: number,
  y: number,
) {
  const w = world(d, p, face);
  const [sx, sy, tx, ty] = p.frame ?? [1, 1, 0, 0];
  x = (x - (p.side === "left" ? -tx : tx)) / sx;
  y = (y - ty) / sy;
  for (const { id, shape } of paint(d, p, face).reverse()) {
    const t = w[id],
      q = point(
        { x: 0, y: 0, a: -t.a },
        (p.side === "left" ? -x : x) - t.x,
        y - t.y,
      );
    if (inside(shape, q.x, q.y)) return id;
  }
}
