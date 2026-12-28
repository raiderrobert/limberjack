import { validate, type Design, type Pose } from "./check.ts";
import { hit, reach, clamp, mix, move, expression } from "./rig.ts";
import { palette, resize } from "./design.ts";
import { mount } from "./webgl.ts";
import { preserve } from "./preserve.ts";
declare const initial: string;
const el = (k: string) => document.getElementById(k)!;
const canvas = el("stage") as HTMLCanvasElement,
  stage = mount(canvas);
const thumb = document.createElement("canvas");
thumb.width = thumb.height = 180;
const small = mount(thumb),
  keys = Object.keys;
let source = initial,
  d = parse(source),
  name = keys(d.poses)[0],
  face = d.poses[name].face ?? keys(d.faces)[0],
  p = d.poses[name],
  opened = { p, face },
  destination: Pose | undefined,
  frame = 0;
const history: {
  source: string;
  d: Design;
  name: string;
  face: string;
  p: Pose;
  opened: typeof opened;
}[] = [];
function parse(text: string) {
  return validate(JSON.parse(text.replace(/^\uFEFF/, "")));
}
function edited() {
  return name && !frame && JSON.stringify(p) !== JSON.stringify(opened.p);
}
function current() {
  const changed = edited();
  const title = name ? name + (changed ? ", changed" : "") : "Unsaved pose";
  el("current").textContent = title;
  (el("save") as HTMLButtonElement).disabled = !name || !!frame;
  return title;
}
function message(t: string) {
  current();
  el("status").textContent = t;
}
function stop() {
  drag = undefined;
  if (frame && destination) {
    p = destination;
    opened = { p, face };
  } else if (frame) name = "";
  destination = undefined;
  cancelAnimationFrame(frame);
  frame = 0;
}
function remember(restore?: typeof opened) {
  stop();
  history.push({
    source,
    ...structuredClone({ d, name, opened, p, face, ...restore }),
  });
  if (history.length > 60) history.shift();
  (el("undo") as HTMLButtonElement).disabled = false;
}
function draw() {
  stage.draw(d, p, face);
}
function group(
  id: string,
  items: string[],
  fn: (k: string) => void,
  current?: string,
) {
  el(id).replaceChildren(
    ...items.map((k) => {
      const b = document.createElement("button");
      b.textContent = k;
      b.onclick = () => fn(k);
      if (current !== undefined)
        b.setAttribute("aria-pressed", String(current === k));
      if (id === "poses") {
        const c = thumb.cloneNode() as HTMLCanvasElement;
        small.draw(d, d.poses[k], d.poses[k].face ?? face);
        c.getContext("2d")!.drawImage(thumb, 0, 0);
        b.prepend(c);
      }
      return b;
    }),
  );
}
function gallery() {
  group("poses", keys(d.poses), choose, name);
}
const part = el("part") as HTMLSelectElement,
  shape = el("shape") as HTMLSelectElement;
const width = el("width") as HTMLInputElement,
  height = el("height") as HTMLInputElement;
