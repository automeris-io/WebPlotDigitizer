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

// Automatic extraction: pick the curve color from the image and run the
// averaging window and X step algorithms over a known curve.

const {
    test,
    expect,
    openApp,
    makeChart,
    loadImage,
    calibrateXY,
    clickImage,
    dragImage,
    datasetValues,
    closeStartPopup,
    CHART,
} = require('./helpers');

// y = 9x drawn in red from (0, 0) to (10, 90), 4 px wide
const drawLine = (ctx) => {
    ctx.strokeStyle = 'rgb(220,0,0)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(100, 500);
    ctx.lineTo(700, 140);
    ctx.stroke();
};

async function setupCurve(page) {
    await openApp(page);
    await loadImage(page, await makeChart(page, drawLine));
    await calibrateXY(page);
    // pick the curve color by clicking on the line
    await page.locator('#color-button').click();
    await clickImage(page, ...CHART.toPixel(5, 45));
    await expect.poll(() => page.evaluate(() =>
        wpd.appData.getPlotData().getAutoDetectionDataForDataset(wpd.tree.getActiveDataset()).fgColor
    )).toEqual([220, 0, 0]);
}

function expectOnLine(points, {
    minCount,
    xFrom,
    xTo
}) {
    expect(points.length).toBeGreaterThanOrEqual(minCount);
    for (const [x, y] of points) {
        expect(Math.abs(y - 9 * x), `(${x}, ${y}) is off y = 9x`).toBeLessThan(1);
    }
    const xs = points.map(([x]) => x);
    expect(Math.min(...xs)).toBeLessThan(xFrom);
    expect(Math.max(...xs)).toBeGreaterThan(xTo);
}

test('averaging window extracts a colored curve', async ({
    page
}) => {
    await setupCurve(page);
    await expect(page.locator('#auto-extract-algo-name')).toHaveValue('averagingWindow');
    await page.locator('#algo-run-btn').click();
    await expect.poll(async () => (await datasetValues(page)).length).toBeGreaterThan(40);
    expectOnLine(await datasetValues(page), {
        minCount: 40,
        xFrom: 0.5,
        xTo: 9.5
    });

    // running again replaces the points instead of adding to them
    const count = (await datasetValues(page)).length;
    await page.locator('#algo-run-btn').click();
    await expect.poll(async () => (await datasetValues(page)).length).toBe(count);
});

test('box mask limits extraction to the masked region', async ({
    page
}) => {
    await setupCurve(page);
    // mask the part of the plot with 2 < x < 5
    await page.locator('#box-mask').click();
    await dragImage(page, CHART.toPixel(2, 100), CHART.toPixel(5, 0));
    await page.locator('#algo-run-btn').click();
    await expect.poll(async () => (await datasetValues(page)).length).toBeGreaterThan(5);
    const points = await datasetValues(page);
    expectOnLine(points, {
        minCount: 5,
        xFrom: 2.5,
        xTo: 4.5
    });
    for (const [x] of points) {
        expect(x).toBeGreaterThan(1.9);
        expect(x).toBeLessThan(5.1);
    }
});

test('X step with interpolation samples the curve at fixed x', async ({
    page
}) => {
    await setupCurve(page);
    await page.selectOption('#auto-extract-algo-name', 'XStepWithInterpolation');
    await expect(page.locator('#algo-param-xmin')).toBeVisible();
    // sample x = 1, 2, ..., 9
    await page.fill('#algo-param-xmin', '1');
    await page.fill('#algo-param-delx', '1');
    await page.fill('#algo-param-xmax', '9');
    await page.locator('#algo-run-btn').click();
    await expect.poll(async () => (await datasetValues(page)).length).toBe(9);
    const points = await datasetValues(page);
    points.forEach(([x, y], i) => {
        expect(Math.abs(x - (i + 1))).toBeLessThan(0.05);
        expect(Math.abs(y - 9 * x)).toBeLessThan(1);
    });
});

test('X step on a date X axis: X_min/X_max as dates, ΔX in days', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await makeChart(page, drawLine));
    // x from 2000/01/01 to 2010/01/01
    await calibrateXY(page, {
        values: ['2000/01/01', '2010/01/01', 0, 100]
    });
    await page.locator('#color-button').click();
    await clickImage(page, ...CHART.toPixel(5, 45));
    const DAY = 24 * 3600 * 1000;
    for (const algo of ['XStepWithInterpolation', 'XStep']) {
        await page.selectOption('#auto-extract-algo-name', algo);
        await expect(page.locator('#algo-param-xmin')).toHaveValue('2000/01/01');
        await expect(page.locator('#algo-param-xmax')).toHaveValue('2010/01/01');
        const row = (key) => page.locator('#algo-parameter-container tr', {
            has: page.locator('#algo-param-' + key)
        });
        await expect(row('xmin')).toContainText('Date');
        await expect(row('delx')).toContainText('Days');
        // a point a year from 2002 to 2008
        await page.fill('#algo-param-xmin', '2002/01/01');
        await page.fill('#algo-param-delx', '365');
        await page.fill('#algo-param-xmax', '2008/01/01');
        await page.locator('#algo-run-btn').click();
        await expect.poll(async () => (await datasetValues(page)).length).toBe(7);
        const points = await datasetValues(page);
        points.forEach(([x], i) => {
            expect(Math.abs(x - (Date.UTC(2002, 0, 1) + i * 365 * DAY)) / DAY).toBeLessThan(2);
        });
        // the table shows what was typed after the run
        await expect(page.locator('#algo-param-xmin')).toHaveValue('2002/01/01');
        await expect(page.locator('#algo-param-delx')).toHaveValue('365');
    }
});

test('X step on a time X axis (1 pm to 3 pm): X_min/X_max as times, ΔX in minutes', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await makeChart(page, drawLine));
    await calibrateXY(page, {
        values: ['13:00', '15:00', 0, 100]
    });
    await page.locator('#color-button').click();
    await clickImage(page, ...CHART.toPixel(5, 45));
    const MINUTE = 60 * 1000;
    const t0 = await page.evaluate(() => wpd.dateConverter.parse('13:00'));
    for (const algo of ['XStepWithInterpolation', 'XStep']) {
        await page.selectOption('#auto-extract-algo-name', algo);
        await expect(page.locator('#algo-param-xmin')).toHaveValue('13:00');
        await expect(page.locator('#algo-param-xmax')).toHaveValue('15:00');
        const row = (key) => page.locator('#algo-parameter-container tr', {
            has: page.locator('#algo-param-' + key)
        });
        await expect(row('xmin')).toContainText('Time');
        await expect(row('delx')).toContainText('Minutes');
        // a point every 15 minutes from 13:30 to 14:30
        await page.fill('#algo-param-xmin', '13:30');
        await page.fill('#algo-param-delx', '15');
        await page.fill('#algo-param-xmax', '14:30');
        await page.locator('#algo-run-btn').click();
        await expect.poll(async () => (await datasetValues(page)).length).toBe(5);
        const points = await datasetValues(page);
        points.forEach(([x], i) => {
            expect(Math.abs(x - (t0 + (30 + 15 * i) * MINUTE)) / MINUTE).toBeLessThan(0.5);
        });
        await expect(page.locator('#algo-param-xmin')).toHaveValue('13:30');
        await expect(page.locator('#algo-param-delx')).toHaveValue('15');
    }
});

