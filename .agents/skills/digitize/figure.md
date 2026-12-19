# Digitize one figure

You digitize one figure into a WPD project. Your brief gives the image, the work folder, the
project name, the exports and what is known about the figure. Work from the repository root.
Read [reference.md](reference.md) before writing the spec; for bar or polar charts also
[bar.md](bar.md) or [polar.md](polar.md).

Do not estimate coordinates from a downscaled view of an image: the image you see is often
resized. Take positions from the tool's output (`lines`, `colors`, `run` results) or from its
zoomed `grid` views.

## 1. Understand the figure

Look at the image and write down:

- the chart type: XY line, scatter, bar, polar
- for each axis: linear, log or date, its range and the tick labels
- the panels (`node scripts/digitize/cli.js panels <image>` lists their frames and crop boxes)
- the series: their colors and markers, and the legend's names for them
- every value printed on the chart, and the ones in your brief (annotations, data labels,
  tables, the caption). Use these later to validate the results.

## 2. Calibrate the axes

For a single XY panel, start with `node scripts/digitize/cli.js axes <image>`:

```
frame box [67,67,500,369]
x axis (y 371): 4 major ticks every 145.45 px (rms 0.21), log (minor ticks at 2..9)
  x1 65.01  x2 211  x3 356  x4 501.5
y axis (x 65.01): 5 major ticks every 61 px (rms 0), minor 1 per interval
  y1 340  y2 279  y3 218  y4 157  y5 96
labels: <image>-labels.png (210x153; tags x1.. left to right, y1.. bottom to top)
next: axes <image> --labels "x:?,?,?,? y:?,?,?,?,?"
```

It finds the frame, the major and minor ticks (grid lines when there are no ticks, a major
tick hidden in a frame corner, labels between ticks on category axes) and writes **one
image with every tick label, tagged** `x1`, `x2`, ... Look at that image (not the chart),
then run the `next:` line with the values in tag order (`_` for an unlabeled tick):
`axes <image> --labels "x:1,10,100,1000 y:1,2,3,4,5"`. It prints the fit residual (how far
the labeled ticks are from evenly spaced in value; over 1.5 px means a label is misread or
skipped) and the axes spec fragment: `calibration` on the end ticks, the others as
`checks`, `xLog`/`yLog` from the values. Add `name` and `image` and use it as is.

Use the steps below when `axes` finds no frame, misses an axis, reports ticks `off the
spacing`, or for several panels, tilted scans and non-XY charts:

1. Run `node scripts/digitize/cli.js lines <image> [--box <panel>]`, with one box per panel.
   It lists the axis lines, frame lines and grid lines with sub-pixel positions, one per line,
   and the tick marks on them. It handles scans tilted by up to 3° and gives each tilted line's
   angle. Lines at another angle than the axes are left out (`--raw` lists everything).
2. Match ticks to tick labels. Read the labels from a `grid` view of the axis. Ticks are
   evenly spaced on linear axes, and one decade apart on log axes.
   - **Grid line positions are tick positions too.** Use them where a tick is missing, e.g.
     at the frame corners.
   - **Not everything `lines` reports is an axis.** Its tick lists can include label glyphs
     touching an axis and data lines crossing it; keep only the evenly spaced ones that
     match labels.
3. Calibrate on two labelled ticks far apart on each axis (`x1`, `x2`, `y1`, `y2`). Add
   **every other labelled tick** as a `check`; `run` reports how far each check lands from
   its label, in % of the axis. Under 0.3% is good. Over 1% means a tick paired with the
   wrong label, the wrong log/linear setting, or a broken axis (see review.md).
4. If an image is tilted (a line has an angle), use the tick points as reported and set
   `"noRotation": false`.
5. If `lines` finds no ticks (no tick marks, colored axes, ticks only outside the labels),
   read the tick centres from a `grid` view zoomed 8–12x around each tick, to about 0.5 px.
6. Calibrate on the line's reported centre (`y` of a horizontal line, `x` of a vertical one),
   whatever its thickness: it is already the middle of the line in WPD's pixel coordinates.
7. Categories with no tick marks (quarters, months, names under the points): calibrate X on
   the category centres, numbered 1..N; the first and last centres are the first and last
   data points (markers or line ends), or the plot width / N apart when the data stops short.
   Use `custom-x` with `xvals` 1..N, and say in your reply what the numbers stand for. Use
   dates instead only when the labels are dates and the spacing is uniform in time.
8. Dates are strings (`"2024/01/15"`). Bar and polar charts: see bar.md and polar.md.

## 3. Extract the data

Write `<work folder>/spec.json` (format in reference.md). Pick a method for each series.

First decide what the data *is*. If the series was plotted at known X values (monthly dates,
categories, one marker per sample), the answer is those samples, not a dense trace. Use
`custom-x` at those X values: give the dates or numbers in `xvals`. For continuous curves,
sample densely.

