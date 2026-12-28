import { chromium } from "playwright";
import assert from "node:assert/strict";
import { readFileSync as read } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { validate } from "./check.ts";
import { world, hit, paint } from "./rig.ts";
const [file = "example.json", dir = "dist"] = process.argv.slice(2);
const d = validate(JSON.parse(read(file, "utf8")));
const browser = await chromium.launch({
  ...(process.env.CHROME ? { channel: "chrome" } : {}),
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({
    reducedMotion: "reduce",
    viewport: { width: 1360, height: 900 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(5000);
  await page.addInitScript(() => {
    window.calls = [0, 0, 0];
    for (const [i, [obj, key]] of [
      [WebGL2RenderingContext.prototype, "drawArraysInstanced"],
      [window, "requestAnimationFrame"],
      [window, "setTimeout"],
    ].entries()) {
      const orig = obj[key];
      obj[key] = function (...args) {
        window.calls[i]++;
        return orig.apply(this, args);
      };
    }
  });
  await page.goto(pathToFileURL(resolve(dir, "pose.html")).href);
  const click = (s) => page.locator(s).click(),
    status = () => page.locator("#status").textContent();
  const pixels = () => page.locator("#stage").evaluate((c) => c.toDataURL());
  const changed = async (fn) => {
    const before = await pixels();
    await fn();
    assert.ok(before !== (await pixels()), String(fn));
  };
  await page.waitForSelector("#poses button");
  await page.screenshot({ path: dir + "/studio.png" });
  for (const id of ["poses", "faces", "sides"]) {
    for (const b of await page.locator("#" + id + " button").all()) {
      if ((await b.getAttribute("aria-pressed")) === "true") continue;
      await changed(() => b.click());
    }
  }
  const pick = async (k) =>
    page.getByRole("button", { name: k, exact: true }).first().click();
  await pick(Object.keys(d.poses)[0]);
  if (Object.keys(d.moves).length) {
    const frames = await page.evaluate(() => window.calls[1]);
    await click("#moves button:first-child");
    assert.equal(await page.evaluate(() => window.calls[1]), frames);
  }
  await page.emulateMedia({ reducedMotion: "no-preference" });
  for (const k in d.moves) {
    await click('#moves button:text-is("' + k + '")');
    assert.equal(await status(), "Playing " + k);
    await page.waitForFunction(
      () =>
        !document.querySelector("#status").textContent.startsWith("Playing"),
      null,
      { timeout: d.moves[k].reduce((n, [, t]) => n + t, 5000) },
    );
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
  const idle = () => page.evaluate(() => window.calls);
  const counts = await idle();
  await page.waitForTimeout(250);
  assert.deepEqual(await idle(), counts);
  await pick(Object.keys(d.poses)[0]);
  const rect = await page.locator("#stage").boundingBox();
  const p = Object.values(d.poses)[0],
    w = world(d, p);
  for (const role of ["hand", "head", "body"]) {
    const id = Object.keys(d.parts).find((k) => d.parts[k].role === role),
      t = w[id];
    if (!t || (role !== "hand" && d.parts[id].limits.every((n) => n === 0)))
      continue;
    const face = await page.locator("#faces [aria-pressed=true]").textContent();
    const candidate = [
      t,
      ...paint(d, p, face)
        .filter((item) => item.id === id)
        .map((item) => item.t),
    ]
      .map(({ x, y }) => ({ x: p.side === "left" ? -x : x, y }))
      .find(({ x, y }) => {
        let k = hit(d, p, face, x, y);
        while (k && !["body", "head", "hand"].includes(d.parts[k].role))
          k = d.parts[k].parent;
        return k === id;
      });
    assert.ok(candidate, "No clickable point found for " + id);
    const x = rect.x + rect.width * (0.5 + candidate.x / d.span),
      y = rect.y + rect.height * (0.5 + candidate.y / d.span);
    await changed(async () => {
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x - 32, y + 19, { steps: 4 });
      await page.mouse.up();
    });
    assert.equal(await status(), "Editing " + id);
    await click("#undo");
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.keyboard.press("z");
    await page.mouse.move(x + 20, y + 20);
    await page.mouse.up();
    assert.equal(await status(), "Undid change");
  }
  const thumbs = () =>
    page
      .locator("#poses canvas")
      .evaluateAll((nodes) => nodes.map((c) => c.toDataURL()));
  const initialThumbs = await thumbs();
  await page.selectOption("#part", "head");
  await page.focus("#width");
  await page.keyboard.press("ArrowRight");
  const scaled = await thumbs();
  assert.ok(scaled.every((s, i) => s !== initialThumbs[i]));
  await click("#undo");
  assert.deepEqual(await thumbs(), initialThumbs);
  await page.selectOption("#part", "head");
  await page.selectOption("#shape", "0");
  await changed(async () => {
    await page.focus("#height");
    await page.keyboard.press("ArrowRight");
  });
  await click("#undo");
  await page.selectOption("#part", "arm");
  await changed(async () => {
    await page.focus("#width");
    await page.keyboard.press("ArrowRight");
  });
  await click("#undo");
  assert.ok(
    await page
      .locator("#poses button")
      .evaluateAll((nodes) =>
        nodes.every(
          (b) =>
            b.scrollWidth <= b.clientWidth + 1 &&
            b.scrollHeight <= b.clientHeight + 1,
        ),
      ),
  );
  await click("#theme");
  assert.equal(await page.locator("body").getAttribute("class"), "dark");
  await page.keyboard.press("d");
  await click("#keys");
  await click("#help button");
  await page.keyboard.press("?");
  await page.keyboard.press("Escape");
  for (const input of await page.locator("[type=color]").all()) {
    await input.evaluate((i) => {
      i.value = "#609eee";
      i.dispatchEvent(new Event("input"));
      i.dispatchEvent(new Event("change"));
    });
    assert.match(await status(), /609eee/);
  }
  page.once("dialog", (dialog) => dialog.accept("New pose"));
  await click("#save");
  assert.match(await status(), /^New pose/);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    click("#export"),
  ]);
  const updated = validate(JSON.parse(read(await download.path(), "utf8")));
  assert.ok(updated.poses["New pose"]);
  assert.ok(Object.values(updated.colors).every((c) => c === "#609eee"));
  await click("#undo");
  assert.equal(await page.getByText("New pose", { exact: true }).count(), 0);
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    click("#open"),
  ]);
  await chooser.setFiles(resolve(file));
  await page.waitForFunction(
    () => !document.querySelector("#status").textContent.includes("Undid"),
  );
  await page.emulateMedia({ reducedMotion: "no-preference" });
  if (Object.keys(d.faces).length > 1) {
    const lastFace = Object.keys(d.faces).at(-1),
      test = structuredClone(d);
    test.poses.testPose = { ...p, face: lastFace };
    test.moves.testMove = [["testPose", 180]];
    await page.locator("#file").setInputFiles({
      name: "test.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(test)),
    });
    await click('#moves button:text-is("testMove")');
    await page.waitForFunction(
      (face) =>
        document.querySelector("#faces [aria-pressed=true]").textContent ===
        face,
      lastFace,
    );
    await page.locator("#file").setInputFiles(resolve(file));
    await page.waitForSelector('#moves button:text-is("testMove")', {
      state: "detached",
    });
  }
  await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(70);
  await page.keyboard.press("ArrowLeft");
  await page.waitForTimeout(480);
  await page.keyboard.press("f");
  await page.keyboard.press("r");
  await page.keyboard.press("1");
  await page.waitForTimeout(90);
  if (Object.keys(d.moves).length) {
    await click("#faces button:first-child");
    assert.match(await status(), /^Unsaved pose/);
  }
  await page.keyboard.press("z");
  await page.keyboard.press("c");
  assert.equal(await page.evaluate(() => document.activeElement.type), "color");
  assert.deepEqual(errors, []);
  await page.goto("about:blank");
  await page.evaluate(async (source) => {
    window.L = await import("data:text/javascript;base64," + source);
  }, read("dist/runtime.js").toString("base64"));
  const mirrored = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = c.height = 200;
    const renderer = L.mount(c);
    const gl = c.getContext("webgl2");
    const probe = document.createElement("canvas");
    probe.width = probe.height = 200;
    const g = probe.getContext("2d");
    const d = {
      span: 200,
      colors: { coat: "#888888" },
      materials: { coat: { facet: 0.4, flat: 1 } },
      faces: { neutral: {} },
      parts: {
        body: {
          at: [0, 0],
          layer: 0,
          role: "body",
          limits: [0, 0],
          shapes: [
            [
              "coat",
              0,
              0,
              80,
              80,
              0,
              -1,
              1,
              [
                [-1, -1],
                [1, -1],
                [1, 0.5],
                [-1, 1],
              ],
            ],
          ],
        },
      },
    };
    const values = [];
    for (const side of ["right", "left"]) {
      renderer.draw(d, { side, items: [], angles: {} }, "neutral");
      g.clearRect(0, 0, 200, 200);
      g.drawImage(c, 0, 0);
      values.push([
        g.getImageData(side === "right" ? 102 : 97, 148, 1, 1).data[0],
        g.getImageData(side === "right" ? 162 : 37, 164, 1, 1).data[3],
      ]);
    }
    renderer.dispose();
    return values;
  });
  assert.equal(mirrored[0][1], 0);
  assert.deepEqual(mirrored[0], mirrored[1]);
  assert.ok(mirrored[0][0] > 0 && mirrored[0][0] < 120);
  const result = await page.evaluate(async (d) => {
    const all = Array.from({ length: 3 }, () => {
      const c = document.createElement("canvas");
      c.width = c.height = 300;
      document.body.append(c);
      return L.mount(c);
    });
    const now = () => new Promise((resolve) => requestAnimationFrame(resolve));
    const sample = async (t) => {
      for (const [i, r] of all.entries())
        r.draw(
          d,
          Object.keys(d.moves).length
            ? L.move(
                d,
                Object.values(d.poses)[0],
                d.moves.walk ? "walk" : Object.keys(d.moves)[0],
                (t + i * 300) % 1500,
              )
            : Object.values(d.poses)[0],
          Object.keys(d.faces)[0],
        );
    };
    for (let i = 0; i < 15; i++) await sample(await now());
    const start = await now();
    let end = start;
    for (let i = 0; i < 180; i++) {
      end = await now();
      await sample(end);
    }
    const fps = 180000 / (end - start);
    const gl = document.querySelector("canvas").getContext("webgl2"),
      ext = gl.getExtension("WEBGL_debug_renderer_info");
    return {
      fps,
      renderer: ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL),
    };
  }, d);
  console.log(
    "Three 300px canvases",
    result,
    "idle counters unchanged",
    counts,
  );
} finally {
  await browser.close();
}
