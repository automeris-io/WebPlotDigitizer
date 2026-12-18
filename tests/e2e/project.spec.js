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

// Build a project with two calibrations, datasets and a measurement, save it
// as a project file and as JSON, reload the app and load it back.

const {
    test,
    expect,
    openApp,
    makeChart,
    loadImage,
    calibrateXY,
    addPoints,
    clickImage,
    selectTree,
    datasetValues,
    projectSummary,
    expectClose,
    expectPopupVisible,
    closeStartPopup,
    menu,
    download,
    CHART,
    calibrateAxesDialogButton,
    loadFiles,
} = require('./helpers');
const zlib = require('zlib');

async function buildProject(page) {
    await openApp(page);
    await loadImage(page, await makeChart(page));
    await calibrateXY(page, {
        name: 'Linear'
    });
    await addPoints(page, [CHART.toPixel(1, 10), CHART.toPixel(2, 20)]);

    // second calibration on the same image (x from 100 to 200) with its own dataset
    await calibrateXY(page, {
        values: [100, 200, 0, 1],
        name: 'Shifted'
    });
    await page.locator('button[data-tooltip="Add Dataset"]').click();
    await page.fill('#add-single-dataset-name-input', 'On Shifted');
    await page.locator('#add-dataset-popup input[value="Add Single Dataset"]').click();
    await expect.poll(() => page.evaluate(() => wpd.tree.getActiveDataset()?.name)).toBe('On Shifted');
    await page.selectOption('#dataset-item-axes-select', {
        label: 'Shifted'
    });
    await selectTree(page, 'Datasets', 'On Shifted');
    await expect(page.locator('#acquire-data-sidebar')).toBeVisible();
    await addPoints(page, [CHART.toPixel(5, 50)]);

    // a distance measurement of 300 px
    await selectTree(page, 'Measurements');
    await expect(page.locator('#measure-sidebar')).toBeVisible();
    await page.locator('#measure-tool-distance').click();
    await clickImage(page, 200, 300);
    await clickImage(page, 500, 300);

    const summary = await projectSummary(page);
    expect(summary).toMatchObject({
        axes: ['Linear', 'Shifted'],
        datasets: [{
            name: 'Default Dataset',
            axes: 'Linear',
            count: 2
        }, {
            name: 'On Shifted',
            axes: 'Shifted',
            count: 1
        }],
    });
    expect(summary.distances[0][0]).toBeCloseTo(300, -1);
    return summary;
}

async function expectProjectRestored(page, summary) {
    await expect.poll(() => projectSummary(page)).toEqual(summary);
    expectClose(await datasetValues(page, 'Default Dataset'), [
        [1, 10],
        [2, 20]
    ], [0.05, 0.6]);
    // same pixel, but on the shifted axes: x = 100 + 10 * 5
    expectClose(await datasetValues(page, 'On Shifted'), [
        [150, 0.5]
    ], [0.1, 0.01]);
    expect(await page.evaluate(() => wpd.graphicsWidget.getImageSize())).toEqual({
        width: 800,
        height: 600
    });
    const tree = page.locator('#tree-container');
    for (const label of ['Linear', 'Shifted', 'Default Dataset', 'On Shifted', 'Distance']) {
        await expect(tree).toContainText(label);
    }
}

async function saveProject(page, buttonValue) {
    await closeStartPopup(page);
    await menu(page, 'File', 'Save Project To Disk');
    await expectPopupVisible(page, 'export-json-window');
    await page.fill('#project-name-input', 'e2e_project');
    return download(page, () => page.locator(`#export-json-window input[value="${buttonValue}"]`).click());
}

async function loadProject(page, file) {
    await page.reload();
    await openApp(page);
    await closeStartPopup(page);
    await menu(page, 'File', 'Load Project From Disk');
    await expectPopupVisible(page, 'import-json-window');
    await page.locator('#import-json-file').setInputFiles(file);
    await expectPopupVisible(page, 'message-popup');
    await expect(page.locator('#message-popup')).toContainText('loaded');
    await page.locator('#message-popup input[type=button]').click();
}

test('project file (.tar.gz) round trip restores everything', async ({
    page
}) => {
    const summary = await buildProject(page);
    const file = await saveProject(page, 'Download Project File (.tar.gz)');
    expect(file.name).toBe('e2e_project.tar.gz');
    // gzip magic number
    expect([...file.bytes().subarray(0, 2)]).toEqual([0x1f, 0x8b]);

    await loadProject(page, file.path);
    await expectProjectRestored(page, summary);
});

test('JSON round trip restores the data on the same image', async ({
    page
}) => {
    const summary = await buildProject(page);
    const file = await saveProject(page, 'Download JSON');
    expect(file.name).toBe('e2e_project.json');
    const json = JSON.parse(file.text());
    expect(json.axesColl.map((a) => a.name)).toEqual(['Linear', 'Shifted']);

    // JSON has no image: load the same chart first, then the JSON
    await page.reload();
    await openApp(page);
    await loadImage(page, await makeChart(page));
    await calibrateAxesDialogButton(page, 'cancel').click();
    await menu(page, 'File', 'Load Project From Disk');
    await page.locator('#import-json-file').setInputFiles(file.path);
    await expectPopupVisible(page, 'message-popup');
    await page.locator('#message-popup input[type=button]').click();
    await expectProjectRestored(page, summary);
});

