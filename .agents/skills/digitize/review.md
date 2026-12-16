# Review: warnings and fixes

Look up only the warnings `run` printed, or the problem you see in the overlay.

## Warnings

| Warning | Cause | Fix |
| --- | --- | --- |
| `no calibration checks` | No `checks` on the axes | Add every other labelled tick as a check |
| `a calibration check is off by N% of the axis` (and `<- CHECK` on the axes line) | A tick paired with the wrong label; log/linear wrong; a broken axis; on tilted scans, `noRotation` still true | Check the pairing on a `grid` view; check `xLog`/`yLog`; set `"noRotation": false` when lines have an angle; split a broken axis into two axes |
| `no points` | Wrong color or too small a `distance`; the area misses the series; `blobs` diameters exclude the markers | `series` (or `colors --box` on the series) to get its color; widen the area; set `minDia`/`maxDia` around the marker size measured on a `grid` view |
| `custom-x found n of m xvals` | No curve pixels at some X values, usually the ends of the line or under an axis | Add those as `points` with `px` from a zoomed `grid` view |
| `point(s) lie well outside the calibrated area` | The area reaches the legend, labels or ticks outside the plot; or a calibration error | Inset the area inside the frame; `exclude` the legend and labels; recheck calibration |

## Seen on the overlay

| Problem | Fix |
| --- | --- |
| Points on text, the legend or tick marks | `exclude` boxes around them; inset the area by more than the tick length |
| Points jump to another series at crossings | A `band` include along each curve, excluding the crossing; or a smaller `distance` |
| Gaps in a curve | Larger `distance` (anti-aliased or JPEG); smaller `xStep`; a dashed line needs nothing more if the gaps are the dashes |
| Points on grid lines | Grid lines of a similar color: lower `distance`, or `exclude` them with thin boxes |
| Two points per marker, or markers merged | `blobs` with `minDia`/`maxDia`; for touching markers or markers on a line, `markers` with the shape and size |
| `markers` misses some markers, or matches line pieces | measure `size` (and `stroke` if hollow) with `pixels`; lower `threshold` for misses, raise it for line pieces |
| Too few points on steep parts | `averaging-window` with a smaller `yStep` |
| Values disagree with numbers printed on the chart | Recheck the calibration first, then the series' area |
