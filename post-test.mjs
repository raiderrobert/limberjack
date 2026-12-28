import { chromium } from "playwright";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
const browser = await chromium.launch({
  ...(process.env.CHROME ? { channel: "chrome" } : {}),
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1100, height: 820 },
    reducedMotion: "no-preference",
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => {
    window.framesCalled = 0;
    const old = window.requestAnimationFrame;
    window.requestAnimationFrame = function (cb) {
      window.framesCalled++;
      return old.call(window, cb);
    };
  });
  await page.goto(pathToFileURL(resolve("dist/post.html")).href);
  const r = await page.locator("canvas").boundingBox();
  const point = (x, y) => [
    r.x + (x * r.width) / 820,
    r.y + (y * r.height) / 400,
  ];
  const status = () => page.locator("output").textContent();
  const drag = async (x, y, u, v) => {
    await page.mouse.move(...point(x, y));
    await page.mouse.down();
    await page.mouse.move(...point(u, v), { steps: 12 });
    await page.mouse.up();
  };
  await page.screenshot({ path: "dist/post.png" });
  assert.deepEqual(errors, []);
  await page.mouse.click(...point(206, 206));
  assert.match(await status(), /tapped head/);
  await page.mouse.click(...point(200, 265));
  const image = () => page.locator("canvas").evaluate((c) => c.toDataURL());
  await page.waitForTimeout(380);
  const wave = await image();
  await page.waitForTimeout(1050);
  assert.ok(wave !== (await image()));
  await page.mouse.move(...point(196, 250));
  await page.mouse.down();
  await page.mouse.move(...point(212, 219));
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await page.mouse.up();
  assert.match(await status(), /dropped/);
  await page.click("#reset");
  await drag(196, 250, 280, 160);
  assert.match(await status(), /dropped/);
  await page.click("#reset");
  await drag(412, 342, 598, 253);
  assert.match(await status(), /Kit.*received/);
  await page.waitForTimeout(700);
  await page.click("#take");
  assert.match(await status(), /Kit.*returned/);
  await page.click("#give");
  assert.match(await status(), /Pip.*received/);
  await page.waitForTimeout(600);
  await page.screenshot({ path: "dist/mail.png" });
  await page.mouse.click(...point(248, 252));
  assert.match(await status(), /Pip.*returned/);
  await page.waitForTimeout(3200);
  const count = () => page.evaluate(() => window.framesCalled);
  const before = await count();
  await page.waitForTimeout(300);
  assert.equal(await count(), before);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForTimeout(150);
  const still = await count();
  await page.mouse.click(...point(206, 206));
  assert.match(await status(), /head/);
  await page.click("#give");
  await page.click("#take");
  assert.equal(await count(), still);
  assert.deepEqual(errors, []);
  console.log("Scene controls, idle and still mode passed");
} finally {
  await browser.close();
}
