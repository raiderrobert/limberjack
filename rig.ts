import type { Design, Pose, Shape } from "./check.ts";
export type { Design, Pose, Shape };
export const rad = Math.PI / 180;
export const clamp = (n: number, l: number, h: number) =>
  Math.max(l, Math.min(h, n));
type Transform = { x: number; y: number; a: number };
export function point({ x, y, a }: Transform, u: number, v: number) {
  const c = Math.cos(a * rad),
    s = Math.sin(a * rad);
  return { x: x + u * c - v * s, y: y + u * s + v * c };
}
export function world(d: Design, p: Pose) {
  const out: Record<string, Transform> = Object.create(null);
  for (const [id, b] of Object.entries(d.parts)) {
    const parent = b.parent ? out[b.parent] : { x: 0, y: 0, a: 0 };
    out[id] = {
      ...point(parent, ...b.at),
      a: parent.a + clamp(p.angles[id] ?? 0, ...b.limits),
    };
  }
  return out;
}
export function held(d: Design, p: Pose, hand: string) {
  return p.items.find(
    (k) => d.parts[k].role === "prop" && d.parts[k].parent === hand,
  );
}
export function mix(d: Design, p: Pose, q: Pose, f: number): Pose {
  const t = clamp(f, 0, 1),
    s = t * t * (3 - 2 * t);
  const angles: Pose["angles"] = {};
  for (const [id, b] of Object.entries(d.parts)) {
    const a = clamp(p.angles[id] ?? 0, ...b.limits),
      z = clamp(q.angles[id] ?? 0, ...b.limits);
    angles[id] = a + (z - a) * s;
  }
  return { ...(s < 0.5 ? p : q), angles };
}
export function move(d: Design, start: Pose, name: string, ms: number) {
  let from = start;
  for (const [pose, duration] of d.moves[name]) {
    const target = d.poses[pose];
    const to =
      target.face || !from.face ? target : { ...target, face: from.face };
    if (ms < duration) return mix(d, from, to, ms / duration);
    ms -= duration;
    from = to;
  }
  return from;
}
export function reach(
  d: Design,
  p: Pose,
  id: string,
  x: number,
  y: number,
): Pose {
  const w = world(d, p),
    hand = d.parts[id],
    e = hand.parent!,
    u = d.parts[e].parent!;
  const upper = d.parts[u],
    lower = d.parts[e],
    l = upper.length!,
    r = lower.length!;
  const dx = (p.side === "left" ? -x : x) - w[u].x,
    dy = y - w[u].y;
  const bend =
    Math.acos(clamp((dx * dx + dy * dy - l * l - r * r) / (2 * l * r), -1, 1)) /
    rad;
  let best = p,
    score = Infinity;
  for (const sign of [-1, 1]) {
    const b = clamp(bend * sign, ...lower.limits);
    const a =
      (Math.atan2(dy, dx) -
        Math.atan2(r * Math.sin(b * rad), l + r * Math.cos(b * rad))) /
        rad -
      (upper.parent ? w[upper.parent].a : 0);
    for (const turn of [-360, 0, 360]) {
      const v = clamp(a + turn, ...upper.limits);
      const shoulder = v + (upper.parent ? w[upper.parent].a : 0);
      const aim =
        Math.atan2(
          dy - l * Math.sin(shoulder * rad),
          dx - l * Math.cos(shoulder * rad),
        ) /
          rad -
        shoulder;
      for (const elbow of [
        b,
        ...[-360, 0, 360].map((turn) => clamp(aim + turn, ...lower.limits)),
      ]) {
        const q = { ...p, angles: { ...p.angles, [u]: v, [e]: elbow } };
        const h = world(d, q)[id];
        const error =
          Math.hypot(h.x - w[u].x - dx, h.y - w[u].y - dy) +
          0.0001 *
            (Math.abs(v - (p.angles[u] ?? 0)) +
              Math.abs(elbow - (p.angles[e] ?? 0)));
        if (error < score) {
          score = error;
          best = q;
        }
      }
    }
  }
  return best;
}
export function paint(d: Design, p: Pose, face: string) {
  const w = world(d, p),
    list: { id: string; shape: Shape; t: Transform }[] = [];
  for (const [id, b] of Object.entries(d.parts).sort(
    (a, b) => a[1].layer - b[1].layer,
  )) {
    if (b.role === "prop" || (b.role === "wear" && !p.items.includes(id)))
      continue;
    function add(key: string, shapes: Shape[]) {
      for (const shape of shapes) {
        const [, x, y, , , a = 0] = shape;
        list.push({
          id: key,
          shape,
          t: { ...point(w[key], x, y), a: w[key].a + a },
        });
      }
    }
    add(id, b.shapes);
    add(id, d.faces[face]?.[id] ?? []);
    if (b.role === "hand") {
      const prop = held(d, p, id);
      if (prop) {
        add(prop, d.parts[prop].shapes);
        add(prop, d.faces[face]?.[prop] ?? []);
        add(id, b.front ?? []);
      }
    }
  }
  return list;
}
export function inside(s: Shape, x: number, y: number, pad = 0) {
  if (s[7] === 0) return false;
  const [, u, v, w, h, a = 0, r = -1] = s;
  const q = point({ x: 0, y: 0, a: -a }, x - u, y - v);
  const X = Math.abs(q.x),
    Y = Math.abs(q.y);
  if (s[8]) {
    let inPath = false;
    const poly = s[8];
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [ax, ay] = poly[i],
        [bx, by] = poly[j];
      const dx = (bx - ax) * w,
        dy = (by - ay) * h,
        px = q.x - ax * w,
        py = q.y - ay * h;
      const t = clamp((px * dx + py * dy) / (dx * dx + dy * dy || 1), 0, 1);
      if (Math.hypot(px - t * dx, py - t * dy) <= pad + 1e-8) return true;
      if (
        ay > q.y / h !== by > q.y / h &&
        q.x / w < ((bx - ax) * (q.y / h - ay)) / (by - ay) + ax
      )
        inPath = !inPath;
    }
    return inPath;
  }
  if (r === -1) return Math.hypot(X / (w + pad), Y / (h + pad)) <= 1;
  if (r === -2) return Y <= h + pad && X <= (w * (q.y / h + 1)) / 2 + pad;
  return Math.hypot(Math.max(0, X - w + r), Math.max(0, Y - h + r)) <= r + pad;
}
export function hit(d: Design, p: Pose, face: string, x: number, y: number) {
  const w = world(d, p);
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