test('a project that cannot be read says so', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await makeChart(page));
    await calibrateAxesDialogButton(page, 'cancel').click();
    const loadJSON = async (name, text) => {
        await menu(page, 'File', 'Load Project From Disk');
        await page.locator('#import-json-file').setInputFiles({
            name: name,
            mimeType: 'application/json',
            buffer: Buffer.from(text)
        });
        await expectPopupVisible(page, 'message-popup');
        const message = await page.locator('#message-popup').innerText();
        await page.locator('#message-popup input[type=button]').click();
        return message;
    };
    expect(await loadJSON('broken.json', '{"version": [4, 2], "axesColl": [null]}'))
        .toContain("The project's data could not be read.");
    expect(await loadJSON('not_json.json', 'not JSON')).toContain("The project's data could not be read.");
    // a part saved beside the data that fails to load is named; the rest loads
    await page.evaluate(() => {
        wpd.annotations.load = () => {
            throw new Error('test');
        };
    });
    const message = await loadJSON('ok.json',
        '{"version": [4, 2], "axesColl": [], "datasetColl": [], "measurementColl": [], "misc": {"annotations": {}}}');
    expect(message).toContain('these parts of it could not be read: Annotations');
});

test('Export All Data downloads CSV, MAT, XLSX and Python files', async ({
    page
}) => {
    await buildProject(page);
    await selectTree(page, 'Datasets');

    const exportAs = async (format) => {
        await page.locator('#dataset-group-tree-widget input[value="Export All Data"]').click();
        await expectPopupVisible(page, 'export-all-data-popup');
        await page.selectOption('#export-all-data-format', format);
        return download(page, () => page.locator('#export-all-data-popup input[value="Download"]').click());
    };

    const csv = await exportAs('csv');
    expect(csv.name).toBe('wpd_datasets.csv');
    const rows = csv.text().trim().split('\n').map((r) => r.split(',').map((c) => c.trim()));
    expect(rows[0]).toEqual(['Default Dataset', 'Default Dataset', 'On Shifted', 'On Shifted']);
    expect(rows[1]).toEqual(['X', 'Y', 'X', 'Y']);
    const firstRow = rows[2].map(Number);
    expect(firstRow[0]).toBeCloseTo(1, 1);
    expect(firstRow[1]).toBeCloseTo(10, 0);
    expect(firstRow[2]).toBeCloseTo(150, 0);
    expect(rows.length).toBe(4); // 2 header rows + max(2, 1) data rows

    const mat = await exportAs('mat');
    expect(mat.name).toMatch(/\.mat$/);
    expect(mat.bytes().subarray(0, 10).toString('latin1')).toBe('MATLAB 5.0');

    const xlsx = await exportAs('xlsx');
    expect(xlsx.name).toMatch(/\.xlsx$/);
    expect(xlsx.bytes().subarray(0, 2).toString('latin1')).toBe('PK');

    const py = await exportAs('python');
    expect(py.name).toMatch(/\.py$/);
    // datasets become Python variable names
    expect(py.text()).toContain('On_Shifted = [');
});

test('a JPEG is saved in the project as it is (not re-encoded) and loads back the same', async ({
    page
}) => {
    await openApp(page);
    const b64 = await page.evaluate(() => {
        const c = document.createElement('canvas');
        c.width = 800;
        c.height = 600;
        const ctx = c.getContext('2d');
        // photo-like: a gradient and noise, which PNG stores badly
        for (let y = 0; y < 600; y += 2) {
            for (let x = 0; x < 800; x += 2) {
                ctx.fillStyle = `rgb(${(x / 4 + Math.random() * 40) | 0},${(y / 3) | 0},${(128 + Math.random() * 60) | 0})`;
                ctx.fillRect(x, y, 2, 2);
            }
        }
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 2;
        ctx.strokeRect(100, 100, 600, 400);
        return c.toDataURL('image/jpeg', 0.85).split(',')[1];
    });
    const jpeg = Buffer.from(b64, 'base64');
    await loadFiles(page, {
        name: 'photo.jpg',
        mimeType: 'image/jpeg',
        buffer: jpeg
    });
    await expectPopupVisible(page, 'calibrate-axes-options');
    await calibrateXY(page);
    await addPoints(page, [CHART.toPixel(3, 30)]);
    const pixels = () => page.evaluate(() => {
        const d = wpd.graphicsWidget.getImageData().data;
        let h = 0;
        for (let i = 0; i < d.length; i++) {
            h = (h * 31 + d[i]) | 0;
        }
        return h;
    });
    const before = await pixels();

    const saved = async () => {
        const file = await saveProject(page, 'Download Project File (.tar.gz)');
        const tar = zlib.gunzipSync(file.bytes());
        return {
            file,
            tar,
            hasJpeg: tar.indexOf(jpeg) >= 0
        };
    };
    const first = await saved();
    expect(first.hasJpeg, 'the original JPEG bytes are in the project').toBe(true);
    expect(first.tar.length).toBeLessThan(jpeg.length + 64 * 1024);

    await loadProject(page, first.file.path);
    expect(await pixels(), 'same pixels after loading').toBe(before);
    expectClose(await datasetValues(page, 'Default Dataset'), [
        [3, 30]
    ], [0.05, 0.6]);
    // and saved again from the loaded project: still the JPEG
    const second = await saved();
    expect(second.hasJpeg).toBe(true);
});
