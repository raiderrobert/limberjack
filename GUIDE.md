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
- Shapes are [palette key, x, y, half width, half height, optional rotation, optional radius, optional opacity]. Omit radius or use -1 for an ellipse, -2 for an upright triangle or a nonnegative radius for a box. A ninth entry can hold 3–16 [x, y] points in the range −1 to 1 relative to the half sizes. This closed contour replaces the primitive. Supply rotation, radius and opacity before the points. Faces add shapes to named parts.
- For a hand, set the upper and lower joints' lengths and place each next pivot at [parent length, 0]. A prop attaches at [0, 0] on the hand. List active props and optional clothing (`wear`) in `items`. Use ordinary joints for permanent clothes. Give a hand optional `front` shapes for fingers. A held prop paints after the palm and before the fingers, regardless of the prop’s layer.
- Use `held(design, pose, handId)` to find a prop and `hit(design, pose, faceName, x, y)` to find the top painted part in drawing coordinates. The runtime expects validated files. Call draw only when something changes. With reduced motion, draw a single pose instead of scheduling frames.

## Edit the design

The two sliders scale the selected shape or part relative to its size when selected. A whole-part edit scales its pivot offsets to children, its face details and its fingers. Scaling a segment’s width changes its reach. Invalid edits leave the last valid design in place. Press P to focus the part menu. Colors are ordered by how often their shapes appear across poses.

Use `materials` to change the shading for a palette key. For example, `"materials": {"coat": {"speckle": 0.4, "flat": 0.8, "facet": 0.05}}`. Speckle and flatness range from 0 to 1. Facet ranges from −1 to 1 and sets the contrast and direction of a diagonal split.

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
