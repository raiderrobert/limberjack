import { it, expect } from "vitest";
import { scene } from "sceneweave";
import { actor } from "./scene.ts";
import { readFileSync } from "node:fs";
import { validate } from "./check.ts";
const d = validate(JSON.parse(readFileSync("example.json", "utf8")));
it("does not keep waking a clamped piece at the scene boundary", () => {
  const s = scene(
    [
      { id: "a", x: 550, y: 290, w: 32, h: 220, mode: "character" },
      { id: "mail", x: 300, y: 20, w: 26, h: 18 },
    ],
    { bounds: { left: 0, right: 600, top: 0, bottom: 400 } },
  );
  const a = actor(s, "a", d, { size: 320, pose: "delivery", face: "bright" });
  a.give("mail", "letter");
  let moves = 0;
  s.onWake(() => moves++);
  for (let i = 0; i < 300; i++) {
    s.step();
    a.update();
  }
  expect(moves).toBeLessThan(30);
  expect(s.active).toBe(false);
});
it("reports taps, pickup, drop, handoff, transport and falling", () => {
  const s = scene(
    [
      { id: "a", x: 130, y: 150, w: 36, h: 220, mode: "character" },
      { id: "mail", x: 300, y: 50, w: 24, h: 18 },
    ],
    { bounds: { left: 0, right: 600, top: 0, bottom: 400 } },
  );
  const events: string[] = [];
  const a = actor(s, "a", d, {
    size: 320,
    pose: "rest",
    face: "bright",
    onEvent: (e) => events.push(e.type + ":" + e.part),
  });
  expect(a.hit(138, 108)).toBe("head");
  a.tap(138, 108);
  a.pick(130, 150);
  s.drag(160, 100);
  s.step(12);
  a.drop();
  a.give("mail", "letter");
  a.to("delivery", 20);
  s.step();
  a.update();
  expect(a.active).toBe(true);
  const x = s.get("mail").x;
  for (let i = 0; i < 160; i++) {
    s.step();
    a.update();
  }
  expect(a.active).toBe(false);
  expect(s.get("mail").x).not.toBe(x);
  expect(a.holding("hand")).toBe("mail");
  a.take("hand");
  s.step(240);
  expect(s.get("mail").y).toBeGreaterThan(360);
  expect(events).toEqual([
    "tap:head",
    "pick:body",
    "drop:body",
    "give:hand",
    "take:hand",
  ]);
});
