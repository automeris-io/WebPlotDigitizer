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

// Analysis tools in the Annotations sidebar on a synthetic micrograph:
// scale bar detection, region statistics, particle analysis with outlines,
// intensity profiles, marker counts, and table export.

const {
    test,
    expect,
    openApp,
    makePng,
    loadImage,
    dragImage,
    clickImage,
    selectTree,
    calibrateAxesDialogButton,
    expectPopupVisible,
    download,
} = require('./helpers');

// 640 x 400: gray background; dark disks of radius 10, 15 and 20 px in the
// left half; a gray ramp (x = 340..600, from 0 to 255) as a band at y =
// 60..100; and a white scale bar 200 px long (x = 400..600) on a black box
// at the bottom right.
const DISKS = [
    [80, 140, 10],
    [160, 200, 15],
    [100, 290, 20],
    [220, 110, 10]
];

async function micrograph(page) {
    return makePng(page, 640, 400, `(ctx, w, h) => {
        ctx.fillStyle = 'rgb(200,200,200)';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = 'rgb(40,40,40)';
        for (const [x, y, r] of ${JSON.stringify(DISKS)}) {
            ctx.beginPath();
            ctx.arc(x, y, r, 0, 2 * Math.PI);
            ctx.fill();
        }
        for (let x = 340; x <= 600; x++) {
            const v = Math.round((x - 340) * 255 / 260);
            ctx.fillStyle = 'rgb(' + v + ',' + v + ',' + v + ')';
            ctx.fillRect(x, 60, 1, 40);
        }
        ctx.fillStyle = '#000';
        ctx.fillRect(380, 340, 240, 40);
        ctx.fillStyle = '#fff';
        ctx.fillRect(400, 355, 200, 8);
    }`);
}

async function rows(page, name) {
    return page.locator(`#analysis-tables table[data-name="${name}"] tr`);
}

async function cell(page, name, row, col) {
    return (await rows(page, name)).nth(row).locator('td').nth(col).textContent();
}

