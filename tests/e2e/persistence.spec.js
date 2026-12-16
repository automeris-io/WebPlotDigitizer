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

// Everything done to an image is saved with the project and comes back when
// it is loaded: every kind of image edit and annotation, on each image of a
// multi-image project and each page of a PDF, through .tar.gz, JSON and
// server projects.

const {
    test,
    expect,
    openApp,
    closeStartPopup,
    makeChart,
    makePdf,
    loadFiles,
    isPopupVisible,
    clickImage,
    selectTree,
    calibrateXY,
    addPoints,
    calibrateAxesDialogButton,
    expectPopupVisible,
    menu,
    download,
    CHART,
} = require('./helpers');

const writableURL = process.env.WPD_E2E_WRITABLE_URL;

// Set Scale from the Annotations sidebar: 200 px = 50 um.
async function setScale(page) {
    await selectTree(page, 'Annotations');
    await page.locator('#annotation-tool-scalebar').click();
    await page.locator('#annotation-set-scale').click();
    await expect(page.locator('#map-axes-sidebar')).toBeVisible();
    await clickImage(page, 100, 550);
    await clickImage(page, 300, 550);
    await page.fill('#map-axes-scale', '50');
    await page.fill('#map-axes-units', 'um');
    await page.locator('#map-axes-calibrate').click();
}

// Every kind of edit, through the actions the sidebar uses (undoable).
async function editImage(page, kind) {
    await page.evaluate((kind) => {
        const E = wpd.imageEditing;
        const insert = (action) => {
            wpd.appData.getUndoManager().insertAction(action);
            action.execute();
        };
        const adjust = (changes) => insert(new wpd.ImageAdjustAction(null,
            Object.assign(wpd.imagePipeline.defaultAdjust(), changes)));
        if (kind === 'all') {
            E.rotate(7.5);
            E.crop(40, 30, 820, 640);
            E.flip('h');
            E.applyPerspective([
                [20, 15],
                [760, 5],
                [770, 600],
                [10, 590]
            ]);
            insert(new wpd.ImageOpAction({
                type: 'resample',
                scale: 1.5,
                method: 'bicubic'
            }));
            // grid removal paints a row of pixels
            const w = wpd.graphicsWidget.getImageSize().width;
            const row = new Set();
            for (let x = 100; x < 600; x++) {
                row.add(300 * w + x);
            }
            wpd.imageEdits.setGridRemoval(row, [255, 255, 255]);
            adjust({
                gamma: 1.8,
                invert: true,
                use: 'extract'
            });
        } else {
            E.rotate(90);
            E.flip('v');
            adjust({
                contrast: 40,
                channel: 'r'
            });
        }
    }, kind);
}

// One of each annotation; a scale bar when the image has a scale.
async function annotate(page, withScaleBar) {
    await page.evaluate((withScaleBar) => {
        const M = wpd.annotationModel;
        const A = wpd.annotations;
        const style = {
            color: '#0060ff',
            width: 3,
            size: 24
        };
        A.add(M.create('line', {
            p: [
                [50, 60],
                [200, 120]
            ]
        }, Object.assign({
            head: 'both',
            dash: true
        }, style)));
        A.add(M.create('rect', {
            p: [
                [300, 100],
                [400, 100],
                [400, 180],
                [300, 180]
            ]
        }, Object.assign({
            fill: '#ffff00'
        }, style)));
        A.add(M.create('ellipse', {
            c: [500, 300],
            a: [60, 10],
            b: [-5, 30]
        }, style));
        A.add(M.create('polygon', {
            p: [
                [100, 400],
                [180, 380],
                [160, 460]
            ]
        }, style));
        A.add(Object.assign(M.create('text', {
            at: [420, 420],
            text: 'peak\nsecond line',
            target: [380, 350]
        }, style), {
            bold: true,
            bg: '#ffffff'
        }));
        A.add(Object.assign(M.create('text', {
            at: [10, 10],
            text: M.nextPanelLabel(A.getObjects(), 'A')
        }, style), {
            panel: true,
            bold: true
        }));
        A.add(M.create('callout', {
            at: [250, 250],
            text: M.nextCalloutNumber(A.getObjects())
        }, style));
        if (withScaleBar) {
            const axes = A.scaleAxes()[0];
            A.add(M.create('scalebar', {
                at: [500, 520],
                length: 25,
                unit: 'um',
                axes: axes.name,
                labelPos: 'below'
            }, style));
        }
    }, withScaleBar);
}

// What the current image looks like and has on it.
async function imageState(page) {
    return page.evaluate(() => {
        const hash = (bytes) => {
            let h = 2166136261;
            for (let i = 0; i < bytes.length; i++) {
                h = Math.imul(h ^ bytes[i], 16777619);
            }
            return h >>> 0;
        };
        return {
            size: wpd.graphicsWidget.getImageSize(),
            extract: hash(wpd.graphicsWidget.getImageData().data),
            view: hash(new TextEncoder().encode(wpd.graphicsWidget.getBase64Image())),
            log: wpd.imageEdits.describe(),
            annotations: wpd.annotations.getObjects(),
            drawn: document.querySelectorAll('#annotationLayer [data-index]').length,
            scaleBars: Array.from(document.querySelectorAll('#annotationLayer [data-type=scalebar] text'))
                .map(t => t.textContent)
        };
    });
}

