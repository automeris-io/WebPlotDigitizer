# Bar charts

## Axes

Bar charts are calibrated on the value axis only. `p1` and `p2` are `[px, py, value]` on that
axis. Put them on the Y axis for vertical bars and on the X axis for horizontal bars: the
direction of the bars follows from the two points. `rotated: true` is for tilted scans (the
value axis not exactly vertical or horizontal).

```json
{"name": "Revenue", "type": "bar", "log": false, "rotated": false,
 "calibration": {"p1": [90.5, 480.5, 0], "p2": [90.5, 60.5, 80]},
 "checks": [{"px": [90.5, 270.5], "value": 40}]}
```

## Extraction

| algorithm | params | notes |
| --- | --- | --- |
| `bars` | `delX` (px, default 30), `delVal` (px, default 10), plus `"labels": [...]` in `extract` | One point per bar at its end, labelled in order along the axis. WPD labels them Bar0, Bar1... without `labels`. |

How it works: for every pixel column (row, for horizontal bars) it takes the first and the last
matching pixel, and joins neighboring columns into one bar while their position is within
`delX` of the bar's centre and their ends within `delVal`. A bar's value is its far end from
zero (its bottom when the bar goes below zero).

- `delX` must be more than half a bar's width and less than the distance to the next bar's
  centre minus half a width.
- Each column is read whole, so the area must leave out anything of the bar color above or
  below the bars: axis lines, text, error bars, the legend.
- Grouped or stacked bars: one dataset per color, each with its own `labels`. For stacked
  bars, the segment's own value is its end minus the end of the segment below.
- Value labels printed on the bars: use them as checks, or add them as `points` with `label`
  and `px`.
