# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

WebPlotDigitizer (WPD) is a computer vision-assisted tool for extracting numerical data from images of charts and graphs. It's a browser-based application (v5.5) written primarily in vanilla JavaScript, with a Python build system and an optional Electron-based desktop app.

- **License**: GNU AGPL v3
- **Main Author**: Ankit Rohatgi (plots@automeris.io)
- **Repository**: https://github.com/automeris-io/WebPlotDigitizer
- **Live App**: https://automeris.io

## Quick Start Commands

### Development (with Docker)
```bash
docker compose up --build               # Install dependencies, build, and host on localhost:8080
docker compose run wpd npm run build    # Rebuild artifacts
docker compose run wpd npm run format   # Auto-format code
docker compose run wpd npm run test     # Run tests
http://localhost:8080/tests             # View test results
```

### Development (without Docker)
```bash
npm install     # Install dependencies
npm run build   # Build artifacts (runs prebuild script)
npm start       # Start the local server (server.js) and open WPD in the browser
npm run start:writable  # Same, and let WPD save projects into projects/
npm run format  # Auto-format code
npm run test    # Run Karma tests in ChromeHeadless
npm run test:e2e  # Run Playwright end-to-end UI tests (needs `npm run build` first)
```

### Desktop App (Electron)
```bash
cd desktop
./fetch_wpd.sh      # Fetch WPD artifacts from parent directory
npm install         # Install dependencies
npm start           # Start local dev server
npm run package     # Build desktop app (output in ./out)
```

## Build System

The build process combines JavaScript files in a specific order and generates HTML pages with localization:

1. **Prebuild Phase** (`build.sh`):
   - Concatenates JavaScript files into `combined.js` (order matters, see below)
   - Updates translation files using `pybabel` (6 languages: en_US, zh_CN, fr_FR, de_DE, ru, ja)
   - Renders HTML templates with Jinja2 to produce localized pages (`renderHTML.py`; Help → About shows the commit built from, from git or else `WPD_COMMIT`/`WPD_COMMIT_DATE` (Docker build args, since `.git` is not copied in), "with local changes" when `javascript/`, `templates/` or `styles/` differ from it)
   - Writes `projects/index.json` (the project list for static web servers) with `node server.js --write-index`

2. **Build Phase**:
   - Minifies `combined.js` into `wpd.min.js` using UglifyJS

3. **Output**:
   - `wpd.min.js` (minified, combined JavaScript)
   - `index.html`, `dev.html`, `offline.html`, `cloud.html` (base template + 6 language variants)
   - Localization files in `locale/` directory

### JavaScript Concatenation Order (from `build.sh`)
The order is critical for dependencies:
1. `javascript/core/*.js` - Core data structures and algorithms
2. `javascript/core/curve_detection/*.js` - Curve detection algorithms
3. `javascript/core/point_detection/templateMatcherAlgo.js` - Point detection
4. `javascript/core/axes/*.js` - Axis type definitions (XY, Polar, Ternary, Map, Bar, Image)
5. `javascript/widgets/*.js` - UI widgets (graphicsWidget, dataTable, tree, popups, etc.)
6. `javascript/tools/base/*.js` - Base tool classes
7. `javascript/tools/*.js` - Tool implementations (image editing, detection, calibration, etc.)
8. `javascript/controllers/*.js` - Page controllers managing workflows
9. `javascript/services/*.js` - Services (events, file I/O, data export, preferences)
10. `javascript/main.js` - Entry point

## Architecture

### High-Level Structure

**Frontend (Vanilla JavaScript)** - Single-page application with a global `wpd` namespace.

```
Core Data Models
  ├── PlotData - Container for all project data (axes, datasets, measurements)
  ├── Dataset - Data point collection with optional metadata
  ├── DataPoint - Single extracted point
  └── Axes (hierarchy) - XYAxes, BarAxes, PolarAxes, TernaryAxes, MapAxes, ImageAxes

Detection & Extraction
  ├── Auto Detection - Algorithms (AveragingWindow, BlobDetector, TemplateMatching, etc.)
  ├── Curve Detection - Custom Independents, X-step interpolation, Bar Extraction
  └── Point Detection - Template Matching algorithm with workers

UI Layer
  ├── Graphics Widget - Multi-layered canvas system for display/interaction
  ├── Widgets - Data table, tree view, popups, toolbars, sidebars
  ├── Controllers - Coordinate high-level workflows (calibration, detection, measurements)
  └── Tools - User interaction tools (manual point detection, image editing, etc.)

Services
  ├── Events - Custom event dispatch system
  ├── Save/Resume - Project save/load (.tar.gz project file or JSON)
  ├── Data Export - CSV, MATLAB (.mat), Excel (.xlsx), Python (.py)
  ├── Cloud Integration - Loading projects from the cloud build (`cloud.js`)
  └── File Manager - Load images, PDFs, tarballs
```

### Core Modules

