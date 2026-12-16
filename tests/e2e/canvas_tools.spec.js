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

// Drawing tools: pen and node editing, freehand, multi-select (band and
// Shift+click), snapping guides, align/distribute, copy/paste, and SVG
// import (with WPD's own SVG round trip).

const {
    test,
    expect,
    openApp,
    closeStartPopup,
    imageToScreen,
    dragImage,
    clickImage,
    expectPopupVisible,
    menu,
    download,
} = require('./helpers');

// an 800 x 600 px white canvas, drawing tools open
async function canvas(page) {
    await openApp(page);
    await closeStartPopup(page);
    await menu(page, 'File', 'New Canvas...');
    await expectPopupVisible(page, 'new-canvas-popup');
    await page.selectOption('#new-canvas-unit', 'px');
    await page.fill('#new-canvas-width', '800');
    await page.fill('#new-canvas-height', '600');
    await page.locator('#new-canvas-width').dispatchEvent('input');
    await page.locator('#new-canvas-create').click();
    await expect(page.locator('#annotations-sidebar')).toBeVisible();
}

const objects = (page) => page.evaluate(() => wpd.annotations.getObjects());
const selection = (page) => page.evaluate(() => wpd.annotations.getSelection());

async function at(page, x, y) {
    return imageToScreen(page, x, y);
}

async function press(page, x, y) {
    const p = await at(page, x, y);
    await page.mouse.move(p.x, p.y);
    await page.mouse.down();
}

async function moveTo(page, x, y) {
    const p = await at(page, x, y);
    await page.mouse.move(p.x, p.y, {
        steps: 3
    });
}

// one screen pixel in image pixels (for tolerances)
const px = (page) => page.evaluate(() => 1 / wpd.annotationView.getScale());

function near(actual, expected, tol) {
    expect(Math.abs(actual - expected), `${actual} ~ ${expected}`).toBeLessThanOrEqual(tol);
}

test('pen, node editing and freehand', async ({
    page
}) => {
    await canvas(page);
    const tol = 2.5 * await px(page);
    await page.locator('#annotation-tool-pen').click();
    // corner, smooth (press and drag), corner; Enter ends
    await clickImage(page, 100, 300);
    await press(page, 300, 300);
    await moveTo(page, 360, 200);
    await page.mouse.up();
    await clickImage(page, 500, 300);
    await page.keyboard.press('Enter');
    let [path] = await objects(page);
    expect(path.type).toBe('path');
    expect(path.closed).toBe(false);
    expect(path.n).toHaveLength(3);
    near(path.n[1].o[0], 360, tol);
    near(path.n[1].o[1], 200, tol);
    near(path.n[1].i[0], 240, tol);
    near(path.n[1].i[1], 400, tol);
    expect(path.n[1].s).toBe(true);
    expect(path.n[0].o).toBeUndefined();
    await expect(page.locator('#annotationLayer [data-type="path"] path')).toHaveCount(1);

    // node editing: drag the last node; drag a control point (the other
    // one turns with it)
    await page.locator('#annotation-tool-select').click();
    await clickImage(page, 100, 300);
    expect(await selection(page)).toEqual([0]);
    await dragImage(page, [500, 300], [520, 250]);
    path = (await objects(page))[0];
    near(path.n[2].p[0], 520, tol);
    near(path.n[2].p[1], 250, tol);
    await dragImage(page, [360, 200], [300, 150]);
    path = (await objects(page))[0];
    near(path.n[1].o[1], 150, tol);
    // the incoming control point stays opposite: on the line through the node
    const c1 = path.n[1].p;
    const v1 = [path.n[1].o[0] - c1[0], path.n[1].o[1] - c1[1]],
        v2 = [path.n[1].i[0] - c1[0], path.n[1].i[1] - c1[1]];
    near(v1[0] * v2[1] - v1[1] * v2[0], 0, 1e-6 * Math.hypot(...v1) * Math.hypot(...v2));
    expect(v1[0] * v2[0] + v1[1] * v2[1]).toBeLessThan(0);

    // double-click the outline between the last two nodes: a node is added
    const seg = await page.evaluate(() => {
        const o = wpd.annotations.getObjects()[0];
        const s = wpd.annotationModel.pathSegments(o)[1];
        const t = 0.5,
            u = 0.5;
        return [u * u * u * s[0][0] + 3 * u * u * t * s[1][0] + 3 * u * t * t * s[2][0] + t * t * t * s[3][0],
            u * u * u * s[0][1] + 3 * u * u * t * s[1][1] + 3 * u * t * t * s[2][1] + t * t * t * s[3][1]
        ];
    });
    const sp = await at(page, seg[0], seg[1]);
    await page.mouse.dblclick(sp.x, sp.y);
    expect((await objects(page))[0].n).toHaveLength(4);
    // pick that node and delete it
    await clickImage(page, seg[0], seg[1]);
    await page.keyboard.press('Delete');
    expect((await objects(page))[0].n).toHaveLength(3);
    // double-click a corner node: it becomes smooth
    await page.mouse.dblclick((await at(page, 100, 300)).x, (await at(page, 100, 300)).y);
    expect((await objects(page))[0].n[0].o).toBeTruthy();

    // freehand circle: closed and smooth
    await page.locator('#annotation-tool-pencil').click();
    const c = [600, 400],
        r = 80;
    await press(page, c[0] + r, c[1]);
    for (let k = 1; k <= 48; k++) {
        const a = k / 48 * 2 * Math.PI;
        await moveTo(page, c[0] + r * Math.cos(a), c[1] + r * Math.sin(a));
    }
    await page.mouse.up();
    const free = (await objects(page))[1];
    expect(free.type).toBe('path');
    expect(free.closed).toBe(true);
    expect(free.n.length).toBeLessThan(30);
    const worst = await page.evaluate(([c, r]) => {
        const o = wpd.annotations.getObjects()[1];
        return Math.max(...wpd.annotationModel.samplePath(o, 16).map(p => Math.abs(Math.hypot(p[0] - c[0], p[1] - c[1]) - r)));
    }, [c, r]);
    expect(worst).toBeLessThan(3);

    // undo goes back one step at a time
    await page.locator('#annotation-undo').click();
    expect(await objects(page)).toHaveLength(1);
});

