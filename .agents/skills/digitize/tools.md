# digitize: the probes

Commands that answer questions about the image as text, so you don't need to view it.
`T` is `node scripts/digitize/cli.js`; boxes are `x0,y0,x1,y1` in image pixels.

| Command | What it does |
| --- | --- |
| `crop <image> --box B --out <png> [--scale 1]` | Cut a figure out of a page |
| `grid <image> --out <png> [--box B] [--step px] [--zoom z]` | The image or a zoomed part with a labeled pixel grid; unsmoothed pixels when zoomed |
| `lines <image> [--box B] [--min-length 0.2] [--raw]` | Straight lines within ±3° of horizontal/vertical, one per output line, as below |
| `axes <image> [--out <png>] [--labels "x:v,... y:v,..."] [--min-length 0.25] [--json]` | XY calibration: the plot frame, the major ticks on its bottom and left lines (`x1 101.5  x2 ...`, positions along the axis; grid lines when there are no ticks; a major tick hidden in a frame corner; for categories, the middles between ticks), their spacing and rms, minor ticks per interval or `log (minor ticks at 2..9)`, and one image of all tick labels tagged `x1..`, `y1..` (default `<image>-labels.png`). With `--labels` (values in tag order, x left to right, y bottom to top, `_` skips): the fit residual and an axes spec fragment (end ticks calibrate, the rest are checks, log from the values) |
| `figures <page.png> [--crop <dir>] [--json]` | The figures on a document page: each plot with its labels, legend and titles grown over the ink beside it, not the body text or captions (text lines wider than a quarter of the page); panels of one figure together, figures side by side with captions of their own apart. `--crop` writes `<dir>/<page>-fig<k>.png` |
| `panels <image> [--json]` | The plots of a multi-panel figure in reading order: `1 box frame [x0,y0,x1,y1] crop x0,y0,x1,y1`, the frame (box or x/y axes) and a crop box with room for the tick labels (check it holds them), to `crop` or pass as `--box` |
| `series <image> [--box B] [--top 12] [--json]` | Start here: the plot frame, the legend (entries: swatch color, kind `stroke`/`block`/`marker`, label box) and one line per color: what it draws inside the plot area with text and legend left out (`line`, `dashed`, `dotted`, `markers`, `line+markers`, `bars`, `area`, `mixed`, `not in the plot area`), stroke width, marker size and shape (`circle`, `square`, `triangle/diamond`, `hollow`) and count, `x N%` of the plot's width covered, the suggested `distance`, `gray`, and the legend entry of the same color with its label box; `shapes:` when its markers have several shapes (series told apart by markers): each shape, its count and size, and its legend entry; `styles:` when its lines have several dash patterns: each line's pattern, x extent, and its legend entry (or the label its swatch is left of); then `looks like a pie/donut chart` or `looks like box plots` when it is one |
| `colors <image> [--box B] [--top 12] [--json]` | Colors in the box (background left out; series colors first, then black/gray), one per line: hex, rgb, % of the box, `(+N% edges)` for anti-aliased edge pixels folded in, a suggested `distance`, `gray` for black/gray |
| `profile <image> --color C (--x 101,215 \| --y 300) [--distance D] [--box B] [--json]` | Runs of a color down columns or along rows, one line per column: `x 400: 298..301 (300, 4)` = first..last pixel (center, length). Where a line crosses, how thick it is, which of two lines is where, marker extents. The distance defaults to the palette's |
| `pixels <image> --box B [--color C] [--distance D]` | A small box (at most 160×100 px) as characters, one per pixel, with an x ruler and y per row. With `--color`: `#` the color, `+` its anti-aliased edges, `.` other. Without: `.` background, a letter per palette color (legend printed), `:` blends. Read shapes and exact positions without an image |
| `snap <image> --at x,y[;x,y...] [--radius 8] [--color C] [--distance D] [--json]` | The exact position of what is near each approximate pixel, to a fraction of a pixel: a marker's center (also on its line), the foot on a line's middle (solid or dashed), a crossing (two lines, a tick on an axis, a frame or grid corner), a filled area's edge at half coverage (bar top) or its corner. `-> 100,500  crossing, moved 3.6 px`, or `nothing within 8 px`. With `--color` only ink of that color |

Typical questions:

- Where is a line, how thick, which of two lines is above at a crossing:
  `T profile <image> --color C --x 412,530`.
- A marker's size and shape, a line end, a tick: `T pixels <image> --box B [--color C]`.
- An approximate pixel made exact (marker center, line, crossing, bar top, corner):
  `T snap <image> --at x,y`; spec points take `"snap": true`.
- The colors of a region: `T colors <image> --box B`.

What `lines` prints for each line, e.g.

```
  y 500  x 99..701  2 px dark
      ticks below (length 6 px) at x: 100 160 220 280
  y 544.6 (558 at x 597 to 531.2 at x 1091, -3.11°)  x 597..1091  6 px dark
```

- its center (`y` for horizontal lines, `x` for vertical ones) and its extent
- for a tilted line, its positions at both ends and its angle in degrees
- thickness and style: `dark` for axes and frames, `faint` for grid lines
- for dark lines, the tick marks on each side with their length; their positions along the
  line, or `[x,y]` points on a tilted line. These can include label glyphs and data lines
  touching the line; keep the evenly spaced ones.

Lines at another angle than the longest line (usually straight pieces of data) are left out
and counted. `--raw` prints every line as JSON (ticks as `[x, y, length]`). `min-length` is a
fraction of the box size. Lower it, or give a `--box`, for small panels.
