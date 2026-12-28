# Limberjack

Draw a character once, then pose it by moving its joints. Change a color or a shape in one JSON file and every pose uses the new design.

![Pip, a postal bird, in nine poses](pip.png)

## Try it

[Download the posing page](https://raw.githubusercontent.com/raiderrobert/limberjack/main/pose.html) with **Save Link As**. Open the saved HTML file in a browser with WebGL 2. It works offline.

Drag a hand to reach, or drag the head or body sideways to tilt. Pick a face, try a move, or change the palette. **Save as** adds a pose. **Export JSON** saves the design to disk. Press **?** for shortcuts.

## Build your own

Use Node 24 or newer and pnpm.

```sh
pnpm install
pnpm exec playwright install chromium --only-shell
pnpm sheet
pnpm test
```

Open `dist/sheet.png` to compare every pose and face at 40 and 600 pixels on light and dark backgrounds. [Edit a character](GUIDE.md), then run `pnpm sheet character.json out` to check it and write a new sheet and posing page.

For a web page, `pnpm build` writes `dist/runtime.js` without the editor. Import `mount`, call `mount(canvas)` once, and call `draw(design, pose, faceName)` on the result when the pose changes.