test('template matching finds every marker like the clicked one (in a worker)', async ({
    page
}) => {
    const marks = [
        [1, 20],
        [2.5, 60],
        [4, 35],
        [6, 75],
        [8, 50],
        [9.5, 15]
    ];
    await openApp(page);
    await loadImage(page, await makeChart(page, `(ctx) => {
        ctx.fillStyle = 'rgb(0,128,0)';
        for (const [x, y] of ${JSON.stringify(marks)}) {
            ctx.beginPath();
            ctx.arc(100 + x * 60, 500 - y * 4, 6, 0, 2 * Math.PI);
            ctx.fill();
        }
    }`));
    await calibrateXY(page);
    await page.locator('#color-button').click();
    await clickImage(page, ...CHART.toPixel(...marks[0]));
    await page.locator('#auto-extract-algo-name').selectOption('templateMatcher');
    await page.locator('#template-selection-point-btn').click();
    await clickImage(page, ...CHART.toPixel(...marks[0]));
    await page.locator('#algo-run-btn').click();
    await expect.poll(async () => (await datasetValues(page)).length).toBe(marks.length);
    // positions in image pixels (the data values also carry the clicked
    // calibration's error): to a fraction of a pixel
    const found = (await page.evaluate(() => {
        const ds = wpd.tree.getActiveDataset();
        const out = [];
        for (let i = 0; i < ds.getCount(); i++) {
            const p = ds.getPixel(i);
            out.push([p.x, p.y]);
        }
        return out;
    })).sort((a, b) => a[0] - b[0]);
    found.forEach(([x, y], k) => {
        const [px, py] = CHART.toPixel(...marks[k]);
        expect(Math.hypot(x - px, y - py), `marker ${k} at (${x}, ${y})`).toBeLessThan(0.25);
    });
    await expect(page.locator('#algo-run-btn')).toBeEnabled();
});

test('Limit to plot area masks inside the frame, keeping the mask drawn so far', async ({
    page
}) => {
    // a black curve y = 5 + 8x inside the black frame, black text outside
    await openApp(page);
    await loadImage(page, await makeChart(page, (ctx) => {
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(100, 480);
        ctx.lineTo(700, 160);
        ctx.stroke();
        ctx.fillStyle = '#000';
        ctx.font = '28px sans-serif';
        ctx.fillText('Title of the chart', 250, 70);
        ctx.fillText('Legend', 710, 300);
    }));
    await calibrateXY(page);
    await page.locator('#color-button').click();
    await clickImage(page, ...CHART.toPixel(5, 45));
    // black (the palette may snap to a dark gray, by browser)
    await expect.poll(() => page.evaluate(() =>
        Math.max(...wpd.appData.getPlotData().getAutoDetectionDataForDataset(wpd.tree.getActiveDataset()).fgColor)
    )).toBeLessThan(60);

    await page.locator('#plot-area-mask').click();
    await expect(page.locator('#view-mask')).toHaveClass(/pressed-button/);
    const box = await page.evaluate(() => {
        const mask = wpd.appData.getPlotData().getAutoDetectionDataForDataset(wpd.tree.getActiveDataset()).mask;
        const W = wpd.graphicsWidget.getImageSize().width;
        let x0 = Infinity,
            y0 = Infinity,
            x1 = -Infinity,
            y1 = -Infinity;
        for (const i of mask) {
            const x = i % W,
                y = Math.floor(i / W);
            x0 = Math.min(x0, x);
            y0 = Math.min(y0, y);
            x1 = Math.max(x1, x);
            y1 = Math.max(y1, y);
        }
        return [x0, y0, x1, y1, mask.size];
    });
    // the frame's lines (2 px, centered on 100/700 and 100/500) are left out
    expect(box.slice(0, 4)).toEqual([102, 102, 697, 497]);
    expect(box[4]).toBe(596 * 396);

    await page.locator('#algo-run-btn').click();
    await expect.poll(async () => (await datasetValues(page)).length).toBeGreaterThan(40);
    for (const [x, y] of await datasetValues(page)) {
        expect(Math.abs(y - (5 + 8 * x)), `(${x}, ${y}) is on the curve`).toBeLessThan(1);
    }

    // a box drawn first is cut to the plot area
    await page.locator('#erase-mask').click();
    await page.locator('#clear-mask-btn').click();
    await page.locator('#ok-cancel-popup input[value="OK"]').click();
    await page.locator('#box-mask').click();
    await dragImage(page, [50, 50], [400, 300]);
    await page.locator('#plot-area-mask').click();
    const size = await page.evaluate(() =>
        wpd.appData.getPlotData().getAutoDetectionDataForDataset(wpd.tree.getActiveDataset()).mask.size);
    expect(Math.abs(size - (400 - 102) * (300 - 102))).toBeLessThan(800);
});

// a blue curve y = 40 + 25 sin(x / 1.5); a legend inside the plot (a blue
// line and a red marker with dark labels) and a blue note by the curve
const drawWithLegend = (ctx) => {
    const P = (x, y) => [100 + 60 * x, 500 - 4 * y];
    ctx.strokeStyle = 'rgb(31,119,180)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let x = 0; x <= 10; x += 0.05) {
        const p = P(x, 40 + 25 * Math.sin(x / 1.5));
        x ? ctx.lineTo(...p) : ctx.moveTo(...p);
    }
    ctx.stroke();
    ctx.font = '15px sans-serif';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(540, 130);
    ctx.lineTo(570, 130);
    ctx.stroke();
    ctx.fillStyle = '#222';
    ctx.fillText('Measured', 580, 135);
    ctx.fillStyle = 'rgb(214,39,40)';
    ctx.beginPath();
    ctx.arc(555, 156, 5, 0, 2 * Math.PI);
    ctx.fill();
    ctx.fillStyle = '#222';
    ctx.fillText('Model', 580, 161);
    ctx.fillStyle = 'rgb(31,119,180)';
    ctx.font = 'italic 16px sans-serif';
    ctx.fillText('peak here', 230, 170);
};

