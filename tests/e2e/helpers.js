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

// Shared helpers for the end-to-end UI tests. Tests drive the real UI (menus,
// popups, sidebars and clicks on the image canvas) and read results back from
// the app's data model.

const base = require('@playwright/test');
const fs = require('node:fs');

// `test` fails any test in which the page throws an uncaught error.
const test = base.test.extend({
    page: async ({
        page
    }, use) => {
        const errors = [];
        page.on('pageerror', (err) => errors.push(err.message));
        // the app asks before leaving the page (reload, language switch)
        page.on('dialog', (dialog) => dialog.accept());
        await use(page);
        base.expect(errors, 'uncaught errors in the page').toEqual([]);
    },
});
const expect = base.expect;

// Open the app and wait until the start image and "Load Image" popup are up.
async function openApp(page, path = '/index.html') {
    await page.goto(path);
    await waitForAppReady(page);
}

async function waitForAppReady(page) {
    await page.waitForFunction(() => window.wpd && wpd.appData && wpd.graphicsWidget &&
        wpd.appData.getFileManager().getFiles().length > 0);
    await expect(page.locator('#loading-curtain')).toBeHidden();
}

async function isPopupVisible(page, id) {
    return page.evaluate((id) => getComputedStyle(document.getElementById(id)).visibility === 'visible', id);
}

async function expectPopupVisible(page, id, visible = true) {
    await expect.poll(() => isPopupVisible(page, id)).toBe(visible);
}

async function closeStartPopup(page) {
    if (await isPopupVisible(page, 'load-new-image')) {
        // [Load] [Cancel]: by position, so this also works in other languages
        await page.locator('#load-new-image input[type=button]').nth(1).click();
        await expectPopupVisible(page, 'load-new-image', false);
    }
}

// Click an item in the top menu bar, e.g. menu(page, 'File', 'Save Project To Disk').
async function menu(page, header, item) {
    const $menu = page.locator('.wpd-menu', {
        has: page.locator('.wpd-menu-header', {
            hasText: header
        })
    });
    await $menu.hover();
    await $menu.locator('li', {
        hasText: item
    }).first().click();
}

// Draw a chart image in the browser and return it as PNG bytes.
// `draw` runs in the page with (ctx, width, height); white background.
async function makePng(page, width, height, draw) {
    const b64 = await page.evaluate(([width, height, drawSrc]) => {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        (new Function('return ' + drawSrc)())(ctx, width, height);
        return canvas.toDataURL('image/png').split(',')[1];
    }, [width, height, draw.toString()]);
    return Buffer.from(b64, 'base64');
}

// The standard test chart: 800x600, plot box from pixel (100,100) to (700,500)
// with x in [0, 10] and y in [0, 100]; `draw` adds the data.
const CHART = {
    width: 800,
    height: 600,
    // calibration pixels: X1, X2, Y1, Y2
    calPixels: [
        [100, 500],
        [700, 500],
        [100, 500],
        [100, 100]
    ],
    toPixel: (x, y) => [100 + x * 60, 500 - y * 4],
};

async function makeChart(page, draw) {
    return makePng(page, CHART.width, CHART.height, `(ctx, w, h) => {
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 2;
        ctx.strokeRect(100, 100, 600, 400);
        (${draw ? draw.toString() : '() => {}'})(ctx, w, h);
    }`);
}

// A polar plot, 800x600: gray rings at r 0.2..1.0 (50..250 px about
// POLAR's center), gray spokes every 45°, a black outer circle, angle labels
// outside it, ring labels along 22.5°, a blue curve r = 0.55 + 0.35 cos 3θ.
// compass: angles labeled clockwise from the top (0° up, 90° right).
const POLAR = {
    cx: 400.3,
    cy: 300.7,
    R: 250
};

