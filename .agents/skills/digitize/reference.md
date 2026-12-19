# digitize: tool and spec reference

## The tool

`node scripts/digitize/cli.js <command>` runs WPD's own source code in headless Chromium. It needs
`npm install`, but not `npm run build`. Every box is `x0,y0,x1,y1` in image pixels.

| Command | What it does |
| --- | --- |
| `prepare <paths...> --out <dir> [--scale 3] [--pages 1,3-5]` | Images/PDFs/folders → PNGs in `<dir>/images`, listed in `<dir>/manifest.json` |
| `crop <image> --box B --out <png> [--scale 1]` | Cut a figure out of a page |
| `grid <image> --out <png> [--box B] [--step px] [--zoom z]` | The image or a zoomed part with a labelled pixel grid; unsmoothed pixels when zoomed |
| `lines <image> [--box B] [--min-length 0.2] [--raw]` | Straight lines within ±3° of horizontal/vertical, one per output line, as below |
| `axes <image> [--out <png>] [--labels "x:v,... y:v,..."] [--min-length 0.25] [--json]` | XY calibration: the plot frame, the major ticks on its bottom and left lines (`x1 101.5  x2 ...`, positions along the axis; grid lines when there are no ticks; a major tick hidden in a frame corner; for categories, the middles between ticks), their spacing and rms, minor ticks per interval or `log (minor ticks at 2..9)`, and one image of all tick labels tagged `x1..`, `y1..` (default `<image>-labels.png`). With `--labels` (values in tag order, x left to right, y bottom to top, `_` skips): the fit residual and an axes spec fragment (end ticks calibrate, the rest are checks, log from the values) |
| `panels <image> [--json]` | The plots of a multi-panel figure in reading order: `1 box frame [x0,y0,x1,y1] crop x0,y0,x1,y1`, the frame (box or x/y axes) and a crop box with room for the tick labels (check it holds them), to `crop` or pass as `--box` |
| `series <image> [--box B] [--top 12] [--json]` | Start here: the plot frame, the legend (entries: swatch color, kind `stroke`/`block`/`marker`, label box) and one line per color: what it draws inside the plot area with text and legend left out (`line`, `dashed`, `dotted`, `markers`, `line+markers`, `bars`, `area`, `mixed`, `not in the plot area`), stroke width, marker size and shape (`circle`, `square`, `triangle/diamond`, `hollow`) and count, `x N%` of the plot's width covered, the suggested `distance`, `gray`, and the legend entry of the same color with its label box |
| `colors <image> [--box B] [--top 12] [--json]` | Colors in the box (background left out; series colors first, then black/gray), one per line: hex, rgb, % of the box, `(+N% edges)` for anti-aliased edge pixels folded in, a suggested `distance`, `gray` for black/gray |
| `profile <image> --color C (--x 101,215 \| --y 300) [--distance D] [--box B] [--json]` | Runs of a color down columns or along rows, one line per column: `x 400: 298..301 (300, 4)` = first..last pixel (center, length). Where a line crosses, how thick it is, which of two lines is where, marker extents. The distance defaults to the palette's |
| `pixels <image> --box B [--color C] [--distance D]` | A small box (at most 160×100 px) as characters, one per pixel, with an x ruler and y per row. With `--color`: `#` the color, `+` its anti-aliased edges, `.` other. Without: `.` background, a letter per palette color (legend printed), `:` blends. Read shapes and exact positions without an image |
| `snap <image> --at x,y[;x,y...] [--radius 8] [--color C] [--distance D] [--json]` | The exact position of what is near each approximate pixel, to a fraction of a pixel: a marker's center (also on its line), the foot on a line's middle (solid or dashed), a crossing (two lines, a tick on an axis, a frame or grid corner), a filled area's edge at half coverage (bar top) or its corner. `-> 100,500  crossing, moved 3.6 px`, or `nothing within 8 px`. With `--color` only ink of that color |
| `run <spec.json> [--project] [--projects-dir D] [--export csv,xlsx,mat,python,json] [--overwrite] [--out D] [--hide-masks] [--quiet] [--issue-views] [--set path=value ...]` | Calibrate and extract per the spec; writes `results.json`, `overlay-<image>.png`, and optionally the project and exports. Checks each extracted dataset by drawing its points back over its color's ink (`check OK, 98% of the ink explained`, or the issues as a warning; `check` in results.json); `--issue-views` writes `issues.png`, crops of the overlay around only the flagged spots |

