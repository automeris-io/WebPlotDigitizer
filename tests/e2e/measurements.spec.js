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

// Measurements sidebar: distances, angles and areas one after another with
// tools that stay on, the results list, select/drag, delete, and units from
// Map axes (chosen in the sidebar or the tree, or set with Set Scale).

const {
    test,
    expect,
    openApp,
    makeChart,
    loadImage,
    selectTree,
    clickImage,
    dragImage,
    calibrateAxesDialogButton,
} = require('./helpers');

const rows = (page) => page.locator('#measure-list .measure-row');

// the numbers of a row's value and its unit text, e.g. [[10000, 400], 'px², px']
async function rowValue(locator) {
    const text = await locator.locator('.measure-value').textContent();
    return [text.match(/-?[\d.]+/g).map(Number), text.replace(/-?[\d.]+\s*/g, '').trim()];
}

async function expectRow(locator, numbers, units, tol = 1.5) {
    await expect.poll(async () => {
        const [v, u] = await rowValue(locator);
        return u === units && v.length === numbers.length && v.every((x, i) => Math.abs(x - numbers[i]) <= tol * Math.max(1, Math.abs(numbers[i]) / 100));
    }).toBe(true);
}

async function measurements(page) {
    return page.evaluate(() => {
        const M = wpd.measurementModes;
        const out = {};
        for (const m of M.all()) {
            const ms = m.getData();
            out[m.name] = ms ? Array.from({
                length: ms.connectionCount()
            }, (_, i) => ms.getConnectionAt(i).slice()) : null;
        }
        return out;
    });
}

async function open(page) {
    await openApp(page);
    await loadImage(page, await makeChart(page));
    await calibrateAxesDialogButton(page, 'cancel').click();
    // exact clicks (no snapping to the chart's lines)
    await page.evaluate(() => wpd.clickSnap.setOn(false));
    await selectTree(page, 'Measurements');
    await expect(page.locator('#measure-sidebar')).toBeVisible();
}

// a Map axes: 100 px is 25 mm
async function addScale(page) {
    await page.evaluate(() => {
        const cal = new wpd.Calibration(2);
        cal.labels = ['P1', 'P2'];
        cal.addPoint(100, 600, 0, 0);
        cal.addPoint(200, 600, 0, 0);
        const axes = new wpd.MapAxes();
        axes.calibrate(cal, 25, 'mm', 'top-left', wpd.graphicsWidget.getImageSize().height);
        axes.name = 'Scale';
        wpd.appData.getPlotData().addAxes(axes, wpd.appData.isMultipage());
        wpd.alignAxes.postProcessAxesAdd(axes, true);
        wpd.tree.refresh();
    });
}

test('measure several kinds in a row; select, move and delete', async ({
    page
}) => {
    await open(page);
    // the distance tool is on to start with, and stays on
    await expect(page.locator('#measure-tool-distance')).toHaveClass(/pressed-button/);
    await expect(page.locator('#measure-list-empty')).toBeVisible();
    await clickImage(page, 150, 150);
    await clickImage(page, 350, 150);
    await clickImage(page, 150, 250);
    await clickImage(page, 150, 330);
    await expect(rows(page)).toHaveCount(2);
    await expect(rows(page).nth(0)).toContainText('Dist0');
    await expectRow(rows(page).nth(0), [200], 'px');
    await expectRow(rows(page).nth(1), [80], 'px');

    // an angle of 90 degrees
    await page.locator('#measure-tool-angle').click();
    await clickImage(page, 500, 150);
    await clickImage(page, 500, 250);
    await clickImage(page, 600, 250);
    await expect(rows(page)).toHaveCount(3);
    await expect(page.locator('#measure-list .measure-row[data-kind="angle"]')).toContainText(/(90\.00|270\.00)°/);

    // an area: Backspace takes back a corner, a click on the first closes
    await page.locator('#measure-tool-area').click();
    for (const [x, y] of [
            [200, 400],
            [300, 400],
            [330, 470],
            [300, 500]
        ]) {
        await clickImage(page, x, y);
    }
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Backspace');
    await clickImage(page, 300, 500);
    await clickImage(page, 200, 500);
    await clickImage(page, 200, 400);
    await expect(rows(page)).toHaveCount(4);
    await expectRow(page.locator('#measure-list .measure-row[data-kind="area"]'), [10000, 400], 'px², px');
    // each kind is in the tree
    for (const item of ['Distance', 'Angle', 'Area/Perimeter']) {
        await expect(page.locator('#tree-container').getByText(item, {
            exact: true
        })).toBeVisible();
    }

    // select: drag the end of Dist0
    await page.keyboard.press('s');
    await expect(page.locator('#measure-tool-select')).toHaveClass(/pressed-button/);
    const before = (await measurements(page)).distance[0];
    await dragImage(page, [before[2], before[3]], [450, 150]);
    const after = (await measurements(page)).distance[0];
    expect(after.slice(0, 2)).toEqual(before.slice(0, 2));
    expect(Math.abs(after[2] - 450)).toBeLessThan(1.5);
    await expectRow(rows(page).nth(0), [300], 'px');
    // the arrow keys nudge it, Delete removes its measurement
    await page.keyboard.press('ArrowRight');
    expect((await measurements(page)).distance[0][2]).toBeGreaterThan(450);
    await page.keyboard.press('Delete');
    expect((await measurements(page)).distance).toHaveLength(1);

    // delete tool: click on a line
    await page.keyboard.press('d');
    await expect(page.locator('#measure-tool-delete')).toHaveClass(/pressed-button/);
    await clickImage(page, 500, 200);
    expect((await measurements(page)).angle).toHaveLength(0);
    // a row's delete button
    await page.locator('#measure-list .measure-row[data-kind="area"] .measure-delete').click();
    expect((await measurements(page)).area).toHaveLength(0);
    await expect(rows(page)).toHaveCount(1);

    // A: back to the last kind added
    await page.keyboard.press('a');
    await expect(page.locator('#measure-tool-area')).toHaveClass(/pressed-button/);
});

