import { it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { validate } from "./check.ts";
import { paint, hit, inside, world, mix, move, reach } from "./rig.ts";
const load = () => JSON.parse(readFileSync("example.json", "utf8"));
it("levels cargo around the wrist, including at its stops", () => {
  const input = load();
  input.parts.letter.upright = true;
  input.parts.letter.limits = [-45, 45];
  input.poses.tip = structuredClone(input.poses.delivery);
  input.poses.tip.angles.letter = 20;
  input.moves.tip = [["tip", 200]];
  const d = validate(input);
  for (const side of ["left", "right"] as const) {
    const p = { ...d.poses.delivery, side };
    for (const a of [-28, 28]) {
      const q = reach(
        d,
        { ...p, angles: { ...p.angles, body: a } },
        "hand",
        side === "left" ? -20 : 20,
        -45,
      );
      const t = world(d, q);
      expect(t.hand.a).toBeCloseTo(0);
      expect(t.letter).toEqual({ ...t.hand, a: 0 });
      expect(world(d, mix(d, q, d.poses.tip, 0.5)).letter.a).toBeCloseTo(10);
      expect(world(d, move(d, q, "tip", 100)).letter.a).toBeCloseTo(10);
      d.parts.hand.limits = [-1, 1];
      const w = world(d, q);
      expect(Math.abs(w.hand.a - w.elbow.a)).toBeCloseTo(1);
      expect(w.letter).toEqual({ ...w.hand, a: 0 });
      d.parts.hand.limits = [-400, 400];
    }
  }
  delete input.parts.letter.upright;
  const old = validate(input);
  expect(world(old, old.poses.delivery).letter.a).toBeCloseTo(-5);
});
it("uses an equivalent wrist rotation rather than overextending it", () => {
  const input = load();
  input.parts.letter.upright = true;
  input.parts.hand.limits = [-90, 90];
  const d = validate(input),
    p = d.poses.delivery;
  Object.assign(p.angles, { body: 0, arm: 170, elbow: 150 });
  const w = world(d, p);
  expect(w.hand.a - w.elbow.a).toBeCloseTo(40);
  expect(w.letter.a).toBe(0);
});
it("names an invalid prop before resolving the wrist", () => {
  const d = load();
  d.poses.delivery.items = ["missing"];
  expect(() => validate(d)).toThrow("poses.delivery.items.missing");
});
it("hides artwork and hit areas but preserves the rig", () => {
  const input = load();
  const d = validate(input),
    p = d.poses.rest,
    q = { ...p, hidden: ["head"] };
  expect(hit(d, p, "bright", 8, -42)).toBe("head");
  expect(hit(d, q, "bright", 8, -42)).not.toBe("head");
  expect(world(d, q)).toEqual(world(d, p));
  for (const t of [0.49, 0.5])
    expect(
      paint(d, mix(d, p, q, t), "bright").some((x) => x.id === "head"),
    ).toBe(t < 0.5);
  input.poses.rest.hidden = ["unknown"];
  expect(() => validate(input)).toThrow("poses.rest.hidden.unknown");
});
it("accepts legacy polygons and validates grain settings", () => {
  const d = load();
  const box = [
    "coat",
    0,
    0,
    20,
    20,
    0,
    -1,
    1,
    [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ],
  ];
  d.parts.body.shapes.push(box);
  d.materials = { coat: { grainSize: 0.002, grainReach: 0.15 } };
  const shape = validate(d).parts.body.shapes.at(-1)!;
  expect(inside(shape, 19, 19)).toBe(true);
  expect(inside(shape, 14, 14)).toBe(true);
  d.materials.coat.grainSize = 0;
  expect(() => validate(d)).toThrow();
});