// The whole project: edits, annotations, axes and data.
async function projectState(page) {
    return page.evaluate(() => {
        const plotData = wpd.appData.getPlotData();
        const points = (ds) => {
            const out = [];
            for (let i = 0; i < ds.getCount(); i++) {
                const p = ds.getPixel(i);
                out.push([p.x, p.y]);
            }
            return out;
        };
        return {
            imageEdits: wpd.imageEdits.serialize(),
            annotations: wpd.annotations.serialize(),
            axes: plotData.getAxesColl().map(a => ({
                name: a.name,
                points: Array.from({
                    length: a.calibration.getCount()
                }, (_, i) => [a.calibration.getPoint(i).px, a.calibration.getPoint(i).py])
            })),
            datasets: plotData.getDatasets().map(ds => ({
                name: ds.name,
                points: points(ds)
            }))
        };
    });
}

async function showFile(page, index) {
    await page.selectOption('#image-file-select', {
        index: index
    });
    await expect.poll(() => page.evaluate(() => wpd.appData.getFileManager().currentFileIndex())).toBe(index);
}

async function showPage(page, number) {
    await page.selectOption('#image-page-nav-select', String(number));
    await expect.poll(() => page.evaluate(() => wpd.appData.getPageManager().currentPage())).toBe(number);
}

// Two images, each with its own edits and annotations; the first is
// calibrated, has data, and a scale bar.
async function twoImageProject(page, url) {
    await openApp(page, url);
    const files = await twoCharts(page);
    await loadFiles(page, files);
    await calibrateXY(page, {
        name: 'Chart'
    });
    await addPoints(page, [CHART.toPixel(2, 20), CHART.toPixel(5, 80), CHART.toPixel(9, 40)]);
    await setScale(page);
    await editImage(page, 'all');
    await annotate(page, true);
    const first = await imageState(page);

    await showFile(page, 1);
    await editImage(page, 'some');
    await annotate(page, false);
    const second = await imageState(page);
    await showFile(page, 0);
    await expect.poll(() => imageState(page)).toEqual(first);

    // sanity: everything is there
    expect(first.log).toHaveLength(7);
    expect(first.annotations.map(o => o.type)).toEqual(['line', 'rect', 'ellipse', 'polygon', 'text',
        'text', 'callout', 'scalebar'
    ]);
    expect(first.drawn).toBe(8);
    expect(first.scaleBars).toEqual(['25 um']);
    expect(second.log).toHaveLength(3);
    expect(second.annotations).toHaveLength(7);
    expect(second.size).toEqual({
        width: 600,
        height: 800
    });
    return {
        project: await projectState(page),
        images: [first, second]
    };
}

async function twoCharts(page) {
    const a = await makeChart(page, (ctx) => {
        ctx.strokeStyle = '#d62728';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(100, 500);
        ctx.lineTo(700, 100);
        ctx.stroke();
    });
    const b = await makeChart(page, (ctx) => {
        ctx.fillStyle = '#2ca02c';
        ctx.fillRect(200, 200, 300, 200);
    });
    return [{
        name: 'first.png',
        mimeType: 'image/png',
        buffer: a
    }, {
        name: 'second.png',
        mimeType: 'image/png',
        buffer: b
    }];
}

async function expectRestored(page, expected) {
    await expect.poll(() => imageState(page)).toEqual(expected.images[0]);
    expect(await projectState(page)).toEqual(expected.project);
    await showFile(page, 1);
    await expect.poll(() => imageState(page)).toEqual(expected.images[1]);
    await showFile(page, 0);
    await expect.poll(() => imageState(page)).toEqual(expected.images[0]);
}

async function saveDialog(page, name) {
    await closeStartPopup(page);
    await menu(page, 'File', 'Save Project To Disk');
    await expectPopupVisible(page, 'export-json-window');
    await page.fill('#project-name-input', name);
}

async function loadFromDisk(page, file) {
    await closeStartPopup(page);
    await menu(page, 'File', 'Load Project From Disk');
    await page.locator('#import-json-file').setInputFiles(file);
    await expectPopupVisible(page, 'messagePopup');
    await page.locator('#messagePopup input[type=button]').click();
}

