# Polar charts

## Axes

Give the origin plus two points `[px, py, r, theta]` at different radii. Angles are in degrees
when `degrees` is true; `clockwise` says which way angles grow; `rLog` for a log radius.

```json
{"name": "Pattern", "type": "polar", "degrees": true, "clockwise": false, "rLog": false,
 "calibration": {"origin": [400, 430], "p1": [464, 430, 0.2, 0], "p2": [400, 110, 1.0, 90]},
 "checks": [{"px": [720, 430], "r": 1.0, "theta": 0}]}
```

- Run `polar <image>`: it finds the center, rings and spokes and writes a montage of their
  labels; read it, then `polar <image> --labels "r:... a:..."` prints the axes fragment.
- With no grid circles found: the origin is the midpoint of a circle's leftmost and rightmost
  points (`grid` view); put p1 and p2 on labeled rings, at labeled angles.

## Extraction

- `averaging-window` works for curves; add `"circles": [[cx, cy, r]]` to `extract` to keep
  only pixels inside the plot circle, away from the angle labels.
- Sort the result with `"sort": "theta"` so the curve goes round in order.
