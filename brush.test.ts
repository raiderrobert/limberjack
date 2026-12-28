import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { drawing, paths, blend, expression } from "./drawing.ts";
import { mix, move, world, reach, hit } from "./rig.ts";
import { validate, type Pose } from "./check.ts";
const raw = () => JSON.parse(readFileSync("example.json", "utf8"));
it("uploads one portable path set before any drawing", () => {
  const d = validate(raw()),
    catalog = paths(d),
    all = new Set(catalog),
    seen = new Set();
  expect(all.size).toBe(catalog.length);
  for (const path of all) expect(path).not.toMatch(/[^MLHVCQZ\d.,+\s-]/);
  const poses = Object.values(d.poses);
  const frames: Pose[] = [...poses];
  for (const a of poses)
    for (const b of poses)
      for (const f of [0.25, 0.75]) frames.push(mix(d, a, b, f));
  for (const [key, steps] of Object.entries(d.moves)) {
    let time = 0;
    for (const [, ms] of steps) {
      frames.push(move(d, poses[0], key, time + ms / 2));
      time += ms;
    }
  }
  for (const p of frames)
    for (const side of d.sides)
      for (const name of Object.keys(d.faces)) {
        const e = blend(expression(d, name), expression(d, "joy"), 0.4);
        for (const s of drawing(d, { ...p, side }, e)) {
          if (!all.has(s.path)) throw Error(s.path);
          seen.add(s.path);
        }
      }
  expect(seen).toEqual(all);
});
it("expands relative, shorthand and arc commands", () => {
  const d = raw();
  d.parts.body.shapes.push([
    "coat",
    0,
    0,
    20,
    20,
    0,
    -1,
    1,
    "m0 0q2 3 4 0t4 0s4 0 3 2a2 3 0 0 1 1 2z",
  ]);
  const path = drawing(validate(d), d.poses.rest, "bright")
    .filter((s) => s.id === "body")
    .at(-1)!.path;
  expect(path).toMatch(/^M0 0Q2 3 4 0Q6 -3 8 0C8 0/);
  expect(path.match(/C/g)?.length).toBeGreaterThan(1);
  expect(path.endsWith("Z")).toBe(true);
});
it("moves an entire group around its pivot, including attachments", () => {
  const input = raw();
  input.parts.head.look = { turn: [-12, 8], slide: [-3, 2] };
  input.parts.badge = {
    role: "wear",
    parent: "head",
    layer: 8,
    at: [0, 0],
    limits: [0, 0],
    shapes: [["ink", 0, 0, 5, 5]],
  };
  const d = validate(input);
  for (const side of d.sides) {
    const p = { ...d.poses.rest, side, items: ["badge"] };
    const front = expression(d, "bright"),
      down = { ...front, gaze: [0, 1] as [number, number] };
    const half = blend(front, down, 0.5);
    const w = world(d, p, half);
    expect(w.head.a).toBeCloseTo(4);
    expect(w.badge.x).toBeCloseTo(8 + Math.cos(Math.PI / 45));
    const b = drawing(d, p, half).find((s) => s.id === "badge")!;
    expect(b.transform[4]).toBeCloseTo((side === "left" ? -1 : 1) * w.badge.x);
  }
});
it("validates visible centers after framing", () => {
  const v = raw();
  v.poses.rest.frame = [1, 1, 2000, 0];
  expect(() => validate(v)).toThrow(/outside frame/);
  v.poses.rest.frame = [0.1, 0.1, 0, 0];
  v.poses = { rest: v.poses.rest };
  v.moves = {};
  v.span = 40;
  expect(() => validate(v)).not.toThrow();
});
it("keeps gaze on ancestors, not reach links", () => {
  const v = raw(),
    look = { turn: [-10, 10], slide: [0, 0] };
  v.parts.arm.look = look;
  expect(() => validate(v)).toThrow(/look/);
  v.parts.hand.hinge = true;
  v.parts.hand.parent = "arm";
  v.parts.hand.at = [25, 0];
  expect(() => validate(v)).toThrow(/look/);
  delete v.parts.arm.look;
  v.parts.body.look = look;
  const d = validate(v),
    p = d.poses.rest,
    face = { ...expression(d, "bright"), gaze: [1, 0] as [number, number] };
  const h = world(d, { ...p, angles: { arm: 20 } }, face).hand;
  const q = reach(d, p, "hand", h.x, h.y, face);
  expect(q.angles.arm).toBeCloseTo(20);
});
it("aims a single hinge without tipping the cargo", () => {
  const input = raw();
  input.parts.hand.hinge = true;
  input.parts.hand.parent = "arm";
  input.parts.hand.at = [25, 0];
  const d = validate(input);
  const p = reach(d, d.poses.delivery, "hand", 0, -40);
  const w = world(d, p);
  expect(w.hand.y).toBeLessThan(w.arm.y);
  expect(w.letter.a).toBe(0);
});