test('Legend/Text leaves the legend and text out of the mask', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await makeChart(page, drawWithLegend));
    await calibrateXY(page);
    await page.locator('#color-button').click();
    await page.locator('#color-picker-dominant-colors .color-option-box[style*="rgb(31, 119, 180)"]').click();
    await page.locator('#color-picker-widget button', {
        hasText: 'X'
    }).click();
    await expect.poll(() => page.evaluate(() =>
        wpd.appData.getPlotData().getAutoDetectionDataForDataset(wpd.tree.getActiveDataset()).fgColor
    )).toEqual([31, 119, 180]);

    await page.locator('#legend-text-mask').click();
    await expect(page.locator('#view-mask')).toHaveClass(/pressed-button/);
    const masked = await page.evaluate(() => {
        const mask = wpd.appData.getPlotData().getAutoDetectionDataForDataset(wpd.tree.getActiveDataset()).mask;
        const W = wpd.graphicsWidget.getImageSize().width;
        const at = (x, y) => mask.has(y * W + x);
        return {
            swatch: at(555, 130),
            label: at(600, 130),
            note: at(250, 165),
            curve: at(400, 500 - 4 * Math.round(40 + 25 * Math.sin(5 / 1.5))),
            frame: at(100, 300),
            outside: at(50, 50)
        };
    });
    expect(masked).toEqual({
        swatch: false,
        label: false,
        note: false,
        curve: true,
        // without a mask drawn, it starts from the plot area
        frame: false,
        outside: false
    });

    await page.locator('#algo-run-btn').click();
    await expect.poll(async () => (await datasetValues(page)).length).toBeGreaterThan(30);
    for (const [x, y] of await datasetValues(page)) {
        expect(Math.abs(y - (40 + 25 * Math.sin(x / 1.5))), `(${x}, ${y}) is on the curve`).toBeLessThan(1.5);
    }
});

test('a quality note after a run', async ({
    page
}) => {
    await setupCurve(page);
    await expect(page.locator('#algo-quality-note')).toBeHidden();
    await page.locator('#algo-run-btn').click();
    // one clean line: a single OK row
    const note = page.locator('#algo-quality-note');
    await expect(note).toBeVisible();
    await expect(note.locator('p.quality-row')).toHaveCount(1);
    await expect(note.locator('p.quality-ok')).toHaveText("The points cover all of this color's curve");
    await expect(note.locator('button')).toHaveCount(0);
});

test('the quality note flags ink of the color left unexplained', async ({
    page
}) => {
    await openApp(page);
    // the red line, and a red note inside the plot
    await loadImage(page, await makeChart(page, `(ctx) => {
        (${drawLine.toString()})(ctx);
        ctx.fillStyle = 'rgb(220,0,0)';
        ctx.font = 'bold 22px sans-serif';
        ctx.fillText('Peak load reached', 420, 420);
    }`));
    await calibrateXY(page);
    await page.locator('#color-button').click();
    await clickImage(page, ...CHART.toPixel(5, 45));
    // a box mask over the whole plot (the note inside it)
    await page.locator('#box-mask').click();
    await dragImage(page, CHART.toPixel(0.1, 99), CHART.toPixel(9.9, 1));
    await page.locator('#algo-run-btn').click();
    const note = page.locator('#algo-quality-note');
    await expect(note).toBeVisible();
    // the note's letters, down at y 400..425, are a place of their own
    const issues = await page.evaluate(() => wpd.extractionAdvice.getLastCheck().issues);
    const all = [...issues.missed, ...issues.other, ...issues.jumps];
    expect(all.some(({
        rect
    }) => rect[0] < 480 && rect[2] > 440 && rect[1] < 425 && rect[3] > 400)).toBe(true);
    const row = note.locator('p.quality-row').first();
    await expect(row).toHaveClass(/quality-issue|quality-info/);

    // Show: zooms to each place in turn, outlined over the ink left out in
    // red; after the last one, back to the whole image
    const places = issues[['missed', 'offInk', 'jumps', 'other'].find((k) => issues[k].length)].length;
    const btn = row.locator('button.quality-show');
    const red = () => page.evaluate(() => wpd.graphicsWidget.getRepainter().painterName);
    const zoom = () => page.evaluate(() => wpd.graphicsWidget.getZoomRatio());
    const fit = await zoom();
    await btn.click();
    await expect(btn).toHaveText(`1/${places}`);
    await expect(btn).toHaveAttribute('aria-label', 'Show each place');
    expect(await red()).toBe('unexplainedInkRepainter');
    expect(await zoom()).toBeGreaterThan(fit);
    for (let k = 1; k < places; k++) {
        await btn.click();
    }
    await expect(btn).toHaveText(`${places}/${places}`);
    await btn.click();
    await expect(btn).toHaveText('');
    expect(await red()).toBe('dataPointsRepainter');
});

test('the quality note: parts of the curve with no points, points off the curve and Delete', async ({
    page
}) => {
    await setupCurve(page);
    await page.locator('#algo-run-btn').click();
    await expect(page.locator('#algo-quality-note p.quality-ok')).toBeVisible();
    // a stretch of the curve's points removed, and two points moved off it
    await page.evaluate(() => {
        const ds = wpd.tree.getActiveDataset();
        const n = ds.getCount();
        const mid = Math.floor(n / 2);
        for (let i = mid + 6; i >= mid; i--) {
            ds.removePixelAtIndex(i);
        }
        const p = ds.getPixel(3),
            q = ds.getPixel(n - 12);
        ds.setPixelAt(3, p.x, p.y - 60);
        ds.setPixelAt(n - 12, q.x, q.y + 60);
        // as if the algorithm had put them there
        ds.setManual(3, false);
        ds.setManual(n - 12, false);
    });
    const recheck = () => page.evaluate(() => wpd.extractionAdvice.recheckQuality());
    await recheck();
    const note = page.locator('#algo-quality-note');
    await expect(note.locator('p.quality-issue', {
        hasText: /parts? of the curve ha(s|ve) no points/
    })).toBeVisible();
    // a stray point is not a jump between curves
    await expect(note).not.toContainText('jump');
    const off = note.locator('p.quality-issue', {
        hasText: '2 points are not on the curve'
    });
    await expect(off).toBeVisible();
    const count = await page.evaluate(() => wpd.tree.getActiveDataset().getCount());
    await off.locator('button.quality-delete').click();
    await expect.poll(() => page.evaluate(() => wpd.tree.getActiveDataset().getCount())).toBe(count - 2);
    await expect(note).not.toContainText('not on the curve');
    // the gap stays to be filled
    await expect(note).toContainText('of the curve has no points');
});

