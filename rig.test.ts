import { it, expect } from "vitest";
import { check, validate } from "./check.ts";
import { world, reach, mix, held, move, hit } from "./rig.ts";
import { readFileSync } from "node:fs";
const load = () => validate(JSON.parse(readFileSync("example.json", "utf8")));
it("keeps the wrist connected even outside reach", () => {
  const d = load(),
    p = d.poses.rest;
  for (const target of [
    [50, 10],
    [999, -999],
    [0, 0],
  ] as const) {
    const q = reach(d, p, "hand", target[0], target[1]);
    check(d, q, "reaching");
    const w = world(d, q);
    expect(Math.hypot(w.hand.x - w.elbow.x, w.hand.y - w.elbow.y)).toBeCloseTo(
      d.parts.elbow.length!,
    );
  }
});
it("reaches a target in either direction", () => {
  const d = load();
  for (const side of d.sides) {
    const p = { ...d.poses.rest, side };
    const q = reach(d, p, "hand", side === "left" ? -40 : 40, 24);
    const w = world(d, q);
    expect(w.hand.x).toBeCloseTo(40);
    expect(w.hand.y).toBeCloseTo(24);
  }
});
it("rejects invisible or separated geometry with a pose name", () => {
  const d = load();
  for (const shape of d.parts.letter.shapes) {
    shape[5] ??= 0;
    shape[6] ??= -1;
    shape[7] = 0;
  }
  expect(() => validate(d)).toThrow(/delivery.*letter/);
  const other = load();
  other.parts.head.at = [90, 90];
  expect(() => validate(other)).toThrow(/rest.*head/);
});
it("rejects floating shoes and out-of-frame designs", () => {
  const d = load();
  d.parts.boot.shapes[1][2] = 85;
  d.parts.boot.shapes[2][2] = 82;
  expect(() => validate(d)).toThrow(/rest.*boot/);
  const outside = load();
  outside.parts.body.at = [900, 900];
  expect(() => validate(outside)).toThrow(/rest.*body/);
});
it("aims from the elbow when the shoulder is locked", () => {
  const d = load();
  d.parts.arm.limits = [0, 0];
  const p = d.poses.rest,
    origin = world(d, p).arm;
  const q = reach(d, p, "hand", origin.x, origin.y + 40);
  expect(q.angles.elbow).toBeCloseTo((Math.atan2(40, -33) * 180) / Math.PI);
});
it("keeps the last explicit face through later steps", () => {
  const d = load();
  d.poses.wave.face = "joy";
  expect(move(d, { ...d.poses.rest, face: "bright" }, "wave", 3000).face).toBe(
    "joy",
  );
});
it("checks bad fields before playback", () => {
  const d = load();
  d.poses.rest.angles.head = 501;
  expect(() => validate(d)).toThrow(/rest.*head/);
  delete d.parts.elbow;
  expect(() => validate(d)).toThrow(/elbow/);
});
it("clamps and preserves a sampled pose on interruption", () => {
  const d = load(),
    a = d.poses.rest,
    b = d.poses.wave;
  const q = mix(d, a, b, 0.4);
  expect(world(d, mix(d, q, a, 0))).toEqual(world(d, q));
  expect(world(d, { ...a, angles: { head: 800 } }).head.a).toBe(
    d.parts.head.limits[1],
  );
  for (let m in d.moves)
    for (let t = 0; t < 3000; t += 41) check(d, move(d, a, m, t), m);
});
it("resolves the held object and picks painted geometry", () => {
  const d = load(),
    p = d.poses.delivery;
  expect(held(d, p, "hand")).toBe("letter");
  const h = world(d, p).hand;
  expect(hit(d, p, "bright", h.x, h.y)).toBeTruthy();
  expect(hit(d, p, "bright", 900, 900)).toBeUndefined();
  d.parts.letter.at = [50, 50];
  expect(() => check(d, p, "delivery")).toThrow(/delivery.*letter/);
});