function setup() {
  const selected = part.value;
  part.replaceChildren(...keys(d.parts).map((k) => new Option(k, k)));
  if (Object.hasOwn(d.parts, selected)) part.value = selected;
  choices();
}
function choices() {
  shape.replaceChildren(
    new Option("Whole part", "-1"),
    ...d.parts[part.value].shapes.map(
      ([color], i) => new Option(i + 1 + " · " + color, String(i)),
    ),
  );
  reset();
}
function reset() {
  width.value = height.value = "100";
  for (const input of [width, height])
    el(input.id + "Value").textContent = "100%";
  const base = d;
  let editing = false;
  for (const input of [width, height]) {
    input.oninput = () => {
      try {
        const next = resize(
          base,
          part.value,
          Number(shape.value),
          Number(width.value) / 100,
          Number(height.value) / 100,
        );
        if (!editing) remember();
        editing = true;
        next.colors = { ...d.colors };
        d = next;
        el(input.id + "Value").textContent = input.value + "%";
        draw();
        gallery();
        message(part.value + " · " + width.value + "% × " + height.value + "%");
      } catch (e) {
        message(String(e));
        input.value = el(input.id + "Value").textContent!.slice(0, -1);
      }
    };
    input.onchange = () => (editing = false);
  }
}
part.onchange = choices;
shape.onchange = reset;
const looks: Record<string, [number, number]> = {
  "←": [-1, 0],
  "↑": [0, -1],
  "•": [0, 0],
  "↓": [0, 1],
  "→": [1, 0],
};
function features() {
  const options = d.expressions;
  el("features").hidden = el("featureKeys").hidden = !options;
  if (!options) return;
  const base = () => p.expression ?? expression(d, face);
  for (const k of ["eyes", "mouth"] as const) {
    const names = keys(options[k]),
      select = el(k) as HTMLSelectElement,
      slider = el(k + "Mix") as HTMLInputElement;
    const weights = base()[k];
    select.replaceChildren(...names.map((n) => new Option(n, n)));
    slider.max = String((names.length - 1) * 100);
    slider.value = String(
      names.reduce((sum, n, i) => sum + (weights[n] ?? 0) * i * 100, 0),
    );
    slider.hidden = names.length < 2;
    function label() {
      const values = base()[k];
      const current = names.find((n) => values[n] === 1);
      select.value = current ?? "";
      const desc = names
        .filter((n) => values[n])
        .map((n) => n + " " + Math.round(values[n] * 100) + "%")
        .join(", ");
      slider.setAttribute("aria-valuetext", desc);
      if (!current) {
        const opt = new Option(desc, "");
        opt.disabled = true;
        if (select.options.length > names.length) select.remove(names.length);
        select.add(opt);
        select.value = "";
      }
    }
    label();
    select.onchange = () => {
      remember();
      p = { ...p, expression: { ...base(), [k]: { [select.value]: 1 } } };
      refresh();
    };
    let editing = false,
      interrupted = false;
    slider.oninput = () => {
      if (!editing) {
        interrupted = !!frame;
        remember();
      }
      editing = true;
      const v = Number(slider.value) / 100,
        i = Math.floor(v),
        f = v - i;
      const values: Record<string, number> = { [names[i]]: 1 - f };
      if (f) values[names[i + 1]] = f;
      p = { ...p, expression: { ...base(), [k]: values } };
      label();
      draw();
      message(slider.getAttribute("aria-valuetext")!);
    };
    slider.onchange = () => {
      editing = false;
      if (interrupted) refresh();
    };
  }
  const [x, y] = base().gaze ?? [0, 0];
  group(
    "gaze",
    keys(looks),
    (k) => {
      remember();
      p = { ...p, expression: { ...base(), gaze: looks[k] } };
      refresh();
    },
    keys(looks).find((k) => looks[k][0] === x && looks[k][1] === y),
  );
  el("gaze")
    .querySelectorAll("button")
    .forEach((b, i) =>
      b.setAttribute(
        "aria-label",
        "Look " + ["left", "up", "ahead", "down", "right"][i],
      ),
    );
}
function refresh() {
  features();
  setup();
  el("name").textContent = d.name;
  (el("undo") as HTMLButtonElement).disabled = !history.length;
  group(
    "faces",
    keys(d.faces),
    (k) => {
      remember();
      face = k;
      p = { ...p, face, expression: undefined };
      refresh();
    },
    face,
  );
  group("moves", keys(d.moves), play);
  group(
    "sides",
    d.sides,
    (side) => {
      remember();
      p = { ...p, side: side as Pose["side"] };
      refresh();
    },
    p.side,
  );
  el("colors").replaceChildren(
    ...palette(d).map((k) => {
      const l = document.createElement("label"),
        i = document.createElement("input");
      i.type = "color";
      i.value = d.colors[k];
      let editing = false;
      i.oninput = () => {
        if (!editing) remember();
        editing = true;
        d.colors[k] = i.value;
        draw();
        gallery();
        message(k + " · " + i.value);
      };
      i.onchange = () => (editing = false);
      l.append(i, k);
      return l;
    }),
  );
  gallery();
  draw();
  message(current() + " / " + face);
}
function run(duration: number, sample: (ms: number) => Pose, title: string) {
  const start = performance.now();
  function tick(t: number) {
    const ms = Math.max(0, t - start);
    p = sample(ms);
    draw();
    if (ms < duration) frame = requestAnimationFrame(tick);
    else {
      frame = 0;
      destination = undefined;
      p = { ...p, face: d.poses[name].face };
      opened = { p, face };
      refresh();
      message(title + " / " + face);
    }
  }
  tick(start);
  current();
}
function choose(k: string) {
  remember();
  const start = { ...p, face };
  const target =
    d.poses[k].face || d.poses[k].expression
      ? d.poses[k]
      : { ...d.poses[k], expression: p.expression };
  destination = target;
  name = k;
  face = d.poses[k].face ?? face;
  const duration = matchMedia("(prefers-reduced-motion: reduce)").matches
    ? 0
    : 360;
  run(
    duration,
    (ms) => (ms < duration ? mix(d, start, target, ms / duration) : target),
    k,
  );
}
function play(k: string) {
  remember();
  const start = { ...p, face },
    steps = d.moves[k];
  name = steps.at(-1)![0];
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    const key = steps.find(([id]) => id !== steps.at(-1)![0])?.[0] ?? name;
    name = key;
    const next = d.poses[key];
    p =
      next.face || next.expression
        ? next
        : { ...next, expression: start.expression };
    face = p.face ?? face;
    opened = { p, face };
    refresh();
    message(k + " · still / " + face);
    return;
  }
  message("Playing " + k);
  run(
    steps.reduce((n, s) => n + s[1], 0),
    (ms) => {
      const sample = move(d, start, k, ms);
      face = sample.face ?? start.face;
      return sample;
    },
    k,
  );
}
let drag: { id: string; x: number; start: Pose; pointer: number } | undefined;
function coords(e: PointerEvent) {
  const r = canvas.getBoundingClientRect();
  return {
    x: ((e.clientX - r.left) / r.width - 0.5) * d.span,
    y: ((e.clientY - r.top) / r.height - 0.5) * d.span,
  };
}
canvas.onpointerdown = (e) => {
  if (drag) return;
  const { x, y } = coords(e);
  let id = hit(d, p, face, x, y);
  while (id && !["body", "head", "hand"].includes(d.parts[id].role))
    id = d.parts[id].parent;
  if (!id) return;
  const interrupted = !!frame;
  remember();
  if (interrupted) refresh();
  message("Editing " + id);
  drag = { id, x, start: p, pointer: e.pointerId };
  canvas.setPointerCapture(e.pointerId);
};
canvas.onpointermove = (e) => {
  if (!drag || drag.pointer !== e.pointerId) return;
  const { x, y } = coords(e),
    { id, start } = drag,
    b = d.parts[id];
  p =
    b.role === "hand"
      ? reach(d, p, id, x, y, face)
      : {
          ...start,
          angles: {
            ...start.angles,
            [id]: clamp(
              (start.angles[id] ?? 0) +
                (x - drag.x) * (p.side === "left" ? -1 : 1),
              ...b.limits,
            ),
          },
        };
  message("Editing " + id);
  draw();
};
canvas.onlostpointercapture = () => (drag = undefined);
el("undo").onclick = () => {
  if (history.length > 0) {
    stop();
    ({ source, d, p, name, face, opened } = history.pop()!);
    refresh();
    message("Undid change");
  }
};
function save(k: string) {
  if (frame) {
    stop();
    refresh();
  }
  const old = Object.hasOwn(d.poses, k) ? d.poses[k] : undefined;
  const same = k === name;
  if (same && !edited()) return;
  const pose = old
    ? {
        ...old,
        angles: p.angles,
        items: p.items,
        side: p.side,
        face: same ? (p.face === opened.p.face ? old.face : p.face) : face,
        expression:
          same && p.expression === opened.p.expression
            ? old.expression
            : p.expression,
      }
    : { ...p, face };
  try {
    const next = validate({ ...d, poses: { ...d.poses, [k]: pose } });
    if (same) remember();
    remember(same ? opened : undefined);
    d = next;
    name = k;
    p = { ...d.poses[k], expression: p.expression };
    opened = { p, face };
    refresh();
  } catch (e) {
    message(String(e));
  }
}
el("save").onclick = () => save(name);
el("saveAs").onclick = () => {
  const k = prompt("New pose name")?.trim();
  if (
    !k ||
    (Object.hasOwn(d.poses, k) && !confirm("Replace pose “" + k + "”?"))
  )
    return;
  save(k);
};
el("theme").onclick = () =>
  (el("theme").textContent = document.body.classList.toggle("dark")
    ? "Light paper"
    : "Dark paper");
