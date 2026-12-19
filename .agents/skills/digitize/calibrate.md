# Calibrating by hand

Read this when `draft` finds no axes or its residual stays high, and for several panels,
tilted scans, date, category, broken or secondary axes, and panels `draft --panel` misses. `T` is `node scripts/digitize/cli.js`.
Write the axes into the spec yourself ([reference.md](reference.md) has the format); `draft`
can still write the datasets (`--labels` with the values it found, then replace the axes).

## Several panels

`T panels <image>` lists the plots in reading order, each frame and a crop box with room for
its tick labels; `draft --panel n` uses that crop. When a panel is not found, `T crop` it
into its own image and run the quick path on that, or calibrate it by hand below, with every
dataset's area (`box`) inside its panel. Panels of one figure go in one project.

## From the lines

1. `T lines <image> [--box <panel>]` lists the axis, frame and grid lines with sub-pixel
   positions, one per line, and the tick marks on them. It handles scans tilted by up to 3°
   and gives a tilted line's angle.
2. Match ticks to tick labels, read from a `T grid` view of the axis. Ticks are evenly spaced
   on linear axes and a decade apart on log axes.
   - Grid line positions are tick positions too: use them where a tick is missing, e.g. at
     the frame corners.
   - Not everything `lines` reports is an axis: its tick lists can include label glyphs and
     data lines touching the axis. Keep the evenly spaced ones that match labels.
3. Calibrate on two labeled ticks far apart on each axis (`x1`, `x2`, `y1`, `y2`), on the
   line's reported center (already the middle of the line in WPD's pixel coordinates). Add
   every other labeled tick as a `check`: over 1% of the axis means a tick paired with the
   wrong label, the wrong log/linear setting, or a broken axis.
4. Tilted image (a line has an angle): use the tick points as reported and set
   `"noRotation": false`.
5. No tick marks found (colored axes, ticks only outside the labels): read the tick centers
   from a `T grid` view zoomed 8–12x around each tick, to about 0.5 px.

`T axes <image> [--labels ...]` is what `draft` uses for the axes; run it alone to see the
ticks it found, or with `--min-length 0.15` for small plots.

## Special axes

- **Categories** with no tick marks (quarters, months, names under the points): calibrate X on
  the category centers numbered 1..N; the first and last centers are the first and last data
  points, or the plot width / N apart when the data stops short. Use `custom-x` with `xvals`
  1..N, and say in your reply what the numbers stand for.
- **Dates** are strings (`"2024/01/15"`), in the calibration and in `xvals`. Use them only when
  the labels are dates and the spacing is uniform in time.
- **Broken axis** (a gap with another scale beyond it): `draft --labels` adds the break when
  the tick values need two scales (three labeled ticks or more on each side); by hand, `"breaks"` on the axes, see [reference.md](reference.md).
- **Second Y axis** on the right (when `draft` finds none): another XY axes with the same `x1`/`x2` and the right axis's
  `y1`/`y2`; the datasets read against it name it.
- Bar and polar charts: [bar.md](bar.md), [polar.md](polar.md).
