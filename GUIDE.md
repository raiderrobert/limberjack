# Add a pose

Start with `example.json`. Add a key under `poses`, for example:

```json
"look up": {
  "side": "right",
  "angles": {"body": -4, "head": -18, "arm": 65, "elbow": -40, "hand": 12},
  "items": [],
  "face": "bright"
}
```

Angles are clockwise degrees relative to the parent. Omitted joints use zero. A face is optional: omit it to keep the current expression. A move is a list of [pose name, milliseconds to reach it] pairs. It starts from the current pose. Use the current sample as the first argument after the design in `mix` or `move` to interrupt playback.

Run `pnpm exec playwright install chromium --only-shell` once. Then run `pnpm sheet example.json dist`. A bad reference, detached pivot or impossible angle stops the build. Check `dist/sheet.png` for unwanted overlaps; the checker cannot tell whether a gesture reads well.

## Design

Use `character.schema.json` for field types. The build and editor also check relationships. Order matters: list the body first, then parents before children. The first pose opens with its saved face or the first listed face. The checker flags shapes whose bounding boxes are separated by more than three drawing units within a part, and parts with no visible shape center inside the frame. It does not check for occlusion or every clipped edge.

- Coordinates start at the center of a square of width `span`. Right and down are positive. Author facing right. Left reflects the whole drawing.
- A part's `at` is its pivot on the parent. Paint over the pivot on both parts. Higher layers draw later. Limits must include zero.
- Shapes are [palette key, x, y, half width, half height, optional rotation, optional radius, optional opacity]. Omit radius or use -1 for an ellipse, -2 for an upright triangle or a nonnegative radius for a box. The ninth entry can hold an SVG path string or a closed polygon of three or more [x, y] points normalized to the half sizes. Both override the primitive. Supply rotation, radius and opacity before the path. Faces add shapes to named parts.
- For a hand, set the upper and lower joints' lengths and place each next pivot at [parent length, 0]. A prop attaches at [0, 0] on the hand. List active props and optional clothing (`wear`) in `items`. Use ordinary joints for permanent clothes. Give a hand optional `front` shapes for fingers. A held prop paints after the palm and before the fingers, regardless of the prop’s layer.
- Set `"upright": true` on a prop to keep it level. Its angle now means tilt from horizontal, not rotation relative to the hand. The wrist turns within its limits, then the prop turns about the grip. For a deliberate tilt, give the prop limits such as `[-30, 30]` and put `"letter": 15` in the pose’s angles. Facing left mirrors the tilt. The wrist switches to or from this grip as soon as the prop appears or disappears, halfway through a mix. For a seamless handoff, match the empty hand’s angle to the grip at the switch. Omit the flag for tools that turn with the hand.
- A pose can list part names under `hidden` to skip their artwork and hit areas, for example legs behind a desk. Their pivots and children still work. Visibility switches halfway through a transition, like clothing.
- Use `held(design, pose, handId)` to find a prop and `hit(design, pose, faceName, x, y)` to find the top painted part in drawing coordinates. The runtime expects validated files. Call draw only when something changes. With reduced motion, draw a single pose instead of scheduling frames.

## Draw curves

```json
[
  ["coat", 0, 0, 24, 16, 0, -1, 1, "M-24 0 Q0 -30 24 0 C15 19 -15 19 -24 0Z"],
  ["ink", 12, 8, 12, 7, 0, -1, 1, "M-9 0 Q0 9 9 0", {"width": 3, "cap": "round"}]
]
```

SVG coordinates are local drawing units, with the origin at the shape center. Fit the path, including half the line width, inside the half sizes. Use M, L, H, V, Q, T, C, S, A and Z, absolute or relative. Close every filled subpath with Z. Fills use even-odd winding. For a line, supply a positive width. Use one open subpath for flat ends. Round strokes can contain multiple subpaths or close with Z. Joins are round. Caps are `round` (default) or `flat`. The optional `view` pair preserves the original half sizes when the editor stretches a path. WebGL and hit tests flatten curves at runtime; the drawing list keeps curves but no longer promises the original spelling. The runtime uses the MIT-licensed svgpath parser and arc converter.

