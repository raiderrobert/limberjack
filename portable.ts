import parse from "svgpath/lib/path_parse.js";
import arc from "svgpath/lib/a2c.js";
const cache = new Map<string, string>();
function decimal(n: number) {
  if (!Number.isFinite(n)) throw Error("Invalid path coordinate");
  const s = String(n);
  if (!/[eE]/.test(s)) return s;
  const [m, e] = s.split("e"),
    digits = m.replace(/[-.]/g, ""),
    index = Number(e) + 1;
  return (
    (n < 0 ? "-" : "") +
    (index < 1 ? "0." + "0".repeat(-index) + digits : digits.padEnd(index, "0"))
  );
}
export function portable(path: string, line = false) {
  const key = Number(line) + path;
  const saved = cache.get(key);
  if (saved) return saved;
  const { err, segments } = parse(path);
  if (err) throw Error(err);
  let x = 0,
    y = 0,
    u = 0,
    v = 0,
    last = "",
    px = 0,
    py = 0,
    open = false,
    result = "";
  function emit(op: string, ...args: number[]) {
    result += op + args.map(decimal).join(" ");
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
      if (open && !line) throw Error("Close each filled subpath");
      x = u = a[0];
      y = v = a[1];
      open = true;
      emit("M", x, y);
    } else if (!open) throw Error("Expected a move");
    else if (op === "Z") {
      x = u;
      y = v;
      emit("Z");
      open = false;
    } else if (op === "A") {
      const [rx, ry, phi, fa, fs] = args;
      const curves =
        rx && ry && (x !== a[5] || y !== a[6])
          ? arc(x, y, a[5], a[6], fa, fs, rx, ry, phi)
          : [];
      if (!curves.length) emit("L", a[5], a[6]);
      for (const s of curves) emit("C", ...s.slice(2));
      x = a[5];
      y = a[6];
    } else if (op === "L") {
      emit("L", (x = a[0]), (y = a[1]));
    } else if (op === "H") emit("H", (x = a[0]));
    else if (op === "V") emit("V", (y = a[0]));
    else if (["C", "S", "Q", "T"].includes(op)) {
      if (op === "S" || op === "T") {
        const reflect = (op === "S" ? "CS" : "QT").includes(last);
        a.unshift(reflect ? 2 * x - px : x, reflect ? 2 * y - py : y);
      }
      px = a.at(-4)!;
      py = a.at(-3)!;
      emit(a.length === 4 ? "Q" : "C", ...a);
      x = a.at(-2)!;
      y = a.at(-1)!;
    } else throw Error("Unsupported path command");
    last = op;
  }

  if ((open && !line) || !result)
    throw Error("Use Z for closed outlines and a width for open lines");
  if (cache.size >= 512) cache.clear();
  cache.set(key, result);
  return result;
}
