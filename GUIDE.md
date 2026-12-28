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
- Shapes are [palette key, x, y, half width, half height, optional rotation, optional radius, optional opacity]. Omit radius or use -1 for an ellipse, -2 for an upright triangle or a nonnegative radius for a box. Faces add shapes to named parts.
- For a hand, set the upper and lower joints' lengths and place each next pivot at [parent length, 0]. A prop attaches at [0, 0] on the hand. List active props and optional clothing (`wear`) in `items`. Use ordinary joints for permanent clothes.
- Use `held(design, pose, handId)` to find a prop and `hit(design, pose, faceName, x, y)` to find the top painted part in drawing coordinates. The runtime expects validated files. Call draw only when something changes. With reduced motion, draw a single pose instead of scheduling frames.