test('running again keeps the points placed by hand', async ({
    page
}) => {
    await setupCurve(page);
    // a point placed by hand off the line (where a user would add one)
    await page.locator('#manual-select-button').click();
    await clickImage(page, ...CHART.toPixel(5, 20));
    await page.locator('#algo-run-btn').click();
    await expect.poll(async () => (await datasetValues(page)).length).toBeGreaterThan(40);
    const near = (points) => points.filter(([x, y]) => Math.abs(x - 5) < 0.1 && Math.abs(y - 20) < 1).length;
    expect(near(await datasetValues(page))).toBe(1);
    const count = (await datasetValues(page)).length;
    // and again: replaced automatic points, the manual one once
    await page.locator('#algo-run-btn').click();
    await expect.poll(async () => (await datasetValues(page)).length).toBe(count);
    expect(near(await datasetValues(page))).toBe(1);
    expect(await page.evaluate(() => {
        const ds = wpd.tree.getActiveDataset();
        let n = 0;
        for (let i = 0; i < ds.getCount(); i++) {
            n += ds.isManual(i) ? 1 : 0;
        }
        return n;
    })).toBe(1);
    // Clear Data still clears everything
    await page.locator('input[value="Clear Data"]').click();
    await page.locator('#ok-cancel-popup-ok-button').click();
    await expect.poll(async () => (await datasetValues(page)).length).toBe(0);
});

test('a run and the Separate buttons keep the error bars and boxes of points placed by hand', async ({
    page
}) => {
    await openApp(page);
    // a solid and a dashed line of one color, round and square markers of
    // it, and a point with an error bar in another color
    await loadImage(page, await makeChart(page, (ctx) => {
        ctx.strokeStyle = ctx.fillStyle = 'rgb(31,119,180)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(110, 450);
        ctx.lineTo(690, 400);
        ctx.stroke();
        ctx.setLineDash([12, 7]);
        ctx.beginPath();
        ctx.moveTo(110, 360);
        ctx.lineTo(690, 330);
        ctx.stroke();
        for (let k = 0; k < 8; k++) {
            ctx.beginPath();
            ctx.arc(140 + 70 * k, 290 - 5 * k, 6, 0, 7);
            ctx.fill();
            ctx.fillRect(134 + 70 * k, 224 - 5 * k, 11, 11);
        }
        ctx.fillStyle = 'rgb(200,30,30)';
        ctx.fillRect(399, 120, 2, 60);
        ctx.fillRect(394, 119, 12, 2);
        ctx.fillRect(394, 179, 12, 2);
        ctx.beginPath();
        ctx.arc(400, 150, 5, 0, 7);
        ctx.fill();
    }));
    await calibrateXY(page);
    await page.locator('#manual-select-button').click();
    await clickImage(page, 400, 150);
    await page.keyboard.press('b');
    await page.locator('#error-bar-find-all').click();
    const kept = () => page.evaluate(() => wpd.tree.getActiveDataset().getAllPixels().filter((p) => p.manual === true));
    // (and a box, as the Box Plot tool sets it)
    await page.evaluate(() => wpd.tree.getActiveDataset().setBox(0, {
        dir: 'y',
        edges: [{
            x: 400,
            y: 140
        }, {
            x: 400,
            y: 160
        }],
        whiskers: [null, null],
        half: 8
    }));
    const before = await kept();
    expect(before).toHaveLength(1);
    expect(before[0].errorBars.y).toHaveLength(2);
    expect(before[0].box.edges).toHaveLength(2);

    await page.locator('#color-button').click();
    await page.locator('#color-picker-dominant-colors .color-option-box[style*="rgb(31, 119, 180)"]').click();
    await page.locator('#color-picker-widget button', {
        hasText: 'X'
    }).click();
    const count = () => page.evaluate(() => wpd.tree.getActiveDataset().getCount());
    for (const [algo, button] of [
            ['averagingWindow', '#algo-run-btn'],
            ['averagingWindow', '#separate-curves-btn'],
            ['averagingWindow', '#separate-styles-btn'],
            ['markerFinder', '#separate-shapes-btn']
        ]) {
        await page.locator('#auto-extract-algo-name').selectOption(algo);
        await page.evaluate(() => {
            const ds = wpd.tree.getActiveDataset();
            for (let i = ds.getCount() - 1; i >= 0; i--) {
                if (!ds.isManual(i)) {
                    ds.removePixelAtIndex(i);
                }
            }
        });
        expect(await count()).toBe(1);
        await page.locator(button).click();
        await expect.poll(count, button).toBeGreaterThan(5);
        expect(await kept(), button).toEqual(before);
    }
});

test('a suggestion of the algorithm for the picked color, applied on click', async ({
    page
}) => {
    await setupCurve(page);
    // the 4 px red line
    const s = page.locator('#algo-suggestion');
    await expect(s).toBeVisible();
    await expect(page.locator('#algo-suggestion-text')).toHaveText(/^Looks like a line \([345](\.\d)? px\) → Averaging Window, ΔX (8|9|10|11|12|13) px$/);
    // nothing changes before Apply
    await page.locator('#algo-param-xStep').fill('25');
    await page.locator('#algo-suggestion-apply').click();
    await expect(s).toBeHidden();
    await expect(page.locator('#auto-extract-algo-name')).toHaveValue('averagingWindow');
    const step = +(await page.locator('#algo-param-xStep').inputValue());
    expect(step).toBeGreaterThanOrEqual(8);
    expect(step).toBeLessThanOrEqual(13);
    expect(await page.locator('#algo-param-yStep').inputValue()).toBe(String(step));
});

