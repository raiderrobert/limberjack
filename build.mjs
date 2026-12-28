import { build } from "esbuild";
import {
  readFileSync as read,
  writeFileSync as write,
  mkdirSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { chromium } from "playwright";
import { schema, validate } from "./check.ts";
import { z } from "zod";
const args = process.argv.slice(2),
  sheet = args.includes("--sheet");
const [file = "example.json", dir = "dist"] = args.filter(
  (a) => !a.startsWith("--"),
);
const d = validate(JSON.parse(read(file, "utf8")));
mkdirSync(dir, { recursive: true });
const out = (name) => join(dir, name);
const bundle = async (entry, options = {}) =>
  (
    await build({
      entryPoints: [entry],
      bundle: true,
      minify: true,
      write: false,
      ...options,
    })
  ).outputFiles[0].text;
const runtime = await bundle("runtime.ts", { format: "esm" });
if (resolve(dir) === resolve("dist")) {
  write(out("runtime.js"), runtime);
  write(
    "character.schema.json",
    JSON.stringify(z.toJSONSchema(schema), null, 2) + "\n",
  );
}
console.log(
  "gzip bytes: runtime",
  gzipSync(runtime).length,
  "design",
  gzipSync(JSON.stringify(d)).length,
);
const js = await bundle("studio.ts");
const html = read("studio.html", "utf8").replace(
  "<script data-app></script>",
  () =>
    '<template id="zod-license">' +
    read("node_modules/zod/LICENSE", "utf8") +
    "</template><script>const initial=" +
    JSON.stringify(d).replaceAll("<", "\\u003c") +
    ";" +
    js.replaceAll("</script", "<\\/script") +
    "</script>",
);
write(out("pose.html"), html);
if (sheet) {
  const browser = await chromium.launch({
    args: ["--enable-unsafe-swiftshader"],
  });
  try {
    const page = await browser.newPage();
    await page.addScriptTag({
      content: await bundle("runtime.ts", { globalName: "L" }),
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
              g.fillText(name + " / " + face, x + 70, y + size + 28);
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