async function makePolar(page, compass) {
    return makePng(page, 800, 600, `(ctx) => {
        const P = ${JSON.stringify(POLAR)}, compass = ${!!compass};
        const at = (r, deg) => [P.cx + r * Math.cos(deg * Math.PI / 180), P.cy - r * Math.sin(deg * Math.PI / 180)];
        ctx.strokeStyle = '#b0b0b0';
        ctx.lineWidth = 1;
        for (let k = 1; k < 5; k++) {
            ctx.beginPath();
            ctx.arc(P.cx, P.cy, P.R * k / 5, 0, 2 * Math.PI);
            ctx.stroke();
        }
        for (let d = 0; d < 360; d += 45) {
            ctx.beginPath();
            ctx.moveTo(P.cx, P.cy);
            ctx.lineTo(...at(P.R, d));
            ctx.stroke();
        }
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(P.cx, P.cy, P.R, 0, 2 * Math.PI);
        ctx.stroke();
        ctx.fillStyle = '#000000';
        ctx.font = '13px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (let d = 0; d < 360; d += 45) {
            ctx.fillText((compass ? (450 - d) % 360 : d) + '°', ...at(P.R + 20, d));
        }
        for (let k = 1; k <= 5; k++) {
            ctx.fillText((k / 5).toFixed(1), ...at(P.R * k / 5, 22.5));
        }
        ctx.strokeStyle = '#1f77b4';
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let t = 0; t <= 2 * Math.PI + 1e-9; t += 0.01) {
            const p = at(P.R * (0.55 + 0.35 * Math.cos(3 * t)), t * 180 / Math.PI);
            t === 0 ? ctx.moveTo(...p) : ctx.lineTo(...p);
        }
        ctx.stroke();
    }`);
}

// Load image/PDF files through the "Load Image" popup.
async function loadFiles(page, files) {
    if (!(await isPopupVisible(page, 'load-new-image'))) {
        await page.locator('button[data-tooltip="Load Image/PDF"]').click();
    }
    await page.locator('#file-load-box').setInputFiles(files);
    await expectPopupVisible(page, 'load-new-image', false);
}

async function loadImage(page, buffer, name = 'chart.png') {
    await loadFiles(page, {
        name,
        mimeType: 'image/png',
        buffer
    });
    // a new image asks for the axes type
    await expectPopupVisible(page, 'calibrate-axes-options');
}

// Screen position of an image pixel, then click it.
async function imageToScreen(page, x, y) {
    return page.evaluate(([x, y]) => {
        const rect = document.getElementById('main-canvas').getBoundingClientRect();
        const s = wpd.graphicsWidget.imageToScreenPx(x, y);
        return {
            x: rect.left + s.x,
            y: rect.top + s.y
        };
    }, [x, y]);
}

async function clickImage(page, x, y) {
    const p = await imageToScreen(page, x, y);
    await page.mouse.click(p.x, p.y);
}

async function dragImage(page, from, to) {
    const a = await imageToScreen(page, from[0], from[1]);
    const b = await imageToScreen(page, to[0], to[1]);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2);
    await page.mouse.move(b.x, b.y);
    await page.mouse.up();
}

// [Calibrate] [Cancel] in the "Select Axes Type" popup, by position so this
// also works in other languages
function calibrateAxesDialogButton(page, which) {
    return page.locator('#calibrate-axes-options input[type=button]').nth(which === 'calibrate' ? 0 : 1);
}

// Open the "Select Axes Type" popup from the project tree (works in any language).
async function openAddCalibration(page) {
    if (await isPopupVisible(page, 'calibrate-axes-options')) {
        return;
    }
    const axesLabel = await page.evaluate(() => wpd.gettext('axes'));
    await selectTree(page, axesLabel);
    await page.locator('#axes-group-tree-widget input[type=button]').first().click();
    await expectPopupVisible(page, 'calibrate-axes-options');
}

// Open the "Add Dataset" popup from the project tree (works in any language).
async function openAddDataset(page) {
    const datasetsLabel = await page.evaluate(() => wpd.gettext('datasets'));
    await selectTree(page, datasetsLabel);
    await page.locator('#dataset-group-tree-widget input[type=button]').first().click();
    await expectPopupVisible(page, 'add-dataset-popup');
}

// Calibrate 2D XY axes from the "Select Axes Type" popup (or the project tree).
async function calibrateXY(page, {
    pixels = CHART.calPixels,
    values = [0, 10, 0, 100],
    xLog = false,
    yLog = false,
    name = null,
} = {}) {
    await openAddCalibration(page);
    await page.locator('#calibrate-axes-option-xy').click();
    await calibrateAxesDialogButton(page, 'calibrate').click();
    await expect(page.locator('#xy-axes-sidebar')).toBeVisible();
    for (const [x, y] of pixels) {
        await clickImage(page, x, y);
    }
    await expect(page.locator('#xy-axes-calibrate')).toBeEnabled();
    const ids = ['#xy-axes-x1', '#xy-axes-x2', '#xy-axes-y1', '#xy-axes-y2'];
    for (let i = 0; i < 4; i++) {
        await page.fill(ids[i], String(values[i]));
    }
    await page.selectOption('#xy-axes-xscale', xLog ? 'log' : 'linear');
    await page.selectOption('#xy-axes-yscale', yLog ? 'log' : 'linear');
    if (name != null) {
        await page.fill('#xy-axes-name', name);
    }
    await page.locator('#xy-axes-calibrate').click();
    // calibration done: manual extraction starts on the dataset
    await expect(page.locator('#acquire-data-sidebar')).toBeVisible();
}