test('markers are suggested the marker finder, which finds them all', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await makeChart(page, (ctx) => {
        ctx.fillStyle = 'rgb(148,103,189)';
        for (let k = 0; k < 9; k++) {
            ctx.beginPath();
            ctx.arc(150 + 60 * k, 450 - 35 * k, 5, 0, 2 * Math.PI);
            ctx.fill();
        }
    }));
    await calibrateXY(page);
    await page.locator('#color-button').click();
    await page.locator('#color-picker-dominant-colors .color-option-box[style*="rgb(148, 103, 189)"]').click();
    await page.locator('#color-picker-widget button', {
        hasText: 'X'
    }).click();
    await expect(page.locator('#algo-suggestion-text')).toHaveText(/^Looks like markers \((9|10|11) px\) → Marker Finder$/);
    await page.locator('#algo-suggestion-apply').click();
    await expect(page.locator('#auto-extract-algo-name')).toHaveValue('markerFinder');
    await page.locator('#algo-run-btn').click();
    await expect.poll(async () => (await datasetValues(page)).length).toBe(9);
});

test('Separate Curves: one dataset per curve of one color, crossings drawn hollow', async ({
    page
}) => {
    await openApp(page);
    // two curves of one color crossing three times: y = 50 ± 30 sin(x)
    await loadImage(page, await makeChart(page, (ctx) => {
        ctx.strokeStyle = 'rgb(31,119,180)';
        ctx.lineWidth = 2;
        for (const s of [1, -1]) {
            ctx.beginPath();
            for (let x = 0.1; x <= 9.9; x += 0.02) {
                const p = [100 + 60 * x, 500 - 4 * (50 + s * 30 * Math.sin(x))];
                x === 0.1 ? ctx.moveTo(...p) : ctx.lineTo(...p);
            }
            ctx.stroke();
        }
    }));
    await calibrateXY(page);
    await page.locator('#color-button').click();
    await page.locator('#color-picker-dominant-colors .color-option-box[style*="rgb(31, 119, 180)"]').click();
    await page.locator('#color-picker-widget button', {
        hasText: 'X'
    }).click();
    await expect(page.locator('#separate-curves-btn')).toBeVisible();
    await page.locator('#algo-param-xStep').fill('6');
    await page.locator('#separate-curves-btn').click();
    await expect.poll(() => page.evaluate(() => wpd.appData.getPlotData().getDatasets().length)).toBe(2);
    const result = await page.evaluate(() => wpd.appData.getPlotData().getDatasets().map((ds) => {
        const axes = wpd.appData.getPlotData().getAxesForDataset(ds);
        const pts = [];
        for (let i = 0; i < ds.getCount(); i++) {
            const p = ds.getPixel(i);
            pts.push([...axes.pixelToData(p.x, p.y), ds.isInterpolated(i)]);
        }
        return {
            name: ds.name,
            pts: pts
        };
    }));
    // the active dataset is the top curve at its start: y = 50 + 30 sin(x)
    const sign = [1, -1];
    result.forEach((r, k) => {
        expect(r.pts.length).toBeGreaterThan(50);
        const off = r.pts.filter(([x, y]) => Math.abs(y - (50 + sign[k] * 30 * Math.sin(x))) > 1.5);
        expect(off.length, `${r.name}: points off its curve ${JSON.stringify(off.slice(0, 3))}`).toBe(0);
        const xs = r.pts.map(p => p[0]);
        expect(Math.min(...xs)).toBeLessThan(0.4);
        expect(Math.max(...xs)).toBeGreaterThan(9.6);
        // estimated only near the crossings (x = π, 2π, 3π)
        const interp = r.pts.filter(p => p[2]);
        expect(interp.length).toBeGreaterThan(0);
        for (const [x] of interp) {
            expect(Math.min(...[1, 2, 3].map(n => Math.abs(x - n * Math.PI)))).toBeLessThan(0.4);
        }
    });
    expect(result[1].name).toBe('Dataset 1');
    // a run again of the averaging window on the first dataset still works
    await page.locator('#algo-run-btn').click();
    await expect.poll(async () => (await datasetValues(page)).length).toBeGreaterThan(20);
});

test('X in Adjust Point swaps two curves from the selected point on, and back', async ({
    page
}) => {
    await openApp(page);
    // two curves of one color: they cross at x = π, 2π, 3π
    await loadImage(page, await makeChart(page, (ctx) => {
        ctx.strokeStyle = 'rgb(31,119,180)';
        ctx.lineWidth = 2;
        for (const s of [1, -1]) {
            ctx.beginPath();
            for (let x = 0.1; x <= 9.9; x += 0.02) {
                const p = [100 + 60 * x, 500 - 4 * (50 + s * 30 * Math.sin(x))];
                x === 0.1 ? ctx.moveTo(...p) : ctx.lineTo(...p);
            }
            ctx.stroke();
        }
    }));
    await calibrateXY(page);
    await page.locator('#color-button').click();
    await page.locator('#color-picker-dominant-colors .color-option-box[style*="rgb(31, 119, 180)"]').click();
    await page.locator('#color-picker-widget button', {
        hasText: 'X'
    }).click();
    await page.locator('#algo-param-xStep').fill('6');
    await page.locator('#separate-curves-btn').click();
    await expect.poll(() => page.evaluate(() => wpd.appData.getPlotData().getDatasets().length)).toBe(2);
    // the share of each dataset's points past x = 2π nearer y = 50 + 30 sin(x)
    // than the other curve
    const upperShare = () => page.evaluate(() => wpd.appData.getPlotData().getDatasets().map((ds) => {
        const axes = wpd.appData.getPlotData().getAxesForDataset(ds);
        // away from the crossing at 3π, where both curves are close
        const pts = ds.getAllPixels().map(p => axes.pixelToData(p.x, p.y)).filter(([x]) => x > 2 * Math.PI + 0.3 &&
            Math.abs(x - 3 * Math.PI) > 0.3);
        return pts.filter(([x, y]) => Math.abs(y - (50 + 30 * Math.sin(x))) < Math.abs(y - (50 - 30 * Math.sin(x)))).length / pts.length;
    }));
    expect(await upperShare()).toEqual([1, 0]);
    // select the first dataset's point at the crossing x = 2π and press X
    await page.locator('#manual-adjust-button').click();
    await clickImage(page, ...CHART.toPixel(2 * Math.PI, 50));
    await page.keyboard.press('x');
    expect(await upperShare()).toEqual([0, 1]);
    // and the start (x < 2π) did not move
    const startOnUpper = await page.evaluate(() => {
        const ds = wpd.appData.getPlotData().getDatasets()[0];
        const axes = wpd.appData.getPlotData().getAxesForDataset(ds);
        const pts = ds.getAllPixels().map(p => axes.pixelToData(p.x, p.y)).filter(([x]) => x < Math.PI - 0.3);
        return pts.every(([x, y]) => Math.abs(y - (50 + 30 * Math.sin(x))) < 1.5);
    });
    expect(startOnUpper).toBe(true);
    await page.keyboard.press('x');
    expect(await upperShare()).toEqual([1, 0]);
    // away from any other curve: a message, nothing swapped
    await clickImage(page, ...CHART.toPixel(Math.PI / 2, 80));
    await page.keyboard.press('x');
    await expect(page.locator('#message-popup')).toBeVisible();
    expect(await upperShare()).toEqual([1, 0]);
});

