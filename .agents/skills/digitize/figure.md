# Digitize one figure

You digitize one figure into a WPD project. Your brief gives the image, the work folder, the
project name, the exports and what is known about the figure. Work from the repository root;
`T` below is `node scripts/digitize/cli.js`.

Take positions only from the tool's output, never from your view of an image: the image you
see is often resized. Read other files only when a step sends you there.

**PDF figures: try `vectors` first.** `T vectors <pdf> --page N [--box B]` (B: your image's
crop box on the page, if any) reads the figure's drawing: when it lists the series and the
axes, write the spec with that axes fragment and `vector` datasets (reference.md), then
go to step 3. Series but no axes (`0 text runs`): the axes from `draft`, the data from
`vectors` (reference.md, `vector`). No series (a raster figure): the quick path.

## Quick path

1. **Draft.** `T draft <image>` finds the axes, the grid and the colors that draw data,
   reads the tick labels (`proposed: x:0,2,4,6 y:1,10,100`; read for sure, they are filled
   into the `next:` line) and writes one image of the labels left to read, tagged: `x1..`
   (x tick labels, left to right), `y1..` (bottom to top), `L1..` (legend entries, or labels
   written beside the curves when there is no legend). Look at that image if there is one
   (not the chart), and at the chart once to see what it is. With no series labels and the tick labels read for sure, `T draft <image> --out <work>/spec.json`
   writes the spec at once (step 2 done).
2. **Spec.** Run the `next:` line it printed with the values in tag order (`_` for an
   unlabeled tick or one you can't read) and the series names:
   `T draft <image> --labels "x:0,2,4,6 y:1,10,100" --names "L1:Control,L2:Treated" --out <work>/spec.json`.
   It writes the spec: the axes on the end ticks with the others as checks (log from the
   values), and one dataset per data color over the plot area with text and legend left out,
   `"algorithm": "auto"`, `curves` with `"near": "all"` for several curves of one color, and
   `ignoreGrid` for gray series on a gray grid. A fit residual over 1.5 px means a label is
   misread or skipped. A labeled right-hand y axis gets tags `r1..` and `r:` values: it
   becomes the axes `Plot (right)`; give the series read against it that axes with `--set`.
3. **Run.** `T run <work>/spec.json --quiet --issue-views`. Each dataset gets a check (its
   points drawn back over its ink), and the last line a verdict: `OK, nothing to look at`
   needs no image. For warnings, look at `issues.png` (crops of only the flagged spots) and
   the fix in [review.md](review.md).
4. **Fix and rerun.** Small changes with `--set`, saved into the spec:
   `T run <work>/spec.json --quiet --set "datasets[Series L1].extract.distance=90"`.
   Rename datasets with `--set "datasets[1].name=Control"`. For the spec format and the
   algorithms, see [reference.md](reference.md).
5. **Validate.** `run` already compares the data labels it can read (`data labels n of m
   agree`). Compare with every other value you know: numbers printed on the chart, in the
   caption or the brief. When the verdict says so (black/gray series, several series of one
   color: the check can't tell a wrong curve of the same color from the right one), look at
   the overlay `overlay-<image>.png` once, at a small size.
6. **Write.** `T run <work>/spec.json --quiet --project --export <formats from the brief>`
   (`--overwrite` only if the brief allows it).

**Scans** (tilted, shaded paper): add `--clean` to both `draft` commands. It straightens and
flattens the image as WPD's Image Editing does; the edits are saved in the spec and the
project, and every position is on the edited image.

**Several panels:** `T panels <image>` lists them; run the quick path once per panel with
`--panel n` on both `draft` commands, and `--append` from the second panel on, so they go
into one spec, each panel with its own axes (`Panel n`).

Read instead, when:

| The figure | Read |
| --- | --- |
| `draft` finds no axes, a residual stays over 1.5 px, a tilted scan, date or category axes, a broken axis, a right axis `draft` misses | [calibrate.md](calibrate.md) |
| Bars | [bar.md](bar.md) (`draft` makes bar axes when most data colors draw bars) |
| Polar charts | [polar.md](polar.md) |
| Pie, donut or radar charts (`draft` says `looks like a pie`) | [pie_radar.md](pie_radar.md) |
| Series sampled at known X (dates, categories), markers missed, error bars, box plots, loops, values to place by hand | the method table in [reference.md](reference.md) |
| A position or size to measure (a marker, a line end, a tick) | the probes in [tools.md](tools.md) |

## Done when

- every series is covered along its whole length, and the marker counts match the chart
- no points sit on text, the legend, grid lines or other series
- the calibration checks are under ~0.3% of the axis
- the values agree with the numbers you know

If something can't be extracted reliably after a few tries, keep what is right and report
what isn't.

## Reply

Reply with only this block:

```
figure: <name>  project: projects/<name>.tar.gz  exports: <files or none>
datasets: <name> <n> points; <name> <n> points; ...
worst check: <x>% of axis (<axes name>)
notes: <points placed by hand, areas you are unsure of, what you left out; or none>
```
