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
  const exported = async () => {
    await page.waitForTimeout(125);
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      click("#export"),
    ]);
    return read(await download.path(), "utf8");
  };
  const source = read(file, "utf8");
  assert.equal(await exported(), source);
  const first = Object.keys(d.poses)[0];
  const saved = async () =>
    JSON.parse((await exported()).replace(/^\uFEFF/, "")).poses[first];
  if (file === "example.json") {
    const original = await pixels();
    const thumb = () =>
      page
        .locator("#poses canvas")
        .first()
        .evaluate((c) => c.toDataURL());
    const start = await thumb();
    for (const [index, undo] of ["z", "Meta+z", "Control+z", null].entries()) {
      await page.selectOption("#mouth", "open");
      assert.equal(await page.textContent("#current"), "rest, changed");
      if (index) await page.keyboard.press("s");
      else await click("#save");
      assert.deepEqual((await saved()).expression.mouth, { open: 1 });
      assert.notEqual(await thumb(), start);
      if (undo) await page.keyboard.press(undo);
      else await click("#undo");
      assert.ok((await pixels()) === original && (await thumb()) === start);
      assert.equal(await exported(), source);
    }
    for (const [key, get] of [
      ["f", (p) => p.face],
      ["r", (p) => p.side],
      ["y", (p) => p.expression?.eyes],
      ["j", (p) => p.expression?.gaze],
      ["eyesMix", (p) => p.expression?.eyes],
      ["mouthMix", (p) => p.expression?.mouth],
    ]) {
      if (key.length === 1) await page.keyboard.press(key);
      else
        await page.locator("#" + key).evaluate((i) => {
          i.value = "50";
          i.dispatchEvent(new Event("input"));
          i.dispatchEvent(new Event("change"));
        });
      await click("#save");
      assert.notDeepEqual(get(await saved()), get(d.poses[first]), key);
      await click("#undo");
      assert.equal(await exported(), source);
    }
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.keyboard.press("f");
    await page.selectOption("#eyes", "sleepy");
    await click('#moves button:text-is("wave")');
    assert.equal(await page.textContent("#current"), "rest");
    await page.waitForFunction(() => !document.querySelector("#save").disabled);
    await click('#faces button:text-is("joy")');
    await click("#save");
    assert.equal((await saved()).face, "joy");
    await click("#undo");
    await page.evaluate(() => {
      document.querySelectorAll("#poses button")[1].click();
      const slider = document.querySelector("#mouthMix");
      slider.value = "50";
      slider.dispatchEvent(new Event("input"));
      slider.dispatchEvent(new Event("change"));
    });
    assert.equal(
      await page.textContent("#poses [aria-pressed=true]"),
      "delivery",
    );
    await page.keyboard.press("ArrowLeft");
    await page.waitForFunction(() => !document.querySelector("#save").disabled);
    await page.keyboard.press("ArrowRight");
    page.once("dialog", (dialog) => dialog.accept("Transition"));
    await page.keyboard.press("Shift+s");
    assert.deepEqual(
      JSON.parse(await exported()).poses.Transition.angles,
      d.poses.delivery.angles,
    );
    await page.emulateMedia({ reducedMotion: "reduce" });
    const input = structuredClone(d);
    Object.assign(input.poses.rest, {
      frame: [1, 1, 0, 0],
      hidden: ["foot"],
      extra: 'quoted "猫" {}',
    });
    const opened =
      "\ufeff" + JSON.stringify(input, null, "\t").replaceAll("\n", "\r\n");
    await page.locator("#file").setInputFiles({
      name: "test.json",
      mimeType: "application/json",
      buffer: Buffer.from(opened),
    });
    await page.waitForFunction(
      () =>
        !document.querySelector("#status").textContent.startsWith("Exported"),
    );
    assert.equal(await exported(), opened);
    await page.keyboard.press("r");
    for (const replace of [false, true]) {
      page.once("dialog", (dialog) => {
        page.once("dialog", (confirmation) =>
          replace ? confirmation.accept() : confirmation.dismiss(),
        );
        return dialog.accept(first);
      });
      await page.keyboard.press("Shift+s");
      assert.deepEqual(await saved(), {
        ...input.poses.rest,
        side: replace ? "left" : "right",
      });
    }
    await click("#undo");
    assert.equal(await exported(), opened);
    await click('#poses button:text-is("wave")');
    page.once("dialog", (dialog) => {
      page.once("dialog", (confirm) => confirm.accept());
      return dialog.accept("rest");
    });
    await click("#saveAs");
    const replaced = await saved();
    for (const k of ["frame", "hidden", "extra"])
      assert.deepEqual(replaced[k], input.poses.rest[k]);
    assert.deepEqual(replaced.angles, input.poses.wave.angles);
    await page.reload();
    await page.waitForSelector("#poses button");
  }
  if (d.expressions) {
    for (const key of ["y", "m", "j", "u", "i", "u", "l", "u", "k", "u"])
      await changed(() => page.keyboard.press(key));
    for (const k of ["eyes", "mouth"]) {
      const slider = page.locator("#" + k + "Mix");
      await changed(() =>
        slider.evaluate((s) => {
          s.value = "50";
          s.dispatchEvent(new Event("input"));
          s.dispatchEvent(new Event("change"));
        }),
      );
      assert.match(await slider.getAttribute("aria-valuetext"), /50%/);
    }
    await click("#faces button:first-child");
  }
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
    const original = await pixels();
    for (const key of ["Meta+z", "Control+z"]) {
      await changed(async () => {
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x - 32, y + 19, { steps: 4 });
        await page.mouse.up();
      });
      assert.equal(await status(), "Editing " + id);
      if (key === "Meta+z") {
        await page.keyboard.press("s");
        assert.notDeepEqual((await saved()).angles, p.angles);
      }
      await page.keyboard.press(key);
      assert.equal(await status(), "Undid change", key);
      assert.equal((await pixels()) === original, true, key);
    }
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.keyboard.press("z");
    await page.mouse.move(x + 20, y + 20);
    await page.mouse.up();
    assert.equal(await status(), "Undid change");
  }
  const unhandled = await page.evaluate(() => {
    const field = document.createElement("input");
    document.body.append(field);
    const checks = [];
    for (const modifier of ["metaKey", "ctrlKey"]) {
      for (const key of ["s", "r", "c", "z"]) {
        const target = key === "z" ? field : document.body;
        target.focus();
        checks.push(
          target.dispatchEvent(
            new KeyboardEvent("keydown", {
              key,
              [modifier]: true,
              bubbles: true,
              cancelable: true,
            }),
          ),
        );
      }
    }
    field.remove();
    return checks;
  });
  assert.ok(unhandled.every(Boolean));
  assert.equal(await status(), "Undid change");
  const thumbs = () =>
    page
      .locator("#poses canvas")
      .evaluateAll((nodes) => nodes.map((c) => c.toDataURL()));
  const initialThumbs = await thumbs();
  await page.selectOption("#part", "head");
  await page.focus("#width");
  await page.keyboard.press("ArrowRight");
  assert.notDeepEqual(JSON.parse(await exported()).parts.head, d.parts.head);
  const scaled = await thumbs();
  assert.ok(
    scaled.every((s, i) =>
      Object.values(d.poses)[i].hidden?.includes("head")
        ? s === initialThumbs[i]
        : s !== initialThumbs[i],
    ),
  );
  await click("#undo");
  assert.deepEqual(await thumbs(), initialThumbs);
  await page.focus("#width");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowLeft");
  assert.equal(await exported(), source);
  await page.selectOption("#part", "head");
  await page.selectOption("#shape", "0");
  await changed(async () => {
    await page.focus("#height");
    await page.keyboard.press("ArrowRight");
  });
  assert.notDeepEqual(
    JSON.parse(await exported()).parts.head.shapes[0],
    d.parts.head.shapes[0],
  );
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
  await click("#saveAs");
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
    const shape = d.parts.body.shapes[0];
    const render = (size, reach, round) => {
      shape[8] = round
        ? "M-80 -55 Q-80 -80 -55 -80 H55 Q80 -80 80 -55 V40 L-80 80Z"
        : [
            [-1, -1],
            [1, -1],
            [1, 0.5],
            [-1, 1],
          ];
      d.materials.coat = {
        flat: 1,
        speckle: 1,
        grainSize: size,
        grainReach: reach,
      };
      renderer.draw(d, { side: "right", items: [], angles: {} }, "neutral");
      g.clearRect(0, 0, 200, 200);
      g.drawImage(c, 0, 0);
      const data = g.getImageData(0, 0, 200, 200).data;
      let changes = 0,
        inner = 0;
      for (let y = 100; y < 138; y++)
        for (let x = 105; x < 176; x++) {
          const i = 4 * (200 * y + x);
          if (data[i] < 95 !== data[i - 4] < 95) changes++;
          if (x < 150 && data[i] < 95) inner++;
        }
      return { corner: data[4 * (24 * 200 + 24) + 3], changes, inner };
    };
    const fine = render(0.005, 0.8, 1),
      coarse = render(0.04, 0.8, 0),
      rim = render(0.005, 0.12, 1);
    if (!(
      fine.corner === 0 &&
      coarse.corner === 255 &&
      fine.changes > coarse.changes &&
      fine.inner > rim.inner
    ))
      throw Error(JSON.stringify({ fine, coarse, rim }));
    for (const r of [-2, 80]) {
      d.parts.body.shapes = [["coat", 0, 0, 80, 80, 0, r]];
      const sample = () => {
        renderer.draw(d, { side: "right", items: [], angles: {} }, "neutral");
        g.clearRect(0, 0, 200, 200);
        g.drawImage(c, 0, 0);
        const bytes = g.getImageData(0, 0, 200, 200).data;
        let dark = 0;
        for (let y = 100; y < 170; y++)
          for (let x = 105; x < 173; x++) {
            const dist =
              r === -2
                ? 40 + (y - 100) * 0.5 - (x - 100)
                : 80 - Math.hypot(x - 100, y - 100);
            const i = 4 * (200 * y + x);
            if (
              dist > 1 &&
              dist < 6 &&
              x < 165 &&
              y < 165 &&
              bytes[i + 3] === 255 &&
              bytes[i] < 95
            )
              dark++;
          }
        return dark;
      };
      d.materials.coat.grainReach = 0.12;
      if (sample() < 8) throw Error("No grain near edge: " + r);
    }
    d.materials.coat = { flat: 1 };
    d.parts.body.shapes = [
      ["coat", 0, 0, 10, 60, 0, -1, 1, "M0 0H1V50", { width: 6, cap: "flat" }],
    ];
    renderer.draw(d, { side: "right", items: [], angles: {} }, "neutral");
    g.clearRect(0, 0, 200, 200);
    g.drawImage(c, 0, 0);
    if (
      g.getImageData(99, 125, 1, 1).data[3] < 240 ||
      g.getImageData(101, 151, 1, 1).data[3] > 10
    )
      throw Error("Incorrect flat stroke clipping");
    renderer.dispose();
    return values;
  });
  assert.equal(mirrored[0][1], 0);
  assert.deepEqual(mirrored[0], mirrored[1]);
  assert.ok(mirrored[0][0] > 0 && mirrored[0][0] < 120);
  const diffs = await page.evaluate(
    async ({ design, source }) => {
      const { drawing } = await import("data:text/javascript;base64," + source);
      const web = document.createElement("canvas"),
        canvas = document.createElement("canvas"),
        copy = document.createElement("canvas");
      const renderer = L.mount(web),
        g = canvas.getContext("2d"),
        ctx = copy.getContext("2d");
      const result = {};
      for (const size of [35, 600]) {
        let worst = 0;
        for (const node of [web, canvas, copy]) node.width = node.height = size;
        for (const pose of Object.values(design.poses).slice(0, 4))
          for (const side of ["right", "left"])
            for (const face of Object.keys(design.faces)) {
              const p = { ...pose, side };
              renderer.draw(design, p, face);
              ctx.clearRect(0, 0, size, size);
              ctx.drawImage(web, 0, 0);
              g.clearRect(0, 0, size, size);
              g.save();
              g.translate(size / 2, size / 2);
              g.scale(size / design.span, size / design.span);
              for (const item of drawing(design, p, face)) {
                g.save();
                g.transform(...item.transform);
                g.globalAlpha = item.opacity;
                g.fillStyle = g.strokeStyle = design.colors[item.color];
                const path = new Path2D(item.path);
                if (item.line) {
                  g.lineCap = item.line.cap === "flat" ? "butt" : "round";
                  g.lineJoin = "round";
                  g.lineWidth = item.line.width;
                  g.stroke(path);
                } else g.fill(path, "evenodd");
                g.restore();
              }
              g.restore();
              const a = ctx.getImageData(0, 0, size, size).data,
                b = g.getImageData(0, 0, size, size).data;
              let diff = 0,
                area = 0;
              for (let i = 3; i < a.length; i += 4) {
                diff += Math.abs(a[i] - b[i]);
                area += Math.max(a[i], b[i]);
              }
              worst = Math.max(worst, diff / area);
            }
        result[size] = worst;
      }
      renderer.dispose();
      return result;
    },
    { design: d, source: read("dist/drawing.js").toString("base64") },
  );
  console.log("Worst Canvas 2D vs WebGL alpha error", diffs);
  assert.ok(diffs[600] < 0.025 && diffs[35] < 0.22);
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
