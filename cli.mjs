#!/usr/bin/env node
import {
  readFileSync as read,
  writeFileSync as write,
  mkdirSync,
} from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { chromium } from "playwright";
import { validate } from "./check.ts";
const [command, file, dir = "dist"] = process.argv.slice(2);
if (!["pose", "sheet"].includes(command))
  throw Error("Usage: limberjack pose|sheet [design.json] [output directory]");
const asset = (name) => read(new URL(name, import.meta.url), "utf8");
const source = file ? read(file, "utf8") : asset("../example.json");
const d = validate(JSON.parse(source.replace(/^\uFEFF/, "")));
mkdirSync(dir, { recursive: true });
const out = (name) => join(dir, name);
console.log(
  "gzip bytes: runtime",
  gzipSync(asset("runtime.js")).length,
  "design",
  gzipSync(JSON.stringify(d)).length,
);
write(
  out("pose.html"),
  asset("template.html").replace("INITIAL_DESIGN", () =>
    JSON.stringify(source).replaceAll("<", "\\u003c"),
  ),
);
if (command === "sheet") {
  const browser = await chromium.launch({
    args: ["--enable-unsafe-swiftshader"],
  });
  try {
    const page = await browser.newPage();
    await page.addScriptTag({
      content: asset("render.js"),
    });
    const warnings = await page.evaluate((d) => {
      const issues = new Set(),
        canvas = document.createElement("canvas");
      canvas.width = canvas.height = 600;
      const g = canvas.getContext("2d", { willReadFrequently: true });
      for (const { path, shape } of L.inventory(d)) {
        if (!shape[8]) continue;
        if (shape[9]?.width) {
          if (shape[9].cap === "flat") issues.add("Flat line ends: " + path);
          continue;
        }
        const [w, h] = shape[9]?.view ?? [shape[3], shape[4]];
        const p = new Path2D(path);
        function raster(rule) {
          g.resetTransform();
          g.clearRect(0, 0, 600, 600);
          g.setTransform(299 / w, 0, 0, 299 / h, 300, 300);
          g.fill(p, rule);
          return g.getImageData(0, 0, 600, 600).data;
        }
        const even = raster("evenodd"),
          solid = raster("nonzero");
        for (let i = 3; i < even.length; i += 4)
          if (Math.abs(even[i] - solid[i]) > 8) {
            issues.add("Different evenodd and nonzero fills: " + path);
            break;
          }
      }
      return [...issues];
    }, d);
    for (const issue of warnings) console.warn("Brush warning:", issue);
    const faces = Object.keys(d.faces);
    const variants = faces.map((face) => ({ face }));
    if (d.expressions) {
      for (const eye of Object.keys(d.expressions.eyes))
        for (const mouth of Object.keys(d.expressions.mouth)) {
          if (
            faces.some((name) => {
              const v = d.expressions.named[name];
              return (
                v.eyes[eye] === 1 &&
                v.mouth[mouth] === 1 &&
                !v.gaze?.some(Boolean)
              );
            })
          )
            continue;
          variants.push({
            face: eye + " / " + mouth,
            expression: { eyes: { [eye]: 1 }, mouth: { [mouth]: 1 } },
          });
        }
    }
    const modes = [];
    const poses = Object.keys(d.poses);
    const pageRows = Math.min(32, poses.length);
    const pageCols = Math.max(1, Math.min(13, Math.floor(136 / pageRows)));
    for (let row = 0; row < poses.length; row += pageRows)
      for (let col = 0; col < variants.length; col += pageCols) {
        modes.push({
          mode: "sheet",
          file: modes.length ? "sheet-" + (modes.length + 1) : "sheet",
          variants: variants.slice(col, col + pageCols),
          poses: poses.slice(row, row + pageRows),
        });
      }
    for (const mode of ["blind", "first"])
      modes.push({ mode, file: mode, poses });
    for (const entry of modes) {
      const url = await page.evaluate(
        ({ d, mode, variants, poses }) => {
          const c = document.createElement("canvas"),
            g = c.getContext("2d"),
            sprite = document.createElement("canvas"),
            render = L.mount(sprite);
          const faces = Object.keys(d.faces),
            named = mode === "sheet";
          const entries = poses.flatMap((name, i) =>
            named
              ? variants.flatMap((variant) =>
                  [false, true].map((dark) => ({ name, ...variant, dark })),
                )
              : [
                  {
                    name,
                    face: d.poses[name].face ?? faces[i % faces.length],
                    dark: false,
                  },
                ],
          );
          if (!named)
            for (const face of faces.slice(poses.length))
              entries.push({ name: poses[0], face, dark: false });
          if (mode === "first") entries.splice(1);
          const size = mode === "blind" ? 340 : 600,
            cols =
              mode === "first"
                ? 1
                : named
                  ? variants.length * 2
                  : Math.ceil(Math.sqrt(entries.length)),
            h = size + (named ? 64 : 0);
          c.width = size * cols;
          c.height = h * Math.ceil(entries.length / cols);
          g.fillStyle = "#f8f5ea";
          g.fillRect(0, 0, c.width, c.height);
          entries.forEach(({ name, face, dark, expression }, i) => {
            const x = (i % cols) * size,
              y = Math.floor(i / cols) * h;
            g.fillStyle = dark ? "#212437" : "#f8f5ea";
            g.fillRect(x, y, size, h);
            function stamp(s, u, v) {
              sprite.width = s;
              sprite.height = s;
              render.draw(
                d,
                named ? { ...d.poses[name], expression } : d.poses[name],
                expression ? (d.poses[name].face ?? faces[0]) : face,
              );
              g.drawImage(sprite, u, v);
            }
            stamp(size, x, y);
            if (named) {
              stamp(40, x + 16, y + size);
              g.font = "22px sans-serif";
              g.fillStyle = dark ? "#fff" : "#242624";
              g.fillText(name + " / " + face, x + 70, y + size + 28, size - 82);
            }
          });
          render.dispose();
          return c.toDataURL();
        },
        { d, ...entry },
      );
      if (url.length < 200) throw Error("Sheet exceeds browser canvas size");
      write(out(entry.file + ".png"), Buffer.from(url.split(",")[1], "base64"));
    }
  } finally {
    await browser.close();
  }
}