## Draw into your own picture

```ts
import { drawing, type Design, type Pose } from "limberjack/drawing"

function paintOn(ctx: CanvasRenderingContext2D, d: Design, pose: Pose) {
  for (const s of drawing(d, pose, "joy")) {
    ctx.save()
    ctx.transform(...s.transform)
    ctx.globalAlpha *= s.opacity
    ctx.fillStyle = ctx.strokeStyle = d.colors[s.color]
    const path = new Path2D(s.path)
    if (s.line) {
      ctx.lineWidth = s.line.width
      ctx.lineCap = s.line.cap === "flat" ? "butt" : "round"
      ctx.lineJoin = "round"
      ctx.stroke(path)
    } else ctx.fill(path, "evenodd")
    ctx.restore()
  }
}
```

Translate to the character center and scale by desired width divided by `d.span` before calling. Draw foreground objects after the loop. The function itself needs no browser, canvas or WebGL. It reads a validated design and never writes to it. Treat the returned data as read-only.

The stable contract across compatible releases is back-to-front order, `id` (part or prop), `path` (local SVG data), optional `line` (otherwise fill), `color` (palette key), `opacity`, `material` (settings or an empty object), and `transform` in Canvas order [a,b,c,d,e,f]. A point maps to [ax+cy+e, bx+dy+f]. The matrix includes facing, rotation, translation and path scaling. Do not mirror a second time. Shape counts, generated path spelling and the renderer’s extra `shape` data are not stable. The example paints flat colors; use `material` for your own brush.

### Upload paths once

```ts
import { paths, drawing } from "limberjack/drawing"

const catalog = new Map(paths(d).map(path => [path, new Path2D(path)]))
for (const item of drawing(d, pose, "joy")) {
  const geometry = catalog.get(item.path)!
}
```

For one unchanged design, every path from `drawing` belongs to `paths(d)`, even during a move, blend or change of direction. The list includes clothing, fingers, props and expressions that are not visible yet. Use the string as the key, not its index. A frame may show or hide shapes and change transforms and opacity. Rebuild the catalog after editing the design.

As of 0.3, paths use absolute M, L, H, V, C, Q and Z only. Relative commands and smooth curves expand to explicit coordinates. Arcs, including ellipse and rounded box corners, become cubic approximations. Save the design, not the returned paths, to keep the original commands. The sheet command warns about flat caps and compares even-odd and nonzero fills on a 600 px raster. Tiny differences can escape this check.

## Combine eyes and mouths

Keep the named `faces` maps for shared details. In `expressions`, give each eye and mouth style its own map of part names to shapes. Each entry of `named` supplies weights for one face. See `example.json`. Weights must be nonnegative and add up to one per channel. Layers crossfade; paths do not have to match. Give a pupil or beak a tenth entry such as `{"gaze":[3,2]}` to allow three units horizontally and two vertically. Use null for the ninth entry on primitives.

```ts
import { drawing, expression, blend } from "limberjack/drawing"

const bright = expression(d, "bright")
const smile = expression(d, "joy")
const mix = blend(bright, { ...bright, mouth: smile.mouth, gaze: [-1, 0] }, 0.6)
const shapes = drawing(d, pose, mix)
```

A gaze of [0,0] looks ahead. Values from −1 to 1 move left to right and up to down in the head’s frame, accounting for mirroring. Pass the same expression to draw or hit. A pose’s `expression` overrides a named combination. Passing an expression directly overrides both. In the editor, Y cycles eyes and M cycles mouths. Sliders blend adjacent choices. J/I/L/K look left/up/right/down and U centers. Save keeps the combination on the pose. The sheet includes all named faces and all eye/mouth combinations on both backgrounds. Large sets continue in sheet-2.png and subsequent files.

To turn a group, put `"look": {"turn": [-6, 6], "slide": [-1, 1]}` on its parent part. The two entries give the negative and positive limits in degrees and drawing units. The part rotates at its pivot, then slides along its rotated x axis. Children follow. Left and up use the negative end when facing right, right and down the positive end. Mirroring reverses horizontal input. Diagonal input adds the two components and clamps to one. Leave `gaze` off individual shapes for fixed pupils. Set `expressions.mouthFirst` to draw mouths before eyes.

