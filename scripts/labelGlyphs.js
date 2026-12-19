#!/usr/bin/env node

/*
    WebPlotDigitizer - web based chart data extraction software (and more)

    Copyright (C) 2026 Ankit Rohatgi

    This file is part of WebPlotDigitizer.

    WebPlotDigitizer is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    WebPlotDigitizer is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with WebPlotDigitizer.  If not, see <http://www.gnu.org/licenses/>.
*/

// Makes javascript/core/labelGlyphs.js, the glyph templates of
// wpd.labelReader: each character it reads, drawn in common chart fonts at a
// large and a small size in headless Chromium, cut out and measured with
// wpd.labelReader's own functions (shape grid, aspect, height and place
// against the font's digits), near-duplicates dropped.
//
//   node scripts/labelGlyphs.js [--font-dir <dir>]...
//
// Fonts are system fonts by name (those missing are skipped) and font files
// found in the --font-dir folders (matplotlib's mpl-data/fonts/ttf has
// DejaVu, Computer Modern and STIX; Liberation is in
// node_modules/pdfjs-dist/standard_fonts). The output depends on the fonts
// found: the file header lists them.

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'javascript/core/labelGlyphs.js');
const CLASSES = '0123456789eExkKM%+×';
const SIZES = [48, 13];
// near-duplicates (fewer templates read about as well: 411 of 984 here)
const SAME = +(process.env.SAME || 0.9);
const TOL = +(process.env.TOL || 0.15);
const SYSTEM_FONTS = [
    ['Arial', 'normal'],
    ['Arial', 'bold'],
    ['Helvetica', 'normal'],
    ['Helvetica', 'bold'],
    ['Helvetica Neue', 'normal'],
    ['Times New Roman', 'normal'],
    ['Times New Roman', 'bold'],
    ['Georgia', 'normal'],
    ['Verdana', 'normal'],
    ['Courier New', 'normal'],
    ['Menlo', 'normal'],
    ['Gill Sans', 'normal'],
    ['Futura', 'normal']
];
const FONT_FILES = ['DejaVuSans.ttf', 'DejaVuSans-Bold.ttf', 'DejaVuSerif.ttf', 'DejaVuSansMono.ttf', 'cmr10.ttf', 'cmss10.ttf',
    'STIXGeneral.ttf', 'LiberationSans-Regular.ttf', 'LiberationSans-Bold.ttf', 'LiberationSerif-Regular.ttf',
    'LiberationMono-Regular.ttf', 'Roboto.ttf', 'SourceSans3.ttf'
];