el("keys").onclick = () => (el("help") as HTMLDialogElement).showModal();
const file = el("file") as HTMLInputElement;
el("open").onclick = () => file.click();
file.onchange = async () => {
  try {
    const text = new TextDecoder("utf-8", { ignoreBOM: true }).decode(
      await file.files![0].arrayBuffer(),
    );
    const next = parse(text);
    remember();
    source = text;
    d = next;
    name = keys(d.poses)[0];
    p = d.poses[name];
    face = p.face ?? keys(d.faces)[0];
    opened = { p, face };
    refresh();
  } catch (e) {
    message(String(e));
  } finally {
    file.value = "";
  }
};
el("export").onclick = () => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([preserve(source, d)], { type: "application/json" }),
  );
  a.download = d.name + ".json";
  a.click();
  URL.revokeObjectURL(a.href);
  message("Exported " + a.download);
};
document.onkeydown = (e) => {
  if (
    e.altKey ||
    (el("help") as HTMLDialogElement).open ||
    e.target instanceof HTMLTextAreaElement ||
    (e.target instanceof HTMLElement && e.target.isContentEditable) ||
    (e.target instanceof HTMLInputElement &&
      !["color", "range", "file", "button", "checkbox", "radio"].includes(
        e.target.type,
      ))
  )
    return;
  if (e.metaKey || e.ctrlKey) {
    if (!e.shiftKey && e.metaKey !== e.ctrlKey && e.key.toLowerCase() === "z") {
      e.preventDefault();
      el("undo").click();
    }
    return;
  }
  if (
    (e.target instanceof HTMLSelectElement ||
      (e.target instanceof HTMLInputElement && e.target.type === "range")) &&
    e.key.startsWith("Arrow")
  )
    return;
  if (
    e.target instanceof HTMLSelectElement &&
    e.key.length === 1 &&
    !["s", "z"].includes(e.key.toLowerCase())
  )
    return;
  const k = e.key.toLowerCase(),
    id: Record<string, string> = {
      s: e.shiftKey ? "saveAs" : "save",
      z: "undo",
      o: "open",
      e: "export",
      d: "theme",
      "?": "keys",
    };
  if (k === "s" && e.repeat) return;
  function next(list: string[], current: string, step = 1) {
    return list[(list.indexOf(current) + step + list.length) % list.length];
  }
  if (d.expressions && ["y", "m"].includes(k)) {
    const channel = k === "y" ? "eyes" : "mouth",
      s = el(channel) as HTMLSelectElement;
    s.value = next(keys(d.expressions[channel]), s.value);
    s.dispatchEvent(new Event("change"));
  } else if (d.expressions && ["j", "i", "u", "k", "l"].includes(k))
    el("gaze").querySelectorAll("button")["jiukl".indexOf(k)].click();
  else if (k === "p") part.focus();
  else if (id[k]) el(id[k]).click();
  else if (k === "arrowright" || k === "arrowleft")
    choose(next(keys(d.poses), name, k === "arrowleft" ? -1 : 1));
  else if (k === "f" || k === "r") {
    const group = el(k === "f" ? "faces" : "sides"),
      all = [...group.querySelectorAll("button")];
    all[
      (all.findIndex((b) => b.ariaPressed === "true") + 1) % all.length
    ]?.click();
  } else if (k === "c") {
    const all = [...el("colors").querySelectorAll("input")];
    all[
      (all.indexOf(document.activeElement as HTMLInputElement) + 1) % all.length
    ].focus();
  } else if (keys(d.moves)[Number(k) - 1]) play(keys(d.moves)[Number(k) - 1]);
  else return;
  e.preventDefault();
};
refresh();
