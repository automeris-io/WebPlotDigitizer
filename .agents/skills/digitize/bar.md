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
| `bars` | `delVal` (px, default 1.5), `minWidth` (px, default 2), plus `"labels": [...]` in `extract` | One point per bar at its end, labelled in order along the axis. WPD labels them Bar0, Bar1... without `labels`. |

How it works: in every pixel column (row, for horizontal bars) it takes the run of the bar
color that touches the baseline (value 0), so error bars, value labels and the legend above
the bars don't count. Neighboring columns form one bar while both ends agree within
`delVal`; a few columns that differ (an error bar's stem) stay in the bar. A bar's end is the
median of its columns', to a fraction of a pixel. An axis line of the bar color is left out,
and pieces off the baseline that are narrower than the bars (legend swatches, text) are
dropped. Histograms (touching bars) are split into equal bins, empty ones included.

- Outline (unfilled) and hatched bars: use the outline's color. Thin sides standing on the
  baseline, joined by a line at the far end, are filled in, and the end is the middle of that
  line (where the edge is drawn). As for any bars in the frame's color, keep the frame and
  the tick marks out of the box.
- Filled bars with a dark edge: use the fill color. The end crosses the edge to its middle.
- Equal neighbors and narrow gaps need nothing special; raise `delVal` only for ragged
  (scanned) bar ends.
- On log axes there is no zero: the base is the axis line of the bar color, else the low end
  of the bars.
- Grouped or stacked bars: one dataset per color, each with its own `labels` (the same
  category names in every dataset; a series missing a category gets only the names of the
  bars it has). Bars that don't stand on the baseline (stacked segments, floating bars) get
  `base` and `segment` columns: the segment's own value is `segment`; the point's value is
  its end.
- Value labels printed on the bars: use them as checks, or add them as `points` with `label`
  and `px`.