What `lines` prints for each line, e.g.

```
  y 500  x 99..701  2 px dark
      ticks below (length 6 px) at x: 100 160 220 280
  y 544.6 (558 at x 597 to 531.2 at x 1091, -3.11°)  x 597..1091  6 px dark
```

- its centre (`y` for horizontal lines, `x` for vertical ones) and its extent
- for a tilted line, its positions at both ends and its angle in degrees
- thickness and style: `dark` for axes and frames, `faint` for grid lines
- for dark lines, the tick marks on each side with their length; their positions along the
  line, or `[x,y]` points on a tilted line. These can include label glyphs and data lines
  touching the line; keep the evenly spaced ones.

Lines at another angle than the longest line (usually straight pieces of data) are left out
and counted. `--raw` prints every line as JSON (ticks as `[x, y, length]`). `min-length` is a
fraction of the box size. Lower it, or give a `--box`, for small panels.

Pixel coordinates follow WPD: `(x + 0.5, y + 0.5)` is the centre of pixel `(x, y)`.

## Spec

```json
{
  "name": "smith2021_fig3",
  "images": ["../images/smith2021_p4_fig3.png"],
  "axes": [ ... ],
  "datasets": [ ... ]
}
```

- `name`: the project file name, so `projects/<name>.tar.gz`. Letters, digits, space and `_ . + ( ) -`.
- `images`: PNG paths, relative to the spec. One project can hold several images; each axes
  says which one with `"image": <index>` (default 0).
- Axes names and dataset names must be unique within the project.

### Axes

XY (the default type). Each calibration point is `[px, py, value]`. Values may be numbers or
date strings such as `"2024/01/15"`.

```json
{
  "name": "Fig 3a", "type": "xy", "image": 0,
  "xLog": false, "yLog": true,
  "noRotation": true,
  "calibration": {"x1": [110.5, 540.5, 0], "x2": [860.5, 540.5, 10],
                  "y1": [110.5, 540.5, 0.001], "y2": [110.5, 60.5, 1]},
  "checks": [{"px": [298.5, 540.5], "x": 2.5}, {"px": [110.5, 220.5], "y": 0.1}]
}
```

`noRotation` (default `true`) assumes the axes are aligned with the image. Set it to `false`
for tilted scans; the X points then need to lie on the X axis and the Y points on the Y axis.

A broken axis (a gap with a different scale beyond it): add `"breaks": {"y": [{"p1": [px, py,
value], "p2": [px, py, value]}]}` (or `"x"`) with two labeled ticks of each other part. The
parts meet halfway between their nearest ticks; each part reads with its own scale.

A second Y scale (a right-hand axis): add another XY axes with the same `x1`/`x2` and the
right axis's `y1`/`y2` (their `px` on the right axis), and give the datasets read against it
that axes' name.

Bar axes: see [bar.md](bar.md). Polar axes: see [polar.md](polar.md). `"type": "image"` gives
plain pixel coordinates and needs no calibration.

### Datasets

```json
{
  "name": "Series A", "axes": "Fig 3a", "color": "#1f77b4",
  "extract": {
    "algorithm": "averaging-window",
    "color": "#1f77b4", "distance": 60,
    "box": [113, 63, 858, 538],
    "include": [[...], [...]],
    "exclude": [[130, 75, 250, 128]],
    "circles": [[cx, cy, r]],
    "params": {"xStep": 5, "yStep": 5}
  },
  "points": [{"px": [127, 567.3]}, {"data": [2.5, 0.31]}, {"px": [300, 200], "label": "Jan"}, {"px": [412, 233], "snap": true}],
  "sort": "x"
}
```