test('.tar.gz: every edit and annotation on each image comes back', async ({
    page
}) => {
    const expected = await twoImageProject(page);
    // hidden annotations and an undo history from before the load
    await page.evaluate(() => wpd.annotationView.setVisible(false));

    await saveDialog(page, 'everything');
    const file = await download(page, () =>
        page.locator('#export-json-window input[value="Download Project File (.tar.gz)"]').click());
    // load it over a session with other work
    await page.reload();
    await openApp(page);
    await loadFiles(page, (await twoCharts(page)).slice(1));
    if (await isPopupVisible(page, 'calibrate-axes-options')) {
        await calibrateAxesDialogButton(page, 'cancel').click();
    }
    await annotate(page, false);
    await editImage(page, 'some');
    await loadFromDisk(page, file.path);
    await expectRestored(page, expected);

    // the undo steps of the earlier session are gone
    await selectTree(page, 'Annotations');
    await expect(page.locator('#annotation-undo')).toBeDisabled();
    await page.evaluate(() => wpd.annotations.undo());
    expect((await imageState(page)).annotations).toEqual(expected.images[0].annotations);
    await expect(page.locator('#annotationLayer')).toBeVisible();
});

test('JSON: edits and annotations are applied to the same images', async ({
    page
}) => {
    const expected = await twoImageProject(page);
    await saveDialog(page, 'everything');
    const file = await download(page, () => page.locator('#export-json-window input[value="Download JSON"]').click());
    const json = JSON.parse(file.text());
    expect(Object.keys(json.misc.imageEdits)).toEqual(['0', '1']);
    expect(Object.keys(json.misc.annotations)).toEqual(['0', '1']);

    await page.reload();
    await openApp(page);
    await loadFiles(page, await twoCharts(page));
    if (await isPopupVisible(page, 'calibrate-axes-options')) {
        await calibrateAxesDialogButton(page, 'cancel').click();
    }
    await loadFromDisk(page, file.path);
    await expectRestored(page, expected);
});

test('server project: Save to Server and ?project= bring everything back', async ({
    page
}) => {
    const name = `e2e_everything_${Date.now()}_${test.info().workerIndex}`;
    const expected = await twoImageProject(page, writableURL + '/index.html');
    await saveDialog(page, name);
    await page.locator('#save-to-server-button').click();
    await expectPopupVisible(page, 'messagePopup');
    await page.locator('#messagePopup input[type=button]').click();

    await page.goto(`${writableURL}/index.html?project=${name}.tar.gz`);
    await page.waitForFunction(() => window.wpd && wpd.appData &&
        wpd.appData.getPlotData().getDatasetCount() > 0);
    await expectRestored(page, expected);
    require('node:fs').rmSync(require('node:path').join(process.env.WPD_E2E_WRITABLE_DIR, name + '.tar.gz'), {
        force: true
    });
});

test('PDF: each page keeps its own edits and annotations', async ({
    page
}) => {
    const box = '0 0 0 RG 2 w 50 50 300 200 re S';
    await openApp(page);
    await loadFiles(page, {
        name: 'pages.pdf',
        mimeType: 'application/pdf',
        buffer: makePdf([`${box} 1 0 0 RG 3 w 50 50 m 350 250 l S`, `${box} 0 0 1 RG 3 w 50 250 m 350 50 l S`])
    });
    await expect(page.locator('#image-page-nav-select option')).toHaveCount(2);
    await page.evaluate(() => {
        wpd.imageEditing.crop(10, 10, 500, 350);
        wpd.imageEditing.rotate(-3);
    });
    await annotate(page, false);
    const first = await imageState(page);
    await showPage(page, 2);
    await editImage(page, 'some');
    await page.evaluate(() => wpd.annotations.add(wpd.annotationModel.create('callout', {
        at: [40, 40],
        text: '7'
    }, {})));
    const second = await imageState(page);
    expect(second.annotations).toHaveLength(1);
    expect(first.log).toHaveLength(2);
    const project = await projectState(page);
    expect(Object.keys(project.imageEdits['0'])).toEqual(['1', '2']);

    await saveDialog(page, 'pages');
    const file = await download(page, () =>
        page.locator('#export-json-window input[value="Download Project File (.tar.gz)"]').click());
    await page.reload();
    await openApp(page);
    await loadFromDisk(page, file.path);

    await showPage(page, 1);
    await expect.poll(() => imageState(page)).toEqual(first);
    await showPage(page, 2);
    await expect.poll(() => imageState(page)).toEqual(second);
    expect(await projectState(page)).toEqual(project);
});

test('renaming the axes of a scale keeps its scale bars', async ({
    page
}) => {
    await openApp(page);
    await loadFiles(page, (await twoCharts(page)).slice(0, 1));
    await calibrateAxesDialogButton(page, 'cancel').click();
    await setScale(page);
    await annotate(page, true);
    const axesName = await page.evaluate(() => wpd.annotations.scaleAxes()[0].name);
    await selectTree(page, 'Axes', axesName);
    await page.evaluate(() => {
        document.getElementById('rename-axes-name-input').value = 'Microscope';
        wpd.alignAxes.renameAxes();
    });
    const bar = (await imageState(page)).annotations.find(o => o.type === 'scalebar');
    expect(bar.axes).toBe('Microscope');
    expect((await imageState(page)).scaleBars).toEqual(['25 um']);
});
