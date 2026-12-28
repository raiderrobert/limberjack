import { hit, mix, world, rad, type Design, type Pose } from "./rig.ts";
type ScenePort = {
  readonly tick: number;
  readonly held: string | undefined;
  get(id: string): { x: number; y: number; angle: number; mode: string };
  mode(id: string, m: "kinematic" | "dynamic"): void;
  move(id: string, x: number, y: number, a?: number): void;
  velocity(id: string, vx: number, vy: number, spin: number): void;
  grab(id: string, x: number, y: number): void;
  release(vx?: number, vy?: number): void;
  cancel(): void;
};
export type ActorEvent = {
  id: string;
  part: string;
  type: "tap" | "pick" | "drop" | "give" | "take";
  item?: string;
};
const owners = new WeakMap<ScenePort, Set<string>>();
export function actor(
  s: ScenePort,
  id: string,
  d: Design,
  options: {
    size: number;
    pose: string;
    face: string;
    onEvent?: (e: ActorEvent) => void;
  },
) {
  const body = s.get(id),
    scale = options.size / d.span;
  if (
    body.mode !== "character" ||
    body.angle !== 0 ||
    !(scale > 0) ||
    !Number.isFinite(scale)
  )
    throw Error("Use an upright character piece and positive size");
  const owned = owners.get(s) ?? new Set<string>();
  owners.set(s, owned);
  const cargo = new Map<
    string,
    {
      item: string;
      prop: string;
      last?: { x: number; y: number; angle: number };
    }
  >();
  const root = Object.keys(d.parts)[0];
  const emit = (type: ActorEvent["type"], part: string, item?: string) =>
    options.onEvent?.({ type, id, part, item });
  function pose(name: string) {
    if (!Object.hasOwn(d.poses, name)) throw Error("Unknown pose: " + name);
    const q = d.poses[name];
    return { ...q, items: q.items.filter((k) => d.parts[k].role !== "prop") };
  }
  let current = pose(options.pose),
    face = current.face ?? options.face;
  if (!Object.hasOwn(d.faces, face)) throw Error("Unknown face");
  let motion:
    { start: number; ticks: number; from: Pose; to: Pose } | undefined;
  function sample() {
    if (motion) {
      const t = (s.tick - motion.start) / motion.ticks;
      current = mix(d, motion.from, motion.to, t);
      face = current.face ?? face;
      if (t >= 1) motion = undefined;
    }
    return {
      ...current,
      items: [...current.items, ...Array.from(cargo.values(), (c) => c.prop)],
    };
  }
  function at(part: string) {
    const p = sample(),
      t = world(d, p, face)[part],
      [sx, sy, tx, ty] = p.frame ?? [1, 1, 0, 0],
      flip = p.side === "left" ? -1 : 1;
    return {
      x: body.x + (sx * t.x + tx) * scale * flip,
      y: body.y + (sy * t.y + ty) * scale,
      angle:
        (sx === sy
          ? t.a * rad
          : Math.atan2(sy * Math.sin(t.a * rad), sx * Math.cos(t.a * rad))) *
        flip,
    };
  }
  function update() {
    sample();
    for (const binding of cargo.values()) {
      const { item, prop } = binding;
      const target = at(prop),
        piece = binding.last ?? s.get(item);
      if (
        Math.abs(piece.x - target.x) +
          Math.abs(piece.y - target.y) +
          Math.abs(piece.angle - target.angle) >
        1e-5
      ) {
        s.move(item, target.x, target.y, target.angle);
        binding.last = target;
      }
    }
  }
  function pickPart(x: number, y: number) {
    return hit(d, sample(), face, (x - body.x) / scale, (y - body.y) / scale);
  }
  return {
    id,
    body,
    at,
    update,
    hit: pickPart,
    get active() {
      return !!motion;
    },
    get pose() {
      return sample();
    },
    get face() {
      return face;
    },
    to(name: string, ticks = 18) {
      if (!Number.isFinite(ticks) || ticks < 0) throw Error("Invalid duration");
      const next = pose(name);
      sample();
      const target =
        next.face || next.expression
          ? next
          : { ...next, face, expression: current.expression };
      if (ticks) {
        motion = {
          start: s.tick,
          ticks,
          from: { ...current, face },
          to: target,
        };
      } else {
        motion = undefined;
        current = target;
        face = target.face ?? face;
        update();
      }
    },
    tap(x: number, y: number) {
      const part = pickPart(x, y);
      if (part) emit("tap", part);
      return part;
    },
    pick(x: number, y: number) {
      if (s.held) throw Error("Pointer busy");
      s.grab(id, x, y);
      emit("pick", root);
    },
    drop(vx = 0, vy = 0) {
      if (s.held === id) {
        s.release(vx, vy);
        emit("drop", root);
      }
    },
    cancel() {
      if (s.held === id) {
        s.cancel();
        emit("drop", root);
      }
    },
    give(item: string, prop: string) {
      const b = d.parts[prop],
        hand = b?.parent;
      if (
        !hand ||
        b.role !== "prop" ||
        d.parts[hand].role !== "hand" ||
        cargo.has(hand) ||
        owned.has(item) ||
        s.held === item ||
        s.get(item).mode !== "dynamic"
      )
        throw Error("Expected a free hand and a loose dynamic piece");
      s.mode(item, "kinematic");
      cargo.set(hand, { item, prop });
      owned.add(item);
      update();
      emit("give", hand, item);
    },
    holding(hand: string) {
      return cargo.get(hand)?.item;
    },
    take(hand: string) {
      const c = cargo.get(hand);
      if (!c) return;
      update();
      s.mode(c.item, "dynamic");
      s.velocity(c.item, 0, 0, 0);
      cargo.delete(hand);
      owned.delete(c.item);
      emit("take", hand, c.item);
      return c.item;
    },
  };
}
