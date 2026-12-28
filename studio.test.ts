import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { validate } from "./check.ts";
import { inside, paint } from "./rig.ts";
import { resize, palette } from "./design.ts";
it("scales a limb together with its attachment and keeps the original unchanged", () => {
  const d = validate(raw()),
    q = resize(d, "arm", -1, 1.1, 1);
  expect(q.parts.arm.length).toBeCloseTo(36.3);
  expect(q.parts.elbow.at[0]).toEqual(q.parts.arm.length);
  expect(d.parts.arm.length).toBe(33);
  expect(palette(d)[0]).not.toEqual("light");
});
it("keeps vertical strokes vertical during a width edit", () => {
  const d = validate(raw());
  d.parts.body.shapes.push(["trim", 0, 0, 14, 1, 90]);
  expect(
    resize(d, "body", -1, 1.3, 1).parts.body.shapes.at(-1)![3],
  ).toBeCloseTo(14);
});
it("counts a polygon boundary as attached", () => {
  expect(
    inside(
      [
        "coat",
        0,
        0,
        10,
        10,
        0,
        -1,
        1,
        [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ],
      ],
      10,
      0,
      1,
    ),
  ).toBe(true);
});
const raw = () => JSON.parse(readFileSync("example.json", "utf8"));
it("holds props between palm and fingers, even with a low prop layer", () => {
  const d = raw();
  d.parts.hand.front = [["down", 0, 0, 5, 6]];
  d.parts.letter.layer = -30;
  const a = paint(validate(d), d.poses.delivery, "bright").map((x) => x.id);
  expect(a.indexOf("hand")).toBeLessThan(a.indexOf("letter"));
  expect(a.lastIndexOf("hand")).toBeGreaterThan(a.lastIndexOf("letter"));
});
it("tests an irregular contour instead of its bounds", () => {
  expect(
    inside(
      [
        "down",
        0,
        0,
        10,
        10,
        0,
        -1,
        1,
        [
          [-1, -1],
          [1, -1],
          [-1, 1],
        ],
      ],
      5,
      5,
    ),
  ).toBe(false);
});