- `color`: the dataset color shown in WPD (defaults to the extraction color).
- `extract`: one automatic extraction per dataset. It is saved in the project, so the user can
  rerun it in WPD.
  - `box` or `include`: the areas to search. Leave both out (or `"box": "plot"`) for the plot
    area: the plot frame holding the axes' calibration points, inset by the tick marks pointing
    in, with text and the legend left out (`"keepText": true` keeps them). The run prints the
    area it used. `exclude`: areas left out (also of the plot area). `circles` (optional):
    also keep only pixels inside these circles, useful for polar plots.
  - `algorithm`: `"auto"` picks it from what the color draws in the area, as `series` reports:
    `averaging-window` (step from the stroke width) for lines, `marker-finder` for markers,
    `bars` on bar axes, `area` for filled areas. The run prints the choice; `params` given
    override its step.
  - `ignoreGrid`: `true` reads the image with the grid lines removed (WPD's "Ignore grid
    lines"), for black or gray series drawn over a grid of a similar color.
  - An area in `include`/`exclude` can be a box `[x0, y0, x1, y1]`, a polygon
    `{"polygon": [[x, y], ...]}`, or a band `{"band": [[x, y], ...], "width": 10}` (every
    pixel within width/2 of the polyline). A band along each of two same-colored curves keeps
    them apart; exclude where they cross.
  - `color`: `[r, g, b]` or `"#rrggbb"`. `distance`: color tolerance, default 60.
- `points`: added after the extraction.
  - `px`: an image pixel.
  - `data`: data values (numbers or date text). XY axes only; the tool converts them to
    pixels.
  - `snap`: `true` (or a radius in px, default 8) moves the point onto the feature near it,
    as `snap` prints. A warning names points with nothing near (kept as given).
  - `label`: the point's label (bar charts).
- `sort`: reorders the points by `"x"`, `"y"` (data), `"theta"` (polar), `"px"` or `"py"`
  (pixel). Use it when you mix extracted and manual points, or for polar curves.

### Algorithms and params

Params left out take WPD's defaults; for the X-step algorithms those come from the axes range.

| algorithm | params | notes |
| --- | --- | --- |
| `averaging-window` | `xStep`, `yStep` (px, default 10) | Centre of each blob of matching pixels, column by column. Works for any curve, including ones that turn back on themselves. |
| `x-step` | `xmin`, `delx`, `xmax`, `ymin`, `ymax` (data units), `lineWidth` (px) | One point every `delx` in X |
| `x-step-interp` | `xmin`, `delx`, `xmax`, `ymin`, `ymax`, `smoothing` (% of ΔX) | Interpolates between the curve's pixels. On log X axes, `delx` is a ratio. Functions only. |
| `custom-x` | `ymin`, `ymax`, `curveWidth` (px), plus `"xvals": [1, 2, 5]` in `extract` | Y at the given X values. `xvals` may be dates (`["2024/01/01", "2024/02/01"]`). Values at the line's very ends work. The tool warns when some X values found no curve pixels, typically under an axis; add those as `points`. |
| `blobs` | `minDia`, `maxDia` (px, defaults 0 / 5000) | One point per blob (its centroid), plus area and moment columns. Set the diameters to separate markers from line pieces and text. |
| `markers` | `shape` (`circle`, `square`, `diamond`, `triangle`, `triangle-down`, `plus`, `cross`), `size` (px, the marker's width), `hollow`, `stroke` (outline or arm width, px; default size/5), `threshold` (0–1, default 0.6); or `seed: [px, py]` on one clean marker instead of shape/size | Template matching: one point per marker, centered to a fraction of a pixel. Finds markers joined by a same-color line or touching each other, where `blobs` can't. Measure `size` (and `stroke` for hollow markers) with `pixels`; a template stroke thicker than the drawn one misses markers. Lower `threshold` if markers are missed, raise it if line pieces match |
| `curves` | `near: [px, py]` (a pixel on this dataset's curve) or `"all"`, `step` (px of x, default 10) | Several curves of one color that cross or touch: the tracker follows them all and keeps the one through `near` (one dataset per curve, same color and box). `"near": "all"` makes a dataset per curve, `<name> 1`, `<name> 2`, ... top to bottom, and prints a `near` for each, to name them in the spec. Without `near` and with several curves, the run stops and lists them (start and end pixels). Points where curves cross are estimated (`interpolated`, hollow in WPD); `extraction.crossings` gives their x ranges, and a warning names the long ones (curves running together), where the curve may leave on the wrong branch. The check leaves out the other curves' ink. Curves along x only |
| `trace` | `via: [[px, py], ...]` (two or more pixels along the curve, in order), `step` (px along the path, default 10) | The cheapest path through the via points over the color's ink (in the mask), on the stroke's middle: loops, vertical parts, spirals, a curve through crossings (put a via point on each side of a crossing) and gaps. Points every `step` px along the path, in path order (use `sort` for x order); they are kept as placed by hand when the project is run again in WPD. Warns about via points not on the ink and stretches of the path off the ink (`extraction.gaps`) |
| `marker-finder` | `markerSize` (px, default `auto`) | Markers with no shape or size given: the template is learned from the chart's own isolated markers (or measured on the line when every marker is on one). Overlapping markers and markers on a line of their color are found too. `extraction.params.foundSize` is the marker width it used. Try it first for markers; `markers` (a drawn shape) when it misses some |
| `bars` | see [bar.md](bar.md) | One point at the top of each bar |
| `heatmap` | `colorBar`: `{"p1": [px, py], "p2": [px, py], "v1": 0, "v2": 2, "log": false}` (two labeled ticks of the color bar, on the bar or on their tick marks beside it, and their values), `cell` (`auto`, or px per cell for rasters without cells) | A point per cell at its center with `value`, `row` and `col` columns (exports add a matrix table). The bar is followed to its ends; the box is the heatmap (no `color` needed). `extraction.params.grid` gives rows x cols; `ambiguous` the value range where the bar's colors repeat |
| `area` | `xStep` (px, default 5) | The upper edge of a filled area of the color, to a fraction of a pixel (the middle of a line along it). Translucent areas that overlap: each layer's overlap colors are worked out from the palette, so a layer is read under the others too (give the color as seen where it is alone). A stacked layer (lower edge off the zero line) also gets `lower` and `height` columns. Inside the plot frame unless a mask is given; XY axes |

`--projects-dir` only matters with `--project`: runs without it write nothing there.

## Patching a spec: `--set`

`run spec.json --set "<path>=<value>"` changes spec.json before the run and saves it, so you
don't rewrite the file for a small change. Give `--set` once per change, and quote it: shells
treat `[...]` specially, and names can have spaces.

- A path is keys joined by dots; `[n]` picks a list item by index, and `[Name]` by its
  `name`: `"datasets[Series A].extract.distance=90"`, `"axes[0].calibration.x2=[700.5,540.5,10]"`,
  `"datasets[1].extract.params.xStep=4"`. Missing objects on the way are created.
- The value is read as JSON when it parses (numbers, lists, `true`, `null`, `"text"`),
  otherwise as text.
- The run prints each change as `set <path>: <before> -> <after>`.

## Output

`run` prints the check errors, a summary of each dataset (with its first and last rows) and
any warnings; with `--quiet`, one line per axes and dataset and the warnings. It writes:

- `results.json`, with for each dataset:
  - `fields` (column names), and `rows` (the data, as WPD exports it; dates as text)
  - `pixels`
  - `extraction`: matched pixel count, mask size and the params used
- `overlay-<image>.png`: the image faded, with points circled in a color per dataset (legend at
  top left), bar labels, calibration points (red crosses) and the mask areas (blue for
  include, red for exclude; bands are shaded). `--hide-masks` leaves the areas out.
- with `--project`: `projects/<name>.tar.gz`, exactly as the app saves a project (images, axes,
  datasets and extraction settings)
- with `--export`: `<name>.csv` (all datasets side by side, two header rows, as WPD's "Export
  All Data"), `<name>.xlsx` (one sheet per dataset), `<name>.mat`, `<name>.py`, `<name>.json`. Dates are text in all of them, including the
  Excel cells.
