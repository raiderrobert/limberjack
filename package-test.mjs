import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  cpSync,
  writeFileSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { chromium } from "playwright";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { build, preview } from "vite";
const cwd = mkdtempSync(join(tmpdir(), "limberjack-"));
const pnpm = (...args) => execFileSync("pnpm", args, { cwd, stdio: "inherit" });
try {
  writeFileSync(
    join(cwd, "package.json"),
    JSON.stringify({ name: "consumer", private: true, type: "module" }),
  );
  pnpm("add", "--ignore-scripts", resolve(process.argv[2]));
  cpSync("examples/vite", cwd, { recursive: true });
  writeFileSync(
    join(cwd, "drawing.ts"),
    `import {drawing,type Design,type DrawShape} from "limberjack/drawing"
export function brush(d:Design):DrawShape[]{return drawing(d,d.poses.rest,"joy")}`,
  );
  execFileSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `import {drawing} from "limberjack/drawing"
  import d from "limberjack/example.json" with {type:"json"}
  if(!drawing(d,d.poses.delivery,"joy").some(s=>s.line))throw Error("missing stroke")`,
    ],
    { cwd },
  );
  writeFileSync(
    join(cwd, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        target: "ES2023",
        module: "ESNext",
        moduleResolution: "bundler",
        resolveJsonModule: true,
        strict: true,
        noEmit: true,
        types: [],
      },
    }),
  );
  execFileSync(resolve("node_modules/.bin/tsc"), ["--noEmit"], {
    cwd,
    stdio: "inherit",
  });
  pnpm("exec", "limberjack", "pose");
  pnpm(
    "exec",
    "limberjack",
    "sheet",
    "node_modules/limberjack/example.json",
    "proof",
  );
  assert.ok(readFileSync(join(cwd, "proof/sheet.png")).length > 10000);
  await build({ root: cwd, build: { outDir: "site" } });
  const browser = await chromium.launch({
    args: ["--enable-unsafe-swiftshader"],
  });
  try {
    const page = await browser.newPage();
    await page.goto(pathToFileURL(join(cwd, "dist/pose.html")).href);
    const stage = page.locator("#stage"),
      pixels = () => stage.evaluate((c) => c.toDataURL());
    const before = await pixels();
    await page.locator("#poses button").nth(1).click();
    await page.waitForTimeout(600);
    assert.notEqual(before, await pixels());
    const server = await preview({
      root: cwd,
      build: { outDir: "site" },
      preview: { host: "127.0.0.1", port: 0 },
    });
    try {
      const scripts = [];
      page.on("request", (r) => {
        if (r.resourceType() === "script") scripts.push(r.url());
      });
      await page.goto(server.resolvedUrls.local[0]);
      const initial = scripts.length;
      await page.click("button");
      await page.waitForSelector("button:disabled");
      assert.ok(scripts.length > initial);
      console.log(
        "Tarball pose, sheet, types and lazy import passed:",
        scripts,
      );
    } finally {
      await server.close();
    }
  } finally {
    await browser.close();
  }
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
