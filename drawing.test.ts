import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { drawing, expression } from "./drawing.ts";
import { validate } from "./check.ts";
import { inside, mix, move } from "./rig.ts";
const raw = () => JSON.parse(readFileSync("example.json", "utf8"));
it("keeps original paths and the grip order in a pure, mirrored list", () => {
  const input = raw();
  input.parts.hand.front = [["ink", 0, 0, 6, 5]];
  const d = validate(input),
    p = { ...d.poses.delivery, side: "left" as const };
  const snapshot = structuredClone(d);
  const list = drawing(d, p, "joy"),
    keys = list.map((x) => x.id);
  expect(keys.indexOf("letter")).toBeGreaterThan(keys.indexOf("hand"));
  expect(keys.lastIndexOf("hand")).toBeGreaterThan(keys.lastIndexOf("letter"));
  const prop = list.find((x) => x.id === "letter")!;
  expect(prop.transform[0]).toBeLessThan(0);
  expect(
    list.some((x) => x.line?.cap === "round" && x.path.includes("Q")),
  ).toBe(true);
  expect(d).toEqual(snapshot);
  expect(list).toEqual(drawing(d, p, "joy"));
});
it("preserves authored geometry, layers, brush settings and matrix units", () => {
  const input = raw(),
    path = "M-5 0 C-4 -3 4 3 5 0";
  input.materials = { ink: { grainSize: 0.002, flat: 1 } };
  input.parts.pin = {
    role: "wear",
    parent: "body",
    at: [0, 0],
    limits: [0, 0],
    layer: 30,
    shapes: [
      [
        "ink",
        0,
        0,
        12,
        10,
        0,
        -1,
        0.7,
        path,
        { view: [6, 5], width: 2, cap: "flat" },
      ],
    ],
  };
  const d = validate(input),
    p = d.poses.rest;
  expect(drawing(d, p, "bright").some((s) => s.id === "pin")).toBe(false);
  const item = drawing(d, { ...p, side: "left", items: ["pin"] }, "bright").at(
    -1,
  )!;
  expect(item).toMatchObject({
    id: "pin",
    path,
    line: { width: 2, cap: "flat" },
    opacity: 0.7,
    color: "ink",
    material: { grainSize: 0.002, flat: 1 },
  });
  expect(item.transform.map((n) => n || 0)).toEqual([-2, 0, 0, 2, 0, 30]);
});
it("accepts contours longer than sixteen straight points", () => {
  const input = raw();
  const points = Array.from({ length: 48 }, (_, i) => [
    Math.cos((i * Math.PI) / 24),
    Math.sin((i * Math.PI) / 24),
  ]);
  input.parts.body.shapes.push(["ink", 0, 0, 10, 10, 0, -1, 1, points]);
  expect(inside(validate(input).parts.body.shapes.at(-1)!, 0, 0)).toBe(true);
});
it("preserves unit-sized curves after enlargement", () => {
  const a = Math.PI / 16;
  expect(
    inside(
      [
        "ink",
        0,
        0,
        100,
        100,
        0,
        -1,
        1,
        "M-1 0A1 1 0 1 0 1 0A1 1 0 1 0 -1 0Z",
        { view: [1, 1] },
      ],
      99.8 * Math.cos(a),
      99.8 * Math.sin(a),
    ),
  ).toBe(true);
});
it("only clips the end of a wide stroke after a short turn", () => {
  const s = [
    "ink",
    0,
    0,
    10,
    60,
    0,
    -1,
    1,
    "M0 0H1V50",
    { width: 6, cap: "flat" },
  ] as const;
  const input = raw();
  input.parts.body.shapes.push(s);
  const shape = validate(input).parts.body.shapes.at(-1)!;
  expect(inside(shape, -1, 25)).toBe(true);
  expect(inside(shape, 1, 51)).toBe(false);
});
it("keeps a face across an expression-only move step", () => {
  const d = validate(raw());
  d.poses.wave.face = "sleepy";
  d.poses.hello.expression = expression(d, "joy");
  d.moves.turn = [
    ["wave", 40],
    ["hello", 40],
  ];
  const end = move(d, { ...d.poses.rest, face: "bright" }, "turn", 80);
  expect(end.face).toBe("sleepy");
  expect(end.expression).toEqual(expression(d, "joy"));
});
it("accepts long curves, arcs, holes and flat or round ends", () => {
  const input = raw(),
    s = [
      "ink",
      0,
      0,
      20,
      20,
      0,
      -1,
      1,
      "M-10 0q10 -14 20 0",
      { width: 4, cap: "round" },
    ];
  input.parts.body.shapes.push(s);
  const line = validate(input).parts.body.shapes.at(-1)!;
  expect(inside(line, 0, -7)).toBe(true);
  expect(inside(line, 0, 0)).toBe(false);
  expect(inside(line, -11, 1)).toBe(true);
  line[9]!.cap = "flat";
  expect(inside(line, -11, 1)).toBe(false);
  line[9]!.width = 8;
  expect(inside(line, -10.9, 1.2)).toBe(false);
  const path = "M-10 0a10 10 0 1 0 20 0a10 10 0 1 0 -20 0z M-2 -2h4v4h-4z";
  input.parts.body.shapes.push(["ink", 0, 0, 12, 12, 0, -1, 1, path]);
  const shape = validate(input).parts.body.shapes.at(-1)!;
  expect(inside(shape, 5, 0)).toBe(true);
  expect(inside(shape, 0, 0)).toBe(false);
  input.parts.body.shapes.at(-1)[8] = "M0 0 Q1";
  expect(() => validate(input)).toThrow();
});
it("combines and blends both channels and clamps screen-relative gaze", () => {
  const d = validate(raw()),
    p = d.poses.rest;
  const a = expression(d, "bright"),
    b = expression(d, "joy");
  expect(a.eyes).not.toEqual(b.eyes);
  const e = { ...a, mouth: b.mouth };
  const m = mix(d, { ...p, expression: a }, { ...p, expression: b }, 0.5);
  expect(m.expression?.eyes).toEqual({ bright: 0.5, joy: 0.5 });
  for (const side of d.sides) {
    const q = { ...p, side };
    const at = (x: number) =>
      drawing(d, q, { ...e, gaze: [x, 0] }).filter((i) => i.shape[9]?.gaze);
    const items = at(0);
    expect(items.length).toBeGreaterThan(2);
    expect(at(2)).toEqual(at(1));
    items.forEach((item, i) =>
      expect(at(1)[i].transform[4]).toBeGreaterThan(item.transform[4]),
    );
  }
});