test('scale bar, region statistics, particles, profile, counts and export', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await micrograph(page), 'cells.png');
    await calibrateAxesDialogButton(page, 'cancel').click();
    await selectTree(page, 'Annotations');
    await expect(page.locator('#annotations-sidebar')).toBeVisible();
    await expect(page.locator('#analysis-profile')).toBeDisabled();
    await expect(page.locator('#analysis-stats')).toBeDisabled();

    // find the scale bar: 200 px is 50 µm
    await page.locator('#analysis-find-scalebar').click();
    await expectPopupVisible(page, 'scalebar-found-popup');
    await expect(page.locator('#scalebar-found-info')).toHaveText('200.0 px');
    await page.fill('#scalebar-found-length', '50');
    await page.fill('#scalebar-found-units', 'µm');
    await page.locator('#scalebar-found-apply').click();
    await expectPopupVisible(page, 'scalebar-found-popup', false);
    expect(await page.evaluate(() => wpd.analysis.scale())).toEqual({
        pxPerUnit: 4,
        unit: 'µm'
    });
    // the scale bar tool now uses it
    await page.locator('#annotation-tool-scalebar').click();
    await expect(page.locator('#annotation-scale-info')).toContainText('4 px/µm');

    // a rectangle around the left half: statistics and particles inside it
    await page.locator('#annotation-tool-rect').click();
    await dragImage(page, [20, 20], [300, 380]);
    await expect(page.locator('#analysis-stats')).toBeEnabled();
    await page.locator('#analysis-stats').click();
    await expectPopupVisible(page, 'analysis-popup');
    await expect(page.locator('#analysis-title')).toHaveText('Region statistics');
    await expect((await rows(page, 'region')).nth(1)).toContainText('µm²');
    const areaUm = parseFloat(await cell(page, 'region', 1, 1));
    expect(Math.abs(areaUm - 280 * 360 / 16)).toBeLessThan(280 * 360 / 16 * 0.03);
    const minValue = parseFloat(await cell(page, 'region', 6, 1));
    expect(minValue).toBeLessThan(45);
    await page.locator('#analysis-popup input[value="Close"]').click();

    await page.locator('#analysis-particles').click();
    await expect(page.locator('#analysis-title')).toHaveText('Particles');
    await expect(page.locator('#analysis-summary')).toContainText('4 particles');
    expect(await (await rows(page, 'particles')).count()).toBe(5);
    const results = await page.evaluate(() => wpd.analysis.tables()[0].rows);
    for (const [x, y, r] of DISKS) {
        const p = results.find(row => Math.abs(row[7] - x) < 1 && Math.abs(row[8] - y) < 1);
        expect(p, `disk at ${x}, ${y}`).toBeTruthy();
        // area in µm² and diameter in µm (4 px per µm)
        expect(Math.abs(p[1] - Math.PI * r * r / 16) / (Math.PI * r * r / 16)).toBeLessThan(0.04);
        expect(Math.abs(p[4] - 2 * r / 4)).toBeLessThan(0.15);
        expect(p[3]).toBeGreaterThan(0.95);
    }
    // a bigger minimum area leaves out the two small disks
    await page.fill('#analysis-min-area', '500');
    await page.locator('#analysis-min-area').dispatchEvent('change');
    await expect(page.locator('#analysis-summary')).toContainText('2 particles');
    const csv = (await download(page, () => page.locator('#analysis-csv').click())).text();
    expect(csv.split('\n')[0]).toBe('#,Area (µm²),Perimeter (µm),Circularity,Equivalent diameter (µm),' +
        'Feret max (µm),Feret min (µm),x (px),y (px)');
    expect(csv.trim().split('\n')).toHaveLength(3);
    const xlsx = (await download(page, () => page.locator('#analysis-xlsx').click()));
    expect(xlsx.name).toBe('wpd_particles.xlsx');
    expect(xlsx.bytes().subarray(0, 2).toString()).toBe('PK');

    // outlines become polygons in one undo step
    await page.locator('#analysis-outline').click();
    await expectPopupVisible(page, 'analysis-popup', false);
    const objs = await page.evaluate(() => wpd.annotations.getObjects());
    expect(objs.map(o => o.type)).toEqual(['rect', 'polygon', 'polygon']);
    await page.locator('#annotation-undo').click();
    expect(await page.evaluate(() => wpd.annotations.getObjects().length)).toBe(1);

    // nothing selected: the whole image
    await page.locator('#annotation-tool-select').click();
    await page.keyboard.press('Escape');
    await clickImage(page, 630, 10);
    expect(await page.evaluate(() => wpd.annotations.getSelected())).toBe(-1);
    await page.locator('#analysis-particles').click();
    await page.fill('#analysis-min-area', '10');
    await page.locator('#analysis-min-area').dispatchEvent('change');
    // the four disks, the black box around the scale bar and the dark end of
    // the ramp
    await expect(page.locator('#analysis-summary')).toContainText('6 particles');
    const boxes = await page.evaluate(() => wpd.analysis.tables()[0].rows.filter(r => r[8] > 300 && r[7] > 350));
    expect(boxes).toHaveLength(1);
    await page.locator('#analysis-popup input[value="Close"]').click();

    // intensity profile along the ramp: 0 to 255 over 260 px = 65 µm
    await page.locator('#annotation-tool-line').click();
    await dragImage(page, [340, 80], [600, 80]);
    await expect(page.locator('#analysis-profile')).toBeEnabled();
    await page.locator('#analysis-profile').click();
    await expect(page.locator('#analysis-title')).toHaveText('Intensity profile');
    await expect(page.locator('#analysis-plot svg polyline')).toHaveCount(1);
    const prof = await page.evaluate(() => wpd.analysis.tables()[0]);
    expect(prof.headers).toEqual(['Distance (µm)', 'Intensity']);
    const last = prof.rows[prof.rows.length - 1];
    expect(Math.abs(last[0] - 65)).toBeLessThan(1);
    // the drag may start a fraction of a pixel left of the ramp, on the background
    expect(prof.rows[2][1]).toBeLessThan(10);
    expect(last[1]).toBeGreaterThan(245);
    const mid = prof.rows[Math.floor(prof.rows.length / 2)][1];
    expect(Math.abs(mid - 128)).toBeLessThan(10);
    await page.locator('#analysis-popup input[value="Close"]').click();

    // counts: 3 red and 2 blue markers
    await page.locator('#annotation-tool-callout').click();
    for (const [x, y] of [
            [60, 30],
            [100, 30],
            [140, 30]
        ]) {
        await clickImage(page, x, y);
    }
    // the last marker is selected: deselect it so the color applies to new ones
    await page.evaluate(() => wpd.annotations.select(-1));
    await page.locator('#annotation-color').evaluate(el => {
        el.value = '#0000ff';
        el.dispatchEvent(new Event('change'));
    });
    for (const [x, y] of [
            [180, 30],
            [220, 30]
        ]) {
        await clickImage(page, x, y);
    }
    await page.locator('#analysis-counts').click();
    await expect(page.locator('#analysis-title')).toHaveText('Marker counts');
    await expect(page.locator('#analysis-summary')).toHaveText('5 markers');
    expect(await page.evaluate(() => wpd.analysis.tables()[0].rows)).toEqual([
        ['#e00000', 3],
        ['#0000ff', 2]
    ]);
});