test('select several, snap, align, distribute, copy and paste', async ({
    page
}) => {
    await canvas(page);
    await page.locator('#annotation-tool-rect').click();
    await dragImage(page, [100, 100], [200, 150]);
    await dragImage(page, [300, 220], [360, 300]);
    await dragImage(page, [550, 120], [600, 160]);
    // the second corner of a rectangle snaps to the page center (400, 300)
    await dragImage(page, [380, 420], [401.5, 301.5]);
    let objs = await objects(page);
    expect(objs[3].p[1][0]).toBe(400);
    await expect(page.locator('#annotationLayer .annotation-guide'), 'no guide left after drawing').toHaveCount(0);
    expect(objs[3].p[0][1]).toBe(300);
    await page.locator('#annotation-undo').click();
    // exact geometry for the checks below
    await page.evaluate(() => {
        const box = (x, y, w, h) => [
            [x, y],
            [x + w, y],
            [x + w, y + h],
            [x, y + h]
        ];
        const o = wpd.annotations.getObjects();
        wpd.annotations.updateMany({
            0: Object.assign({}, o[0], {
                p: box(100, 100, 100, 50)
            }),
            1: Object.assign({}, o[1], {
                p: box(300, 220, 60, 80)
            }),
            2: Object.assign({}, o[2], {
                p: box(550, 120, 50, 40)
            })
        });
        wpd.annotations.select(-1);
    });

    // band selection
    await page.locator('#annotation-tool-select').click();
    await dragImage(page, [50, 50], [650, 350]);
    expect(await selection(page)).toEqual([0, 1, 2]);
    await expect(page.locator('#annotationLayer .annotation-band')).toHaveCount(0);
    await expect(page.locator('#annotation-distribute-h')).toBeEnabled();

    await page.locator('#annotation-align-top').click();
    objs = await objects(page);
    expect(objs.map(o => o.p[0][1])).toEqual([100, 100, 100]);
    await page.locator('#annotation-distribute-h').click();
    objs = await objects(page);
    // span 100..600, widths 210: gaps of 145
    expect(objs.map(o => o.p[0][0])).toEqual([100, 345, 550]);
    await page.locator('#annotation-undo').click();
    await page.locator('#annotation-undo').click();

    // Shift+click takes one out
    await page.keyboard.down('Shift');
    await clickImage(page, 330, 220);
    await page.keyboard.up('Shift');
    expect(await selection(page)).toEqual([0, 2]);

    // moving the selection snaps: rectangle 0's left edge onto rectangle 1's
    const p1 = await at(page, 150, 100);
    await page.mouse.move(p1.x, p1.y);
    await page.mouse.down();
    await moveTo(page, 250, 140);
    await moveTo(page, 351.5, 140);
    await expect(page.locator('#annotationLayer .annotation-guide')).not.toHaveCount(0);
    await page.mouse.up();
    await expect(page.locator('#annotationLayer .annotation-guide')).toHaveCount(0);
    objs = await objects(page);
    expect(objs[0].p[0][0]).toBe(300);
    expect(objs[2].p[0][0]).toBe(750, 'moved with it');
    // Alt: no snapping
    await page.locator('#annotation-undo').click();
    const p2 = await at(page, 150, 100);
    await page.mouse.move(p2.x, p2.y);
    await page.keyboard.down('Alt');
    await page.mouse.down();
    await moveTo(page, 351.5, 140);
    await page.mouse.up();
    await page.keyboard.up('Alt');
    objs = await objects(page);
    expect(Math.abs(objs[0].p[0][0] - 301.5)).toBeLessThan(2.5 * await px(page));
    await page.locator('#annotation-undo').click();

    // copy and paste through the clipboard events
    const copied = await page.evaluate(() => {
        const dt = new DataTransfer();
        window.dispatchEvent(new ClipboardEvent('copy', {
            clipboardData: dt
        }));
        return dt.getData('text/plain');
    });
    expect(copied.startsWith('wpd-annotations:')).toBe(true);
    await page.evaluate((text) => {
        const dt = new DataTransfer();
        dt.setData('text/plain', text);
        window.dispatchEvent(new ClipboardEvent('paste', {
            clipboardData: dt
        }));
    }, copied);
    objs = await objects(page);
    expect(objs).toHaveLength(5);
    expect(await selection(page)).toEqual([3, 4]);
    expect(objs[3].p[0][0]).toBeGreaterThan(100);

    // Ctrl+A, then Delete (with the canvas in focus)
    await clickImage(page, 780, 580);
    await page.keyboard.press('ControlOrMeta+a');
    expect(await selection(page)).toEqual([0, 1, 2, 3, 4]);
    await page.keyboard.press('Delete');
    expect(await objects(page)).toHaveLength(0);
});

