#!/usr/bin/env node

/*
    WebPlotDigitizer - web based chart data extraction software (and more)

    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

// Command-line tools for digitizing plots with WPD's own code, made for AI
// agents (the /digitize skill) but usable by hand. It runs WPD's source in
// headless Chrome, so it needs `npm install` but not `npm run build`.
//
//   node scripts/digitize/cli.js <command> [options]
//
//   prepare <file|folder>... --out <dir> [--scale 3] [--pages 1,3-5]
//       Images and PDFs (folders: every image/PDF inside) -> PNGs in
//       <dir>/images, one per image or PDF page, listed in <dir>/manifest.json.
//   crop <image> --box x0,y0,x1,y1 --out <png> [--scale 1]
//       Cut a figure out of a page.
//   grid <image> --out <png> [--box x0,y0,x1,y1] [--step px] [--zoom z]
//       The image (or a zoomed part) with a labelled pixel grid, to read
//       positions off by eye.
//   lines <image> [--box x0,y0,x1,y1] [--min-length 0.2] [--raw]
//       Long horizontal/vertical lines (axes, frame, grid lines) and the tick
//       marks on them, with exact pixel positions, one line each. Lines at
//       another angle than the axes (usually pieces of data) are left out;
//       --raw lists every line as JSON.
//   colors <image> [--box x0,y0,x1,y1] [--top 12] [--json]
//       The colors in a region (series colors first, then gray/black), one
//       line each, with the share of anti-aliased edge pixels and a
//       suggested color distance.
//   figures <page.png> [--crop <dir>] [--json]
//       The figures on a document page (a rendered PDF page): each plot with
//       its labels, legend and titles, not the body text or caption; panels
//       of one figure together. --crop writes <dir>/<page>-fig<k>.png.
//   panels <image> [--json]
//       The plots of a multi-panel figure in reading order: each frame (box
//       or x/y axes) and a crop box with room for its tick labels, to crop
//       or pass as --box.
//   series <image> [--box x0,y0,x1,y1] [--top 12] [--json]
//       The plot frame, the legend (entries: swatch color, kind, label box)
//       and one line per color: what it draws in the plot area with text and
//       legend left out (line, dashed, dotted, markers, line+markers, bars,
//       area, mixed), stroke width or marker size and shape, x coverage, the
//       suggested color distance and its legend entry; says when the chart
//       looks like a pie/donut or box plots.
//   axes <image> [--out <png>] [--labels "x:0,2,4 y:0.1,1,10"] [--montage] [--min-length 0.25] [--json]
//       The XY calibration: the plot frame, the major/minor tick marks on its
//       bottom and left lines (grid lines when there are none), their even
//       spacing, log spacing of minor ticks, and the tick labels read
//       (wpd.labelReader, checked against the tick spacing): "proposed:"
//       values, and when both axes are sure, the axes spec fragment right
//       away. Otherwise (or with --montage) one numbered montage of the tick
//       labels (default <image>-labels.png): read the labels, then --labels
//       with one value per major tick (x left to right, y bottom to top; _
//       skips a tick) prints an axes spec fragment: the end ticks calibrate,
//       the others are checks.
//   draft <image> [--clean] [--panel n [--append]] [--labels "x:... y:..." --names "L1:A,L2:B" --out <spec.json>] [--name N] [--json]
//       Start here. Without --labels: the axes, the grid, the data colors,
//       the tick labels read (proposed values; sure ones fill the next
//       command) and one montage of the tick labels not read for sure and the
//       legend labels (tags x1.., y1.., L1..). With them (or --out alone and
//       tick labels read for sure): writes a spec (axes from the ticks, a dataset per
//       data color over the plot area, algorithm auto, curves near "all"
//       for several curves of a color, ignoreGrid for colors of the grid's).
//       --clean: scans: the edits they need (straighten, flatten the paper,
//       remove specks) applied first and saved in the spec ("imageEdits").
//       --panel n: panel n of a multi-panel figure (the panels command), its
//       axes named "Panel n"; --append adds it to the spec at --out.
//   polar <image> [--out <png>] [--labels "r:0.2,0.4 a:0,45"] [--json]
//       A polar plot's grid: the center (sub-pixel, from circle fits of the
//       rings), the rings' radii, the spokes' angles, and a montage of their
//       labels (tags r1.. inner to outer, a1.. counterclockwise from east;
//       default <image>-labels.png). --labels with one value per ring and
//       spoke (_ skips one; 45° reads as 45) prints a polar axes spec
//       fragment: origin, p1/p2 on valued rings at valued angles, checks.
//   profile <image> --color C (--x 101,215 | --y 300) [--distance D] [--box B] [--json]
//       Runs of a color down columns (--x) or along rows (--y): where a line
//       crosses, how thick it is, which of two crossing lines is where. One
//       line per column/row. The distance defaults to the palette's.
//   pixels <image> --box x0,y0,x1,y1 [--color C] [--distance D]
//       A small box (at most 160x100 px) as characters, one per pixel: with
//       --color, '#' the color, '+' its edges, '.' other; without, a letter
//       per palette color ('.' background, ':' blends).
//   snap <image> --at x,y[;x,y...] [--radius 8] [--color C] [--distance D] [--json]
//       The exact position of what is near each approximate pixel: a marker
//       center, a point on a line's middle, a crossing (tick on an axis,
//       grid corner), a bar's edge at half coverage or its corner. With
//       --color only ink of that color. Points of a spec take "snap": true.
//   vectors <pdf> [--page 1] [--scale 3] [--box x0,y0,x1,y1] [--json]
//       A vector figure in a PDF page, read from its drawing: one line per
//       series (line, markers, bars, area) with its style, point count, bbox
//       and plot frame, and per frame the axes from the tick marks and their
//       numeric labels (an axes spec fragment). Coordinates are those of the
//       page rendered by prepare at --scale; with --box (page px), those of
//       `crop --box` at scale 1. Datasets take the exact points with
//       "vector": {"pdf": ..., "page": ..., "series": k}.
//   run <spec.json> [--out <dir>] [--project] [--projects-dir <dir>]
//                   [--export csv,xlsx,mat,python,json] [--overwrite] [--hide-masks]
//                   [--quiet] [--issue-views] [--set path=value ...]
//       Calibrate and digitize as the spec says. Writes <dir>/results.json and
//       <dir>/overlay-<image>.png (points, calibration and masks drawn on the
//       image; --hide-masks leaves the mask areas out). --project writes
//       <projects-dir>/<name>.tar.gz (default: ./projects); --export writes
//       <dir>/<name>.<ext>. --quiet prints one line per axes and dataset.
//       Each extracted dataset is checked by drawing its points back over its
//       color's ink: the share of ink explained, unexplained ink regions,
//       points off the ink, jumps (switching curves). --issue-views writes
//       <dir>/issues.png with only the flagged spots, cropped from the overlay.
//       --set changes the spec file first, e.g.
//       --set "datasets[0].extract.distance=90" --set "datasets[Series A].extract.params.xStep=5"
//       (quoted; a value is read as JSON when it parses, otherwise as text).
//
// Uses Playwright's Chromium if installed (npx playwright install chromium),
// otherwise Google Chrome.

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const IMAGE_TYPES = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.bmp': 'image/bmp',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml',
};
const PROJECT_NAME = /^[A-Za-z0-9_][A-Za-z0-9 _.+()-]{0,200}$/;

function fail(message) {
    console.error(`error: ${message}`);
    process.exit(1);
}

function parseArgs(argv) {
    const args = {
        _: []
    };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a.startsWith('--')) {
            const key = a.slice(2).replace(/-([a-z])/g, (m, c) => c.toUpperCase());
            const next = argv[i + 1];
            let value = true;
            if (next != null && !next.startsWith('--')) {
                value = next;
                i++;
            }
            if (key === 'set') {
                // may be given several times
                (args.set = args.set || []).push(value);
            } else {
                args[key] = value;
            }
        } else {
            args._.push(a);
        }
    }
    return args;
}

function parseBox(s) {
    if (s == null) {
        return null;
    }
    const v = String(s).split(',').map(Number);
    if (v.length !== 4 || v.some((n) => !Number.isFinite(n))) {
        fail(`--box needs x0,y0,x1,y1 (got ${s})`);
    }
    return v;
}

function parsePages(s) {
    if (s == null) {
        return null;
    }
    const pages = [];
    for (const part of String(s).split(',')) {
        const m = /^(\d+)(?:-(\d+))?$/.exec(part.trim());
        if (!m) {
            fail(`--pages: cannot read "${part}"`);
        }
        const a = +m[1],
            b = m[2] ? +m[2] : a;
        for (let p = a; p <= b; p++) {
            pages.push(p);
        }
    }
    return pages;
}

function readImage(file) {
    const ext = path.extname(file).toLowerCase();
    if (!IMAGE_TYPES[ext]) {
        fail(`${file}: not an image this tool reads (${Object.keys(IMAGE_TYPES).join(' ')}); convert it to PNG first`);
    }
    return {
        b64: fs.readFileSync(file).toString('base64'),
        type: IMAGE_TYPES[ext]
    };
}

function writeB64(file, b64) {
    fs.mkdirSync(path.dirname(path.resolve(file)), {
        recursive: true
    });
    fs.writeFileSync(file, Buffer.from(b64, 'base64'));
}

function safeBase(name) {
    return name.replace(/[^A-Za-z0-9_.+()-]+/g, '_').replace(/^[^A-Za-z0-9_]+/, '') || 'image';
}

async function launchBrowser() {
    const {
        chromium
    } = require('@playwright/test');
    try {
        return await chromium.launch();
    } catch (err) {
        try {
            return await chromium.launch({
                channel: 'chrome'
            });
        } catch (err2) {
            fail('no browser: run `npx playwright install chromium` (or install Google Chrome)\n' + err.message);
        }
    }
}

// WPD's source in build order (build.sh), without the entry point and
// UI-only services; the same set the unit tests load.
// WPD's scripts (javascript/scripts.json, without main.js), then the page's own
function wpdScripts() {
    return [
        'node_modules/tarballjs/tarball.js',
        ...require('../scriptList.js').appScripts({
            entry: false,
            worker: true
        }),
        'scripts/digitize/vectors.js',
        'scripts/digitize/page.js',
    ];
}

async function withAgent(fn) {
    if (!fs.existsSync(path.join(ROOT, 'node_modules', 'tarballjs'))) {
        fail('dependencies missing: run `npm install` in the WPD folder');
    }
    const {
        createServer
    } = require(path.join(ROOT, 'server.js'));
    const server = createServer({
        host: '127.0.0.1',
        projectsDir: path.join(ROOT, 'projects'),
        allowProjectWrites: false
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await launchBrowser();
    try {
        const page = await browser.newPage();
        const errors = [];
        page.on('pageerror', (err) => errors.push(err.message));
        await page.goto(base + '/scripts/digitize/page.html');
        for (const src of wpdScripts()) {
            await page.addScriptTag({
                url: '/' + src
            });
        }
        if (errors.length) {
            fail('loading WPD failed: ' + errors.join('; '));
        }
        // errors thrown in the page come back without Playwright's prefix
        const call = (name, ...args) => page.evaluate(([name, args]) => window.wpdAgent[name](...args), [name, args])
            .catch((err) => {
                // the first line, without the page's stack
                const message = String(err.message).split('\n')[0].replace(/^page\.evaluate: (Error: )?/, '');
                const clean = new Error(message);
                clean.stack = message;
                throw clean;
            });
        return await fn(call);
    } finally {
        await browser.close();
        server.close();
    }
}

function listInputs(inputs) {
    const files = [];
    const add = (p) => {
        const st = fs.statSync(p);
        if (st.isDirectory()) {
            for (const f of fs.readdirSync(p).sort()) {
                if (!f.startsWith('.')) {
                    add(path.join(p, f));
                }
            }
        } else {
            const ext = path.extname(p).toLowerCase();
            if (IMAGE_TYPES[ext] || ext === '.pdf') {
                files.push(p);
            } else {
                console.error(`skipped ${p} (not an image or PDF)`);
            }
        }
    };
    for (const p of inputs) {
        if (!fs.existsSync(p)) {
            fail(`${p} does not exist`);
        }
        add(p);
    }
    return files;
}

async function cmdPrepare(args) {
    if (args._.length === 0 || !args.out) {
        fail('usage: prepare <file|folder>... --out <dir>');
    }
    const files = listInputs(args._);
    const imagesDir = path.join(args.out, 'images');
    fs.mkdirSync(imagesDir, {
        recursive: true
    });
    const used = new Set(fs.readdirSync(imagesDir));
    const unique = (name) => {
        let n = name,
            i = 2;
        while (used.has(n + '.png')) {
            n = `${name}_${i++}`;
        }
        used.add(n + '.png');
        return n + '.png';
    };
    const manifest = [];
    await withAgent(async (call) => {
        for (const file of files) {
            const base = safeBase(path.basename(file, path.extname(file)));
            if (path.extname(file).toLowerCase() === '.pdf') {
                const res = await call('renderPdf', fs.readFileSync(file).toString('base64'), {
                    scale: args.scale ? +args.scale : 3,
                    pages: parsePages(args.pages)
                });
                for (const p of res.pages) {
                    const name = unique(`${base}_p${p.page}`);
                    writeB64(path.join(imagesDir, name), p.png);
                    manifest.push({
                        image: path.join(imagesDir, name),
                        source: path.resolve(file),
                        page: p.page,
                        pageCount: res.pageCount,
                        width: p.width,
                        height: p.height
                    });
                }
            } else {
                const img = readImage(file);
                const res = await call('toPNG', img.b64, img.type);
                const name = unique(base);
                writeB64(path.join(imagesDir, name), res.png);
                manifest.push({
                    image: path.join(imagesDir, name),
                    source: path.resolve(file),
                    width: res.width,
                    height: res.height
                });
            }
        }
    });
    const manifestPath = path.join(args.out, 'manifest.json');
    let existing = [];
    if (fs.existsSync(manifestPath)) {
        existing = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    }
    fs.writeFileSync(manifestPath, JSON.stringify(existing.concat(manifest), null, 2) + '\n');
    console.log(JSON.stringify(manifest, null, 2));
}

// A line for each axis the tick values split in two scales (a break added)
function breakLines(axes) {
    const out = [];
    for (const [axis, list] of Object.entries((axes && axes.breaks) || {})) {
        for (const b of list) {
            out.push(`broken ${axis} axis: the ticks need two scales; a break added with the part ${b.p1[2]}..${b.p2[2]} ` +
                '(look that the axis is drawn broken there)');
        }
    }
    return out;
}

async function cmdVectors(args) {
    const file = args._[0];
    if (!file || path.extname(file).toLowerCase() !== '.pdf') {
        fail('usage: vectors <pdf> [--page 1] [--scale 3] [--box x0,y0,x1,y1] [--json]');
    }
    const res = await withAgent((call) => call('vectors', fs.readFileSync(file).toString('base64'), {
        page: args.page ? +args.page : 1,
        scale: args.scale ? +args.scale : 3,
        box: parseBox(args.box)
    }));
    if (args.json) {
        console.log(JSON.stringify(res));
        return;
    }
    console.log(`page ${res.page} of ${res.pageCount}, ${res.width}x${res.height} px` + (res.box ? ` (box ${res.box.join(',')})` : '') +
        `: ${res.paths} painted paths, ${res.texts} text runs`);
    if (res.paths === 0) {
        console.log('no vector drawing on this page (a raster image?): digitize the prepared PNG instead');
        return;
    }
    res.axes.forEach((a, k) => {
        console.log(`frame ${k + 1} [${a.frame.join(',')}]: ` + (a.spec ?
            `${a.spec.type} axes from ${a.tickSource.x === a.tickSource.y ? a.tickSource.x : a.tickSource.x + '/' + a.tickSource.y}, residual ` +
            Object.entries(a.residual).map(([k, v]) => `${k} ${v} px`).join(', ') +
            (Math.max(...Object.values(a.residual)) > 1 ? '  CHECK the labels' : '') + '\n  ' + JSON.stringify(a.spec) :
            `no axes (x labels ${a.x.length}, y labels ${a.y.length} matched; ${a.xTicks} x ticks, ${a.yTicks} y ticks)`));
    });
    if (res.axes.length === 0) {
        console.log('frame: none found');
    }
    const color = (s) => s.kind === 'line' ? s.stroke.color : s.fill || (s.stroke && s.stroke.color);
    for (const s of res.series) {
        let style = '';
        if (s.kind === 'line') {
            style = `${s.stroke.width} px ${s.stroke.dash.length ? 'dashed ' + s.stroke.dash.join(',') : 'solid'}`;
        } else if (s.kind === 'markers') {
            const z = s.size.map((v) => +v.toFixed(1));
            const size = z[0] === z[1] && z[2] === z[3] ? `${z[0]}x${z[2]}` : `${z[0]}-${z[1]}x${z[2]}-${z[3]}`;
            style = `${s.shape} ${size} px ${s.fill ? 'filled' : 'hollow ' + s.stroke.color}`;
        } else if (s.kind === 'bars') {
            style = s.baseline != null ? `${s.horizontal ? 'horizontal, base x' : 'base y'} ${s.baseline}` : 'no common base (stacked?)';
        }
        const what = s.kind === 'bars' ? `${s.count} bars` : `${s.count} points` + (s.pieces > 1 ? ` in ${s.pieces} pieces` : '');
        console.log(`  ${s.index} ${s.kind} ${color(s)}${style ? ' ' + style : ''}: ${what}, bbox [${s.bbox.join(',')}], ` +
            (s.frame >= 0 ? `frame ${s.frame + 1}` : 'outside the frames') + (s.label ? `, legend ${JSON.stringify(s.label)}` : '') +
            (s.labels ? `, labels ${JSON.stringify(s.labels)}` : ''));
    }
    console.log(`(${res.rules} axis, tick and grid lines left out)`);
}

async function cmdImageOp(args, op) {
    const file = args._[0];
    if (!file) {
        fail(`usage: ${op} <image> ...`);
    }
    const img = readImage(file);
    await withAgent(async (call) => {
        if (op === 'crop') {
            if (!args.out || !args.box) {
                fail('usage: crop <image> --box x0,y0,x1,y1 --out <png>');
            }
            const res = await call('crop', img.b64, {
                box: parseBox(args.box),
                scale: args.scale ? +args.scale : 1
            });
            writeB64(args.out, res.png);
            console.log(JSON.stringify({
                out: args.out,
                width: res.width,
                height: res.height,
                box: res.box
            }));
        } else if (op === 'grid') {
            if (!args.out) {
                fail('usage: grid <image> --out <png> [--box x0,y0,x1,y1] [--step px] [--zoom z]');
            }
            const res = await call('grid', img.b64, {
                box: parseBox(args.box),
                step: args.step ? +args.step : null,
                zoom: args.zoom ? +args.zoom : null
            });
            writeB64(args.out, res.png);
            console.log(JSON.stringify({
                out: args.out,
                box: res.box,
                zoom: res.zoom,
                step: res.step,
                note: res.note
            }));
        } else if (op === 'lines') {
            const res = await call('lines', img.b64, {
                box: parseBox(args.box),
                minLength: args.minLength ? +args.minLength : 0.2
            });
            console.log(`background ${JSON.stringify(res.background)}, box ${JSON.stringify(res.box)}`);
            if (args.raw) {
                // every line as JSON, one per line
                const show = (l) => JSON.stringify(Object.fromEntries(Object.entries(l).filter(([k, v]) =>
                    !(Array.isArray(v) && v.length === 0))));
                console.log(`horizontal lines (y = centre at mid-length; angle in degrees; ticks are [x, y, length]):`);
                res.horizontal.forEach((l) => console.log('  ' + show(l)));
                console.log(`vertical lines (x = centre at mid-length; angle in degrees; ticks are [x, y, length]):`);
                res.vertical.forEach((l) => console.log('  ' + show(l)));
                return;
            }
            for (const [horizontal, list] of [
                    [true, res.horizontal],
                    [false, res.vertical]
                ]) {
                const {
                    keep,
                    hidden
                } = axisAligned(list);
                console.log(`${horizontal ? 'horizontal' : 'vertical'} lines (${horizontal ? 'y' : 'x'} = centre at mid-length):` +
                    (keep.length ? '' : ' none'));
                keep.forEach((l) => console.log('  ' + lineText(l, horizontal)));
                if (hidden) {
                    console.log(`  (${hidden} line(s) at another angle left out, likely data; --raw lists them)`);
                }
            }
        } else if (op === 'profile') {
            if (!args.color || (!args.x && !args.y)) {
                fail('usage: profile <image> --color C (--x 101,215 | --y 300) [--distance D] [--box x0,y0,x1,y1]');
            }
            const list = (v) => v ? String(v).split(',').map(Number).filter(Number.isFinite) : [];
            const res = await call('profile', img.b64, {
                color: args.color,
                distance: args.distance != null ? +args.distance : null,
                xs: list(args.x),
                ys: list(args.y),
                box: parseBox(args.box)
            });
            if (args.json) {
                console.log(JSON.stringify(res));
                return;
            }
            console.log(`${args.color} within distance ${res.distance}; runs as first..last px (center, length)`);
            const runText = (runs) => runs.length ? runs.map((r) => `${r.a}..${r.b} (${r.center}, ${r.weight})`).join('  ') :
                'none';
            res.columns.forEach((c) => console.log(`  x ${c.x}: ${runText(c.runs)}`));
            res.rows.forEach((r) => console.log(`  y ${r.y}: ${runText(r.runs)}`));
        } else if (op === 'snap') {
            const at = String(args.at || '').split(';').filter(Boolean).map((s) => s.split(',').map(Number));
            if (at.length === 0 || at.some((p) => p.length !== 2 || !p.every(Number.isFinite))) {
                fail('usage: snap <image> --at x,y[;x,y...] [--radius 8] [--color C] [--distance D] [--json]');
            }
            const res = await call('snap', img.b64, {
                points: at,
                radius: args.radius != null ? +args.radius : 8,
                color: args.color || null,
                distance: args.distance != null ? +args.distance : null
            });
            if (args.json) {
                console.log(JSON.stringify(res));
                return;
            }
            res.forEach((r) => console.log(`${r.at.join(',')} -> ` + (r.snap ? `${r.snap.px.join(',')}  ${r.snap.kind}, moved ${r.snap.moved} px` :
                `nothing within ${args.radius || 8} px`)));
        } else if (op === 'pixels') {
            if (!args.box) {
                fail('usage: pixels <image> --box x0,y0,x1,y1 [--color C] [--distance D]');
            }
            const res = await call('pixels', img.b64, {
                box: parseBox(args.box),
                color: args.color || null,
                distance: args.distance != null ? +args.distance : null
            });
            const [x0, , x1] = res.box;
            if (res.distance != null) {
                console.log(`'#' ${args.color} (distance ${res.distance}), '+' edges, '.' other`);
            } else {
                console.log(`'.' background, ':' blends/other, ` + res.legend.map((l) => `${l.char} ${l.hex}`).join(', '));
            }
            // a ruler: x at every 10th column, then the last digit of each x
            const pad = ' '.repeat(7);
            let labels = '';
            for (let x = x0; x < x1; x++) {
                if (x % 10 === 0 && labels.length <= x - x0) {
                    labels = labels.padEnd(x - x0) + x;
                }
            }
            console.log(pad + labels.slice(0, x1 - x0 + 4));
            let ones = '';
            for (let x = x0; x < x1; x++) {
                ones += x % 10;
            }
            console.log(pad + ones);
            res.rows.forEach((r) => console.log(String(r.y).padStart(6) + ' ' + r.text));
        } else if (op === 'axes') {
            const labels = args.labels ? parseLabels(args.labels) : null;
            const res = await call('axes', img.b64, {
                labels: labels,
                montage: args.montage ? 'always' : !labels,
                minLength: args.minLength ? +args.minLength : 0.25
            });
            if (!res.x) {
                fail(res.frame ? `found a ${res.frame.kind} but no bottom and left lines; read the axes off a grid view` :
                    'no plot frame or axes lines found; read the axes off a grid view');
            }
            let montageOut = null;
            if (res.montage) {
                montageOut = args.out || file.replace(/\.[^./]+$/, '') + '-labels.png';
                writeB64(montageOut, res.montage.png);
                delete res.montage.png;
            }
            if (args.json) {
                console.log(JSON.stringify(res));
                return;
            }
            if (labels) {
                if (res.spec.errors) {
                    fail(res.spec.errors.join('; '));
                }
                const r = res.spec.residual;
                console.log(`fit residual (labeled ticks against a straight fit of their values): x ${r.x} px, y ${r.y} px` +
                    (Math.max(r.x || 0, r.y || 0) > 1.5 ? '  CHECK the values (a skipped or shifted label?)' : ''));
                breakLines(res.spec.axes).forEach((l) => console.log(l));
                console.log(JSON.stringify(res.spec.axes));
                return;
            }
            console.log(`frame ${res.frame.kind} ${JSON.stringify(res.frame.box)}` +
                (Math.abs(res.frame.angle) >= 0.05 ? ` tilted ${res.frame.angle}° (set noRotation false)` : ''));
            for (const [name, a] of [
                    ['x', res.x],
                    ['y', res.y]
                ]) {
                console.log(axisText(name, a));
            }
            if (montageOut) {
                console.log(`labels: ${montageOut} (${res.montage.width}x${res.montage.height}; tags x1.. left to right, y1.. bottom to top)`);
            }
            const proposed = proposedText(res);
            if (proposed) {
                console.log(proposed);
            }
            if (res.spec && res.spec.proposed) {
                const r = res.spec.residual;
                console.log(`fit residual: x ${r.x} px, y ${r.y} px; the axes spec:`);
                console.log(JSON.stringify(res.spec.axes));
                return;
            }
            const count = (a) => (a.anchors || []).length;
            if (!count(res.x) || !count(res.y)) {
                console.log('next: read the missing axis off a grid view (labels and their pixel positions)');
                return;
            }
            const guess = (a, name) => (a.read ? a.read.values.map((v) => v == null ? '?' : v) : Array(count(a)).fill('?')).join(',');
            console.log(`next: axes ${file} --labels "x:${guess(res.x, 'x')} y:${guess(res.y, 'y')}"` +
                (res.x.read || res.y.read ? ' (check the proposed values against the labels image)' : ''));
        } else if (op === 'draft') {
            // with --out alone: the tick labels as read, when sure
            const labels = args.labels ? parseLabels(args.labels) : args.out ? 'read' : null;
            const panel = args.panel != null ? +args.panel : null;
            // --clean: the edits a scan needs (straighten, flatten, denoise),
            // drafted on the edited image and saved in the spec
            let cleaned = null;
            if (args.clean) {
                cleaned = await call('clean', img.b64);
                console.log(cleaned.ops.length ? `clean: ${cleaned.reasons.join(', ')} -> ${cleaned.ops.map((o) => o.type).join(', ')}` :
                    'clean: nothing to do');
                if (cleaned.ops.length) {
                    img.b64 = cleaned.png;
                } else {
                    cleaned = null;
                }
            }
            const res = await call('draft', img.b64, {
                labels: labels,
                names: args.names ? parseNames(args.names) : null,
                minLength: args.minLength ? +args.minLength : 0.25,
                panel: panel
            });
            if (res.errors && !res.spec && !res.frame) {
                fail(res.errors.join('; '));
            }
            const panelArgs = (panel != null ? ` --panel ${panel}` + (panel > 1 ? ' --append' : '') : '') + (args.clean ? ' --clean' : '');
            if (labels && (labels !== 'read' || res.spec)) {
                if (labels === 'read') {
                    console.log(proposedText(res).replace(/^proposed:/, 'tick labels read:'));
                }
                if (res.errors) {
                    fail(res.errors.join('; '));
                }
                if (!args.out) {
                    fail('draft --labels needs --out <work folder>/spec.json');
                }
                const spec = res.spec;
                const outDir = path.dirname(path.resolve(args.out));
                const imagePath = path.relative(outDir, path.resolve(file)).split(path.sep).join('/');
                if (panel != null) {
                    // the panel's axes, and its datasets read against them
                    for (const a of spec.axes) {
                        a.name = `Panel ${panel}`;
                    }
                    spec.datasets.forEach((d) => (d.axes = `Panel ${panel}`));
                }
                // name first, then images, axes and datasets
                let ordered = {
                    name: args.name || safeBase(path.basename(file, path.extname(file))),
                    images: [imagePath],
                    axes: [],
                    datasets: []
                };
                if (args.append) {
                    if (!fs.existsSync(args.out)) {
                        fail(`--append: ${args.out} does not exist yet (draft the first panel without --append)`);
                    }
                    ordered = JSON.parse(fs.readFileSync(args.out, 'utf8'));
                    if (args.name) {
                        ordered.name = args.name;
                    }
                }
                let imageIndex = ordered.images.indexOf(imagePath);
                if (imageIndex < 0) {
                    ordered.images.push(imagePath);
                    imageIndex = ordered.images.length - 1;
                }
                if (cleaned) {
                    ordered.imageEdits = ordered.imageEdits || [];
                    ordered.imageEdits[imageIndex] = cleaned.ops;
                    for (let k = 0; k < ordered.images.length; k++) {
                        ordered.imageEdits[k] = ordered.imageEdits[k] || null;
                    }
                }
                const taken = new Set(ordered.axes.map((a) => a.name));
                for (const a of spec.axes) {
                    if (taken.has(a.name)) {
                        fail(`--append: the spec already has axes "${a.name}"`);
                    }
                    a.image = imageIndex;
                    ordered.axes.push(a);
                }
                const names = new Set(ordered.datasets.map((d) => d.name));
                for (const d of spec.datasets) {
                    if (names.has(d.name)) {
                        d.name += ` (${d.axes})`;
                    }
                    names.add(d.name);
                    ordered.datasets.push(d);
                }
                fs.mkdirSync(outDir, {
                    recursive: true
                });
                fs.writeFileSync(args.out, JSON.stringify(ordered, null, 2) + '\n');
                const added = {
                    axes: spec.axes,
                    datasets: spec.datasets
                };
                const r = res.residual;
                if (r) {
                    console.log(`fit residual: x ${r.x} px, y ${r.y} px` + (r.r != null ? `, right ${r.r} px` : '') +
                        (Math.max(r.x || 0, r.y || 0, r.r || 0) > 1.5 ? '  CHECK the values (a skipped or shifted label?)' : ''));
                }
                breakLines(added.axes[0]).forEach((l) => console.log(l));
                console.log(`${args.append ? 'added to' : 'wrote'} ${args.out}: ${added.axes[0].type} axes ${added.axes[0].name}, ${added.datasets.length} dataset(s): ` +
                    added.datasets.map((d) => `${d.name} (${d.extract.color}, ${d.extract.algorithm}` +
                        (d.extract.params && d.extract.params.near === 'all' ? ' near all' : '') + (d.extract.ignoreGrid ? ', grid ignored' : '') + ')').join('; '));
                if (spec.axes.length > 1 && spec.axes[1].name.endsWith('(right)')) {
                    console.log(`the right axis is "${spec.axes[1].name}": give each dataset read against it that axes, e.g. --set "datasets[Series L2].axes=${spec.axes[1].name}"`);
                }
                console.log(`next: run ${args.out} --quiet --issue-views`);
                return;
            }
            let montageOut = null;
            if (res.montage) {
                montageOut = file.replace(/\.[^./]+$/, '') + (panel != null ? `-panel${panel}` : '') + '-labels.png';
                writeB64(montageOut, res.montage.png);
            }
            if (args.json) {
                delete res.montage;
                console.log(JSON.stringify(res));
                return;
            }
            console.log((panel != null ? `panel ${panel} (offset ${res.offset.join(',')}): ` : '') +
                (res.frame ? `frame ${res.frame.kind} ${JSON.stringify(res.frame.box)}` : 'frame: none found'));
            if (res.chart) {
                console.log(chartText(res.chart));
                if (res.chart.kind !== 'box plots') {
                    console.log('next: a spec with pie axes and pie-wedges (pie_radar.md)');
                    return;
                }
            }
            if (res.x) {
                for (const [name, a] of [
                        ['x', res.x],
                        ['y', res.y]
                    ].concat(res.r ? [
                        ['r', res.r]
                    ] : [])) {
                    console.log(axisText(name, a).replace(/^r axis/, 'right y axis'));
                }
            }
            if (res.grid) {
                console.log(`grid: ${res.grid.lines} lines, color ${res.grid.colors.map((c) => 'rgb(' + c.join(',') + ')').join(' ')}`);
            }
            console.log(`series${res.bars ? ' (bars: bar axes on the y ticks, x labels name the bars)' : ''}: ` +
                (res.series.length ? res.series.map((c) => `${c.hex} ${c.kind}` + (c.curves > 1 ? ` (${c.curves} curves)` : '') +
                    (c.shapes ? ` (markers: ${c.shapes.join(', ')})` : '') +
                    (c.styles ? ` (lines: ${c.styles.join(', ')})` : '') +
                    (c.ignoreGrid ? ' on the grid' : '') + (c.legend ? (c.inlineLabel ? ` label ${c.legend}` : ` legend ${c.legend}`) : '')).join('; ') : 'none found'));
            const proposed = res.x ? proposedText(res) : '';
            if (proposed) {
                console.log(proposed);
            }
            if (montageOut) {
                console.log(`labels: ${montageOut} (tags x1.. left to right, y1.. bottom to top,` +
                    (res.r && !(res.r.read && res.r.read.sure) ? ' r1.. right axis bottom to top,' : '') +
                    ' L1.. legend entries and labels beside the curves' + (proposed ? '; tick labels read for sure left out' : '') + ')');
            }
            if (!res.x || !(res.x.anchors || []).length || !(res.y.anchors || []).length) {
                console.log('next: the axes were not found; calibrate by hand (calibrate.md)');
                return;
            }
            // values read for sure filled in (not bar categories)
            const q = (a, name) => a.read && a.read.sure && !(res.bars && name === 'x') ? a.read.values.map((v) => v == null ? '_' : v).join(',') :
                Array(a.anchors.length).fill('?').join(',');
            const tags = [...new Set(res.series.map((c) => c.legend).filter(Boolean).concat(res.legend ? res.legend.entries.map((e, k) => `L${k + 1}`) : []))]
                .sort((a, b) => +a.slice(1) - +b.slice(1)).map((t) => `${t}:?`).join(',');
            console.log(`next: draft ${file}${panelArgs} --labels "x:${q(res.x, 'x')} y:${q(res.y, 'y')}` +
                (res.r ? ` r:${q(res.r, 'r')}` : '') + '"' +
                (tags ? ` --names "${tags}"` : '') + ' --out <work folder>/spec.json');
        } else if (op === 'polar') {
            const labels = args.labels ? parsePolarLabels(args.labels) : null;
            const res = await call('polar', img.b64, {
                labels: labels,
                montage: !labels
            });
            if (!res.found) {
                fail('no polar grid found (concentric gray or black circles); read the center off a grid view');
            }
            let montageOut = null;
            if (res.montage) {
                montageOut = args.out || file.replace(/\.[^./]+$/, '') + '-labels.png';
                writeB64(montageOut, res.montage.png);
                delete res.montage.png;
            }
            if (args.json) {
                console.log(JSON.stringify(res));
                return;
            }
            if (labels) {
                if (res.spec.errors) {
                    fail(res.spec.errors.join('; '));
                }
                const r = res.spec.residual;
                console.log(`fit residual: r ${r.r} px (rings against a straight fit of their values), theta ${r.theta}° (angle values against the spokes)` +
                    (r.r > 1.5 || r.theta > 1 ? '  CHECK the values (a skipped or shifted label?)' : ''));
                console.log(JSON.stringify(res.spec.axes));
                return;
            }
            const lab = (t) => t.label ? '' : ' (no label)';
            console.log(`center ${res.center.join(',')}`);
            console.log(`rings (radius px, inner to outer): ` + res.rings.map((g) => `r${g.n} ${+g.r.toFixed(2)}${lab(g)}`).join('  '));
            console.log(`spokes (degrees counterclockwise from east on screen): ` +
                (res.spokes.length ? res.spokes.map((s) => `a${s.n} ${+s.angle.toFixed(2)}${lab(s)}`).join('  ') : 'none'));
            if (montageOut) {
                console.log(`labels: ${montageOut} (${res.montage.width}x${res.montage.height}; tags r1.. inner to outer, a1.. counterclockwise from east)`);
            }
            console.log(`next: polar ${file} --labels "r:${res.rings.map(() => '?').join(',')} a:${res.spokes.map(() => '?').join(',')}"` +
                ' (_ skips one)');
        } else if (op === 'figures') {
            const res = await call('figures', img.b64);
            if (args.crop) {
                fs.mkdirSync(args.crop, {
                    recursive: true
                });
                const base = path.basename(file, path.extname(file));
                for (let k = 0; k < res.length; k++) {
                    const cut = await call('crop', img.b64, {
                        box: res[k].box
                    });
                    res[k].out = path.join(args.crop, `${base}-fig${k + 1}.png`);
                    writeB64(res[k].out, cut.png);
                }
            }
            if (args.json) {
                console.log(JSON.stringify(res));
                return;
            }
            if (res.length === 0) {
                console.log('figures: none found (no plot frames or axes); look at the page and crop by hand');
                return;
            }
            console.log(`${res.length} figure${res.length > 1 ? 's' : ''} (reading order)`);
            res.forEach((f, k) => console.log(`  ${k + 1} box ${f.box.join(',')}` + (f.panels > 1 ? ` (${f.panels} panels)` : '') +
                (f.out ? ` -> ${f.out}` : '')));
        } else if (op === 'panels') {
            const res = await call('panels', img.b64);
            if (args.json) {
                console.log(JSON.stringify(res));
                return;
            }
            if (res.length === 0) {
                console.log('panels: none found (no frames or x/y axes of dark lines)');
                return;
            }
            console.log(`${res.length} panel${res.length > 1 ? 's' : ''} (reading order)`);
            res.forEach((p, k) => console.log(`  ${k + 1} ${p.kind} frame [${p.frame.join(',')}] crop ${p.crop.join(',')}`));
        } else if (op === 'series') {
            const res = await call('series', img.b64, {
                box: parseBox(args.box),
                top: args.top ? +args.top : 12
            });
            if (args.json) {
                console.log(JSON.stringify(res));
                return;
            }
            console.log(`background rgb(${res.background.join(',')})`);
            console.log(res.frame ? `frame ${res.frame.kind} ${JSON.stringify(res.frame.box)} (plot area inside the lines` +
                (Math.abs(res.frame.angle) >= 0.05 ? `, tilted ${res.frame.angle}°` : '') + ')' : 'frame: none found');
            if (res.legend) {
                console.log(`legend ${JSON.stringify(res.legend.box)}: ` + res.legend.entries.map((e, k) =>
                    `${k + 1} ${e.hex} ${e.kind} label ${JSON.stringify(e.label)}`).join('; '));
            } else {
                console.log('legend: none found');
            }
            res.series.forEach((c) => console.log('  ' + seriesText(c)));
            if (res.chart) {
                console.log(chartText(res.chart));
            }
        } else if (op === 'colors') {
            const res = await call('colors', img.b64, {
                box: parseBox(args.box),
                top: args.top ? +args.top : 12
            });
            if (args.json) {
                console.log(JSON.stringify(res));
                return;
            }
            console.log(`background rgb(${res.background.join(',')})`);
            res.colors.forEach((c) => console.log('  ' + colorText(c)));
        }
    });
}

// Lines of `lines` in one compact line each.
function lineText(l, horizontal) {
    const r = (v) => +(+v).toFixed(2);
    const [c, a0, a1, at0, at1] = horizontal ? ['y', 'x0', 'x1', 'yAtX0', 'yAtX1'] : ['x', 'y0', 'y1', 'xAtY0', 'xAtY1'];
    const other = horizontal ? 'x' : 'y';
    let s = `${c} ${r(l[c])}`;
    if (l.angle) {
        s += ` (${r(l[at0])} at ${other} ${l[a0]} to ${r(l[at1])} at ${other} ${l[a1]}, ${l.angle}°)`;
    }
    s += `  ${other} ${l[a0]}..${l[a1]}  ${l.thickness} px ${l.style}`;
    for (const side of horizontal ? ['ticksAbove', 'ticksBelow'] : ['ticksLeft', 'ticksRight']) {
        const ticks = l[side] || [];
        if (ticks.length) {
            // [x, y, length]: on a straight line only the position along it
            const pos = ticks.map((t) => l.angle ? `[${r(t[0])},${r(t[1])}]` : String(r(horizontal ? t[0] : t[1])));
            const lens = new Set(ticks.map((t) => t[2]));
            s += `\n      ${side.replace('ticks', 'ticks ').toLowerCase()} (${lens.size === 1 ? 'length ' + [...lens][0] :
                'lengths ' + ticks.map((t) => t[2]).join(',')} px) at ${other}: ${pos.join(' ')}`;
        }
    }
    return s;
}

// lines at the axes' angle (that of the longest line); others are mostly
// straight pieces of data
function axisAligned(list) {
    if (list.length === 0) {
        return {
            keep: [],
            hidden: 0
        };
    }
    const main = list.reduce((a, b) => (b.length > a.length ? b : a)).angle || 0;
    const keep = list.filter((l) => Math.abs((l.angle || 0) - main) <= 0.5);
    return {
        keep,
        hidden: list.length - keep.length
    };
}

function colorText(c) {
    const edges = c.edgePercent ? ` (+${c.edgePercent}% edges)` : '';
    return `${c.hex}  rgb(${c.rgb.join(',')})  ${c.percent}%${edges}  distance ${c.distance}${c.gray ? '  gray' : ''}`;
}

// `--labels "x:0,2,4 y:0.1,1,10"`: values per major tick; _ skips one;
// numbers, else text (dates).
function parseLabels(text) {
    const out = {};
    for (const part of String(text).trim().split(/\s+/)) {
        const m = /^([xyr]):(.*)$/.exec(part);
        if (!m) {
            fail(`--labels: expected x:v1,v2,... y:v1,v2,... [r:v1,v2,... for a right axis] (got ${part})`);
        }
        out[m[1]] = m[2].split(',').map((v) => v === '_' || v === '' ? null : Number.isFinite(+v) ? +v : v);
    }
    return out;
}

// --names "L1:Revenue,L2:Cost" (or "#1f77b4:Revenue"): series names by
// legend tag or color
function parseNames(text) {
    const out = {};
    for (const part of String(text).split(/,(?=\s*(?:L\d+|#[0-9a-fA-F]{6})\s*:)/)) {
        const k = part.indexOf(':');
        if (k < 0) {
            fail(`--names: expected L1:name,L2:name (got ${part})`);
        }
        out[part.slice(0, k).trim()] = part.slice(k + 1).trim();
    }
    return out;
}

// --labels of `polar`: "r:0.2,0.4,... a:0,45,..." (_ skips one)
function parsePolarLabels(text) {
    const out = {};
    for (const part of String(text).trim().split(/\s+/)) {
        const m = /^([ra]):(.*)$/.exec(part);
        if (!m) {
            fail(`--labels: expected r:v1,v2,... a:v1,v2,... (got ${part})`);
        }
        out[m[1]] = m[2].split(',').map((v) => v === '_' || v === '' || !Number.isFinite(parseFloat(v)) ? null : parseFloat(v));
    }
    return out;
}

// The tick label values `axes` read: "proposed: x:0,2,4 y:1,10,100 (...)"
// with what is unsure (flagged, fixed by the spacing, low confidence).
function proposedText(res) {
    const parts = [],
        notes = [];
    for (const name of ['x', 'y', 'r']) {
        const r = res[name] && res[name].read;
        if (!r) {
            continue;
        }
        parts.push(`${name}:${r.values.map((v) => v == null ? '?' : v).join(',')}`);
        notes.push(`${name} ${r.scale || 'no fit'}, confidence ${r.confidence}${r.sure ? '' : ' UNSURE'}`);
        r.fixed.forEach((k) => notes.push(`${name}${k + 1} read "${r.texts[k]}", fixed by the spacing`));
        r.flagged.forEach((k) => notes.push(`${name}${k + 1} read "${r.texts[k]}", off the others`));
        r.values.forEach((v, k) => {
            if (v != null && !r.fixed.includes(k) && !r.flagged.includes(k) && r.confidences[k] < 0.5) {
                notes.push(`${name}${k + 1} "${r.texts[k]}" unsure`);
            }
        });
    }
    return parts.length ? `proposed: ${parts.join(' ')} (${notes.join('; ')})` : '';
}

// One axis of `axes`: the line, the ticks and what their spacing says.
function axisText(name, a) {
    const major = a.anchors || [];
    const minor = (a.ticks || []).filter((t) => !t.major).length;
    if (!major.length) {
        return `${name} axis (${name === 'x' ? 'y' : 'x'} ${a.line}): no ticks or grid lines found`;
    }
    const what = a.source === 'grid' ? 'grid lines' : 'major ticks';
    const spacing = a.step ? `every ${a.step} px (rms ${a.rms})` + (a.outliers ? `, ${a.outliers} off the spacing` : '') +
        (a.offSpacing ? ` (${a.offSpacing} mark(s) off it left out)` : '') : 'uneven';
    const scale = a.log ? 'log (minor ticks at 2..9)' : minor && a.minorPerInterval ? `minor ${a.minorPerInterval} per interval` : '';
    const at = major.map((t) => `${name}${t.n} ${name === 'x' ? t.px[0] : t.px[1]}${t.label ? '' : ' (no label)'}`).join('  ');
    const majors = (a.ticks || []).filter((t) => t.major).length;
    return `${name} axis (${name === 'x' ? 'y' : 'x'} ${a.line}): ${majors} ${what} ${spacing}` +
        (scale ? `, ${scale}` : '') + (a.between ? `; labels between the ticks (categories), ${major.length} positions:` : '') +
        `\n  ${at}`;
}

// One color of `series` in one compact line.
function seriesText(c) {
    const what = c.kind === 'none' ? 'not in the plot area' : c.kind === 'markers' ? [
        `markers ${c.markerSize} px ${c.markerShape}`,
        `${c.pieces} found`,
        `x ${c.xCoverage}%`
    ].join(', ') : [
        c.kind,
        c.strokeWidth != null ? `${c.strokeWidth} px` : null,
        c.markerSize != null ? `markers ${c.markerSize} px` : null,
        c.dashes != null ? `${c.dashes} pieces` : null,
        `x ${c.xCoverage}%`
    ].filter(Boolean).join(', ');
    const legend = c.legend ? `  legend ${c.legend.index + 1} (${c.legend.kind}) label ${JSON.stringify(c.legend.label)}` : '';
    // marker shapes: series of the color told apart by their markers
    const shapes = c.shapes ? `\n  shapes: ${c.shapes.map((sh) => `${sh.shape} ${sh.count} (${sh.size} px${sh.legend != null ? ', legend ' + (sh.legend + 1) : ''})`).join('; ')}` : '';
    // dash patterns: series of the color told apart by line style
    const styles = c.styles ? `\n  styles: ${c.styles.map((st) => `${st.style} x ${st.x[0]}..${st.x[1]}` +
        (st.curves > 1 ? ` near [${st.near.join(', ')}]` : '') +
        (st.legend != null ? `, legend ${st.legend + 1}` : st.label ? `, swatch left of label [${st.label.join(',')}]` : '')).join('; ')}` : '';
    return `${c.hex}  ${what}  distance ${c.distance}${c.gray ? '  gray' : ''}${legend}${shapes}${styles}`;
}

// Apply `--set path=value` patches to a spec; returns descriptions.
function patchSpec(spec, sets) {
    const done = [];
    for (const item of sets) {
        const k = String(item).indexOf('=');
        if (k <= 0) {
            fail(`--set needs path=value (got ${item})`);
        }
        const pathText = item.slice(0, k).trim();
        let value = item.slice(k + 1);
        try {
            value = JSON.parse(value);
        } catch (e) {
            // text
        }
        const keys = [];
        for (const part of pathText.match(/[^.[\]]+|\[[^\]]*\]/g) || []) {
            keys.push(part.startsWith('[') ? {
                index: part.slice(1, -1)
            } : part);
        }
        let obj = spec;
        for (let i = 0; i < keys.length; i++) {
            const key = keys[i];
            const last = i === keys.length - 1;
            let prop = key;
            if (typeof key === 'object') {
                if (!Array.isArray(obj)) {
                    fail(`--set ${pathText}: [${key.index}] is not on a list`);
                }
                prop = /^\d+$/.test(key.index) ? +key.index : obj.findIndex((o) => o && o.name === key.index);
                if (prop < 0 || prop >= obj.length && !last) {
                    fail(`--set ${pathText}: no item [${key.index}]`);
                }
            }
            if (last) {
                const before = obj[prop];
                obj[prop] = value;
                done.push(`${pathText}: ${JSON.stringify(before)} -> ${JSON.stringify(value)}`);
            } else {
                if (obj[prop] == null) {
                    obj[prop] = typeof keys[i + 1] === 'object' ? [] : {};
                }
                obj = obj[prop];
            }
        }
    }
    return done;
}

// One line on whether anything needs looking at: warnings (issues.png and
// review.md), a calibration check over 0.3% of the axis, or series the
// check can't tell apart (one color for several datasets, black/gray) that
// deserve one look at the overlay.
function verdictText(r, issues) {
    const look = [];
    if (r.warnings.length) {
        look.push(`${r.warnings.length} warning(s)` + (issues ? ' (issues.png)' : ''));
    }
    const worst = Math.max(0, ...r.axes.map((a) => a.worstCheckErrorPercent || 0));
    if (worst > 0.3) {
        look.push(`a calibration check off by ${worst}% of the axis`);
    }
    const colorOf = (d) => d.extraction && d.extraction.color ? d.extraction.color.join(',') : null;
    const byColor = new Map();
    for (const d of r.datasets) {
        const c = colorOf(d);
        if (c) {
            byColor.set(c, (byColor.get(c) || 0) + 1);
        }
    }
    const shared = [...byColor].filter(([, n]) => n > 1).map(([c]) => c);
    const gray = [...byColor.keys()].filter((c) => {
        const [R, G, B] = c.split(',').map(Number);
        return Math.max(R, G, B) - Math.min(R, G, B) < 24;
    });
    const same = [...new Set(shared.concat(gray))];
    if (look.length) {
        return `verdict: look at ${look.join(', ')}`;
    }
    if (same.length) {
        return `verdict: checks OK; look at the overlay once: ${same.length} color(s) the check can't tell series apart in (same color for several datasets, or black/gray)`;
    }
    return 'verdict: OK, nothing to look at';
}

// what the run chose for an extraction: the algorithm "auto" picked, the
// plot area used for an extraction with no box, grid lines ignored
function extractionText(entry) {
    const e = entry.extraction;
    const parts = [];
    if (e && e.found) {
        parts.push(e.found);
    }
    // error bars: found per direction, with the halves mirrored
    for (const [dir, r] of Object.entries(entry.errorBars || {})) {
        parts.push(`${dir} error bars ${r.found} of ${r.of}` + (r.mirrored ? ` (${r.mirrored} mirrored)` : ''));
    }
    if (!e) {
        return parts.length ? ` {${parts.join('; ')}}` : '';
    }
    if (e.chosenFor) {
        const p = e.params || {};
        parts.push(`auto: ${e.algorithm} for ${e.chosenFor}` + (p.xStep ? ` (xStep ${p.xStep})` : ''));
    }
    if (e.area) {
        parts.push(`plot area [${e.area.join(',')}]` + (e.textPixelsLeftOut ? ', text/legend left out' : ''));
    }
    if (e.ignoreGrid) {
        parts.push('grid ignored');
    }
    if (e.colorBarFound) {
        const b = e.colorBarFound;
        parts.push(`color bar found: v1 at p1 [${b.p1.join(',')}], v2 at p2 [${b.p2.join(',')}]; ${b.ticks} ticks, ` +
            `${b.labeled.length} labeled`);
    }
    return parts.length ? ` {${parts.join('; ')}}` : '';
}

// series/draft's guess at a pie/donut or box plots
function chartText(k) {
    return k.kind === 'box plots' ? `looks like box plots: ${k.boxes} ${k.dir === 'y' ? 'vertical' : 'horizontal'} boxes (algorithm "box-plot")` :
        `looks like a ${k.kind} chart: ${k.wedges} wedges around ${k.center.join(',')} (axes type "pie")`;
}

// what pie/radar axes detection found
function foundText(f) {
    return f.spokes != null ? `${f.spokes} spokes, center ${f.center.join(',')}, tip ${f.tip.join(',')}` :
        `pie center ${f.center.join(',')}, radius ${f.radius}` + (f.ratio < 0.99 ? `, axis ratio ${f.ratio}` : '') +
        (f.hole > 0 ? `, donut hole ${f.hole}` : '') + `, start ${f.start.join(',')}`;
}

// the data labels compared with a dataset's values
function dataLabelText(entry) {
    const l = entry.dataLabels;
    return `data labels ${l.agree} of ${l.checked} agree` + (l.agree < l.checked ? ' (see warnings)' : '');
}

function summarize(entry) {
    const rows = entry.rows || [];
    const head = rows.length <= 8 ? rows : [...rows.slice(0, 4), '...', ...rows.slice(-3)];
    const fmt = (r) => r === '...' ? '    ...' : '    ' + r.map((v) => typeof v === 'number' ? +v.toPrecision(5) : v).join(', ');
    return [`  ${entry.name} [axes ${entry.axes}]: ${entry.count} points (${(entry.fields || []).join(', ')})${extractionText(entry)}`,
        ...head.map(fmt),
        ...(entry.check ? [`    check: ${entry.check.text}`] : []),
        ...(entry.dataLabels ? [`    ${dataLabelText(entry)}`] : [])
    ].join('\n');
}

async function cmdRun(args) {
    const specPath = args._[0];
    if (!specPath) {
        fail('usage: run <spec.json> [--out <dir>] [--project] [--export csv,xlsx,...]');
    }
    const spec = JSON.parse(fs.readFileSync(specPath, 'utf8'));
    if (args.set) {
        // patches are saved, so later runs keep them
        const changes = patchSpec(spec, args.set);
        fs.writeFileSync(specPath, JSON.stringify(spec, null, 2) + '\n');
        changes.forEach((c) => console.log('set ' + c));
    }
    const specDir = path.dirname(path.resolve(specPath));
    if (!spec.name || !PROJECT_NAME.test(spec.name) || spec.name.includes('..')) {
        fail('spec "name" must be a plain file name (letters, digits, space, _ . + ( ) -), e.g. "figure_3"');
    }
    if (!Array.isArray(spec.images) || spec.images.length === 0) {
        fail('spec "images" must list at least one image');
    }
    const outDir = args.out || specDir;
    const images = spec.images.map((p) => {
        const file = path.resolve(specDir, p);
        if (path.extname(file).toLowerCase() !== '.png') {
            fail(`${p}: images must be PNGs (use the prepare command)`);
        }
        return {
            file,
            name: safeBase(path.basename(file))
        };
    });
    if (new Set(images.map((i) => i.name)).size !== images.length) {
        fail('two images have the same file name');
    }
    const exportsList = args.export ? String(args.export).split(',').map((s) => s.trim()).filter(Boolean) : [];
    const projectsDir = path.resolve(args.projectsDir || path.join(ROOT, 'projects'));
    const projectFile = path.join(projectsDir, spec.name + '.tar.gz');
    if (args.project && fs.existsSync(projectFile) && !args.overwrite) {
        fail(`${projectFile} already exists (pass --overwrite to replace it)`);
    }

    // PDFs of "vector" datasets, by the path the spec gives
    const pdfs = {};
    for (const d of spec.datasets || []) {
        if (d.vector) {
            if (!d.vector.pdf) {
                fail(`dataset "${d.name}": vector needs "pdf" (its path, relative to the spec)`);
            }
            const file = path.resolve(specDir, d.vector.pdf);
            if (!fs.existsSync(file)) {
                fail(`dataset "${d.name}": ${d.vector.pdf} does not exist`);
            }
            pdfs[d.vector.pdf] = fs.readFileSync(file).toString('base64');
        }
    }
    const result = await withAgent((call) => call('run', spec, images.map((i) => ({
        name: i.name,
        png: fs.readFileSync(i.file).toString('base64')
    })), {
        project: !!args.project,
        exports: exportsList,
        hideMasks: !!args.hideMasks,
        issueViews: !!args.issueViews,
        pdfs
    })).catch((err) => fail(err.message.replace(/^page\.evaluate: (Error: )?/, '').split('\n')[0]));

    fs.mkdirSync(outDir, {
        recursive: true
    });
    const written = [];
    fs.writeFileSync(path.join(outDir, 'results.json'), JSON.stringify(result.report, null, 1) + '\n');
    written.push(path.join(outDir, 'results.json'));
    result.overlays.forEach((b64, i) => {
        const f = path.join(outDir, `overlay-${path.basename(images[i].name, '.png')}.png`);
        writeB64(f, b64);
        written.push(f);
    });
    if (result.issues) {
        const f = path.join(outDir, 'issues.png');
        writeB64(f, result.issues.png);
        written.push(f);
    }
    if (result.project) {
        writeB64(projectFile, result.project);
        written.push(projectFile);
    }
    for (const [ext, b64] of Object.entries(result.exports || {})) {
        const f = path.join(outDir, `${spec.name}.${ext}`);
        writeB64(f, b64);
        written.push(f);
    }

    const r = result.report;
    console.log(`project "${spec.name}": ${r.axes.length} axes, ${r.datasets.length} datasets`);
    for (const a of r.axes) {
        const bad = a.checks.filter((c) => c.errorPercentOfAxis > 1);
        console.log(`  axes ${a.name} (${a.type}, image ${a.image}): ` +
            (a.found ? foundText(a.found) : a.checks.length ? `${a.checks.length} checks, worst error ${a.worstCheckErrorPercent}% of axis` : 'no checks') +
            (bad.length ? ` <- CHECK: ${bad.map((c) => `${c.axis}=${c.expected} read as ${c.got}`).join('; ')}` : ''));
    }
    for (const d of r.datasets) {
        console.log(args.quiet ? `  ${d.name} [axes ${d.axes}]: ${d.count} points${extractionText(d)}` + (d.check ? `; check ${d.check.ok ? d.check.text : 'FAILED (see warnings)'}` : '') +
            (d.dataLabels ? `; ${dataLabelText(d)}` : '') :
            summarize(d));
    }
    (r.notes || []).forEach((n) => console.log('note: ' + n));
    if (r.warnings.length) {
        console.log('warnings:');
        r.warnings.forEach((w) => console.log('  - ' + w));
    }
    console.log(verdictText(r, result.issues));
    if (args.issueViews) {
        console.log(result.issues ? `issues.png: ${result.issues.count} flagged spot(s), the overlay cropped around each` :
            'no flagged spots (no issues.png)');
    }
    if (args.quiet) {
        console.log(`wrote ${written.length} file(s) to ${path.relative(process.cwd(), outDir) || '.'}` +
            (result.project ? ` and ${path.relative(process.cwd(), projectFile)}` : ''));
        return;
    }
    console.log('wrote:');
    written.forEach((f) => console.log('  ' + f));
}

async function main() {
    const [cmd, ...rest] = process.argv.slice(2);
    const args = parseArgs(rest);
    if (cmd === 'prepare') {
        await cmdPrepare(args);
    } else if (['crop', 'grid', 'lines', 'colors', 'panels', 'figures', 'series', 'axes', 'draft', 'polar', 'profile', 'pixels', 'snap'].includes(cmd)) {
        await cmdImageOp(args, cmd);
    } else if (cmd === 'vectors') {
        await cmdVectors(args);
    } else if (cmd === 'run') {
        await cmdRun(args);
    } else {
        const usage = fs.readFileSync(__filename, 'utf8').match(/\/\/   node scripts[\s\S]*?\n\n/)[0];
        console.log(usage.replace(/^\/\/ ?/gm, '').trimEnd());
        process.exit(cmd ? 1 : 0);
    }
}

if (require.main === module) {
    main().catch((err) => fail(err.stack || err.message));
}

// for other scripts (scripts/regression.js)
module.exports = {
    ROOT,
    launchBrowser,
    wpdScripts
};
