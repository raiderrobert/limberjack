import type { Design, Pose, Shape, Expression } from "./check.ts";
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
export function world(d: Design, p: Pose, face?: string | Expression) {
  const exp =
    typeof face === "object"
      ? face
      : (p.expression ?? d.expressions?.named[face ?? p.face ?? ""]);
  const [gx, gy] = exp?.gaze ?? [0, 0];
  const gaze = clamp(gy + gx * (p.side === "left" ? -1 : 1), -1, 1);
  const amount = (pair: [number, number]) =>
    pair[gaze < 0 ? 0 : 1] * Math.abs(gaze);
  const out: Record<string, Transform> = Object.create(null);
  for (const [id, b] of Object.entries(d.parts)) {
    const parent = b.parent ? out[b.parent] : { x: 0, y: 0, a: 0 };
    const prop = b.role === "hand" ? held(d, p, id) : undefined;
    let angle = clamp(p.angles[id] ?? 0, ...b.limits);
    if (prop && d.parts[prop].upright) {
      const target =
        clamp(p.angles[prop] ?? 0, ...d.parts[prop].limits) - parent.a;
      const [lo, hi] = b.limits;
      const turn = Math.round(((lo + hi) / 2 - target) / 360);
      angle = clamp(
        target >= lo && target <= hi ? target : target + 360 * turn,
        lo,
        hi,
      );
    }
    const a = b.upright
      ? angle
      : parent.a + angle + (b.look ? amount(b.look.turn) : 0);
    const t = { ...point(parent, ...b.at), a };
    out[id] = b.look ? { ...point(t, amount(b.look.slide), 0), a } : t;
  }
  return out;
}
export function held(d: Design, p: Pose, hand: string) {
  return p.items.find(
    (k) => d.parts[k]?.role === "prop" && d.parts[k].parent === hand,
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
  const result = { ...(s < 0.5 ? p : q), angles };
  if (p.frame || q.frame) {
    const a = p.frame ?? [1, 1, 0, 0],
      b = q.frame ?? [1, 1, 0, 0];
    result.frame = a.map((v, i) => v + (b[i] - v) * s) as Pose["frame"];
  }
  if (d.expressions && (p.expression || q.expression || (p.face && q.face))) {
    const base = Object.keys(d.faces)[0];
    result.expression = blend(
      p.expression ?? expression(d, p.face ?? q.face ?? base),
      q.expression ??
        (q.face
          ? expression(d, q.face)
          : (p.expression ?? expression(d, p.face ?? base))),
      s,
    );
  }
  return result;
}
export function move(d: Design, start: Pose, name: string, ms: number) {
  let from = start;
  for (const [pose, duration] of d.moves[name]) {
    const target = d.poses[pose];
    const to = target.face
      ? target
      : {
          ...target,
          face: from.face,
          expression: target.expression ?? from.expression,
        };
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
  face?: string | Expression,
): Pose {
  const [sx, sy, tx, ty] = p.frame ?? [1, 1, 0, 0];
  x = (x - (p.side === "left" ? -tx : tx)) / sx;
  y = (y - ty) / sy;
  const w = world(d, p, face),
    hand = d.parts[id],
    e = hand.parent!,
    u = d.parts[e].parent!;
  if (hand.hinge) {
    const part = d.parts[e],
      dx = (p.side === "left" ? -x : x) - w[e].x,
      dy = y - w[e].y;
    const target =
      (Math.atan2(dy, dx) - Math.atan2(hand.at[1], hand.at[0])) / rad -
      (part.parent ? w[part.parent].a : 0);
    const [lo, hi] = part.limits;
    const a = clamp(
      target + 360 * Math.round(((lo + hi) / 2 - target) / 360),
      lo,
      hi,
    );
    return { ...p, angles: { ...p.angles, [e]: a } };
  }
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
        const h = world(d, q, face)[id];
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
export function expression(d: Design, name: string): Expression {
  const e = d.expressions?.named[name];
  if (!e) throw Error("Unknown expression: " + name);
  return e;
}
export function blend(a: Expression, b: Expression, f: number): Expression {
  const t = clamp(f, 0, 1);
  function weights(k: "eyes" | "mouth") {
    const result: Record<string, number> = {};
    for (const key of new Set([...Object.keys(a[k]), ...Object.keys(b[k])])) {
      const v = (a[k][key] ?? 0) * (1 - t) + (b[k][key] ?? 0) * t;
      if (v > 0) result[key] = v;
    }
    return result;
  }
  const gaze = (i: number) =>
    (a.gaze?.[i] ?? 0) * (1 - t) + (b.gaze?.[i] ?? 0) * t;
  return {
    eyes: weights("eyes"),
    mouth: weights("mouth"),
    gaze: [gaze(0), gaze(1)],
  };
}
export function paint(d: Design, p: Pose, face: string | Expression) {
  const name = typeof face === "string" ? face : p.face;
  const exp =
    typeof face === "object"
      ? face
      : (p.expression ?? d.expressions?.named[face]);
  const [gx, gy] = exp?.gaze ?? [0, 0];
  const w = world(d, p, face),
    list: { id: string; shape: Shape; t: Transform }[] = [];
  for (const [id, b] of Object.entries(d.parts).sort(
    (a, b) => a[1].layer - b[1].layer,
  )) {
    if (b.role === "prop" || (b.role === "wear" && !p.items.includes(id)))
      continue;
    function add(key: string, shapes: Shape[], weight = 1) {
      if (p.hidden?.includes(key)) return;
      for (const original of shapes) {
        let shape = original;
        const gaze = shape[9]?.gaze;
        if (gaze || weight !== 1) {
          shape = [...original];
          shape[7] = (shape[7] ?? 1) * weight;
          if (gaze) {
            shape[1] +=
              clamp(gx, -1, 1) * gaze[0] * (p.side === "left" ? -1 : 1);
            shape[2] += clamp(gy, -1, 1) * gaze[1];
          }
        }
        const [, x, y, , , a = 0] = shape;
        list.push({
          id: key,
          shape,
          t: { ...point(w[key], x, y), a: w[key].a + a },
        });
      }
    }
    add(id, b.shapes);
    function details(key: string) {
      if (name) add(key, d.faces[name]?.[key] ?? []);
      if (exp && d.expressions)
        for (const channel of d.expressions.mouthFirst
          ? (["mouth", "eyes"] as const)
          : (["eyes", "mouth"] as const))
          for (const [variant, weight] of Object.entries(exp[channel]))
            if (weight > 0)
              add(key, d.expressions[channel][variant]?.[key] ?? [], weight);
    }
    details(id);
    if (b.role === "hand") {
      const prop = held(d, p, id);
      if (prop) {
        add(prop, d.parts[prop].shapes);
        details(prop);
        add(id, b.front ?? []);
      }
    }
  }
  return list;
}