test('no scale bar: a message, and no axes are added', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await makePng(page, 300, 200, `(ctx) => {
        ctx.fillStyle = '#333';
        ctx.beginPath();
        ctx.arc(150, 100, 40, 0, 7);
        ctx.fill();
    }`));
    await calibrateAxesDialogButton(page, 'cancel').click();
    await selectTree(page, 'Annotations');
    await page.locator('#analysis-find-scalebar').click();
    await expectPopupVisible(page, 'messagePopup');
    await expect(page.locator('#messagePopup')).toContainText('No scale bar found');
    expect(await page.evaluate(() => wpd.appData.getPlotData().getAxesColl().length)).toBe(0);
});

test('table of all objects, in the image units', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await micrograph(page), 'cells.png');
    await calibrateAxesDialogButton(page, 'cancel').click();
    await selectTree(page, 'Annotations');
    await page.evaluate(() => {
        const M = wpd.annotationModel;
        const st = M.defaultStyle();
        wpd.annotations.addMany([
            M.create('line', {
                p: [
                    [100, 300],
                    [300, 300]
                ]
            }, Object.assign({}, st, {
                head: 'none'
            })),
            M.create('rect', {
                p: [
                    [20, 20],
                    [120, 20],
                    [120, 80],
                    [20, 80]
                ]
            }, st),
            M.create('ellipse', {
                c: [200, 100],
                a: [40, 0],
                b: [0, 20]
            }, st),
            M.create('text', {
                at: [300, 200],
                text: 'Cell A'
            }, st)
        ]);
    });
    // in pixels without a scale
    await page.locator('#analysis-objects').click();
    await expectPopupVisible(page, 'analysis-popup');
    await expect(page.locator('#analysis-title')).toHaveText('Objects');
    await expect(page.locator('#analysis-summary')).toContainText('4 objects');
    await expect(page.locator('#analysis-summary')).toContainText('no scale set');
    let t = await page.evaluate(() => wpd.analysis.tables()[0]);
    expect(t.headers.slice(0, 5)).toEqual(['#', 'Type', 'Label', 'x (px)', 'y (px)']);
    expect(t.rows[0].slice(0, 2)).toEqual([1, 'Line']);
    expect(t.rows[0][7]).toBe(200);
    expect(t.rows[0][10]).toBe(0);
    expect(t.rows[3][2]).toBe('Cell A');
    await page.locator('#analysis-popup input[value="Close"]').click();

    // with the scale bar's scale: 4 px per µm
    await page.locator('#analysis-find-scalebar').click();
    await page.fill('#scalebar-found-length', '50');
    await page.fill('#scalebar-found-units', 'µm');
    await page.locator('#scalebar-found-apply').click();
    await page.locator('#analysis-objects').click();
    t = await page.evaluate(() => wpd.analysis.tables()[0]);
    expect(t.headers[7]).toBe('Length (µm)');
    expect(t.headers[9]).toBe('Area (µm²)');
    const line = t.rows.find(r => r[1] === 'Line');
    expect(line[7]).toBe(50);
    expect([line[3], line[4]]).toEqual([50, 75]);
    const rect = t.rows.find(r => r[1] === 'Rectangle');
    expect(rect[8]).toBe(80);
    expect(rect[9]).toBe(375);
    const ell = t.rows.find(r => r[1] === 'Ellipse');
    expect(Math.abs(ell[9] - Math.PI * 10 * 5)).toBeLessThan(0.01);
    expect(Math.abs(ell[8] - 48.44)).toBeLessThan(0.1);
    const csv = (await download(page, () => page.locator('#analysis-csv').click())).text();
    expect(csv.split('\n')[0]).toBe('#,Type,Label,x (µm),y (µm),Width (µm),Height (µm),Length (µm),Perimeter (µm),' +
        'Area (µm²),Angle (°)');
    const xlsx = await download(page, () => page.locator('#analysis-xlsx').click());
    expect(xlsx.name).toBe('wpd_objects.xlsx');
});
