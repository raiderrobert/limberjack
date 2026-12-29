# Limberjack

Draw a character once and pose it by moving its joints. Change the shapes, proportions or colors in one JSON file and every pose uses the new design.

![Pip, a postal bird, in nine poses](pip.png)

## Try it offline

Download the [posing page](https://github.com/raiderrobert/limberjack/releases/download/v0.4.0/pose.html) or [post room](https://github.com/raiderrobert/limberjack/releases/download/v0.4.0/post.html), then open the file in a WebGL 2 browser. No server needed.

Choose delivery and raise a hand. The letter stays level. Pick eyes and a mouth separately, blend them with the sliders or change where the bird looks.

In the editor, drag a hand to reach or drag the head or body sideways to tilt. Choose a whole part or one shape under Proportions. **Save** updates the open pose. **Save as** adds one. **Export JSON** writes the design. Press **?** for shortcuts.

In the post room, pick up either bird, tap its head, hand it the letter and take it back. The demo uses [Sceneweave](https://github.com/raiderrobert/sceneweave). The editor and character runtime work without it.

## Install from GitHub

Use Node 24 or newer and pnpm. Download the tarball and checksum from [v0.4.0](https://github.com/raiderrobert/limberjack/releases/tag/v0.4.0).

```sh
shasum -a 256 -c SHA256SUMS
pnpm add ./limberjack-0.4.0.tgz
pnpm exec limberjack pose
pnpm dlx playwright@1.66.1 install chromium --only-shell
pnpm exec limberjack sheet
```

Open `dist/pose.html` or `dist/sheet.png`. To use your own file, run `pnpm exec limberjack sheet character.json out`. The sheet shows every pose and face at 40 and 600 pixels on light and dark backgrounds.

Import `paths` and `drawing` from `limberjack/drawing` to [draw into an existing picture](GUIDE.md#draw-into-your-own-picture) without loading WebGL. [Upload the paths once](GUIDE.md#upload-paths-once) and reuse them across poses. Use [SVG paths](GUIDE.md#draw-curves) for curved outlines and strokes.

[Edit the JSON or connect a scene](GUIDE.md) · [Load a character on demand with Vite](examples/vite/main.ts)

From a checkout, run `pnpm install`, `pnpm exec playwright install chromium --only-shell`, `pnpm build`, then `pnpm test`. Run `pnpm sheet` for the full sheet.

## License

[MIT](LICENSE)
