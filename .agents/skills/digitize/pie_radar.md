# Pie, donut and radar charts

## Pie and donut

```json
"axes": [{"name": "Pie", "type": "pie"}],
"datasets": [{"name": "Shares", "axes": "Pie",
  "extract": {"algorithm": "pie-wedges", "names": {"#4c72b0": "North", "#dd8452": "East"}}}]
```

- The axes need no calibration: the run finds the disc (center, rim, tilt, donut hole) and
  starts at 12 o'clock, clockwise, and prints `pie center x,y, radius r, start x,y`. With
  several pies, `"calibration": {"center": [px, py]}` (a point inside the pie) picks one;
  `"calibration": {"start": [px, py]}` starts elsewhere; `"clockwise": false`.
- `pie-wedges` (`auto` picks it) finds every wedge, whatever its color: rows `Label`,
  `Percent`, `Start`, `Sweep`, `Color` (adding up to 100%). No `color` needed.
- Names: `extract.names` maps legend colors (from `series`) to names; each wedge takes the
  name of the nearest color, and a warning lists wedges and names left unmatched. Or the axes'
  `"names": [...]` in order from the start.

## Radar (spider)

```json
{"name": "Radar", "type": "radar", "calibration": {"center": [398, 303], "tip": [404, 104]},
 "min": 0, "max": 100, "names": ["Speed", "Power", "Range"]}
```

- `center` (where the spokes meet) and `tip` (the outer end of the first spoke, the one the
  values start from) may be a few pixels off: the run moves them onto the spokes and the outer
  ring, counts the spokes and prints `N spokes, center, tip`. `"spokes": N` warns if the
  count differs (the spec's is used); `"detect": false` takes the points and `spokes` as given.
- `min`/`max`: the values at the center and the tip (default 0 and 100); `"ranges": [[0, 5],
  null, ...]` for spokes with their own scale; `"clockwise": false`; `names` in spoke order.
- One dataset per series with `"algorithm": "radar"` (or `auto`) and its `color`: a point per
  spoke (rows `Label`, `Value`, `Spoke`). A warning names the spokes where the color was not
  found (raise `distance`, or add them as `points`).
