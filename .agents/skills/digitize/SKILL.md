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
reliably. The tool `scripts/digitize/cli.js` does the pixel work with WPD's own code. Work from
the root of this repository.

The files of this skill:

| File | Read it |
| --- | --- |
| SKILL.md (this file) | to run a batch: inputs, figures, one agent per figure, serving, report |
| [figure.md](figure.md) | to digitize one figure (what each figure's agent follows): the quick path |
| [reference.md](reference.md) | the spec format, methods and algorithms, to change a spec beyond `--set` |
| [calibrate.md](calibrate.md) | only when the axes need calibrating by hand (no axes found, panels, tilted, dates, categories) |
| [tools.md](tools.md) | only to measure positions, sizes or colors with the probes |
| [bar.md](bar.md), [polar.md](polar.md), [pie_radar.md](pie_radar.md) | only for bar, polar, or pie/donut/radar charts |
| [review.md](review.md) | only for the warnings or problems a run shows |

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

## 3. Prepare the images and find the figures

```
node scripts/digitize/cli.js prepare <paths...> --out digitized/<batch>
```

This converts every image to PNG and renders every PDF page (at 3x, `--scale` to change, and
`--pages 2,5-7` to choose pages) into `digitized/<batch>/images/`, listed in `manifest.json`.

For PDF pages, let the tool find the figures:

```
node scripts/digitize/cli.js figures <page.png> --crop digitized/<batch>/images
```

It writes each figure on the page (the plot with its labels, legend and titles; panels of one
figure together; not the body text or caption) as `<page>-fig<k>.png`. Look at the crops, a
small view each, to see what they are, and read the captions from the page only when you
need them. Pages where it finds nothing (figures without axes lines, photos): look at the
page and cut the figure out by hand:

```
node scripts/digitize/cli.js grid <page.png> --out <view.png>      # find the figure's pixel box
node scripts/digitize/cli.js crop <page.png> --box x0,y0,x1,y1 --out digitized/<batch>/images/<figure>.png
```

A small figure (crops narrower than about 1500 px, or `draft` finds no ticks: they are
only a few pixels long) needs a sharper image: `prepare` that page again with `--scale 8`
or `12` into another folder and crop the same box multiplied by scale / 3.

Images that are a single chart need no cropping. Make one project per figure; the panels of
a multi-panel figure go in one project, each panel with its own axes. Note what you already
know about each figure (chart type, panels, values in the caption or text) for its brief.

## 4. Digitize each figure with a fresh agent

Each figure takes many tool calls and image views. Give **each figure to a new agent** (the
Agent tool in Claude Code) so that one figure's work does not weigh on the next: this halves
the tokens of a batch. Run up to 3 at a time. With a single figure, or without a way to start
agents, follow [figure.md](figure.md) yourself, one figure at a time.

The agent starts with nothing but its brief, so make the brief complete:

```
Digitize one figure into a WebPlotDigitizer project with the digitize skill's tool.
Work from the repository root <absolute path>. Read .agents/skills/digitize/figure.md
and follow it.
- image: digitized/<batch>/images/<figure>.png
- PDF: <path> page <N>, crop box <x0,y0,x1,y1 (the box `figures` printed) | none>   (PDF figures only: for `vectors`)
- work folder: digitized/<batch>/<figure>/
- project name: <name>   (projects/<name>.tar.gz; --overwrite only if the user agreed)
- exports: <csv,xlsx | none>
- what I know: <chart type, panels, axes, series and legend, values printed in the caption or text>
Reply with only the summary block figure.md describes.
```

Names are plain file names, e.g. `smith2021_fig3`. Check each summary: if an agent reports a
problem it could not fix, you can start a new agent on that figure with what went wrong in its
brief.

## 5. Serve the projects for review

1. Check for a running WPD: `curl -s http://localhost:8080/api/config`. JSON with
   `projectWrites` means WPD's server is up on that port.
2. If it isn't running, check that the app is built: `index.html` and `wpd.min.js` exist in
   the repo root. If not, run `npm run build`, which needs Python 3 with `jinja2` and `babel`.
3. Start the server in the background: `node server.js` (add `--port 8090` if 8080 is taken).
   It keeps running after you finish. Tell the user it's running and how to stop it.
4. If the app can't be built, the projects still open at https://automeris.io/wpd/ through
   File > Load Project From Disk.

## 6. Report

Give the user:

- **A table, one row per figure:** its review link `http://localhost:<port>/?project=<name>.tar.gz`,
  the datasets with point counts, the worst calibration check, and notes. Notes cover points
  placed by hand, areas you're unsure of, and anything you left out.
- **Where the other files are:** the exports, the overlays and the specs, all in
  `digitized/<batch>/`. Running a spec again regenerates everything.
- **Dates in Excel:** dates come out as text in the calibration's format (e.g. `2024/01/15`);
  in Excel they are text cells, not Excel dates. Say so if the user asked for Excel.
- **What to look at in WPD:**
  - The datasets in the left tree; clicking one shows its points on the image.
  - The automatic-extraction settings (color, mask, algorithm), saved with each extracted
    dataset, so the user can rerun or adjust it.
  - View Data, for the numbers.
  - Saving fixes back to the server needs `npm run start:writable`.