test('Trace: clicks along a curve, the path follows its ink', async ({
    page
}) => {
    await openApp(page);
    // an ellipse (not a function of x) and a crossing line of the same color
    const C = {
        x: 5,
        y: 50,
        rx: 3,
        ry: 30
    };
    await loadImage(page, await makeChart(page, `(ctx) => {
        ctx.strokeStyle = 'rgb(31,119,180)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(${100 + 60 * C.x}, ${500 - 4 * C.y}, ${60 * C.rx}, ${4 * C.ry}, 0, 0, 2 * Math.PI);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(130, 300);
        ctx.lineTo(670, 300);
        ctx.stroke();
    }`));
    await calibrateXY(page);
    await expect(page.locator('#trace-button')).toBeVisible();
    await page.locator('#trace-button').click();
    await expect(page.locator('#trace-controls')).toBeVisible();
    await page.locator('#trace-step').fill('5');
    const onEllipse = (deg) => {
        const a = deg * Math.PI / 180;
        return CHART.toPixel(C.x + C.rx * Math.cos(a), C.y + C.ry * Math.sin(a));
    };
    // a click too many, taken back with Backspace
    for (const deg of [0, 60, 120, 200]) {
        await clickImage(page, ...onEllipse(deg));
    }
    await page.keyboard.press('Backspace');
    for (const deg of [180, 240, 300, 359]) {
        await clickImage(page, ...onEllipse(deg));
    }
    await page.keyboard.press('Enter');
    const pts = await datasetValues(page);
    // on the ellipse all the way round, every 5 px (about 2 units in y)
    const err = pts.map(([x, y]) => Math.abs(Math.hypot((x - C.x) / C.rx, (y - C.y) / C.ry) - 1));
    expect(Math.max(...err), JSON.stringify(pts.slice(0, 4))).toBeLessThan(0.03);
    expect(pts.length).toBeGreaterThan(80);
    const angles = pts.map(([x, y]) => (Math.atan2((y - C.y) / C.ry, (x - C.x) / C.rx) * 180 / Math.PI + 360) % 360);
    expect(Math.max(...angles)).toBeGreaterThan(350);
    // traced points are placed by hand
    expect(await page.evaluate(() => {
        const ds = wpd.tree.getActiveDataset();
        return ds.getAllPixels().every(p => p.manual === true);
    })).toBe(true);
    // Esc drops a trace in progress
    await clickImage(page, ...onEllipse(90));
    await clickImage(page, ...onEllipse(150));
    await page.keyboard.press('Escape');
    await page.locator('#manual-select-button').click();
    await expect(page.locator('#trace-controls')).toBeHidden();
    expect((await datasetValues(page)).length).toBe(pts.length);
});

test('Trace: a click on a curve right beside an axis line traces the curve, not the axis (start.png)', async ({
    page
}) => {
    // the start image: curves that begin on the left axis line and end on
    // the right one; calibrated so that values are image pixels
    await openApp(page);
    await closeStartPopup(page);
    await calibrateXY(page, {
        pixels: [
            [100, 540],
            [720, 540],
            [100, 540],
            [100, 60]
        ],
        values: [100, 720, 540, 60]
    });
    // green: g above r and b; red: r above g and b
    const GREEN = 'g',
        RED = 'r';
    const score = (d, i, which) => which === 'g' ? d[i + 1] - d[i] - d[i + 2] : d[i] - d[i + 1] - d[i + 2];
    // the curve's row in a column
    const curveY = (x, which) => page.evaluate(([x, which, score]) => {
        const f = new Function('return ' + score)();
        const im = wpd.graphicsWidget.getImageData();
        let best = 0,
            bestS = -1e9;
        for (let y = 50; y < 540; y++) {
            const s = f(im.data, 4 * (y * im.width + x), which);
            if (s > bestS) {
                bestS = s;
                best = y;
            }
        }
        return best + 0.5;
    }, [x, which, score.toString()]);
    // image pixels of the points (the values depend on the calibration
    // clicks, which snap)
    const pixels = () => page.evaluate(() => wpd.tree.getActiveDataset().getAllPixels().map((p) => [p.x, p.y]));
    // points with no ink of the curve's color within a pixel
    const offCurve = (pts, which) => page.evaluate(([pts, which, score]) => {
        const f = new Function('return ' + score)();
        const im = wpd.graphicsWidget.getImageData();
        const on = (x, y) => f(im.data, 4 * (y * im.width + x), which) > 20;
        return pts.filter(([x, y]) => {
            for (let dy = -1; dy <= 1; dy++) {
                for (let dx = -1; dx <= 1; dx++) {
                    if (on(Math.floor(x) + dx, Math.floor(y) + dy)) {
                        return false;
                    }
                }
            }
            return true;
        });
    }, [pts, which, score.toString()]);

    await page.locator('#trace-button').click();
    await expect(page.locator('#trace-controls')).toBeVisible();
    // the green curve: clicks 3 px from each axis and one in the middle
    for (const x of [103, 400, 717]) {
        await clickImage(page, x + 0.5, await curveY(x, GREEN));
    }
    await page.keyboard.press('Enter');
    const green = await pixels();
    expect(green.length).toBeGreaterThan(40);
    const xs = green.map(([x]) => x);
    expect(Math.min(...xs)).toBeLessThan(108);
    expect(Math.max(...xs)).toBeGreaterThan(712);
    expect(await offCurve(green, GREEN), 'points off the green curve').toEqual([]);

    // then the red curve in the same session: its own color, not green's
    for (const x of [103, 400, 717]) {
        await clickImage(page, x + 0.5, await curveY(x, RED));
    }
    await page.keyboard.press('Enter');
    const red = (await pixels()).slice(green.length);
    expect(red.length).toBeGreaterThan(40);
    expect(await offCurve(red, RED), 'points off the red curve').toEqual([]);
});