| What is in the chart | Method |
| --- | --- |
| Solid colored line (continuous curve) | `averaging-window` (xStep/yStep 3–10 px) |
| Curve where you want regular X steps | `x-step-interp` |
| Line through samples at known X (dates, categories), with or without markers | `custom-x` with those `xvals`; the tool warns if some X values found no line |
| Markers (dots, squares, triangles, hollow), alone, overlapping or on a line of their color | `marker-finder` (no size needed); if it misses some, `markers` with the shape and size (measure with `pixels`). `blobs` finds nothing where markers touch a line or each other |
| Bars | `bars`, with `labels` for the categories (bar.md) |
| Heatmaps (cells colored by value, with a color bar) | `heatmap` with the bar's two tick pixels and values; the box around the cells |
| Filled areas: area charts, stacked or overlapping translucent ones | `area`, one dataset per layer with its color where it shows alone (stacked layers get lower/height columns) |
| Two or more curves of the same color (e.g. both black) | `curves`: one dataset per curve, the same color and box, each with `near` on its own curve; check the warned crossings in the overlay. If one still takes the wrong branch, `trace` it with via points on both sides of that crossing |
| A loop, hysteresis, a curve turning back, a curve hidden in clutter | `trace` with via points along it (every turn and both sides of each crossing) |
| Black/gray series (same color as axes and text) | tight include areas; `exclude` labels and other marks |
| Dashed line with markers on it | `averaging-window` with an `exclude` box around each marker |
| Hollow markers | `markers` with `hollow: true` and the outline's `stroke` |
| Anything the algorithms can't separate (markers on the frame, error bars, line ends hidden by an axis) | explicit `points` with `px` from `pixels` or a zoomed `grid` view; `"snap": true` (or `snap --at`) makes an approximate `px` exact on a marker, line, corner or bar top |
| Values printed on the chart | explicit `points` with `data` (XY axes; dates allowed) |

Start with `node scripts/digitize/cli.js series <image>`: the plot frame, the legend
(each entry's swatch color, kind and label box) and one line per color saying what it draws
in the plot area, e.g.

```
frame box [102,102,698,498] (plot area inside the lines)
legend [716,124,800,210]: 1 #1f77b4 stroke label [747,124,785,136]; 2 #2ca02c marker label [746,172,800,186]
  #1f77b4  line, 2 px, x 97%  distance 71  legend 1 (stroke) label [747,124,785,136]
  #2ca02c  markers 8 px circle, 10 found, x 13%  distance 71  legend 2 (marker) label [746,172,800,186]
```

The kind (`line`, `dashed`, `dotted`, `markers`, `line+markers`, `bars`, `area`, `mixed`)
picks the algorithm from the table above; `x N%` is how much of the plot's width the color
covers (a line well short of 100% has gaps or is hidden in places). Read the series names
from the label boxes (a `crop` of the legend box). Use the printed `distance`: it is half
the gap to the nearest other color, so the series is in and its neighbors are out. Text and
the legend are left out of what each color draws, but not of the extraction areas: still
`exclude` them. `colors --box B` lists the colors of any region.

For exact positions and sizes, ask the tool instead of writing a script or viewing a zoom:
`profile --color C --x 412,530` gives the runs of a color down those columns (where a line
is, how thick, which line is above at a crossing), and `pixels --box B [--color C]` prints a
small box as characters (marker size and shape, a line end, a tick). `snap --at x,y` turns
an approximate pixel into the exact marker center, line, crossing, bar top or corner.

Leave `box` out to search the plot area with text and the legend left out, and use
`"algorithm": "auto"` unless the table above says otherwise; the run prints what it chose.
`"ignoreGrid": true` removes the grid lines for black or gray series on a grid. A box you
give yourself should:

- stay inside the plot frame, inset by more than the tick length (`lines` gives it); ticks
  pointing into the plot are picked up otherwise
- `exclude` the legend, labels, annotations and data labels
- cover only one panel

## 4. Review, fix and run again

This step is required. Run:

```
node scripts/digitize/cli.js run <work folder>/spec.json --issue-views
```

Then:

1. Read the report: the calibration check errors, the point counts, the first and last
   rows, and any warnings. Each extracted dataset gets a `check` line: its points drawn back
   over the ink of its color inside its area. `check OK, 98% of the ink explained` needs no
   image. Otherwise the warning lists what is wrong (ink left unexplained, points off the
   ink, jumps between curves, a duplicate series), and `issues.png` holds a crop of the
   overlay around each flagged spot, tagged with the dataset. Look at `issues.png` instead
   of the whole overlay, and look each warning up in [review.md](review.md).
2. When every check is OK, a look at the overlay `overlay-<image>.png` is still worthwhile
   once, at a small size: it shows the extracted points, the calibration points (red
   crosses) and the boxes (blue dashed include, red exclude).
3. The check can't tell a wrong series from a right one of the same color, or catch values
   off by a calibration error. Look closely where errors hide: curve crossings, peaks, steep
   parts, the ends of each series, and near the legend. Use `grid --box ...` on the overlay
   image. If the mask outlines get in the way, run with `--hide-masks`.
4. Fix and run again. For small changes, patch the spec from the command line instead of
   rewriting it, and print only the summary:
   `run spec.json --quiet --set "datasets[Series A].extract.distance=90"`
   (the patch is saved in spec.json; see reference.md).

You're done when:

- every series is covered along its whole length
- no points sit on text, the legend, grid lines or other series
- the marker count matches what you see
- the checks are under ~0.3%
- the values agree with any numbers printed on the chart or in the text

If something can't be extracted reliably after a few tries, keep what is right and report
what isn't.

## 5. Write the project and exports

```
node scripts/digitize/cli.js run <work folder>/spec.json --quiet --project --export csv,xlsx
```

Give `--export` only the formats in your brief. The tool won't replace an existing project;
use `--overwrite` only if your brief allows it.

## 6. Reply

Reply with only this block, so whoever started you can report it:

```
figure: <name>  project: projects/<name>.tar.gz  exports: <files or none>
datasets: <name> <n> points; <name> <n> points; ...
worst check: <x>% of axis (<axes name>)
notes: <points placed by hand, areas you are unsure of, what you left out; or none>
```
