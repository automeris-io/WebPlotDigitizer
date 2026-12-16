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

// Paste an image (Ctrl/Cmd+V): with nothing done it opens as the project's
// image; with work in the project a popup offers Add to Project, Replace
// Project or Cancel; pastes into fields are left alone.

const {
    test,
    expect,
    openApp,
    makePng,
    calibrateXY,
    addPoints,
    expectPopupVisible,
    closeStartPopup,
} = require('./helpers');

async function pasteImage(page, png, target = null) {
    await page.evaluate(async ([b64, target]) => {
        const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
        const dt = new DataTransfer();
        dt.items.add(new File([bytes], 'image.png', {
            type: 'image/png'
        }));
        (target ? document.querySelector(target) : window).dispatchEvent(new ClipboardEvent('paste', {
            clipboardData: dt,
            bubbles: true
        }));
    }, [png.toString('base64'), target]);
}

const files = (page) => page.evaluate(() => wpd.appData.getFileManager().getFiles().map((f) => f.name));
const size = (page) => page.evaluate(() => wpd.graphicsWidget.getImageSize());
const chart = (w, h, color) => `(ctx) => { ctx.strokeStyle = '#000'; ctx.strokeRect(60, 40, ${w - 100}, ${h - 100});
    ctx.fillStyle = '${color}'; ctx.fillRect(120, 120, 40, 40); }`;

test('paste an image: opens it, or adds it to a project with work, or replaces the project', async ({
    page
}) => {
    await openApp(page);
    await closeStartPopup(page);

    // nothing done yet: the pasted image is opened, and the axes popup asks
    await pasteImage(page, await makePng(page, 700, 500, chart(700, 500, '#c00')));
    await expect.poll(() => size(page)).toEqual({
        width: 700,
        height: 500
    });
    expect(await files(page)).toEqual(['Pasted image 1.png']);
    await expectPopupVisible(page, 'calibrate-axes-options');

    // some work: axes and points
    await calibrateXY(page, {
        pixels: [
            [60, 440],
            [640, 440],
            [60, 440],
            [60, 40]
        ],
        values: [0, 10, 0, 10]
    });
    await page.keyboard.down('Alt');
    await addPoints(page, [
        [200, 300],
        [400, 200]
    ]);
    await page.keyboard.up('Alt');

    // a paste into a field is the field's
    await page.evaluate(() => {
        const $i = document.createElement('input');
        $i.id = 'paste-test-input';
        document.body.appendChild($i);
        $i.focus();
    });
    await pasteImage(page, await makePng(page, 300, 200, chart(300, 200, '#0a0')), '#paste-test-input');
    await expectPopupVisible(page, 'paste-image-popup', false);
    await page.evaluate(() => document.getElementById('paste-test-input').remove());

    // the popup: Cancel changes nothing
    await pasteImage(page, await makePng(page, 600, 400, chart(600, 400, '#00c')));
    await expectPopupVisible(page, 'paste-image-popup');
    await page.locator('#paste-image-cancel').click();
    await expectPopupVisible(page, 'paste-image-popup', false);
    expect(await files(page)).toEqual(['Pasted image 1.png']);
    expect(await size(page)).toEqual({
        width: 700,
        height: 500
    });

    // Add to Project: another image, shown, with the axes popup; the first
    // image keeps its axes and points
    await pasteImage(page, await makePng(page, 600, 400, chart(600, 400, '#00c')));
    await expectPopupVisible(page, 'paste-image-popup');
    await page.locator('#paste-image-add').click();
    await expect.poll(() => size(page)).toEqual({
        width: 600,
        height: 400
    });
    expect(await files(page)).toEqual(['Pasted image 1.png', 'Pasted image 2.png']);
    await expect(page.locator('#image-file-select')).toHaveValue('1');
    await expectPopupVisible(page, 'calibrate-axes-options');
    await page.locator('#calibrate-axes-options input[value="Cancel"]').click();
    const kept = await page.evaluate(() => {
        const plotData = wpd.appData.getPlotData();
        return [plotData.getAxesColl().length, plotData.getDatasets()[0].getCount()];
    });
    expect(kept).toEqual([1, 2]);
    // both images go into a saved project
    expect(await page.evaluate(async () => (await wpd.graphicsWidget.getImageFiles()).map((f) => f.name)))
        .toEqual(['Pasted image 1.png', 'Pasted image 2.png']);

    // Replace Project: only the pasted image, no axes or data
    await pasteImage(page, await makePng(page, 500, 300, chart(500, 300, '#a50')));
    await expectPopupVisible(page, 'paste-image-popup');
    await page.locator('#paste-image-replace').click();
    await expect.poll(() => size(page)).toEqual({
        width: 500,
        height: 300
    });
    expect(await files(page)).toEqual(['Pasted image 3.png']);
    expect(await page.evaluate(() => wpd.appData.getPlotData().getAxesColl().length)).toBe(0);
});