Keep look off the hand and its one or two reach links. For a moving ancestor pass the same face to `reach(d, pose, id, x, y, face)` as to drawing.

A hand with `hinge: true` reaches by rotating its parent, without an elbow. Its nonzero `at` gives the grip offset. Use `floating: true` for separately anchored artwork that need not touch its pivot or form a connected silhouette. Props still attach at the hand point. A pose can set `frame: [scaleX, scaleY, offsetX, offsetY]` to scale and place the whole drawing before it is mirrored. This is a drawing transform, not a change to the scene collision body. Materials can set `glow` for a radial falloff or `grainOnly` for sparse color over the layer below, both from 0 to 1.

## Change a pose

Open `pose.html` and pick a pose. Drag a hand, head or body, or change the face, gaze or direction. The pose name now says “changed.”

- **Save** (S) updates that pose and its thumbnail. To put the previous pose back, click **Undo** or press Z, Cmd+Z or Ctrl+Z.
- **Save as…** (Shift+S) makes a new pose. If the name already exists, the page asks before replacing it.
- **Export JSON** downloads the saved poses and any palette or proportion changes. Save your pose before exporting. The page keeps the file’s original formatting so you can see what changed in a diff.

Replacing a pose keeps the destination’s frame, hidden parts and custom fields. The editor accepts extra pose fields, so check the spelling of optional keys if they have no effect.

Save only changes the design in the open page. Keep the downloaded JSON and use **Open JSON** to resume work later.

## Edit the design

The two sliders scale the selected shape or part relative to its size when selected. A whole-part edit scales its pivot offsets to children, its face details and its fingers. Scaling a segment’s width changes its reach. Invalid edits leave the last valid design in place. Press P to focus the part menu. Colors are ordered by how often their shapes appear across poses.

Use `materials` to change the shading for a palette key. For example, `"materials": {"coat": {"speckle": 0.4, "flat": 0.8, "facet": 0.05}}`. Speckle and flatness range from 0 to 1. Facet ranges from −1 to 1 and sets the contrast and direction of a diagonal split. Set `softness` to blend across that split. For fine grain near the edge try `"grainSize": 0.0025, "grainReach": 0.2` alongside a nonzero `speckle`. Size is a fraction of the canvas width. Reach measures inward from the outline in normalized shape coordinates. These three optional settings take numbers greater than 0 and at most 1. Omit them for the original shading.

## Connect Sceneweave

The optional `limberjack/scene` module takes a Sceneweave 0.6.0 world. Create an upright piece in character mode and a loose dynamic piece. Size the collision bodies to fit the torso and the carried object without overlap. Use the same units as the scene for the square drawing size.

```js
import { actor } from 'limberjack/scene'

const bird = actor(world, 'bird', design, {
  size: 320, pose: 'rest', face: 'bright',
  onEvent(event) {
    if (event.type === 'tap' && event.part === 'head') bird.to('wave', 15)
    if (event.type === 'give') bird.to('delivery')
    if (event.type === 'take') bird.to('rest')
  }
})
```

Call `bird.tap(x, y)` or `bird.pick(x, y)` with scene coordinates. During a drag, use `world.drag(x, y)` and finish with `bird.drop()` or `bird.cancel()`. The app decides how to react to pick, drop, tap, give and take events.

Call `bird.give('mail', 'letter')` to bind the scene piece to the prop. Only explicit handoffs count: switching poses doesn't create or discard cargo. While `bird.holding('hand')` returns the piece ID, skip drawing the loose piece. Call `bird.take('hand')` to release it under gravity. Take back all items before removing a character.

After each `world.step()`, call `bird.update()` for each actor. Draw `bird.pose` with `bird.face` centered on `bird.body`. Keep stepping while the world or an actor is active. Restart your frame loop on input. Durations are in ticks; pass zero for a still. See [the demo](demo.ts) for two actors on one canvas.
