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
const d = validate(
  JSON.parse(file ? read(file, "utf8") : asset("../example.json")),
);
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
    JSON.stringify(d).replaceAll("<", "\\u003c"),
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
    for (const mode of ["sheet", "blind", "first"]) {
      const url = await page.evaluate(
        ({ d, mode }) => {
          const c = document.createElement("canvas"),
            g = c.getContext("2d"),
            sprite = document.createElement("canvas"),
            render = L.mount(sprite);
          const poses = Object.keys(d.poses),
            faces = Object.keys(d.faces),
            named = mode === "sheet";
          const entries = poses.flatMap((name, i) =>
            named
              ? faces.flatMap((face) =>
                  [false, true].map((dark) => ({ name, face, dark })),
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
                  ? faces.length * 2
                  : Math.ceil(Math.sqrt(entries.length)),
            h = size + (named ? 64 : 0);
          c.width = size * cols;
          c.height = h * Math.ceil(entries.length / cols);
          g.fillStyle = "#f8f5ea";
          g.fillRect(0, 0, c.width, c.height);
          entries.forEach(({ name, face, dark }, i) => {
            const x = (i % cols) * size,
              y = Math.floor(i / cols) * h;
            g.fillStyle = dark ? "#212437" : "#f8f5ea";
            g.fillRect(x, y, size, h);
            function stamp(s, u, v) {
              sprite.width = s;
              sprite.height = s;
              render.draw(d, d.poses[name], face);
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
        { d, mode },
      );
      if (url.length < 200) throw Error("Sheet exceeds browser canvas size");
      write(out(mode + ".png"), Buffer.from(url.split(",")[1], "base64"));
    }
  } finally {
    await browser.close();
  }
}
