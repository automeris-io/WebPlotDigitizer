# Review: warnings and fixes

Look up only the warnings `run` printed, or the problem you see in the overlay.

## Warnings

| Warning | Cause | Fix |
| --- | --- | --- |
| `no calibration checks` | No `checks` on the axes | Add every other labeled tick as a check |
| `a calibration check is off by N% of the axis` (and `<- CHECK` on the axes line) | A tick paired with the wrong label; log/linear wrong; a broken axis; on tilted scans, `noRotation` still true | Check the pairing on a `grid` view; check `xLog`/`yLog`; set `"noRotation": false` when lines have an angle; split a broken axis into two axes |
| `no points` | Wrong color or too small a `distance`; the area misses the series; `blobs` diameters exclude the markers | `series` (or `colors --box` on the series) to get its color; widen the area; set `minDia`/`maxDia` around the marker size measured on a `grid` view |
| `custom-x found n of m xvals` | No curve pixels at some X values, usually the ends of the line or under an axis | Add those as `points` with `px` from a zoomed `grid` view |
| `check: N% of the ink explained` | Part of the series' ink in its area has no points near it: a part of the curve missed (a gap, an end, a steep part), or other ink of the same color in the area (text, legend, markers on the line, another curve) | Look at `issues.png`. Missed curve: widen the area, raise `distance`, a smaller step (`xStep`) or add `points`. Other ink: `exclude` it (it is fine to leave it if it is not data) |
| `check: unexplained ink region(s) [x0,y0,x1,y1]` | The largest pieces of that ink, as boxes | As above; each box is a crop in `issues.png` |
| `check: point(s) off the ink` | Points where the series has no ink: interpolated across a real gap, on another color, a wrong marker match | Remove interpolation across gaps (`averaging-window` instead of `x-step-interp`), check the color, raise the markers `threshold` |
| `check: jump(s) at (x, y)` | Two neighbors far apart in y with no ink between: the points switch between curves (a crossing, a same-color curve, a label) | A `band` include along the curve; `exclude` the crossing or label |
| `check: on the same ink as "X"` | Two datasets extracted the same curve | Change one's color, area or `distance` |
| `data label "L" ... reads v, point n ... is w` | The extracted value differs from the number printed beside it: calibration off, a point on the wrong bar or curve, or the label belongs to another point (a stacked bar's segment, a label for x) | Check the calibration and that point in the overlay; ignore it when the label is not that point's value |
| `point(s) lie well outside the calibrated area` | (Outside the plot frame too, where one is found.) The area reaches the legend, labels or ticks outside the plot; or a calibration error | Inset the area inside the frame; `exclude` the legend and labels; recheck calibration |

## Seen on the overlay

| Problem | Fix |
| --- | --- |
| Points on text, the legend or tick marks | `exclude` boxes around them; inset the area by more than the tick length |
| Points jump to another series at crossings | Same color: `curves` with `near` per curve, or `trace` with via points on both sides of the crossing. Other colors: a smaller `distance` |
| `curves run together at x a..b px` | Two curves of the color share ink over that stretch (shallow crossing, touching curves); the tracker estimated it and may have swapped the curves after it | Look at the overlay there. Swapped: `trace` the curve with via points on both sides of the stretch |
| `the trace crosses N stretch(es) off the ink` | The path between two via points left the ink: a gap in the curve (fine), or a via point on another curve or off the color | Check the overlay at the box given; move the via point onto the curve, or add one in between |
| `via point N is not on the color's ink` | No pixel of the color within 6 px | Read the position again from a `grid` view, or check the color |
| Gaps in a curve | Larger `distance` (anti-aliased or JPEG); smaller `xStep`; a dashed line needs nothing more if the gaps are the dashes |
| Points on grid lines | Grid lines of a similar color: lower `distance`, or `exclude` them with thin boxes |
| Two points per marker, or markers merged | `blobs` with `minDia`/`maxDia`; for touching markers or markers on a line, `markers` with the shape and size |
| `markers` misses some markers, or matches line pieces | measure `size` (and `stroke` if hollow) with `pixels`; lower `threshold` for misses, raise it for line pieces |
| Too few points on steep parts | `averaging-window` with a smaller `yStep` |
| Values disagree with numbers printed on the chart | Recheck the calibration first, then the series' area |