test('Marker Finder: markers on their own line and overlapping pairs, no size given', async ({
    page
}) => {
    await openApp(page);
    // 8 markers joined by a line of their color, two of them doubled (overlapping)
    const truth = [
        [1, 20],
        [2, 45],
        [3, 30],
        [4, 70],
        [5, 55],
        [6, 80],
        [7, 40],
        [8, 60],
        [3.1, 32.5],
        [6.1, 82.5]
    ];
    await loadImage(page, await makeChart(page, `(ctx) => {
        const truth = ${JSON.stringify(truth)};
        const P = ([x, y]) => [100 + 60 * x, 500 - 4 * y];
        ctx.strokeStyle = ctx.fillStyle = 'rgb(44,160,44)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        truth.slice(0, 8).forEach((p, k) => k ? ctx.lineTo(...P(p)) : ctx.moveTo(...P(p)));
        ctx.stroke();
        for (const p of truth) {
            ctx.beginPath();
            ctx.arc(...P(p), 5, 0, 2 * Math.PI);
            ctx.fill();
        }
    }`));
    await calibrateXY(page);
    await page.locator('#color-button').click();
    await page.locator('#color-picker-dominant-colors .color-option-box[style*="rgb(44, 160, 44)"]').click();
    await page.locator('#color-picker-widget button', {
        hasText: 'X'
    }).click();
    await page.locator('#auto-extract-algo-name').selectOption('markerFinder');
    await expect(page.locator('#algo-param-markerSize')).toHaveValue('auto');
    await page.locator('#algo-run-btn').click();
    await expect.poll(async () => (await datasetValues(page)).length).toBe(truth.length);
    const pts = await datasetValues(page);
    // offsets in px from each drawn marker: the same for all (the
    // calibration by clicks), and each marker within 0.5 px of the rest
    const offs = truth.map(([x, y]) => {
        const b = pts.reduce((q, p) => Math.hypot((p[0] - x) * 60, (p[1] - y) * 4) < Math.hypot((q[0] - x) * 60, (q[1] - y) * 4) ? p : q);
        return [(b[0] - x) * 60, (b[1] - y) * 4];
    });
    const mean = [0, 1].map(k => offs.reduce((a, o) => a + o[k], 0) / offs.length);
    expect(Math.hypot(...mean)).toBeLessThan(2);
    offs.forEach((o, k) => expect(Math.hypot(o[0] - mean[0], o[1] - mean[1]), `marker ${truth[k]}`).toBeLessThan(0.5));
    // saved with the project
    expect(await page.evaluate(() => JSON.stringify(wpd.appData.getPlotData().serialize()).includes('"algoType":"MarkerFinderAlgo"'))).toBe(true);
    // the quality check treats the points as markers: all explained
    await expect(page.locator('#algo-quality-note p.quality-ok')).toHaveText('Every mark of this color has a point');
});

test('Separate by Style: one dataset per line of one color by its dash pattern, in the legend\'s order', async ({
    page
}) => {
    await openApp(page);
    // three black lines, solid, dashed and dotted, and a legend of their
    // strokes in the top right of the plot
    await loadImage(page, await makeChart(page, (ctx) => {
        const DASH = {
            solid: [],
            dashed: [7.4, 3.2],
            dotted: [2, 3.3]
        };
        const P = (x, y) => [100 + 60 * x, 500 - 4 * y];
        const line = (style, pts) => {
            ctx.strokeStyle = '#000';
            ctx.lineWidth = 2;
            ctx.lineCap = 'butt';
            ctx.setLineDash(DASH[style]);
            ctx.beginPath();
            pts.forEach((p, k) => k ? ctx.lineTo(...p) : ctx.moveTo(...p));
            ctx.stroke();
            ctx.setLineDash([]);
        };
        const series = [
            ['solid', (x) => 20 + 6 * x],
            ['dashed', (x) => 50 + 30 * Math.sin(x)],
            ['dotted', (x) => 92 - 0.5 * (x - 4) ** 2]
        ];
        for (const [style, f] of series) {
            const pts = [];
            for (let x = 0.2; x <= 7.5; x += 0.02) {
                pts.push(P(x, f(x)));
            }
            line(style, pts);
        }
        ctx.font = '16px sans-serif';
        ['dotted', 'solid', 'dashed'].forEach((style, k) => {
            line(style, [
                [560, 130 + 26 * k],
                [600, 130 + 26 * k]
            ]);
            ctx.fillStyle = '#000';
            ctx.fillText(['Gamma', 'Alpha', 'Beta'][k], 608, 136 + 26 * k);
        });
    }));
    await calibrateXY(page);
    await page.locator('#color-button').click();
    await page.locator('#color-picker-dominant-colors .color-option-box[style*="rgb(0, 0, 0)"]').click();
    await page.locator('#color-picker-widget button', {
        hasText: 'X'
    }).click();
    await page.locator('#legend-text-mask').click();
    await page.locator('#auto-extract-algo-name').selectOption('averagingWindow');
    await expect(page.locator('#separate-styles-btn')).toBeVisible();
    await page.locator('#algo-param-xStep').fill('6');
    await page.locator('#separate-styles-btn').click();
    await expect.poll(() => page.evaluate(() => wpd.appData.getPlotData().getDatasets().length)).toBe(3);
    const result = await page.evaluate(() => wpd.appData.getPlotData().getDatasets().map((ds) => {
        const axes = wpd.appData.getPlotData().getAxesForDataset(ds);
        const pts = [];
        for (let i = 0; i < ds.getCount(); i++) {
            const p = ds.getPixel(i);
            pts.push(axes.pixelToData(p.x, p.y));
        }
        return {
            name: ds.name,
            pts: pts,
            averaging: wpd.appData.getPlotData().getAutoDetectionDataForDataset(ds).algorithm instanceof wpd.AveragingWindowAlgo
        };
    }));
    // in the legend's order, named after the patterns, each on its line
    expect(result.map(r => r.name)).toEqual(['Default Dataset dotted', 'Default Dataset solid', 'Default Dataset dashed']);
    const fs = [(x) => 92 - 0.5 * (x - 4) ** 2, (x) => 20 + 6 * x, (x) => 50 + 30 * Math.sin(x)];
    result.forEach((r, k) => {
        expect(r.pts.length, r.name).toBeGreaterThan(40);
        const off = r.pts.filter(([x, y]) => Math.abs(y - fs[k](x)) > 1.5);
        expect(off.length, `${r.name}: points off its line ${JSON.stringify(off.slice(0, 3))}`).toBe(0);
        const xs = r.pts.map(p => p[0]);
        expect(Math.min(...xs)).toBeLessThan(0.6);
        expect(Math.max(...xs)).toBeGreaterThan(7.1);
        expect(r.averaging, r.name + ': the averaging window, to run again').toBe(true);
    });
    // a run again of the averaging window on the first dataset still works
    await page.locator('#algo-run-btn').click();
    await expect.poll(async () => (await datasetValues(page)).length).toBeGreaterThan(20);
});

