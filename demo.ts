import { scene } from "sceneweave";
import { actor, type ActorEvent } from "./scene.ts";
import { mount } from "./webgl.ts";
import type { Design } from "./rig.ts";
declare const initial: Design;
const canvas = document.querySelector("canvas")!,
  g = canvas.getContext("2d")!,
  status = document.querySelector("output")!;
const button = (name: string) =>
  document.getElementById(name) as HTMLButtonElement;
const sprite = document.createElement("canvas");
sprite.width = sprite.height = 420;
const renderer = mount(sprite);
const letter: Design = {
  ...initial,
  span: 76,
  parts: {
    mail: {
      ...initial.parts.letter,
      role: "body",
      parent: undefined,
      at: [-10, 6],
    },
  },
};
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
let teardown = () => {};
function start() {
  teardown();
  const s = scene(
    [
      { id: "Pip", x: 199, y: 249, w: 42, h: 226, mode: "character" },
      { id: "Kit", x: 590, y: 249, w: 42, h: 226, mode: "character" },
      { id: "mail", x: 413, y: 342, w: 26, h: 18 },
    ],
    { bounds: { left: 0, right: 820, top: 0, bottom: 362 } },
  );
  const other = structuredClone(initial);
  other.colors.coat = "#973832";
  other.colors.mail = "#275969";
  const designs = [initial, other];
  const actors = ["Pip", "Kit"].map((id, i) =>
    actor(s, id, designs[i], {
      size: 320,
      pose: "rest",
      face: "bright",
      onEvent: react,
    }),
  );
  type Bird = (typeof actors)[number];
  const carrier = () => actors.find((a) => a.holding("hand"));
  let frame = 0,
    last = 0,
    elapsed = 0,
    until = 0;
  let preview: { x: number; y: number; angle: number } | undefined;
  let gesture:
    | {
        id: number;
        x: number;
        y: number;
        bird?: Bird;
        mail: boolean;
        active: boolean;
      }
    | undefined;
  const pending = new Map<Bird, number>();
  function react(e: ActorEvent) {
    const a = actors.find((a) => a.id === e.id)!;
    if (e.type !== "tap" || e.part === "head") pending.delete(a);
    const still = reduced.matches;
    if (e.type === "tap" && e.part === "head") {
      a.to("wave", still ? 0 : 15);
      if (!still) pending.set(a, s.tick + 44);
    } else if (e.type !== "tap")
      a.to(
        e.type === "pick" ? "inhale" : a.holding("hand") ? "delivery" : "rest",
        still ? 0 : 20,
      );
    status.textContent =
      e.id +
      " · " +
      {
        tap: "tapped " + e.part,
        pick: "picked up",
        drop: "dropped",
        give: "received the letter",
        take: "returned the letter",
      }[e.type];
    wake();
  }
  function draw() {
    g.setTransform(2, 0, 0, 2, 0, 0);
    g.clearRect(0, 0, 820, 400);
    g.fillStyle = "#d8c8a3";
    g.fillRect(0, 362, 820, 38);
    g.fillStyle = "#99362b";
    g.font = "italic 22px Georgia";
    g.fillText("01   /   Dispatch", 28, 40);
    for (const [i, a] of actors.entries()) {
      const { x, y } = a.body;
      g.fillStyle = "#bfae88";
      g.beginPath();
      g.ellipse(x, 362, 60, 5, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#352f25";
      g.font = "16px Verdana";
      g.fillText(a.id, x - 12, 388);
      renderer.draw(designs[i], a.pose, a.face);
      g.drawImage(sprite, x - 160, y - 160, 320, 320);
    }
    const holder = carrier();
    if (!holder) {
      const m = preview ?? s.get("mail");
      renderer.draw(letter, initial.poses.rest, "bright");
      g.save();
      g.translate(m.x, m.y);
      g.rotate(m.angle);
      g.drawImage(sprite, -38, -38, 76, 76);
      g.restore();
    }
    button("give").disabled = !!holder;
    button("take").disabled = !holder;
  }
  function tick(t: number) {
    frame = 0;
    elapsed += last ? Math.min(83, t - last) : 1000 / 60;
    last = t;
    while (elapsed >= 1000 / 60) {
      s.step();
      elapsed -= 1000 / 60;
      for (const a of actors) {
        if ((pending.get(a) ?? Infinity) <= s.tick) {
          pending.delete(a);
          a.to(a.holding("hand") ? "delivery" : "rest");
        }
        a.update();
      }
    }
    draw();
    if (
      (s.active || actors.some((a) => a.active) || pending.size) &&
      s.tick < until
    )
      wake(false);
    else {
      last = 0;
      elapsed = 0;
    }
  }
  function wake(input = true) {
    if (reduced.matches) {
      draw();
      return;
    }
    if (input) until = s.tick + 600;
    if (!frame) frame = requestAnimationFrame(tick);
  }
  function give(a: Bird) {
    if (!carrier() && !s.held) a.give("mail", "letter");
  }
  function take() {
    const a = carrier();
    if (a) {
      a.take("hand");
      if (reduced.matches) {
        const m = s.get("mail");
        s.move("mail", m.x, 344, 0);
        draw();
      }
    }
  }
  function xy(e: PointerEvent) {
    const r = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) * 820) / r.width,
      y: ((e.clientY - r.top) * 400) / r.height,
    };
  }
  canvas.onpointerdown = (e) => {
    if (gesture) return;
    const { x, y } = xy(e),
      m = s.get("mail"),
      a = carrier();
    const mail = a
      ? Math.hypot(a.at("hand").x - x, a.at("hand").y - y) < 36
      : Math.abs(x - m.x) < 32 && Math.abs(y - m.y) < 25;
    const bird = actors.findLast((a) => a.hit(x, y));
    if (!mail && !bird) return;
    gesture = { ...xy(e), bird, mail, id: e.pointerId, active: false };
    canvas.setPointerCapture(e.pointerId);
  };
  canvas.onpointermove = (e) => {
    if (!gesture || gesture.id !== e.pointerId) return;
    const q = gesture,
      { x, y } = xy(e);
    if (!q.active && Math.hypot(x - q.x, y - q.y) > 4) {
      q.active = true;
      if (q.mail) take();
      else q.bird!.pick(q.x, q.y);
    }
    if (q.active) {
      if (q.mail) preview = { x, y, angle: 0 };
      else if (reduced.matches) s.move(s.held!, x, y, 0);
      else s.drag(x, y);
      wake();
    }
  };
  canvas.onpointerup = (e) => {
    if (!gesture || gesture.id !== e.pointerId) return;
    const q = gesture,
      { x, y } = xy(e);
    gesture = undefined;
    if (q.mail) {
      if (!q.active) {
        if (carrier()) take();
        else give(actors[0]);
      } else {
        preview = undefined;
        const a = actors.find(
          (a) => Math.hypot(a.body.x - x, a.body.y - y) < 125,
        );
        if (a) give(a);
        else {
          s.move("mail", x, reduced.matches ? 344 : y, 0);
          s.velocity("mail", 0, 0, 0);
        }
      }
    } else if (q.active) {
      if (reduced.matches) s.move(q.bird!.id, x, 249);
      q.bird!.drop();
    } else q.bird!.tap(x, y);
    wake();
  };
  function cancel() {
    if (gesture) {
      const { bird, active, mail } = gesture;
      gesture = undefined;
      preview = undefined;
      if (active && !mail && bird) {
        if (reduced.matches) s.move(bird.id, bird.body.x, 249);
        bird.cancel();
      }
      wake();
    }
  }
  canvas.onpointercancel = canvas.onlostpointercapture = cancel;
  window.onblur = cancel;
  button("give").onclick = () => give(actors[0]);
  button("take").onclick = take;
  status.textContent = reduced.matches
    ? "Still mode · choose a bird or a letter."
    : "Ready for delivery.";
  teardown = () => {
    cancelAnimationFrame(frame);
    if (gesture && canvas.hasPointerCapture(gesture.id))
      canvas.releasePointerCapture(gesture.id);
  };
  draw();
}
button("reset").onclick = start;
reduced.onchange = start;
start();