test('units from Map axes: in the sidebar and the tree; Set Scale comes back', async ({
    page
}) => {
    await open(page);
    await addScale(page);
    await selectTree(page, 'Measurements');
    // new distances use the Map axes
    await expect(page.locator('#measure-axes-select option:checked')).toHaveText('Scale');
    await clickImage(page, 100, 100);
    await clickImage(page, 300, 100);
    await expectRow(rows(page).nth(0), [50], 'mm');
    await page.locator('#measure-tool-area').click();
    for (const [x, y] of [
            [100, 300],
            [200, 300],
            [200, 400],
            [100, 400]
        ]) {
        await clickImage(page, x, y);
    }
    await page.keyboard.press('Enter');
    await expectRow(page.locator('#measure-list .measure-row[data-kind="area"]'), [625, 100], 'mm², mm');

    // back to pixels for both kinds
    await page.selectOption('#measure-axes-select', {
        label: 'Pixels'
    });
    await expectRow(rows(page).nth(0), [200], 'px');
    await expectRow(page.locator('#measure-list .measure-row[data-kind="area"]'), [10000, 400], 'px², px');
    // the tree item's axes still choose them too
    await selectTree(page, 'Measurements', 'Distance');
    await expect(page.locator('#measure-sidebar')).toBeVisible();
    await page.selectOption('#distance-item-axes-select', {
        label: 'Scale'
    });
    await expectRow(rows(page).nth(0), [50], 'mm');

    // Set Scale: calibrate new Map axes, then back here with them
    await selectTree(page, 'Measurements');
    await page.locator('#measure-set-scale').click();
    await expect(page.locator('#map-axes-sidebar')).toBeVisible();
    await clickImage(page, 100, 550);
    await clickImage(page, 300, 550);
    await page.fill('#map-axes-scale', '10');
    await page.fill('#map-axes-units', 'cm');
    await page.locator('#map-axes-calibrate').click();
    await expect(page.locator('#measure-sidebar')).toBeVisible();
    await expectRow(rows(page).nth(0), [10], 'cm');
});

// ink on the hover layer (the item being drawn) in a box around image px (x, y)
async function hoverInk(page, x, y, r = 3) {
    return page.evaluate(([x, y, r]) => {
        const ctx = wpd.graphicsWidget.getAllContexts().hoverCtx;
        const p = wpd.graphicsWidget.imageToCanvasPx(x, y);
        const d = ctx.getImageData(Math.round(p.x - r), Math.round(p.y - r), 2 * r + 1, 2 * r + 1).data;
        let n = 0;
        for (let i = 3; i < d.length; i += 4) {
            n += d[i] > 0 ? 1 : 0;
        }
        return n;
    }, [x, y, r]);
}

test('the item being drawn: no line from the previous one; an angle shows its arc', async ({
    page
}) => {
    await open(page);
    // a distance, then the first point of the next one
    await clickImage(page, 150, 150);
    await clickImage(page, 350, 150);
    await clickImage(page, 150, 300);
    // nothing between the new point and the previous end
    expect(await hoverInk(page, 250, 225)).toBe(0);
    expect(await hoverInk(page, 150, 300)).toBeGreaterThan(0);
    await page.keyboard.press('Escape');

    // an angle: side point, vertex, then the cursor: the arc at 15 px from
    // the vertex and the value beside it
    await page.locator('#measure-tool-angle').click();
    await clickImage(page, 600, 300);
    await clickImage(page, 500, 300);
    const p = await page.evaluate(() => {
        const rect = document.getElementById('topCanvas').getBoundingClientRect();
        const s = wpd.graphicsWidget.imageToScreenPx(500, 200);
        return {
            x: rect.left + s.x,
            y: rect.top + s.y
        };
    });
    await page.mouse.move(p.x, p.y);
    // the arc runs through 45 degrees above the vertex (radius 15 screen px)
    const r = await page.evaluate(() => 15 / wpd.graphicsWidget.getZoomRatio());
    await expect.poll(() => hoverInk(page, 500 + r * Math.SQRT1_2, 300 - r * Math.SQRT1_2, 2)).toBeGreaterThan(0);
    // not below the vertex (the other way round)
    expect(await hoverInk(page, 500, 300 + r, 2)).toBe(0);
    await clickImage(page, 500, 200);
    await expect(page.locator('#measure-list .measure-row[data-kind="angle"]')).toHaveCount(1);
    expect(await hoverInk(page, 500 + r * Math.SQRT1_2, 300 - r * Math.SQRT1_2, 2)).toBe(0);
});
