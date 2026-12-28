import { edges } from "./paths.ts";
import * as z from "zod";
import { world, inside, point, rad } from "./rig.ts";
const key = z
  .string()
  .regex(/^[a-zA-Z][a-zA-Z0-9 _-]{0,47}$/)
  .refine((k) => !(k in Object.prototype));
const n = z.number().min(-2000).max(2000),
  pair = z.tuple([n, n]);
const size = z.number().positive().max(2000);
const unit = z.number().min(-1).max(1);
const shape = z.tuple([
  key,
  n,
  n,
  size,
  size,
  n.optional(),
  n.optional(),
  z.number().min(0).max(1).optional(),
  z
    .union([z.array(z.tuple([unit, unit])).min(3), z.string().min(1), z.null()])
    .optional(),
  z
    .strictObject({
      width: size.optional(),
      cap: z.enum(["round", "flat"]).optional(),
      view: z.tuple([size, size]).optional(),
      gaze: z.tuple([n.nonnegative(), n.nonnegative()]).optional(),
    })
    .optional(),
]);
const part = z.strictObject({
  role: z.enum(["body", "head", "hand", "prop", "wear", "joint"]),
  parent: key.optional(),
  at: pair,
  limits: pair,
  layer: n,
  length: size.optional(),
  shapes: z.array(shape).min(1),
  front: z.array(shape).optional(),
  upright: z.boolean().optional(),
  hinge: z.boolean().optional(),
  floating: z.boolean().optional(),
  look: z.strictObject({ turn: pair, slide: pair }).optional(),
});
const side = z.enum(["left", "right"]);
const layers = z.record(key, z.record(key, z.array(shape)));
const weight = z.record(key, unit.nonnegative());
const expression = z.strictObject({
  eyes: weight,
  mouth: weight,
  gaze: z.tuple([unit, unit]).optional(),
});
export const schema = z.strictObject({
  name: key,
  span: size,
  sides: z.array(side).min(1),
  colors: z.record(key, z.string().regex(/^#[a-fA-F0-9]{6}$/)),
  materials: z
    .record(
      key,
      z.strictObject({
        speckle: unit.nonnegative().optional(),
        grainSize: unit.positive().optional(),
        grainReach: unit.positive().optional(),
        softness: unit.positive().optional(),
        facet: unit.optional(),
        flat: unit.nonnegative().optional(),
        glow: unit.nonnegative().optional(),
        grainOnly: unit.nonnegative().optional(),
      }),
    )
    .optional(),
  parts: z.record(key, part),
  faces: layers,
  expressions: z
    .strictObject({
      eyes: layers,
      mouthFirst: z.boolean().optional(),
      mouth: layers,
      named: z.record(key, expression),
    })
    .optional(),
  poses: z.record(
    key,
    z.strictObject({
      angles: z.record(key, n),
      frame: z.tuple([size, size, n, n]).optional(),
      items: z.array(key),
      hidden: z.array(key).optional(),
      side,
      face: key.optional(),
      expression: expression.optional(),
    }),
  ),
  moves: z.record(
    key,
    z.array(z.tuple([key, z.number().min(1).max(60000)])).min(1),
  ),
});
export type Design = z.infer<typeof schema>;
export type Shape = z.infer<typeof shape>;
export type Expression = z.infer<typeof expression>;
function validExpression(d: Design, e: Expression, at: string) {
  for (const k of ["eyes", "mouth"] as const) {
    const weights = e[k];
    need(
      Math.abs(Object.values(weights).reduce((a, b) => a + b, 0) - 1) < 1e-6,
      at + "." + k + " weights must sum to 1",
    );
    for (const name in weights)
      need(
        Object.hasOwn(d.expressions?.[k] ?? {}, name),
        at + "." + k + "." + name,
      );
  }
}
export type Pose = Design["poses"][string];
function need(ok: unknown, path: string) {
  if (!ok) throw Error(path);
}
function connected(shapes: Shape[]) {
  const boxes = shapes
    .filter((s) => s[7] !== 0)
    .map(([, x, y, w, h, a = 0]) => {
      const c = Math.abs(Math.cos(a * rad)),
        s = Math.abs(Math.sin(a * rad));
      return { x, y, u: w * c + h * s, v: w * s + h * c };
    });
  const linked = new Set([boxes[0]]);
  for (const b of linked)
    for (const t of boxes) {
      if (
        Math.abs(t.x - b.x) <= t.u + b.u + 3 &&
        Math.abs(t.y - b.y) <= t.v + b.v + 3
      )
        linked.add(t);
    }
  return linked.size === boxes.length;
}
export function check(d: Design, p: Pose, label: string) {
  const at = "poses." + label;
  for (const k of p.hidden ?? [])
    need(Object.hasOwn(d.parts, k), at + ".hidden." + k);
  if (p.expression) validExpression(d, p.expression, at);
  if (p.face) need(Object.hasOwn(d.faces, p.face), at + ".face");
  need(d.sides.includes(p.side), at + ".side");
  for (const [k, a] of Object.entries(p.angles)) {
    const part = d.parts[k];
    need(
      part && part.limits[0] <= a && a <= part.limits[1],
      at + ".angles." + k + " missing or outside limits",
    );
  }
  const w = world(d, p),
    hands = new Set();
  for (const id of p.items) {
    const b = d.parts[id];
    need(b && ["wear", "prop"].includes(b.role), at + ".items." + id);
    if (b.role === "prop") {
      const h = b.parent!;
      need(
        d.parts[h]?.role === "hand" &&
          !hands.has(h) &&
          Math.hypot(w[h].x - w[id].x, w[h].y - w[id].y) < 0.001 &&
          (b.floating || b.shapes.some((s) => inside(s, 0, 0))),
        at + ".items." + id + " not in hand",
      );
      hands.add(h);
    }
  }
  for (const [k, b] of Object.entries(d.parts)) {
    if (["wear", "prop"].includes(b.role) && !p.items.includes(k)) continue;
    need(
      b.shapes.some((s) => s[7] !== 0),
      at + ".parts." + k + " invisible",
    );
    need(
      b.floating || connected(b.shapes),
      at + ".parts." + k + " disconnected shapes",
    );
    need(
      p.hidden?.includes(k) ||
        b.shapes.some((s) => {
          const [sx, sy, tx, ty] = p.frame ?? [1, 1, 0, 0];
          const { x, y } = point(w[k], s[1], s[2]);
          return (
            s[7] !== 0 &&
            Math.max(Math.abs(x * sx + tx), Math.abs(y * sy + ty)) < d.span / 2
          );
        }),
      at + ".parts." + k + " outside frame",
    );
    if (!b.parent || b.floating) continue;
    const t = w[b.parent],
      q = point(t, ...b.at);
    need(
      (b.look || Math.hypot(q.x - w[k].x, q.y - w[k].y) < 0.001) &&
        b.shapes.some((s) => inside(s, 0, 0, 1)) &&
        d.parts[b.parent].shapes.some((s) => inside(s, ...b.at, 1)),
      at + ".parts." + k + " detached",
    );
  }
}
export function validate(input: unknown) {
  const parsed = schema.safeParse(input);
  if (!parsed.success)
    throw Error(
      parsed.error.issues
        .map((i) => i.path.join(".") + ": " + i.message)
        .join("; "),
    );
  const d = parsed.data;
  for (const key of ["poses", "faces", "parts", "colors"] as const)
    need(Object.keys(d[key]).length, key + " is empty");
  for (const k in d.materials)
    need(Object.hasOwn(d.colors, k), "materials." + k);
  const seen = new Set<string>();
  function shapes(a: Shape[], path: string) {
    a.forEach(([c, , , w, h, , r = -1], i) => {
      const s = a[i],
        opts = s[9];
      if (typeof s[8] === "string") {
        const [w, h] = opts?.view ?? [s[3], s[4]];
        const margin = (opts?.width ?? 0) / 2;
        try {
          for (const [x, y, u, v] of edges(s))
            need(
              Math.max(Math.abs(x), Math.abs(u)) + margin <= w + 0.01 &&
                Math.max(Math.abs(y), Math.abs(v)) + margin <= h + 0.01,
              "outside half sizes",
            );
        } catch (e) {
          throw Error(path + "." + i + " path: " + e);
        }
      } else
        need(
          !opts?.width && !opts?.view,
          path + "." + i + " requires SVG path data",
        );
      need(Object.hasOwn(d.colors, c), path + "." + i + ".color " + c);
      need(
        r === -1 || r === -2 || (r >= 0 && r <= Math.min(w, h)),
        path + "." + i + ".radius",
      );
    });
  }
  for (const [k, b] of Object.entries(d.parts)) {
    const path = "parts." + k;
    need(
      b.role === "body" ? !b.parent && !seen.size : seen.has(b.parent!),
      path + ".parent " + b.parent,
    );
    need(b.limits[0] <= 0 && b.limits[1] >= 0, path + ".limits");
    if (b.parent)
      need(
        !["wear", "prop"].includes(d.parts[b.parent].role),
        path + ".parent",
      );
    if (b.upright) need(b.role === "prop", path + ".upright");
    if (b.hinge)
      need(b.role === "hand" && Math.hypot(...b.at) > 0, path + ".hinge");
    if (b.role === "hand") {
      const link = d.parts[b.parent!];
      need(
        !b.look && !link.look && (b.hinge || !d.parts[link.parent!]?.look),
        path + ".look on reach chain",
      );
    }
    if (b.role === "hand" && !b.hinge) {
      const lower = d.parts[b.parent!],
        upper = d.parts[lower.parent!];
      need(
        upper?.length &&
          lower.length &&
          lower.at[0] === upper.length &&
          !lower.at[1] &&
          b.at[0] === lower.length &&
          !b.at[1],
        path + ".parent invalid reach chain",
      );
    }
    shapes(b.shapes, path + ".shapes");
    if (b.front) {
      need(b.role === "hand", path + ".front");
      shapes(b.front, path + ".front");
    }
    seen.add(k);
  }
  if (d.expressions) {
    for (const name in d.faces) {
      const named = d.expressions.named[name];
      need(named, "Missing expression for " + name);
      validExpression(d, named, name);
    }
    for (const channel of ["eyes", "mouth"] as const)
      for (const [name, map] of Object.entries(d.expressions[channel]))
        for (const [id, a] of Object.entries(map)) {
          need(seen.has(id), name + "." + id);
          shapes(a, channel + "." + name + "." + id);
        }
  }
  for (const [face, map] of Object.entries(d.faces))
    for (const [k, a] of Object.entries(map)) {
      need(seen.has(k), "faces." + face + "." + k);
      shapes(a, "faces." + face + "." + k);
    }
  for (const [k, p] of Object.entries(d.poses)) check(d, p, k);
  for (const [m, steps] of Object.entries(d.moves))
    for (const [k] of steps)
      need(Object.hasOwn(d.poses, k), "moves." + m + "." + k);
  return d;
}