async function main() {
    const dirs = [path.join(ROOT, 'node_modules/pdfjs-dist/standard_fonts')];
    const argv = process.argv.slice(2);
    for (let k = 0; k < argv.length; k++) {
        if (argv[k] === '--font-dir') {
            dirs.push(argv[++k]);
        }
    }
    const files = [];
    for (const name of FONT_FILES) {
        const dir = dirs.find((d) => fs.existsSync(path.join(d, name)));
        if (dir && !files.some((f) => f.name === name)) {
            files.push({
                name: name,
                b64: fs.readFileSync(path.join(dir, name)).toString('base64')
            });
        }
    }
    const {
        chromium
    } = require('@playwright/test');
    const browser = await chromium.launch();
    const page = await browser.newPage();
    for (const f of ['tuning.js', 'stats.js', 'colorUtils.js', 'vision.js', 'labelReader.js']) {
        await page.addScriptTag({
            path: path.join(ROOT, 'javascript/core', f)
        });
    }
    const res = await page.evaluate(async ({
        files,
        systemFonts,
        classes,
        sizes
    }) => {
        const fonts = [];
        for (const f of files) {
            const bin = Uint8Array.from(atob(f.b64), (c) => c.charCodeAt(0));
            const family = 'file-' + f.name.replace(/\W/g, '-');
            const face = new FontFace(family, bin.buffer);
            await face.load();
            document.fonts.add(face);
            fonts.push({
                family: family,
                weight: 'normal',
                label: f.name
            });
        }
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d', {
            willReadFrequently: true
        });
        // a system font is there when text in it differs from the fallbacks
        const widthIn = (font) => {
            ctx.font = font;
            return ctx.measureText('0123456789eExkKM%').width;
        };
        for (const [name, weight] of systemFonts) {
            const a = widthIn(`${weight} 40px "${name}", monospace`),
                b = widthIn(`${weight} 40px "${name}", serif`);
            if (a === b) {
                fonts.push({
                    family: name,
                    weight: weight,
                    label: name + (weight === 'bold' ? ' Bold' : '')
                });
            }
        }
        // the glyph of text drawn in a font: all its ink as one glyph
        const draw = (text, family, weight, size, fallback) => {
            const w = Math.ceil(size * (text.length + 2)),
                h = Math.ceil(size * 2.2);
            canvas.width = w;
            canvas.height = h;
            ctx.clearRect(0, 0, w, h);
            ctx.font = `${weight} ${size}px "${family}", ${fallback}`;
            ctx.fillStyle = '#000';
            ctx.textBaseline = 'alphabetic';
            ctx.fillText(text, size, Math.round(1.5 * size));
            const d = ctx.getImageData(0, 0, w, h).data;
            const cov = new Float32Array(w * h);
            for (let i = 0; i < cov.length; i++) {
                cov[i] = d[4 * i + 3] / 255;
            }
            return {
                cov: cov,
                w: w,
                h: h,
                x0: 0,
                y0: 0
            };
        };
        const glyphs = (c) => wpd.labelReader.glyphsOf(c);
        const one = (seg) => {
            const gs = seg.glyphs;
            if (!gs.length) {
                return null;
            }
            const g = {
                x0: Math.min(...gs.map((q) => q.x0)),
                y0: Math.min(...gs.map((q) => q.y0)),
                x1: Math.max(...gs.map((q) => q.x1)),
                y1: Math.max(...gs.map((q) => q.y1)),
                labels: new Set()
            };
            gs.forEach((q) => q.labels.forEach((l) => g.labels.add(l)));
            g.w = g.x1 - g.x0 + 1;
            g.h = g.y1 - g.y0 + 1;
            return g;
        };
        const out = [];
        const used = [];
        for (const f of fonts) {
            let n = 0;
            for (const size of sizes) {
                // the font's digits: height and baseline
                const digits = [];
                for (const ch of '0123456789') {
                    const c = draw(ch, f.family, f.weight, size, 'monospace');
                    const g = one(glyphs(c));
                    if (g) {
                        digits.push(g);
                    }
                }
                const line = wpd.labelReader.lineOf(digits);
                for (const ch of classes) {
                    // missing in the font: drawn differently with two fallbacks
                    const c = draw(ch, f.family, f.weight, size, 'monospace');
                    const c2 = draw(ch, f.family, f.weight, size, 'serif');
                    if (c.cov.some((v, i) => Math.abs(v - c2.cov[i]) > 0.01)) {
                        continue;
                    }
                    const seg = glyphs(c);
                    const g = one(seg);
                    if (!g) {
                        continue;
                    }
                    const grid = wpd.labelReader.shapeOf(c, seg.labels, g);
                    out.push({
                        ch: ch,
                        grid: Array.from(grid),
                        aspect: g.w / g.h,
                        relH: g.h / line.H,
                        relY: (line.base - (g.y0 + g.y1 + 1) / 2) / line.H
                    });
                    n++;
                }
            }
            used.push(f.label + ' (' + n + ')');
        }
        return {
            templates: out,
            fonts: used
        };
    }, {
        files: files,
        systemFonts: SYSTEM_FONTS,
        classes: CLASSES,
        sizes: SIZES
    });
    await browser.close();

    // near-duplicates of a class dropped (shape correlation over SAME,
    // aspect, height and place within TOL; env SAME and TOL to try others)
    const norm = (v) => {
        const m = v.reduce((s, q) => s + q, 0) / v.length;
        const z = v.map((q) => q - m);
        const s = Math.sqrt(z.reduce((t, q) => t + q * q, 0)) || 1;
        return z.map((q) => q / s);
    };
    const kept = [];
    for (const t of res.templates) {
        t.n = norm(t.grid);
        const dup = kept.some((k) => k.ch === t.ch && Math.abs(k.aspect / t.aspect - 1) < TOL &&
            Math.abs(k.relH / t.relH - 1) < TOL && Math.abs(k.relY - t.relY) < TOL &&
            k.n.reduce((s, q, i) => s + q * t.n[i], 0) > SAME);
        if (!dup) {
            kept.push(t);
        }
    }
    // 4 bytes (class, aspect × 64, relH × 128, (relY + 0.5) × 128) and the
    // grid in 4 bits per cell
    const byte = (v) => Math.max(0, Math.min(255, Math.round(v)));
    const bytes = [];
    for (const t of kept) {
        bytes.push(CLASSES.indexOf(t.ch), byte(t.aspect * 64), byte(t.relH * 128), byte((t.relY + 0.5) * 128));
        const max = Math.max(...t.grid) || 1;
        for (let i = 0; i < t.grid.length; i += 2) {
            const a = Math.round(15 * t.grid[i] / max),
                b = Math.round(15 * t.grid[i + 1] / max);
            bytes.push((a << 4) | b);
        }
    }
    const data = Buffer.from(bytes).toString('base64');
    const header = fs.readFileSync(path.join(ROOT, 'javascript/core/labelReader.js'), 'utf8').split('*/')[0] + '*/\n';
    const body = `${header}
var wpd = wpd || {};

// Glyph templates of wpd.labelReader (generated by scripts/labelGlyphs.js; do
// not edit): ${kept.length} templates of "${CLASSES}" drawn at ${SIZES.join(' and ')} px in
// ${res.fonts.join(', ')}.
// Each: class index, aspect × 64, height / digit height × 128, (height of the
// middle above the baseline / digit height + 0.5) × 128, then the
// ${12} x ${12} shape grid at 4 bits per cell.
wpd.labelGlyphs = {
    classes: ${JSON.stringify(CLASSES)},
    grid: 12,
    data: "${data}"
};
`;
    fs.writeFileSync(OUT, body);
    console.log(`${kept.length} templates (${res.templates.length} drawn) from ${res.fonts.length} fonts, ${data.length} bytes -> ${path.relative(ROOT, OUT)}`);
}

main().catch((e) => {
    console.error(e);
    process.exit(1);
});