test('import SVG as shapes; WPD SVG round trip', async ({
    page
}) => {
    await canvas(page);
    const svg = `<?xml version="1.0"?>
<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200" viewBox="0 0 300 200">
  <g transform="translate(20 20)">
    <rect x="0" y="0" width="100" height="60" fill="#4477aa" stroke="#000" stroke-width="2"/>
    <circle cx="200" cy="40" r="30" fill="none" stroke="#cc3311" stroke-width="4"/>
    <path d="M0 120 C 60 60, 120 180, 180 120 S 260 60, 260 120" fill="none" stroke="#228833" stroke-width="3"/>
    <text x="0" y="170" font-size="20" fill="#222">Imported</text>
  </g>
</svg>`;
    await page.locator('#annotation-svg-file').setInputFiles({
        name: 'drawing.svg',
        mimeType: 'image/svg+xml',
        buffer: Buffer.from(svg)
    });
    await expect.poll(async () => (await objects(page)).length).toBe(4);
    let objs = await objects(page);
    expect(objs.map(o => o.type)).toEqual(['rect', 'ellipse', 'path', 'text']);
    expect(objs[0].p[0]).toEqual([20, 20]);
    expect(objs[0].fill).toBe('#4477aa');
    expect(objs[1].c).toEqual([220, 60]);
    expect(objs[2].n).toHaveLength(3);
    expect(objs[3].text).toBe('Imported');
    expect(await selection(page)).toEqual([0, 1, 2, 3]);
    await expect(page.locator('#annotationLayer [data-type="path"]')).toHaveCount(1);

    // move them, export as SVG, clear, import the export: the same objects
    await page.locator('#annotation-align-hcenter').click();
    objs = await objects(page);
    const exported = (await download(page, () => page.locator('#annotation-export-svg').click())).text();
    await page.evaluate(() => {
        wpd.annotations.setSelection([0, 1, 2, 3]);
        wpd.annotations.deleteSelected();
    });
    expect(await objects(page)).toHaveLength(0);
    await page.locator('#annotation-svg-file').setInputFiles({
        name: 'again.svg',
        mimeType: 'image/svg+xml',
        buffer: Buffer.from(exported)
    });
    await expect.poll(async () => (await objects(page)).length).toBe(4);
    expect(await objects(page)).toEqual(objs);

    // not SVG: a message
    await page.locator('#annotation-svg-file').setInputFiles({
        name: 'bad.svg',
        mimeType: 'image/svg+xml',
        buffer: Buffer.from('hello')
    });
    await expectPopupVisible(page, 'messagePopup');
    await expect(page.locator('#messagePopup')).toContainText('not an SVG');
});