test('Separate by Shape: one dataset per marker shape of one color, in the legend\'s order', async ({
    page
}) => {
    await openApp(page);
    // three black series told apart by their markers, joined by black
    // lines, and a legend with the markers in the top right of the plot
    await loadImage(page, await makeChart(page, (ctx) => {
        const P = (x, y) => [100 + 60 * x, 500 - 4 * y];
        const shape = (kind, x, y) => {
            ctx.fillStyle = '#000';
            ctx.strokeStyle = '#000';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            if (kind === 'square') {
                ctx.rect(x - 6, y - 6, 12, 12);
                ctx.fillStyle = '#fff';
                ctx.fill();
                ctx.stroke();
            } else if (kind === 'triangle') {
                ctx.moveTo(x, y - 6);
                ctx.lineTo(x + 6, y + 6);
                ctx.lineTo(x - 6, y + 6);
                ctx.closePath();
                ctx.fill();
            } else {
                ctx.arc(x, y, 6, 0, 2 * Math.PI);
                ctx.fill();
            }
        };
        const series = [
            ['circle', (x) => 10 + 6 * x],
            ['square', (x) => 75 - 5 * x],
            ['triangle', (x) => 25 + 20 * Math.sin(x)]
        ];
        for (const [kind, f] of series) {
            const pts = [];
            for (let x = 0.5; x < 7.6; x += 1) {
                pts.push(P(x, f(x)));
            }
            ctx.strokeStyle = '#000';
            ctx.lineWidth = 1;
            ctx.beginPath();
            pts.forEach((p, k) => k ? ctx.lineTo(...p) : ctx.moveTo(...p));
            ctx.stroke();
            pts.forEach((p) => shape(kind, ...p));
        }
        ctx.font = '16px sans-serif';
        ['triangle', 'circle', 'square'].forEach((kind, k) => {
            shape(kind, 580, 130 + 26 * k);
            ctx.fillStyle = '#000';
            ctx.fillText(['Gamma', 'Alpha', 'Beta'][k], 596, 136 + 26 * k);
        });
    }));
    await calibrateXY(page);
    await page.locator('#color-button').click();
    await page.locator('#color-picker-dominant-colors .color-option-box[style*="rgb(0, 0, 0)"]').click();
    await page.locator('#color-picker-widget button', {
        hasText: 'X'
    }).click();
    // (the legend's markers left out of the mask, for the run below)
    await page.locator('#legend-text-mask').click();
    await page.locator('#auto-extract-algo-name').selectOption('markerFinder');
    await expect(page.locator('#separate-shapes-btn')).toBeVisible();
    await expect(page.locator('#separate-curves-btn')).toBeHidden();
    await page.locator('#separate-shapes-btn').click();
    await expect.poll(() => page.evaluate(() => wpd.appData.getPlotData().getDatasets().length)).toBe(3);
    const result = await page.evaluate(() => wpd.appData.getPlotData().getDatasets().map((ds) => {
        const axes = wpd.appData.getPlotData().getAxesForDataset(ds);
        const pts = [];
        for (let i = 0; i < ds.getCount(); i++) {
            const p = ds.getPixel(i);
            pts.push(axes.pixelToData(p.x, p.y));
        }
        const algo = wpd.appData.getPlotData().getAutoDetectionDataForDataset(ds).algorithm;
        return {
            name: ds.name,
            pts: pts,
            shape: algo.getParams().shape
        };
    }));
    // in the legend's order, named after the shapes, each with its 8 markers
    expect(result.map(r => r.name)).toEqual(['Default Dataset triangles', 'Default Dataset circles',
        'Default Dataset hollow squares'
    ]);
    expect(result.map(r => r.shape)).toEqual(['triangle-up', 'circle', 'hollow square']);
    const fs = [(x) => 25 + 20 * Math.sin(x), (x) => 10 + 6 * x, (x) => 75 - 5 * x];
    result.forEach((r, k) => {
        expect(r.pts.length, r.name).toBe(8);
        for (const [x, y] of r.pts) {
            expect(Math.abs(y - fs[k](x)), `${r.name}: (${x}, ${y})`).toBeLessThan(1);
        }
    });
    // saved with the project: the Marker Finder of each with its shape
    const saved = await page.evaluate(() => JSON.stringify(wpd.appData.getPlotData().serialize()));
    expect(saved).toContain('"shape":"hollow square"');
    // running a shape's dataset again finds only its markers
    await page.locator('#algo-run-btn').click();
    await expect.poll(async () => (await datasetValues(page)).length).toBe(8);
});

test('template matching finds both markers of touching pairs', async ({
    page
}) => {
    await openApp(page);
    // 16 pairs of 9 px markers 5.5-8 px apart at random angles, one alone
    const marks = [];
    let seed = 11;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let k = 0; k < 16; k++) {
        const x = 140 + 34 * k + rnd(),
            y = 300 + 120 * Math.sin(k / 2.3) + rnd();
        const a = Math.PI * rnd(),
            s = 5.5 + 2.5 * rnd();
        marks.push([x, y], [x + s * Math.cos(a), y + s * Math.sin(a)]);
    }
    marks.push([640, 160]);
    await loadImage(page, await makeChart(page, `(ctx) => {
        ctx.fillStyle = 'rgb(0,128,0)';
        for (const [x, y] of ${JSON.stringify(marks)}) {
            ctx.beginPath();
            ctx.arc(x, y, 4.5, 0, 2 * Math.PI);
            ctx.fill();
        }
    }`));
    await calibrateXY(page);
    await page.locator('#color-button').click();
    await clickImage(page, 640, 160);
    await page.locator('#auto-extract-algo-name').selectOption('templateMatcher');
    await page.locator('#template-selection-point-btn').click();
    await clickImage(page, 640, 160);
    await page.locator('#algo-run-btn').click();
    await expect.poll(async () => (await datasetValues(page)).length).toBe(marks.length);
    const found = await page.evaluate(() => wpd.tree.getActiveDataset().getAllPixels().map(p => [p.x, p.y]));
    for (const [x, y] of marks) {
        expect(Math.min(...found.map(([fx, fy]) => Math.hypot(fx - x, fy - y))), `marker at (${x.toFixed(1)}, ${y.toFixed(1)})`).toBeLessThan(2);
    }
});