**`javascript/core/`** - Data structures and algorithms
- `plotData.js` - Main data container (PlotData class)
- `dataset.js` - Dataset model with data points and connections; error bars per point (`setErrorBar(i, 'y'|'x', ends)`: two ends in image pixels, saved on the point as `errorBars`, moved by image edits; the table gets `Y Lo`/`Y Hi` (or `X ...`, `Value ...` on bar axes) for the data value that changes along them); box plot boxes per point (`setBox`: edges, whiskers, half width in pixels, the point is the median; `Whisker Lo`/`Q1`/`Q3`/`Whisker Hi` columns); points placed or moved by hand are flagged `manual`, estimated points (curve crossings) `interpolated` and drawn hollow (both saved on the point) and an algorithm run keeps them (`algoManager.run`), dropping automatic points within 3 px
- `autoDetection.js` - Auto-detection algorithm management
- `colorAnalysis.js` - Series color palette (`wpd.colorAnalyzer.getPalette`): modes in CIELAB from a 5-bit histogram, anti-aliased edge blends folded into their color, background/chromatic/neutral kinds, a suggested color distance per color; eyedropper sampling (3×3 similar pixels) and snapping to the palette. The color picker's chips and the digitize tool's `colors` use it
- `dateConversion.js` - Date/time value parsing
- `dataProviders.js` - Format-specific data retrieval
- `calibration.js` - Axis calibration helpers
- `mathFunctions.js` - Numerical utilities
- `imagePipeline.js` - Non-destructive image edits: ops (crop, rotate, flip, perspective, resample, grid-removal paint, cleaning ops from `imageCleaning.js`) replayed on the original pixels, with forward/inverse coordinate maps; tone adjustments; deskew estimate. DOM-free
- `annotationModel.js` - Annotation objects (line/arrow, rect, ellipse, polygon, Bézier path, text with leader, panel label, scale bar, placed image) as JSON in image pixels: hit testing, transforms through image edits, path sampling/SVG data, stroke simplification (RDP) and smoothing (Catmull-Rom), panel-label and scale-bar-length helpers. DOM-free
- `imageCleaning.js` - Cleaning ops run as pixel ops of the image pipeline: background flattening (closing filter on a reduced copy), median denoise (median-of-9 network, Huang histogram for 5×5), unsharp mask, global/adaptive (Sauvola) threshold, k-means palette and posterize, color removal, region erase. DOM-free
- `imageAnalysis.js` - Solid scale-bar detection (length to a fraction of a pixel), Otsu threshold (also used by the cleaning ops), connected components. DOM-free
- `vision.js` - `wpd.Mask` (binary mask as a `Uint8Array`, Set-compatible: `has`/`add`/`size`/iteration; `AutoDetectionData.binaryData` is one) and `wpd.vision` primitives: column/row runs, connected components (run-based union-find with area/bbox/centroid/covariance), exact Euclidean distance transform, Zhang–Suen skeleton with staircase pruning, Huber line fit, seeded `ransac1D` for evenly spaced positions (ticks). DOM-free
- `lineDetection.js` - `wpd.lineDetection.detect`: long, nearly horizontal/vertical lines (±3°, Hough-style voting per small angle) with sub-pixel centers, thickness, dark/faint style and tick marks; the digitize tool's `lines` and the plot frame use it. DOM-free
- `plotFrame.js` - `wpd.plotFrame.detect`: the plot frame from those lines (largest closed box, else the bottom-left axes L (also inside a border around the image), else the outer grid lines; hint points such as calibration points pick the panel), the plot area inside the lines (tilted frames included) and `areaMask`. The mask row's "Plot Area" button (`wpd.dataMask.limitToPlotArea`) uses it (on a multi-panel figure: the panel holding the axes' calibration points). `panels`: every plot of a multi-panel figure in reading order (boxes and axes Ls down to 8% of the image side; figure borders, insets and grid boxes left out; images over 1400 px searched reduced). DOM-free
- `textDetection.js` - `wpd.textDetection.find`: text-like ink (glyph-sized components grouped into lines by height, color and spacing; rows of identical shapes are markers, not text; lone glyphs count outside the plot area or as touching-letter words), `mask`. DOM-free
- `legendDetection.js` - `wpd.legendDetection.find`: legend entries (block/stroke/marker swatch left of a text line, entries aligned in a column or row) with series color and label box, the frame around them; `exclusionMask` (text + legend). The mask row's "Legend/Text" button (`wpd.dataMask.excludeLegendText`) uses it. DOM-free
- `strokeClass.js` - `wpd.strokeClass.classify(mask, W, H, {box})`: what one color draws in the plot area (`line`, `dashed`, `dotted`, `markers` with size and shape, `line+markers`, `bars` including outline/hatched, `area`, `mixed`), stroke width from slope-corrected runs across the stroke, x coverage. The digitize tool's `series` uses it. DOM-free
- `inkCheck.js` - `wpd.inkCheck.check(imageData, series, {exclude})`: render-and-compare quality check: each series' points drawn back (a line through them, discs for markers) over the ink of its color in its area: share of ink explained, unexplained ink regions (marker-shaped ones only for markers), points off the ink, jumps (steps that leave the ink, e.g. switching curves), duplicates; sparse series (chosen x values) only check points; `summary` gives one line; `issues` turns a result into places for the user: missed parts (ink left out next to the points on the curve), other marks (ink elsewhere, letters of a word grouped), stray points (off the ink, or out and back as a spike) and jumps (not steps that keep the slope beside them). The digitize tool's `run` uses it. DOM-free
- `guidedTrace.js` - `wpd.guidedTrace` (livewire): coverage of a color (0..1; an anti-aliased pixel by the color's share in its mix with the paper), the curve color under a click (`colorAt`, from the palette: nearby pixels vote by coverage and nearness; a colored curve beats black/gray axis, grid or text ink beside it), `snap` onto the ink, `Wire` (Dijkstra from a seed over a window: cheap on the color, dear off it; `pathTo` for the live preview), `shortestPath`, `centerline` (coverage-weighted middle across the stroke), `resample` (every step px along the path), `trace`. Loops, vertical parts and crossings (the clicks choose the curve) work. DOM-free
- `featureSnap.js` - `wpd.featureSnap.snap(imageData, x, y, {radius, color})`: the exact feature near a click, to a fraction of a pixel: the nearest ink piece in a window is a marker (weighted center; also a marker on its line, found as ink thicker than the strokes leaving), a dash or line (foot on its middle), a crossing (tick on an axis, frame corner: two line fits), a filled area's edge at half coverage or its corner. DOM-free. Snap on click (`wpd.clickSnap`) and the digitize tool's `snap` use it
- `areaFinder.js` - `wpd.areaFinder` (area charts): `trace` gives the band of a fill color per column (gaps over grid lines and text joined, the band nearest the previous column's) with its upper and lower edges, each a line's middle (rows weighted by their share of the line) or the fill's edge at half coverage (an outline half covered by the next layer of a stack: where that color stops); `composites` works out the opacity of translucent layers from the palette (colors reachable over the paper whose overlaps with the others are in it) and every overlap color of a layer, so `layerMask` takes a layer's pixels under the others too (nearest of its colors vs. the others'). DOM-free
- `heatmapFinder.js` - `wpd.heatmapFinder` (heatmaps): `colorBar` from two labeled ticks (on the bar or their marks beside it: the bar's middle is found across, then followed along to its ends, past a discrete bar's steps up to paper or an outline) as a lookup table in OKLab (scaled ×100) with values (linear or log) and `ambiguous` (alike colors far apart on the bar); `valueOf` (nearest point on the curve, a flat step's middle; `dist` = fit); `region` (rows/columns with the bar's colors, paper left out); `cells` (cell sides where the median change across rows/columns peaks, evenly spaced by `vision.ransac1D`, gaps' middles; else `cell` px; the median color of each cell's middle). DOM-free
- `boxFinder.js` - `wpd.boxFinder` (box plots): `boxAt(imageData, x, y, {dir, extent})` from a click inside a box: its sides (outline middles or fill edges), the rows it covers (over a white median), each value edge (outline band's middle or fill edge at half coverage), the median (strongest stroke across it, paper-colored too on filled boxes), whiskers (`errorBarFinder.followSide` from each edge's middle) and outliers (compact marks in its band beyond them; a pair overlapping along the axis splits); `findAll` (largest ink pieces in the plot area, long grid lines left out). DOM-free
- `errorBarFinder.js` - `wpd.errorBarFinder.find(imageData, x, y, {dir})`: the error bar at a point (marker or bar end): the thin stem leaving it along the value axis (through filled, hollow or paper-filled markers; lines crossing it are passed) to its cap (the cap's middle, sub-pixel) or its own end; the stem's color from a side over paper, then inside a bar it is drawn over by what stands out from the fill beside it; a hidden side mirrors the other (`mirrored`); `followSide` follows one side only (box whiskers). DOM-free
- `pieFinder.js` - `wpd.pieFinder` (pie and donut charts): `findDisc` (ink that is not paper, closed over separators and opened against labels; the most disc-like piece's convex hull gives the center and an ellipse for tilted pies; the rim refined along rays with a trimmed Gauss-Newton fit; a donut's hole), `wedges` (ring-median colors around the pie every ~0.3 px: runs of one color are wedges, edge blends, separator lines, anti-aliasing seams and labels covering only some rings are not; boundaries halfway between where the color leaves one wedge and reaches the next), `angleOf`/`pointAt` (pie angles: unit-circle angle plus tilt). DOM-free
- `radarFinder.js` - `wpd.radarFinder` (radar charts): `spokes` (thin lines out from the center: the share of radii where the pixel on the ray is darker than both pixels beside it, per 0.25°; the most evenly spaced spokes all present, the first one's angle near the clicked end), `vertices` (where a series' mask crosses each spoke out to 1.03 of the radius: the outermost piece close to the color, its middle or a fill's outer end, then an outline's corner as the meeting point of its two edges fitted across their strokes). DOM-free
- `reversibleAction.js` - `wpd.ReversibleAction`, base class of undoable actions (in core so controllers can extend it whatever their file order)
- `imageTransform.js` - Moves calibration points, data points, measurements and masks through an image edit and recalibrates axes

**`javascript/core/axes/`** - Axis type definitions
- `xy.js` - Standard Cartesian axes; broken axes (`addBreak`/`setBreaks`/`getBreaks`: other parts of the X or Y axis, each from two ticks with its own linear or log scale over the main calibration's positions; parts meet halfway between their nearest ticks, `getBreakLines` for drawing; saved as `breaks`, moved by image edits)
- `bar.js` - Bar chart axes
- `polar.js` - Polar coordinate axes
- `ternary.js` - Ternary diagram axes
- `map.js` - Geographic map axes
- `image.js` - Simple image coordinate system
- `circularChartRecorder.js` - Circular chart tools
- `radar.js` - Radar / spider axes (`wpd.RadarAxes`): calibration points Center and Tip (the end of the first spoke), the number of spokes (evenly spaced from the first), direction, the values at the center and the tips, per-spoke ranges for spokes with their own scale, spoke names (metadata `categories`). A point belongs to the nearest spoke (`spokeAt`); its value is its projection on the spoke. The table: `Label`, `Value`, `Spoke`. No value overrides or guided trace
- `pie.js` - Pie / donut axes (`wpd.PieAxes`): calibration points Center and Start (a rim point where angles start), direction, shape (axis ratio, tilt, hole: from Detect Pie, turned by image edits). Data points are wedge boundaries; each wedge runs to the next boundary in the direction (`wedgesOf`: start, sweep, percent; always 100% in all). Point labels as for bars (`Wedge0`..., or the axes' wedge names); no value overrides

**`javascript/core/curve_detection/`** - Curve extraction algorithms
- `averagingWindow.js`, `averagingWindowCore.js` - Averaging window algorithm
- `averagingWindowWithStepSize.js` - X-step algorithm
- `xStepWithInterpolation.js` - X-step with interpolation
- `customIndependents.js` - Custom independent variable handling
- `barExtraction.js` - Bar chart detection (`BarExtractionAlgo`, params ΔVal and Min Width) on top of `barFinder.js`
- `barFinder.js` - Bar finder (DOM-free): per-column run touching the baseline (value 0), sub-pixel ends from anti-aliasing (a thin dark edge crossed to its middle), outline/hatched bars filled between thin sides on the baseline (end at the far stroke's middle), columns grouped by agreeing ends with error-bar stems tolerated, median ends, bar-color axis lines left out, swatches/text off the baseline dropped, histogram bin grid (period aligning all sides) with empty bins; `findAll` runs it per palette color for grouped and stacked bars (series on the baseline, stack layers on a series' bars) and assigns bars to category slots. In the app: Bar Extraction's "All Colors" button (a dataset per color) and the bar axes' optional Categories (axes metadata `categories`, used as labels); bars off the baseline get `base`/`segment` columns
- `curveTracker.js` - `wpd.curveTracker.track(mask, W, H, {box, xStep})`: same-color curves that cross or touch, followed column by column (each track predicts y from a line through its last points; runs are matched to established tracks jointly (most tracks on runs of their own, then least cost; specks only when nearest); a run two tracks share is a crossing, where each follows its prediction and the points are flagged interpolated; young tracks never share and end after 3 empty columns, so specks start no shadow tracks; the stroke width comes from runs followed alone), pieces joined across gaps (dashed curves); then the global step (`resolveCrossings`): a piece starting beside a shared run is a branch leaving it (taken by the track whose entering fit agrees), and at each merged stretch the pairing of the branches is chosen by smooth fits from both sides (line or quadratic by BIC), the points inside following the fits (shallow and tangent crossings). The Averaging Window's "Separate Curves" button (`wpd.algoManager.separateCurves`) makes one dataset per track; `swapFrom`/`crossingPartner` back the X key of Adjust Point (`wpd.acquireData.swapCurvesAt`: the curves crossing at the selected point change places from there on; X again swaps back)
- `markerFinder.js` - `wpd.markerFinder.find(mask, W, H, {size})` and `wpd.MarkerFinderAlgo` ("Marker Finder", Marker Size `auto` or px): markers with no shape or size given. The marker is the commonest compact piece size (a group at half the area wins: overlapping pairs), the template its isolated pieces averaged (or, with none alone, a disc of the size `wpd.strokeClass` measures on the line); isolated pieces by likeness (cosine ≥ 0.6 within a pixel), larger pieces explained away a template at a time (unexplained ink covered minus background, ≥ half the template), centers re-optimized with the others in place. Overlaps and markers on a line of their color
- `blobdetector.js` - Blob/cluster detection
- `heatmap.js` - `wpd.HeatmapAlgo` ("Heatmap", XY/image/map axes; Cell `auto` or px): the color bar (`setColorBar`: two ticks in image pixels, their values, log; saved with the algorithm and drawn by `DataPointsRepainter`, set in the sidebar with `wpd.ColorBarTool` (two clicks) and the value fields with a preview of the bar), a point per cell with `value`/`row`/`col` columns; the region is the mask's or `heatmapFinder.region`. Exports (`dataExport.getDatasetTables`) add a "<name> matrix" table for datasets with those columns
- `areaFill.js` - `wpd.AreaFillAlgo` ("Area Fill", XY axes; ΔX): the upper edge of the picked color's area every ΔX px (`wpd.areaFinder`), inside the plot frame unless masked; a stacked layer (lower edge off the zero line) gets `lower`/`height` columns. Suggested when `wpd.strokeClass` sees an area (also a stacked layer: off the axis, 12 px or more thick)
- `radar.js` - `wpd.RadarAlgo` ("Radar Vertices", the algorithm for radar axes): a point per spoke where the picked color's series crosses it (`radarFinder.vertices`); spokes not found are named under Run; a run keeps the points placed by hand, one per spoke
- `pieWedges.js` - `wpd.PieWedgesAlgo` ("Pie Wedges", the algorithm for pie axes): every wedge from `wpd.pieFinder` as a boundary point near the rim, named in order from the start, with a `color` column

**`javascript/core/point_detection/`** - Point extraction algorithms
- `templateMatcherAlgo.js` - Template matching for point detection; `syntheticTemplate(shape, size)` draws marker templates
- `templateMatcherWorker.js` - Worker script: normalized cross-correlation over every window, with a summed-area table to skip sparse windows and integer sums (≈140× faster than before, same window scores); non-maximum suppression best score first (touching markers stay two matches); `refineMatches` for sub-pixel positions. Loads as a plain script too (for `matchTemplate`)

**`javascript/widgets/`** - UI widgets and layouts
- `annotationView.js` - SVG layer (`#annotationLayer`, inside `#canvasDiv`) that draws annotations over the image following zoom/rotation; also builds the standalone SVG export
- `graphicsWidget.js` - Central canvas system (8 layers: main, data, draw, hover, top + rotated versions; one raster pixel per device pixel, the layers snapped to whole device pixels so nothing is resampled); keys go to the active tool wherever the focus is, except in fields, popups, Enter/Space on a focused button, and Ctrl/Cmd shortcuts unless the tool has `handlesModifierKeys` (annotation tools)
- `clickSnap.js` - Snap on click (`wpd.clickSnap`): clicks of tools with `snapsClicks` (calibration, Add Point, Add Measurement) land on the feature under the cursor (`wpd.featureSnap`, within 8 screen px), a ring previews it, Alt clicks exactly; on/off with the magnet button in the top toolbar (kept in localStorage)
- `dataTable.js` - Spreadsheet-like data view
- `tree.js` - Hierarchical project tree (axes, datasets, measurements)
- `pointGroups.js` - Point group management UI
- `popups.js` - Modal dialog system
- `layoutManager.js` - Page layout coordination
- `zoom.js` - Magnified view (whole pixels, no smoothing; zoom window beside the sidebar; hidden or shown with the toolbar button, kept in localStorage)

**`javascript/tools/`** - User interaction tools
- `manualDetectionTools.js` - Click-based point detection; points are drawn by `graphicsHelper.drawPoint` as markers with a white halo and a dark ring, visible on a curve of their own color
- `errorBarTool.js` - Error Bars (B) in Manual Extraction (`wpd.ErrorBarTool`, XY/bar/image/map axes): click a point to find its error bar, Find All for the dataset, drag an end along the stem, Delete removes the selected point's; Vertical/Horizontal; drawn by `DataPointsRepainter` over a dark casing (`graphicsHelper.drawPolyline(..., cased)`, also box plots), mirrored halves dashed
- `boxPlotTool.js` - Box Plot (O) in Manual Extraction (`wpd.BoxPlotTool`): click inside a box or Find All (plot area from `wpd.plotFrame`); a point per box at its median, outliers in the dataset "<name> Outliers" (labeled on bar axes), drag an edge/whisker end/median along the value axis, Delete removes a box and its outliers; drawn by `DataPointsRepainter`
- `guidedTraceTool.js` - Trace (T) in Manual Extraction (`wpd.GuidedTraceTool`): clicks along a curve, the path between them follows its ink (preview to the cursor on the hover layer); Enter adds points every Step px (flagged manual), Backspace takes back a click, Esc cancels
- `axesCalibrationTools.js` - Axis calibration interface
- `measurementTools.js` - Measurement tools: add a distance/angle/area (stays on for the next; draft on the hover layer, Backspace takes back a point, an area closes with Enter, a double-click or a click on its first corner), select/drag/nudge points of any kind (Delete removes the item), delete by clicking a point or line; `MeasurementRepainter` draws all kinds with name and value
- `annotationTools.js` - Annotation tools: select (Shift+click and band multi-select, group move, resize, path node editing), drag shapes, polygon, pen (Bézier), freehand, text (drag for a leader), panel labels, scale bars; snapping with guides to the page and other objects (Alt turns it off)
- `imageEditingTools.js` - Crop and perspective (four corner handles) tools
- `colorPickerTools.js` - Eyedropper for extraction colors (snaps to the palette and sets the color distance)
- `gridDetectionTools.js` - Grid removal tools
- `imageOps.js` - Image pixel manipulation
- `base/boundingBoxTool.js` - Selection rectangle tool

**`javascript/controllers/`** - High-level workflow controllers
- `axesCalibration.js` - Axis calibration workflow; "Add Secondary Y" on an XY axes item (`addSecondaryY`, `wpd.XYSecondaryYCalibrator` in `axesCalibClasses.js`): two clicks on the other Y axis make a new XY axes with the primary's X points (metadata `secondaryOf`); datasets read against it choose it as their axes. "Add Axis Break" (`addAxisBreak`, `wpd.XYBreakCalibrator`): two ticks of another part of the X or Y axis; Remove Breaks in its sidebar. One axes per panel (`startPanels`): the Select Axes Type popup (`calibrateAxesDialog.js`) offers it for XY and bar axes when `wpd.plotFrame.panels` finds two or more panels; each panel is calibrated in turn (zoomed to it with `graphicsWidget.zoomToImageRect`, the panels outlined while calibrating), named "Panel k" with a dataset of the same name
- `autoDetection.js` - Auto-extraction configuration and execution; after a color is picked, a suggestion line under the Algorithm menu (what the color draws by `wpd.strokeClass`, the algorithm and ΔX for it, the Marker Finder for markers; applied only with its Apply button); after a run, a quality note under Run (`wpd.inkCheck.issues`): a line per kind of problem in plain words (parts of the curve or marks with no points, points not on the curve, jumps between curves, other marks of the color left out) with Show (zooms to each place in turn, outlined over the ink left out in red, `wpd.UnexplainedInkRepainter`) and a fix where there is one (Delete the stray points, Separate Curves); the rest is judged as after deleting the strays
- `manualDetection.js` - Manual point extraction workflow
- `gridDetection.js` - Grid removal workflow
- `measurements.js` - Measurements sidebar (`wpd.measurement`, `#measure-sidebar`, opened from the Measurements tree item): tool buttons (S select, A last kind added, D delete), Units (`setScaleAxes`: Map/Image axes or pixels for distances and areas; Set Scale calibrates Map axes and comes back with them, via `wpd.alignAxes.returnAfter`), the results list (per kind, View Data, delete per item). A kind's measurement object is created with its first item (`wpd.measurementModes.X.init`); the tree's Distance/Angle/Area items keep their axes select and Clear All
- `fileManager.js` - Image/project file loading
- `pasteImage.js` - Paste an image (Ctrl/Cmd+V, `wpd.pasteImage`): with nothing done it opens as the project's image; with work in the project a popup offers Add to Project (another image, like a canvas), Replace Project or Cancel; while annotating it is placed on the page; pastes into fields are left alone
- `imageEditing.js` - Image edits per image/page (`wpd.imageEdits`, saved in `misc.imageEdits` of the project and reapplied on load), undoable actions, and the Image Editing sidebar (including the Clean up panel with live preview)
- `analysis.js` - Find Scale Bar (`wpd.analysis`, beside Set Scale in the Annotations sidebar when the scale bar tool is on): finds a solid scale bar and makes map axes from the length typed for it
- `annotations.js` - Annotations per image/page (`wpd.annotations`, saved in `misc.annotations` and moved by image edits), placed images (data in `misc.annotationAssets`, objects hold a `ref`), multi-selection, scale bars kept on renamed axes (`renameAxes`), objects of removed kinds in older projects left out on load (data labels kept as plain text), resolution (dpi) check of pictures on canvases, copy/cut/paste of objects (clipboard text `wpd-annotations:` + JSON), the Annotations tree item and sidebar with its objects list (hide/lock), undo, Set Scale (map axes), SVG/PNG (1–4×)/clipboard export
- `svgImport.js` - Import SVG (file or pasted) as editable objects (`wpd.svgImport`): shapes, paths (all commands, arcs as Béziers), text and embedded images with transforms and computed styles; WPD's own SVG export re-imports exactly from its metadata
- `canvasDocs.js` - Canvases (File → New Canvas…): blank pages drawn at 96 px/in, added to the project as generated PNG files so all image features apply; size/unit/background saved in `misc.canvases`; SVG export at the physical size
- `datasetManagement.js` - Dataset operations (add, delete, configure)
- `pageManager.js` - Multi-page navigation (if document has multiple images)
- `undoManager.js` - Undo/redo state management

**`javascript/services/`** - Singleton services
- `events.js` - Custom event system (registers/dispatches events)
- `saveResume.js` - Project save/load: gzip-compressed `.tar.gz` project files (older `.tar` files still load; gzip is detected by magic number) and JSON
- `dataExport.js` - "Export All Datasets" dialog: CSV and MAT/XLSX/Python (via `tableExport.js`)
- `tableExport.js` - Shared MAT/XLSX/Python export entry point; tables are `{name, headers, rows}`
- `matWriter.js`, `xlsxWriter.js`, `zipWriter.js` - Dependency-free MAT-file Level 5, .xlsx and ZIP writers
- `compression.js` - gzip/DEFLATE via the browser's Compression Streams API
- `cloud.js` - Cloud build helpers (`wpd.isOffline`, `wpd.isLocalhost`, `CloudProject` loader)
- `serverProjects.js` - Projects in the server's `projects/` folder: `?project=<file>` at launch, "Load Project From Server" list, "Save to Server" (only when `api/config` says `projectWrites`). URLs are relative so WPD works under a sub-path (automeris.io serves it at `/wpd/`)
- `prefs.js` - User preferences/settings
- `download.js` - File download utilities
- `log.js` - Application logging

### Key Design Patterns

1. **Namespace Pattern**: Everything lives under `var wpd = wpd || {}` to avoid global pollution
2. **Module Pattern**: Services/controllers use IIFE (Immediately Invoked Function Expression) for encapsulation
3. **Class-Based**: Core models (PlotData, Dataset, Axes) use ES6 classes
4. **Event-Driven**: Controllers dispatch custom events for state changes
5. **Multi-Canvas Rendering**: graphicsWidget manages 8 HTML5 canvas layers with coordinate transformation

### Data Flow Example: Auto-Detection

1. User selects algorithm from dropdown in UI
2. `autoDetection.js` controller initializes color picker
3. User selects color range → `colorPicker` controller stores selection
4. `algoManager` creates appropriate algorithm instance (AveragingWindow, TemplateMatching, etc.)
5. Algorithm runs on image data → generates new DataPoints
6. `dataset.js` stores points; UI updates via event dispatch
7. User can manually refine → points saved to `PlotData`

## Testing

- **Framework**: Qunit + Sinon (mocking)
- **Test Runner**: Karma (configured in `karma.conf.js`)
- **Test Files**: `tests/*_tests.js`
- **Test Data**: `tests/files/*.json` (sample project files)

Run tests:
```bash
npm run test                    # Full test suite
http://localhost:9876/debug    # Interactive debugging (after starting Karma)
```

### Continuous integration
`.github/workflows/tests.yml` runs on pushes to `master` and on pull requests: `npm ci`, `npm run build` (with Jinja2 and Babel from pip), the Karma unit tests, then the Playwright e2e tests in Playwright's Chromium. On failure it uploads the Playwright report and traces as the `playwright-report` artifact.

### End-to-end UI tests (`tests/e2e/`)
- **Framework**: Playwright (`playwright.config.js`), run with `npm run test:e2e`
- Run against the **built** app (`index.html` + `wpd.min.js`) served by `server.js`; run `npm run build` first (a global setup warns if the build is older than `javascript/` or `templates/`)
- Use the installed Google Chrome by default; set `WPD_E2E_BROWSER=chromium` to use Playwright's Chromium (`npx playwright install chromium`)
- Drive real workflows through the UI (menus, popups, clicks on the canvas) on chart images drawn at test time, then check results through the `wpd` data model; any uncaught page error fails the test
- `tests/e2e/helpers.js` has the shared steps: `openApp`, `loadImage`, `calibrateXY`, `addPoints`, `clickImage` (image pixel → screen), `menu`, `download`, `makeChart`, `makePdf`
- Covered: XY/log calibration and manual extraction, pie and donut charts (`pie.spec.js`), radar charts (`radar.spec.js`), error bars (`error_bars.spec.js`), box plots (`box_plots.spec.js`), area charts (`area_charts.spec.js`), heatmaps (`heatmaps.spec.js`), secondary Y axes (`secondary_axis.spec.js`), broken axes (`axis_breaks.spec.js`), multi-panel figures (`panels.spec.js`), adding datasets, averaging window / box mask / X step extraction, project (.tar.gz and JSON) save → reload → load, Export All (CSV/MAT/XLSX/Python), crop with undo/redo, image editing, annotations (tools, scale bar, SVG/PNG export, image edits, save/load), every edit and annotation kept through .tar.gz/JSON/server projects per image and PDF page (`persistence.spec.js`), canvases and the dpi check (`canvas.spec.js`), drawing tools, multi-select, snapping, copy/paste and SVG import (`canvas_tools.spec.js`), Find Scale Bar (`scale_bar.spec.js`), measurements (`measurements.spec.js`), cleaning (`cleaning.spec.js`), multi-page PDF and multi-image projects, language switching, the About popup (`about.spec.js`)

`tests/e2e/server_projects.spec.js` covers the projects folder; `playwright.config.js` starts two `server.js` instances: a read-only one on the repo (with the example projects) and a writable one on a temporary folder.

### Regression suite for the extraction algorithms
`tests/regression/cases.js` draws ~30 synthetic charts (curves, markers, bars, including known hard cases) with exact truth, extracts them with WPD's algorithms as a careful user would, and scores them (curve distance/coverage/outliers, marker F1, bar errors). `tests/regression_tests.js` fails if any metric gets worse than `tests/files/regression_baseline.json`. `node scripts/regression.js` prints the table (`*` marks changes); after an improvement, `--update` rewrites the baseline. Put the before/after table in algorithm PRs. For larger benchmarks, APD's `tools/wpd-baseline` scores WPD on APD-Bench.

Unit tests are excluded from the main bundle (`karma.conf.js` excludes `main.js`), so all tests run without the entry point.

## Code Formatting

```bash
npm run format
```

Formats all JavaScript, HTML, and CSS files using `js-beautify` with `-n` (newline detection) and `-r` (recursive) flags.

## Localization

- **Extraction**: `pybabel extract` scans `templates/*.html` for `{{ _("string") }}` markers
- **Languages**: en_US (default), zh_CN, fr_FR, de_DE, ru, ja
- **File Structure**: `locale/{language}/LC_MESSAGES/messages.po`
- **Rendering**: Python script applies translations during HTML template rendering

To add a new string for translation, wrap it in `{{ _("string") }}` in templates or use `wpd.gettext("string")` in JavaScript.

## Server and Projects Folder

`server.js` is a dependency-free Node web server for running or self-hosting WPD. It serves the app and the `projects/` folder (`projects/index.json` is generated from the folder on each request), answers `GET api/config` with `{"projectWrites": bool}` and, only with `--allow-project-writes` / `WPD_ALLOW_PROJECT_WRITES=1`, accepts `PUT api/projects/<file>` (needs the `X-WPD-Request: 1` header, a same-origin `Origin`, a loopback `Host` when bound to loopback, a plain project file name, and `X-WPD-Overwrite: 1` to replace an existing file). It binds to 127.0.0.1 unless `--host`/`WPD_HOST` says otherwise (the Dockerfile sets 0.0.0.0). `node server.js --help` lists the options.

On a static host (automeris.io's Go backend serves the WPD folder at `/wpd/`), `projects/` is read-only and `api/config` is missing, so WPD offers no Save to Server.

Files in `projects/` other than `README.md` and `example_*` are git-ignored (users' own projects).

The `projects/example_*.tar.gz` demos are generated by `scripts/make_example_projects.js` (run `npm run build` first): it draws each chart on a canvas and calibrates/digitizes it in the built app, including averaging-window extraction.

## Digitize Skill and Tool

`.agents/skills/digitize/` is an agent skill (`/digitize <paths>` in Claude Code, through the symlink `.claude/skills/digitize`): an agent digitizes images/PDFs into WPD projects in `projects/` (reviewed at `?project=`) plus optional CSV/XLSX/MAT/Python/JSON exports. `SKILL.md` runs a batch and gives each figure to a fresh agent (brief template inside); `figure.md` is the per-figure workflow; `reference.md` documents the tool and the spec format, `bar.md`/`polar.md` the chart-type specifics and `review.md` the fix for each warning. Agents read only the files they need.

`scripts/digitize/cli.js` is the tool. It loads WPD's source files (`wpdScripts()`, the karma set) plus `scripts/digitize/page.js` into `scripts/digitize/page.html` in headless Chromium via an in-process `server.js`, so it needs `npm install` but no build. Commands:
- `prepare`: images/PDF pages → PNGs (pdf.js)
- `crop`, `grid` (zoomed view with a labeled pixel grid), `colors` (one line per color; `--json`), `panels` (the plots of a multi-panel figure: frame and crop box each)
- `axes`: XY calibration from the plot frame: major/minor ticks on the bottom and left lines (grid lines as fallback, corner ticks, category labels between ticks), even-spacing fit, log detection from minor ticks, tick labels (words of nearby text, rotated titles left out) in one tagged montage PNG; `--labels "x:... y:..."` prints the axes spec fragment with checks
- `series`: the plot frame, the legend entries (color, kind, label box) and per color what it draws in the plot area (`wpd.strokeClass`), stroke width, marker size/shape, x coverage, distance and matching legend entry; the agent's first command
- `profile` (runs of a color down columns/along rows), `pixels` (a small box as characters) and `snap` (approximate pixel → exact marker center, line, crossing, bar edge or corner; spec points take `"snap": true`): probes that answer position and size questions without an image
- `lines`: rotation-tolerant (±3°) line and tick detection with sub-pixel centers in WPD pixel coordinates (pixel x spans x..x+1); one compact line each, lines off the axes' angle left out (`--raw`: all, as JSON)
- `run <spec.json>`: builds axes and datasets with WPD's classes, runs the extraction algorithms (plus `markers`: the template matcher with a drawn shape, sub-pixel; `curves`: one of several same-color curves by `near`, with crossings; `trace`: the guided trace through `via` points), reports calibration-check errors, and writes `results.json` (with a `check` per extracted dataset from `wpd.inkCheck`; `--issue-views` writes `issues.png` with crops of only the flagged spots), overlays, the `.tar.gz` (same layout as `saveResume.buildProjectFile`, with file metadata for multi-image projects) and exports through `dataExport`/`xlsxWriter`/`matWriter`/`tableExport`; `--quiet` prints one line per axes/dataset, `--set path=value` patches (and saves) the spec first

Work folders go in `digitized/` (git-ignored). `tests/e2e/digitize_tool.spec.js` tests the tool end to end.

## HTML Templates

- **Base**: `templates/_base.html` (extends across all pages)
- **Components**: `_menubar.html`, `_navbar.html`, `_sidebars.html`, `_popups.html`, `_tree.html`, `_toolbars.html`, `_strings.html`
- **Entry Points**: 
  - `index.html` - Production (`app_mode = 'local'`); this is the build automeris.io serves, with no account menu
  - `offline.html` - Offline mode
  - `cloud.html` - Cloud mode (`app_mode = 'cloud'`): adds an account menu. automeris.io no longer has accounts or AI Assist and does not serve this build
  - `dev.html` - Development build

All are generated from Jinja2 templates with localization applied.

## Dependencies

### Core Dependencies
- `bootstrap-icons` - Icon library (CSS)
- `pdfjs-dist` - PDF rendering
- `tarballjs` - Tarball file handling (custom fork)

### Dev Dependencies
- `uglify-js` - JavaScript minification
- `js-beautify` - Code formatting
- `karma` + `karma-*-launcher` - Test runner + browser launchers
- `qunit` - Unit test framework
- `sinon` - Mocking/stubbing library

### Python (Build)
- `jinja2` - Template rendering
- `babel` (pybabel) - Localization extraction/compilation

## Desktop App (Electron)

Located in `desktop/` directory:
- Uses Electron v45 (Node.js 22.13+ to build)
- Electron Forge 8 for packaging
- The page runs sandboxed with context isolation; `desktop/preload.js` exposes `window.wpdDesktop` (used by `wpd.exit()`)
- Includes native installers for Linux (deb, rpm), Windows (Squirrel), and macOS (zip)
- Re-uses the main WPD artifacts from parent build

## Project Structure Summary

```
WebPlotDigitizer/
├── javascript/               # Main application source
│   ├── core/                # Data models & algorithms
│   ├── controllers/         # Workflow controllers
│   ├── tools/               # User interaction tools
│   ├── widgets/             # UI components
│   ├── services/            # Singleton services
│   └── main.js              # Entry point
├── templates/               # Jinja2 HTML templates
├── styles/                  # CSS files
├── locale/                  # Translation files
├── projects/                # Project files served by ?project= (example projects included)
├── scripts/                 # make_example_projects.js, digitize/ (agent digitizing tool)
├── .agents/skills/digitize/ # digitize agent skill (symlinked from .claude/skills/)
├── tests/                   # QUnit test suite
├── desktop/                 # Electron app wrapper
├── images/                  # Icons, screenshots, logo
├── build.sh                 # Prebuild script (concatenation, translations, HTML rendering)
├── format.sh                # Code formatter
├── karma.conf.js            # Test runner config
├── package.json             # Dependencies & scripts
├── Dockerfile               # Docker build image
├── compose.yaml             # Docker Compose for development
├── renderHTML.py            # Python script for HTML generation
└── server.js                # Local/self-hosting web server (projects folder, optional writes)
```

## Common Development Scenarios

### Adding a New Axis Type
1. Create `javascript/core/axes/newtype.js` inheriting from base axis class
2. Add UI controls in `templates/_sidebars.html`
3. Add controller in `javascript/controllers/` if needed
4. Update `autoDetection.js` algorithm list for applicability

### Adding a New Auto-Detection Algorithm
1. Create algorithm class in `javascript/core/curve_detection/`
2. Register in `autoDetection.js` controller's `updateAlgoList()`
3. Add UI config in popups if needed
4. Add tests in `tests/`

### Modifying the UI
1. Edit `templates/_*.html` files (components are split logically)
2. If adding strings, wrap in `{{ _("text") }}` for localization
3. Run `npm run build` to render HTML and minify JavaScript
4. CSS in `styles/` is concatenated and included in base template

### Fixing a Bug
1. Identify the module from architecture overview
2. Add test case in `tests/` if not present
3. Fix the bug in the source module
4. Run `npm run format` to maintain code style
5. Verify with `npm run test`

## Important Notes

- The app uses a global `wpd` namespace; all new code should follow this pattern
- `PlotData` is the root data container; all plot modifications flow through it
- Event system (`events.js`) enables loose coupling between controllers
- Canvas coordinate transformation is complex; see comments in `graphicsWidget.js` for frame details (screen → canvas → image)
- Point detection uses Web Workers (`templateMatcherWorker.js`) for parallelization
- All of WPD is AGPL. AI Assist was removed in 5.4, and automeris.io no longer has user accounts

## License & Attribution

- **License**: GNU AGPL v3
- **Author**: Ankit Rohatgi
- **Copyright**: 2010-2026

