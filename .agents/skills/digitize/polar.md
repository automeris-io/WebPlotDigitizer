# Polar charts

## Axes

Give the origin plus two points `[px, py, r, theta]` at different radii. Angles are in degrees
when `degrees` is true; `clockwise` says which way angles grow; `rLog` for a log radius.

```json
{"name": "Pattern", "type": "polar", "degrees": true, "clockwise": false, "rLog": false,
 "calibration": {"origin": [400, 430], "p1": [464, 430, 0.2, 0], "p2": [400, 110, 1.0, 90]},
 "checks": [{"px": [720, 430], "r": 1.0, "theta": 0}]}
```

- Find the origin as the centre of the radial grid circles: read the leftmost and rightmost
  (or top and bottom) points of one circle from a `grid` view and take the midpoint.
- Put p1 and p2 on labelled rings, at labelled angles.

## Extraction

- `averaging-window` works for curves; add `"circles": [[cx, cy, r]]` to `extract` to keep
  only pixels inside the plot circle, away from the angle labels.
- Sort the result with `"sort": "theta"` so the curve goes round in order.
