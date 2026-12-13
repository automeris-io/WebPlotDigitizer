---
name: digitize
description: Digitize charts and plots (images, PDFs or folders of them) into WebPlotDigitizer projects that the user can review in a locally hosted WPD, plus optional CSV/Excel/MATLAB/Python/JSON exports. Use when asked to digitize, extract data from, or read values off plots, graphs or charts.
argument-hint: <image, PDF or folder> [more paths...]
---

# Digitize plots into WPD projects

You extract the data from charts, and the user checks your work in WebPlotDigitizer (WPD). For
every figure, you make a WPD project file in `projects/`. It opens in the locally hosted WPD at
`http://localhost:<port>/?project=<name>.tar.gz` with the image, the axes calibration and every
dataset, so the user can compare each point with the chart and fix it.

Accuracy matters more than speed, and so does being honest about what you could not extract
reliably. The tool `scripts/digitize/cli.js` does the pixel work with WPD's own code. Do not
estimate coordinates from a downscaled view of an image: the image you see is often resized.
Take positions from the tool's output (`lines`, `colors`, `run` results) or from its zoomed
`grid` views.

Work from the root of this repository. The full spec format and the tool's options are in
[reference.md](reference.md); read it before writing your first spec.

## 1. Inputs and outputs

The paths to digitize are in the arguments: images, PDFs or folders. If there are none, ask
for them.

Then ask which outputs the user wants, with your multiple-choice question tool if you have one
(AskUserQuestion in Claude Code), or in plain text. A WPD project is
always made, so the question is about extra files. Ask one multi-select question, e.g. "A WPD
project (.tar.gz) is made for each figure, to review in WPD. Which other outputs do you
want?" The options:

- "None, the WPD project is enough"
- "CSV"
- "Excel (.xlsx)"
- "MATLAB (.mat)"

Python (.py) and JSON go through "Other". The export formats are `csv`, `xlsx`, `mat`,
`python` and `json`.

Ask about anything else only if you need to, e.g. which figures of a long PDF to digitize.

## 2. Set up

- `node_modules` missing: run `npm install`.
- The tool needs a Chromium browser. If it says there is none, run
  `npx playwright install chromium`; it falls back to an installed Google Chrome.
- Pick a work folder `digitized/<batch>/`, named after the input. It is git-ignored.

## 3. Prepare the images

```
node scripts/digitize/cli.js prepare <paths...> --out digitized/<batch>
```

This converts every image to PNG and renders every PDF page (at 3x, `--scale` to change, and
`--pages 2,5-7` to choose pages) into `digitized/<batch>/images/`, listed in `manifest.json`.

Look at each image (open it with your image-viewing or file-reading tool) to find the figures. When a page holds a figure among text, cut the
figure out first:

```
node scripts/digitize/cli.js grid <page.png> --out <view.png>      # find the figure's pixel box
node scripts/digitize/cli.js crop <page.png> --box x0,y0,x1,y1 --out digitized/<batch>/images/<figure>.png
```

Keep the axis labels and legend inside the crop. Make one project per figure. The panels of a
multi-panel figure go in one project, each panel with its own axes.

## 4. For each figure: understand it

Read the figure and write down:

- the chart type: XY line, scatter, bar, polar
- for each axis: linear, log or date, its range and the tick labels
- the panels
- the series: their colors and markers, and the legend's names for them
- every value printed on the chart or in the text (annotations, data labels, tables, the
  caption). Use these later to validate the results.

## 5. Calibrate the axes

1. Run `node scripts/digitize/cli.js lines <image> [--box <panel>]`, with one box per panel.
   It lists the axis lines, frame lines and grid lines with sub-pixel positions, and the tick
   marks on them as `[x, y]` points. It handles scans tilted by up to 3° and gives each line's
   angle.
2. Match ticks to tick labels. Read the labels from a `grid` view of the axis. Ticks are
   evenly spaced on linear axes, and one decade apart on log axes.
   - **Grid line positions are tick positions too.** Use them where a tick is missing, e.g.
     at the frame corners.
   - **Not everything `lines` reports is an axis.** Its tick lists can include label glyphs
     touching an axis and data lines crossing it; keep only the evenly spaced ones that
     match labels. In a clean digital chart, a "dark" line with a non-zero angle is usually
     a straight piece of a data series, not an axis.
3. Calibrate on two labelled ticks far apart on each axis (`x1`, `x2`, `y1`, `y2`). Add
   **every other labelled tick** as a `check`; `run` reports how far each check lands from
   its label, in % of the axis. If you see under 0.3%, the calibration is good. Over 1% means
   one of these is wrong: a tick paired with the wrong label, the log/linear setting, or the
   chart has a broken axis.
4. If an image is tilted (`angle` not 0), use the tick points as reported and set
   `"noRotation": false`.
5. If `lines` finds no ticks (no tick marks, colored axes, ticks only outside the labels),
   read the tick centres from a `grid` view zoomed 8–12x around each tick, to about 0.5 px.
6. Other axis types: dates are strings (`"2024/01/15"`). Bar charts use `"type": "bar"`,
   calibrated on the value axis only. Polar charts give the origin plus two points at
   different radii.

