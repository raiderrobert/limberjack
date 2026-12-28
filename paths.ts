import parse from "svgpath/lib/path_parse.js";
import arc from "svgpath/lib/a2c.js";
import type { Shape } from "./check.ts";
type Edge = [number, number, number, number];
const cache = new Map<string, Edge[]>();
export function caps(path: Edge[], radius: number, split = false) {
  function count(start: number, step: number) {
    let i = start,
      d = 0;
    while (path[i] && d < radius * (1 - 1e-9)) {
      const [x, y, u, v] = path[i];
      const length = Math.hypot(u - x, v - y);
      if (split && d + length > radius * (1 + 1e-9)) {
        const fraction = (radius - d) / length;
        const f = step === 1 ? fraction : 1 - fraction;
        const a = x + (u - x) * f,
          b = y + (v - y) * f;
        path.splice(i, 1, [x, y, a, b], [a, b, u, v]);
        break;
      }
      d += length;
      i += step;
    }
    return i;
  }
  return [count(0, 1), count(path.length - 1, -1)];
}
export function edges(shape: Shape) {
  const path = shape[8];
  if (Array.isArray(path))
    return path.map(([x, y], i): Edge => {
      const [a, b] = path[(i + 1) % path.length];
      return [x * shape[3], y * shape[4], a * shape[3], b * shape[4]];
    });
  if (!path) return [];
  const line = !!shape[9]?.width;
  const view = shape[9]?.view ?? [shape[3], shape[4]];
  const tolerance = Math.min(0.12, Math.min(...view) * 0.002);
  const radius = shape[9]?.cap === "flat" ? (shape[9].width ?? 0) / 2 : 0;
  const key = Number(line) + ":" + radius + ":" + tolerance + ":" + path;
  const saved = cache.get(key);
  if (saved) return saved;
  const { err, segments } = parse(path);
  if (err) throw Error(err);
  const out: Edge[] = [];
  let x = 0,
    y = 0,
    u = 0,
    v = 0,
    px = 0,
    py = 0,
    last = "",
    open = false;
  function edge(a: number, b: number) {
    if (!Number.isFinite(a + b) || out.length >= 100000)
      throw Error("Invalid or excessively complex path");
    if (x !== a || y !== b) out.push([x, y, a, b]);
    x = a;
    y = b;
  }
  function cubic(
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
    depth = 0,
  ) {
    const deviation = Math.max(
      Math.abs(x - 2 * a + c),
      Math.abs(y - 2 * b + d),
      Math.abs(a - 2 * c + e),
      Math.abs(b - 2 * d + f),
    );
    if (depth >= 12 || deviation < tolerance) return edge(e, f);
    const ax = (x + a) / 2,
      ay = (y + b) / 2,
      bx = (a + c) / 2,
      by = (b + d) / 2,
      cx = (c + e) / 2,
      cy = (d + f) / 2;
    const k = (ax + bx) / 2,
      l = (ay + by) / 2,
      m = (bx + cx) / 2,
      n = (by + cy) / 2;
    cubic(ax, ay, k, l, (k + m) / 2, (l + n) / 2, depth + 1);
    cubic(m, n, cx, cy, e, f, depth + 1);
  }
  for (const [cmd, ...args] of segments) {
    const op = cmd.toUpperCase(),
      relative = op !== cmd;
    const a = args.map(
      (z, i) =>
        z +
        (relative && (op !== "A" || i >= 5)
          ? op === "V" || (op !== "H" && (op === "A" ? i === 6 : i % 2))
            ? y
            : x
          : 0),
    );
    if (op === "M") {
      if (open || (line && out.length))
        throw Error("Close each fill or use one open stroke");
      x = u = a[0];
      y = v = a[1];
      open = true;
    } else if (!open) throw Error("Expected a move");
    else if (op === "Z") {
      if (line) throw Error("Use an open stroke");
      edge(u, v);
      open = false;
    } else if (op === "A") {
      const [rx, ry, phi, fa, fs] = args;
      const curves =
        rx && ry && (x !== a[5] || y !== a[6])
          ? arc(x, y, a[5], a[6], fa, fs, rx, ry, phi)
          : [];
      if (!curves.length) edge(a[5], a[6]);
      for (const s of curves) cubic(s[2], s[3], s[4], s[5], s[6], s[7]);
    } else if (op === "L") edge(a[0], a[1]);
    else if (op === "H") edge(a[0], y);
    else if (op === "V") edge(x, a[0]);
    else if (["C", "S", "Q", "T"].includes(op)) {
      if (op === "S" || op === "T") {
        const reflect = (op === "S" ? "CS" : "QT").includes(last);
        a.unshift(reflect ? 2 * x - px : x, reflect ? 2 * y - py : y);
      }
      px = a.at(-4)!;
      py = a.at(-3)!;
      if (a.length === 4)
        cubic(
          (x + 2 * px) / 3,
          (y + 2 * py) / 3,
          (a[2] + 2 * px) / 3,
          (a[3] + 2 * py) / 3,
          a[2],
          a[3],
        );
      else cubic(a[0], a[1], a[2], a[3], a[4], a[5]);
    } else throw Error("Unsupported path command");
    last = op;
  }
  if (open !== line || !out.length)
    throw Error("Use Z for closed outlines and a width for open lines");
  if (radius) caps(out, radius, true);
  if (cache.size >= 256) cache.clear();
  cache.set(key, out);
  return out;
}
