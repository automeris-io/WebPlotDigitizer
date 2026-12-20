# digitize: tool and spec reference

## The tool

`node scripts/digitize/cli.js <command>` runs WPD's own source code in headless Chromium. It needs
`npm install`, but not `npm run build`. Every box is `x0,y0,x1,y1` in image pixels; `(x + 0.5,
y + 0.5)` is the center of pixel `(x, y)`, as in WPD.

| Command | What it does |
| --- | --- |
| `prepare <paths...> --out <dir> [--scale 3] [--pages 1,3-5]` | Images/PDFs/folders → PNGs in `<dir>/images`, listed in `<dir>/manifest.json` |
| `draft <image> [--clean] [--panel n [--append]] [--labels "x:v,... y:v,..." --names "L1:name,..." --out <spec.json>] [--name N] [--json]` | Without `--labels`: the axes (major ticks, spacing, log), the grid, the colors that draw data (kind, several curves, on the grid, legend tag), the tick labels read (`proposed:`, as `axes`; sure values fill the `next:` line) and `<image>-labels.png`, the tick labels not read for sure and the legend labels tagged `x1..`, `y1..`, `L1..` (a series with no legend entry: the text written nearest its ink, in its color first, in the plot or right of it). With them (or `--out` alone when both axes are read for sure): writes the spec (the axes fragment of `axes`, a dataset per data color with no box, `"algorithm": "auto"`, `curves` near `"all"`, a `marker-finder` dataset per marker shape, a `curves` dataset per line with its `style` when a color's lines differ by dash pattern, `ignoreGrid`; bar axes on the y ticks when most colors draw bars, the x labels naming the bars). Names by legend tag or `#rrggbb`. `--clean`: the edits a scan needs (flatten an uneven paper, remove heavy speckle, straighten a tilt) applied first and saved as `imageEdits`. A labeled right-hand y axis (found on the image mirrored) gets tags `r1..` and `--labels ... r:v,...` (read too, like x and y): a second axes `Plot (right)` with the same x. `--panel n`: panel n of `panels`, its axes `Panel n`; `--append` adds it to the spec at `--out` |
| `axes <image> [--out <png>] [--labels "x:v,... y:v,..."] [--montage] [--min-length 0.25] [--json]` | The XY calibration `draft` uses: the plot frame, the major ticks on its bottom and left lines (grid lines when there are no ticks; a tick hidden in a frame corner; for categories, the middles between ticks), their spacing and rms, minor ticks or `log`, and the tick labels read (`wpd.labelReader`: digits, minus, decimal point or comma, `1e3`, `10^n`, `×10^n`, `%`, `k`/`M`), fitted to the tick positions on a linear or log scale: `proposed: x:... y:...` with each axis' confidence, labels `fixed by the spacing` (misread, the value the others give) or `off the others`. Both axes sure: the axes spec fragment right away; else (or `--montage`) the tagged tick labels image. With `--labels`: the fit residual and the axes spec fragment |
| `polar <image> [--out <png>] [--labels "r:v,... a:v,..."] [--json]` | Polar calibration: the grid's center (sub-pixel, from circle fits of the rings), the rings' radii (`r1 49.98 ...` inner to outer) and the spokes' angles (`a1 0 ...` counterclockwise from east on screen), and one image of their labels tagged `r1..`, `a1..`. With `--labels` (one value per ring and spoke, `_` skips; `45°` is `45`): the fit residual and a polar axes spec fragment (origin, p1/p2 on valued rings at valued angles, direction, degrees, log radius from the values; the rest are checks) |
| `vectors <pdf> [--page 1] [--scale 3] [--box B] [--json]` | A vector figure in a PDF page, read from its drawing operators: exact data, no pixel work. Per plot frame, the axes from the tick marks and their numeric labels as a spec fragment (`xy`, or `bar` when one axis has category names) with the fit residual; then one line per series: `1 line #1f77b4 4.5 px solid: 104 points, bbox [...], frame 1, legend "sine"`, `markers` (shape, size, filled/hollow), `bars` (base, category `labels`), `area`. Axis, tick and grid lines are left out. Pixels are those of the page as `prepare` renders it at `--scale`; with `--box` (page px), those of `crop --box B` (scale 1). `no vector drawing` means a raster figure: use the PNG |
| `run <spec.json> [--project] [--projects-dir D] [--export csv,xlsx,mat,python,json] [--overwrite] [--out D] [--hide-masks] [--quiet] [--issue-views] [--set path=value ...]` | Calibrate and extract per the spec; writes `results.json`, `overlay-<image>.png`, and optionally the project and exports. Checks each extracted dataset by drawing its points back over its color's ink (`check OK, 98% of the ink explained`, or the issues as a warning; `check` in results.json); `--issue-views` writes `issues.png`, crops of the overlay around only the flagged spots |

The probes (`series`, `colors`, `lines`, `panels`, `grid`, `crop`, `profile`, `pixels`, `snap`)
answer position, size and color questions without viewing images: [tools.md](tools.md).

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
- `imageEdits` (optional): per image, a list of WPD image edits (`wpd.imagePipeline` ops, e.g.
  `{"type": "rotate", "degrees": -1.5}`, `{"type": "flatten", "radius": 40, "background":
  "light"}`) replayed on the image before anything else, as WPD does; positions are on the
  edited image, and the project keeps the original image with the edits. `draft --clean`
  writes them.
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
parts meet halfway between their nearest ticks; each part reads with its own scale. `draft --labels` and `axes --labels` add
the break themselves when the tick values need two scales (`broken y axis: ...`).

A second Y scale (a right-hand axis): add another XY axes with the same `x1`/`x2` and the
right axis's `y1`/`y2` (their `px` on the right axis), and give the datasets read against it
that axes' name.

Bar axes: see [bar.md](bar.md). Polar axes: see [polar.md](polar.md). Pie and radar axes:
see [pie_radar.md](pie_radar.md). `"type": "image"` gives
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
- `errorBars`: `"y"`, `"x"` or `"both"` finds the error bar at each point after the extraction
  (as WPD's Error Bars tool): columns `Y Lo`/`Y Hi` (`Value ...` on bar axes). The run prints
  `y error bars 5 of 5` (`mirrored`: a hidden half copied from the other) and warns about
  points with none.
- `vector`: the exact points of a series of a vector PDF, as `vectors` lists them, e.g.
  `{"pdf": "../paper.pdf", "page": 4, "series": 2}` (`pdf` relative to the spec; `scale`
  default 3, and `box` as given to `vectors` when the image is a crop). Instead of `series`,
  `"color": "#1f77b4"` (with `"kind"` when a color has a line and markers). Lines: every vertex
  (`"piece": n` keeps one piece of a series drawn in several, `"simplify": px` drops vertices
  within px of the line); markers: their centers; bars: the middle of each bar's end, labeled
  with the category names found under them (or `"labels": [...]`). The points are kept as
  placed by hand. Use the axes fragment `vectors` printed for the same page and box.
  `"within": [x0, y0, x1, y1]` (image px) keeps the points in one panel's frame. When
  `vectors` reads no text (`0 text runs`: labels drawn as outlines), it gives the series but
  no axes: calibrate each panel with `draft --panel n` and give each panel's datasets
  `within` its frame (padded a little). A color drawn twice per marker (filled and
  outlined): pick the series by number.
- `sort`: reorders the points by `"x"`, `"y"` (data), `"theta"` (polar), `"px"` or `"py"`
  (pixel). Use it when you mix extracted and manual points, or for polar curves.

### Which method

`"algorithm": "auto"` (what `draft` writes) covers lines, markers, bars and areas. Choose
yourself for these:

| What is in the chart | Method |
| --- | --- |
| A series sampled at known X (dates, categories, one marker per sample) | `custom-x` with those `xvals`: the answer is those samples, not a dense trace |
| A curve wanted at regular X steps | `x-step-interp` |
| Markers `marker-finder` misses | `markers` with the shape and size (measure with `pixels`) |
| Hollow markers | `markers` with `hollow: true` and the outline's `stroke` |
| Several curves of one color | `curves`, near `"all"` or one dataset per curve with `near`; a curve that takes the wrong branch at a crossing: `trace` with via points on both sides of it |
| Several series of one color told apart by marker shape (`series` prints `shapes:`) | `marker-finder` with `shape` (one dataset per shape; `draft` writes them), `"each"`, or `near` |
| Lines of one color told apart by dash pattern (`series` prints `styles:`) | `curves` with `style` (`solid`, `dashed`, `long-dash`, `dash-dot`, `dotted`; `near` among lines of one style; `draft` writes them) or `"style": "each"` |
| A loop, a curve turning back, a curve hidden in clutter | `trace` with via points along it |
| Heatmaps (cells colored by value, with a color bar) | `heatmap` with the values at the color bar's outermost labeled ticks (the bar and ticks are found) |
| Filled areas, stacked or translucent | `area`, one dataset per layer with its color where it shows alone |
| A dashed line with markers on it | `averaging-window` with an `exclude` box around each marker |
| Error bars at markers or bar ends | `"errorBars": "y"` on the dataset |
| Box plots (`draft` says `looks like box plots`) | `box-plot`, one dataset for all boxes of a color group |
| What the algorithms can't separate (markers on the frame, line ends hidden by an axis) | `points` with `px`, `"snap": true` to make an approximate `px` exact |
| Values printed on the chart | `points` with `data` (XY axes; dates allowed) |

### Algorithms and params

Params left out take WPD's defaults; for the X-step algorithms those come from the axes range.

| algorithm | params | notes |
| --- | --- | --- |
| `averaging-window` | `xStep`, `yStep` (px, default 10) | Centre of each blob of matching pixels, column by column. Works for any curve, including ones that turn back on themselves. |
| `x-step` | `xmin`, `delx`, `xmax`, `ymin`, `ymax` (data units), `lineWidth` (px) | One point every `delx` in X |
| `x-step-interp` | `xmin`, `delx`, `xmax`, `ymin`, `ymax`, `smoothing` (% of ΔX) | Interpolates between the curve's pixels. On log X axes, `delx` is a ratio. Functions only. |

On a date or time X axis, give `xmin`/`xmax` as strings in the axis' format (`"1990/01/01"`, `"13:30"`) and `delx` as a string in the axis' step unit: days for ranges of two days or more, minutes for two hours or more, else seconds (`"30"`); numbers are milliseconds.
| `custom-x` | `ymin`, `ymax`, `curveWidth` (px), plus `"xvals": [1, 2, 5]` in `extract` | Y at the given X values. `xvals` may be dates (`["2024/01/01", "2024/02/01"]`). Values at the line's very ends work. The tool warns when some X values found no curve pixels, typically under an axis; add those as `points`. |
| `blobs` | `minDia`, `maxDia` (px, defaults 0 / 5000) | One point per blob (its centroid), plus area and moment columns. Set the diameters to separate markers from line pieces and text. |
| `markers` | `shape` (`circle`, `square`, `diamond`, `triangle`, `triangle-down`, `plus`, `cross`), `size` (px, the marker's width), `hollow`, `stroke` (outline or arm width, px; default size/5), `threshold` (0–1, default 0.6); or `seed: [px, py]` on one clean marker instead of shape/size | Template matching: one point per marker, centered to a fraction of a pixel. Finds markers joined by a same-color line or touching each other, where `blobs` can't. Measure `size` (and `stroke` for hollow markers) with `pixels`; a template stroke thicker than the drawn one misses markers. Lower `threshold` if markers are missed, raise it if line pieces match |
| `curves` | `near: [px, py]` (a pixel on this dataset's curve) or `"all"`, `step` (px of x, default 10), `style` (a dash pattern or `"each"`) | Several curves of one color that cross or touch: the tracker follows them all and keeps the one through `near` (one dataset per curve, same color and box). `"near": "all"` makes a dataset per curve, `<name> 1`, `<name> 2`, ... top to bottom, and prints a `near` for each, to name them in the spec. Without `near` and with several curves, the run stops and lists them (start and end pixels). Points where curves cross are estimated (`interpolated`, hollow in WPD); `extraction.crossings` gives their x ranges, and a warning names the long ones (curves running together), where the curve may leave on the wrong branch. The check leaves out the other curves' ink. Curves along x only. With `style`: the lines of that dash pattern (`wpd.lineStyles`: dashes and dots chained end to end, joined across crossings; legend swatches left out); `"style": "each"` makes a dataset per line, `<name> <style>` in the legend's order |
| `trace` | `via: [[px, py], ...]` (two or more pixels along the curve, in order), `step` (px along the path, default 10) | The cheapest path through the via points over the color's ink (in the mask), on the stroke's middle: loops, vertical parts, spirals, a curve through crossings (put a via point on each side of a crossing) and gaps. Points every `step` px along the path, in path order (use `sort` for x order); they are kept as placed by hand when the project is run again in WPD. Warns about via points not on the ink and stretches of the path off the ink (`extraction.gaps`) |
| `marker-finder` | `markerSize` (px, default `auto`), `shape` (`all`, a shape `series` lists such as `hollow circle`, or `"each"`), `near` ([px, py]) | Markers with no shape or size given: the template is learned from the chart's own isolated markers (or measured on the line when every marker is on one). Overlapping markers and markers on a line of their color are found too. `extraction.params.foundSize` is the marker width it used. Try it first for markers; `markers` (a drawn shape) when it misses some. With `shape`: only the markers of that shape (series of one color told apart by their markers, on lines or not); `"each"` makes a dataset per shape, `<name> <shape>` in the legend's order; `near`: the shape of the marker nearest that pixel. The check leaves out the other shapes' markers |
| `bars` | see [bar.md](bar.md) | One point at the top of each bar |
| `box-plot` | `dir`: `"y"` (vertical, default) or `"x"` in `extract` | WPD's Box Plot tool: a point per box at its median with `Whisker Lo`, `Q1`, `Q3`, `Whisker Hi` columns, outliers in a dataset `<name> Outliers`; filled or outlined boxes, any color, no `color` needed. Searches the plot frame (or `box`); `labels` name the boxes on bar axes |
| `pie-wedges`, `radar` | see [pie_radar.md](pie_radar.md) | Pie wedges with percent and color; radar vertices per spoke |
| `heatmap` | `colorBar`: `{"v1": 0, "v2": 2, "log": false}`, the values at the outermost labeled ticks of the color bar (bottom/left = v1), which is found with its ticks (a run without v1/v2 prints the two ticks and their label boxes); `p1`/`p2` `[px, py]` only when it is not found (two labeled ticks, on the bar or their tick marks); `cell` (`auto`, or px per cell for rasters without cells) | A point per cell at its center with `value`, `row` and `col` columns (exports add a matrix table). The bar is followed to its ends; with no box the cells' region is found (no `color` needed). `extraction.params.grid` gives rows x cols; `ambiguous` the value range where the bar's colors repeat |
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
any warnings; with `--quiet`, one line per axes and dataset and the warnings. The last line is a verdict:
`OK, nothing to look at`; what to look at (warnings, a calibration check over 0.3%); or, with
every check OK, one look at the overlay for series the check can't tell apart (several datasets
of one color, black/gray). Numbers printed in the plot area beside the data (bar values, point labels) are
read and compared with the nearest point's value (y on XY axes, the bar value): `data labels
4 of 5 agree`, a warning for each beyond its rounding. It writes:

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