## 6. Extract the data

Write `digitized/<batch>/<figure>/spec.json` (format in reference.md). Pick a method for each
series:

First decide what the data *is*. If the series was plotted at known X values (monthly dates,
categories, one marker per sample), the answer is those samples, not a dense trace. Use
`custom-x` at those X values: give the dates or numbers in `xvals`. For continuous curves,
sample densely.

| What is in the chart | Method |
| --- | --- |
| Solid colored line (continuous curve) | `averaging-window` (xStep/yStep 3–10 px) |
| Curve where you want regular X steps | `x-step-interp` |
| Line through samples at known X (dates, categories), with or without markers | `custom-x` with those `xvals`; the tool warns if some X values found no line |
| Separate markers (dots, squares, triangles) | `blobs`, with minDia/maxDia around the marker size |
| Markers joined by a line of the same color | `custom-x` at the markers' X values; `blobs` finds nothing, because line and markers form one blob |
| Bars | `bars`, with `labels` for the categories |
| Two or more curves of the same color (e.g. both black) | one dataset per curve, each with a `band` include along its own curve (a polyline through a few points read from a `grid` view), excluding the crossings |
| Black/gray series (same color as axes and text) | tight include areas; `exclude` labels and other marks |
| Dashed line with markers on it | `averaging-window` with an `exclude` box around each marker |
| Anything the algorithms can't separate (markers on the frame, hollow markers, error bars, line ends hidden by an axis) | explicit `points` with `px` from a zoomed `grid` view |
| Values printed on the chart | explicit `points` with `data` (XY axes; dates allowed) |

Get series colors from `node scripts/digitize/cli.js colors <image> --box <plot area>`. A
`distance` of 40–80 works for clean images; use more for anti-aliased or JPEG images, but stay
clear of the other series' colors.

Every extraction area should:

- stay inside the plot frame, inset by more than the tick length (`lines` gives each tick
  as `[x, y, length]`); ticks pointing into the plot are picked up otherwise
- `exclude` the legend, labels, annotations and data labels
- cover only one panel

## 7. Review, fix and run again

This step is required. Run:

```
node scripts/digitize/cli.js run digitized/<batch>/<figure>/spec.json
```

Then:

1. Read the report: the check errors, the point counts, the first and last rows, and any
   warnings.
2. Read the overlay `overlay-<image>.png`. It shows the extracted points, the calibration
   points (red crosses) and the boxes: blue dashed for include, red for exclude.
3. Look closely where errors hide: curve crossings, peaks, steep parts, the ends of each
   series, and near the legend. Use `grid --box ...` on the overlay image. If the mask
   outlines get in the way, run with `--hide-masks`.
4. Fix the spec and run again.

You're done when:

- every series is covered along its whole length
- no points sit on text, the legend, grid lines or other series
- the marker count matches what you see
- the checks are under ~0.3%
- the values agree with any numbers printed on the chart or in the text

If something can't be extracted reliably after a few tries, keep what is right and say what
isn't in the final report.

## 8. Write the projects and exports

```
node scripts/digitize/cli.js run digitized/<batch>/<figure>/spec.json --project --export csv,xlsx
```

- `--project` writes `projects/<name>.tar.gz`. Give `--export` only the formats the user
  asked for; exports are written next to the spec.
- Dates come out as text in the calibration's format (e.g. `2024/01/15`) in
  `results.json`, CSV, Excel and the rest. In Excel they are text cells, not Excel dates;
  say so if the user asked for Excel.
- Names are plain file names, e.g. `smith2021_fig3`.
- The tool won't replace an existing project. Use `--overwrite` only for a project made
  earlier in this run, or when the user agrees.

## 9. Serve the projects for review

1. Check for a running WPD: `curl -s http://localhost:8080/api/config`. JSON with
   `projectWrites` means WPD's server is up on that port.
2. If it isn't running, check that the app is built: `index.html` and `wpd.min.js` exist in
   the repo root. If not, run `npm run build`, which needs Python 3 with `jinja2` and `babel`.
3. Start the server in the background: `node server.js` (add `--port 8090` if 8080 is taken).
   It keeps running after you finish. Tell the user it's running and how to stop it.
4. If the app can't be built, the projects still open at https://automeris.io/wpd/ through
   File > Load Project From Disk.

## 10. Report

Give the user:

- **A table, one row per figure:** its review link `http://localhost:<port>/?project=<name>.tar.gz`,
  the datasets with point counts, the worst calibration check, and notes. Notes cover points
  placed by hand, areas you're unsure of, and anything you left out.
- **Where the other files are:** the exports, the overlays and the specs, all in
  `digitized/<batch>/`. Running a spec again regenerates everything.
- **What to look at in WPD:**
  - The datasets in the left tree; clicking one shows its points on the image.
  - The automatic-extraction settings (color, mask, algorithm), saved with each extracted
    dataset, so the user can rerun or adjust it.
  - View Data, for the numbers.
  - Saving fixes back to the server needs `npm run start:writable`.
