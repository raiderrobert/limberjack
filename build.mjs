import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import {
  readFileSync as read,
  writeFileSync as write,
  mkdirSync,
  readdirSync,
  chmodSync,
} from "node:fs";
import { schema, validate } from "./check.ts";
import { z } from "zod";
mkdirSync("dist", { recursive: true });
const bundle = async (entry, options = {}) =>
  (
    await build({
      entryPoints: [entry],
      bundle: true,
      write: false,
      minify: true,
      ...options,
    })
  ).outputFiles[0].text;
write("dist/svgpath.LICENSE", read("node_modules/svgpath/LICENSE"));
for (const name of ["runtime", "scene", "drawing"])
  write("dist/" + name + ".js", await bundle(name + ".ts", { format: "esm" }));
write("dist/render.js", await bundle("runtime.ts", { globalName: "L" }));
write(
  "dist/cli.js",
  await bundle("cli.mjs", {
    platform: "node",
    external: ["playwright", "zod"],
    format: "esm",
  }),
);
chmodSync("dist/cli.js", 0o755);
write(
  "character.schema.json",
  JSON.stringify(z.toJSONSchema(schema), null, 2) + "\n",
);
function embed(page, slot, license, initial, js) {
  return read(page, "utf8").replace(
    "<script data-" + slot + "></script>",
    () =>
      "<template>" +
      read(license, "utf8") +
      read("dist/svgpath.LICENSE", "utf8") +
      "</template><script>const initial=" +
      initial +
      ";" +
      js.replaceAll("</script", "<\\/script") +
      "</script>",
  );
}
write(
  "dist/template.html",
  embed(
    "studio.html",
    "app",
    "node_modules/zod/LICENSE",
    "INITIAL_DESIGN",
    await bundle("studio.ts"),
  ),
);
const d = validate(JSON.parse(read("example.json", "utf8")));
write(
  "dist/post.html",
  embed(
    "demo.html",
    "demo",
    "node_modules/sceneweave/dist/browser/matter-js.LICENSE",
    JSON.stringify(d),
    await bundle("demo.ts"),
  ),
);
execFileSync("tsc", ["-p", "tsconfig.types.json"], { stdio: "inherit" });
for (const file of readdirSync("dist").filter((name) =>
  name.endsWith(".d.ts"),
)) {
  const path = "dist/" + file;
  write(path, read(path, "utf8").replaceAll('.ts"', '.js"'));
}
const args = process.argv.slice(2);
execFileSync(
  process.execPath,
  [
    "dist/cli.js",
    args.includes("--sheet") ? "sheet" : "pose",
    ...args.filter((a) => a !== "--sheet"),
  ],
  { stdio: "inherit" },
);