// Add points with the manual "Add Point" tool on the active dataset.
async function addPoints(page, pixels) {
    await page.locator('#manual-select-button').click();
    for (const [x, y] of pixels) {
        await clickImage(page, x, y);
    }
}

// Select a tree item, e.g. selectTree(page, 'Datasets', 'Default Dataset').
async function selectTree(page, ...path) {
    const label = path[path.length - 1];
    await page.locator('#tree-container').getByText(label, {
        exact: true
    }).first().click();
}

// Data values of every point in a dataset (by name, default: active dataset).
async function datasetValues(page, name = null) {
    return page.evaluate((name) => {
        const plotData = wpd.appData.getPlotData();
        const ds = name == null ? wpd.tree.getActiveDataset() :
            plotData.getDatasets().find((d) => d.name === name);
        const axes = plotData.getAxesForDataset(ds);
        const out = [];
        for (let i = 0; i < ds.getCount(); i++) {
            const px = ds.getPixel(i);
            out.push(axes.pixelToData(px.x, px.y));
        }
        return out;
    }, name);
}

async function projectSummary(page) {
    return page.evaluate(() => {
        const plotData = wpd.appData.getPlotData();
        return {
            axes: plotData.getAxesNames(),
            datasets: plotData.getDatasets().map((ds) => ({
                name: ds.name,
                axes: plotData.getAxesForDataset(ds)?.name ?? null,
                count: ds.getCount(),
            })),
            distances: plotData.getMeasurementsByType(wpd.DistanceMeasurement)
                .map((m) => [...Array(m.connectionCount()).keys()].map((i) => m.getDistance(i))),
        };
    });
}

function expectClose(actual, expected, tol) {
    expect(actual.length, 'number of points').toBe(expected.length);
    for (let i = 0; i < expected.length; i++) {
        for (let j = 0; j < expected[i].length; j++) {
            expect(Math.abs(actual[i][j] - expected[i][j]),
                `point ${i} coordinate ${j}: ${actual[i][j]} vs ${expected[i][j]}`).toBeLessThanOrEqual(tol[j] ?? tol);
        }
    }
}

// Click a button and return the download it triggers: {name, path, bytes(), text()}.
async function download(page, clickAction) {
    const [dl] = await Promise.all([page.waitForEvent('download'), clickAction()]);
    // keep the suggested file name: the app picks the project format by extension
    const name = dl.suggestedFilename();
    const path = base.test.info().outputPath('downloads', name);
    await dl.saveAs(path);
    return {
        name,
        path,
        bytes: () => fs.readFileSync(path),
        text: () => fs.readFileSync(path, 'utf8'),
    };
}

// A minimal multi-page PDF; `pages` is a list of PDF content streams drawn on
// a `width` x `height` pt page (origin at the bottom-left). Helvetica is font
// /F1 (`BT /F1 8 Tf 10 20 Td (text) Tj ET`).
function makePdf(pages, width = 400, height = 300) {
    const objects = [];
    const kids = [];
    objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
    pages.forEach((content, i) => {
        const pageObj = 3 + 2 * i;
        kids.push(`${pageObj} 0 R`);
        objects[pageObj] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Contents ${pageObj + 1} 0 R ` +
            '/Resources << /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> >> >>';
        objects[pageObj + 1] = `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`;
    });
    objects[2] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${pages.length} >>`;
    let pdf = '%PDF-1.4\n';
    const offsets = [];
    for (let i = 1; i < objects.length; i++) {
        offsets[i] = Buffer.byteLength(pdf);
        pdf += `${i} 0 obj\n${objects[i]}\nendobj\n`;
    }
    const xref = Buffer.byteLength(pdf);
    pdf += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
    for (let i = 1; i < objects.length; i++) {
        pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
    }
    pdf += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    return Buffer.from(pdf, 'latin1');
}

module.exports = {
    test,
    expect,
    openApp,
    waitForAppReady,
    isPopupVisible,
    expectPopupVisible,
    closeStartPopup,
    menu,
    makePng,
    makeChart,
    CHART,
    makePolar,
    POLAR,
    loadFiles,
    loadImage,
    imageToScreen,
    clickImage,
    dragImage,
    calibrateAxesDialogButton,
    openAddCalibration,
    openAddDataset,
    calibrateXY,
    addPoints,
    selectTree,
    datasetValues,
    projectSummary,
    expectClose,
    download,
    makePdf,
};
