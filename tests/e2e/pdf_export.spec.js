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

// Vector PDF export of annotations: rendered back with pdf.js, it matches
// the PNG export; canvases get their physical page size.

const {
    test,
    expect,
    openApp,
    closeStartPopup,
    makePng,
    loadImage,
    selectTree,
    calibrateAxesDialogButton,
    menu,
    download,
} = require('./helpers');

async function photo(page) {
    return makePng(page, 400, 300, `(ctx, w, h) => {
        const g = ctx.createLinearGradient(0, 0, w, h);
        g.addColorStop(0, '#dde6f0');
        g.addColorStop(1, '#8899aa');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#333';
        ctx.beginPath();
        ctx.arc(300, 220, 30, 0, 2 * Math.PI);
        ctx.fill();
    }`);
}

// a variety of objects, made like the tools make them
async function addObjects(page) {
    await page.evaluate(() => {
        const M = wpd.annotationModel;
        const st = M.defaultStyle();
        wpd.annotations.addMany([
            M.create('rect', {
                p: [
                    [20, 20],
                    [120, 20],
                    [120, 80],
                    [20, 80]
                ]
            }, Object.assign({}, st, {
                color: '#0000ff',
                fill: '#ff0000',
                width: 3
            })),
            M.create('line', {
                p: [
                    [140, 40],
                    [260, 100]
                ]
            }, Object.assign({}, st, {
                color: '#008800',
                width: 4,
                head: 'end',
                dash: true
            })),
            M.create('ellipse', {
                c: [80, 150],
                a: [50, 0],
                b: [0, 30]
            }, Object.assign({}, st, {
                color: '#aa00aa',
                fill: '#ffff00',
                width: 2
            })),
            M.create('text', {
                at: [150, 130],
                text: 'Hello (PDF) 5°C\nα-helix',
                bold: true
            }, Object.assign({}, st, {
                color: '#000000',
                size: 18
            })),
            M.create('callout', {
                at: [40, 240],
                text: '1'
            }, Object.assign({}, st, {
                color: '#cc0000',
                size: 16
            })),
            M.create('colorbar', {
                p: [
                    [350, 20],
                    [370, 20],
                    [370, 150],
                    [350, 150]
                ],
                cmap: 'viridis',
                min: 0,
                max: 1,
                text: 'Z'
            }, Object.assign({}, st, {
                color: '#000000',
                size: 12
            })),
            M.create('inset', {
                s: [
                    [270, 190],
                    [330, 190],
                    [330, 250],
                    [270, 250]
                ],
                p: [
                    [150, 180],
                    [250, 180],
                    [250, 280],
                    [150, 280]
                ]
            }, Object.assign({}, st, {
                color: '#000000',
                width: 1.5
            }))
        ]);
    });
}

// a PDF's first page rendered by pdf.js at `pxPerPt`, compared with a PNG
async function compare(page, pdf, png, pxPerPt) {
    return page.evaluate(async ([pdfB64, pngB64, k]) => {
        const bin = atob(pdfB64);
        const data = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) {
            data[i] = bin.charCodeAt(i);
        }
        pdfjsLib.GlobalWorkerOptions.workerSrc = 'node_modules/pdfjs-dist/build/pdf.worker.min.mjs';
        const doc = await pdfjsLib.getDocument({
            data: data
        }).promise;
        const pg = await doc.getPage(1);
        const vp = pg.getViewport({
            scale: k
        });
        const a = document.createElement('canvas');
        a.width = Math.round(vp.width);
        a.height = Math.round(vp.height);
        const actx = a.getContext('2d');
        actx.fillStyle = '#fff';
        actx.fillRect(0, 0, a.width, a.height);
        await pg.render({
            canvasContext: actx,
            viewport: vp
        }).promise;
        const img = new Image();
        img.src = 'data:image/png;base64,' + pngB64;
        await img.decode();
        const b = document.createElement('canvas');
        b.width = a.width;
        b.height = a.height;
        const bctx = b.getContext('2d');
        bctx.fillStyle = '#fff';
        bctx.fillRect(0, 0, b.width, b.height);
        bctx.drawImage(img, 0, 0, b.width, b.height);
        const da = actx.getImageData(0, 0, a.width, a.height).data;
        const db = bctx.getImageData(0, 0, b.width, b.height).data;
        let off = 0;
        for (let i = 0; i < da.length; i += 4) {
            const d = Math.max(Math.abs(da[i] - db[i]), Math.abs(da[i + 1] - db[i + 1]), Math.abs(da[i + 2] - db[i + 2]));
            if (d > 80) {
                off++;
            }
        }
        const at = (x, y) => Array.from(actx.getImageData(x, y, 1, 1).data.slice(0, 3));
        const atPNG = (x, y) => Array.from(bctx.getImageData(x, y, 1, 1).data.slice(0, 3));
        return {
            pages: doc.numPages,
            width: vp.width,
            height: vp.height,
            off: off / (da.length / 4),
            png: {
                rect: atPNG(70, 50),
                ellipse: atPNG(80, 150)
            },
            at: {
                rect: at(70, 50),
                ellipse: at(80, 150),
                inset: at(200, 255),
                cbarBottom: at(360, 145),
                cbarTop: at(360, 25)
            }
        };
    }, [pdf.toString('base64'), png.toString('base64'), pxPerPt]);
}

test('PDF export of an annotated image matches the PNG export', async ({
    page
}) => {
    await openApp(page);
    await loadImage(page, await photo(page), 'photo.png');
    await calibrateAxesDialogButton(page, 'cancel').click();
    await selectTree(page, 'Annotations');
    await addObjects(page);
    const pdfFile = await download(page, () => page.locator('#annotation-export-pdf').click());
    expect(pdfFile.name).toBe('wpd_annotated_image.pdf');
    const pdf = pdfFile.bytes();
    expect(pdf.slice(0, 8).toString('latin1')).toBe('%PDF-1.4');
    // text is text: Helvetica, with the Greek letter drawn as an image
    expect(pdf.toString('latin1')).toContain('/BaseFont /Helvetica-Bold');
    const png = (await download(page, () => page.locator('#annotation-export-png').click())).bytes();
    const r = await compare(page, pdf, png, 96 / 72);
    expect(r.pages).toBe(1);
    expect(Math.round(r.width)).toBe(400);
    expect(Math.round(r.height)).toBe(300);
    expect(r.off, 'pixels that differ from the PNG').toBeLessThan(0.02);
    const near = (c, e) => c.every((v, k) => Math.abs(v - e[k]) < 12);
    // fills (with their opacity) as in the PNG
    expect(near(r.at.rect, r.png.rect), `rect ${r.at.rect} ~ ${r.png.rect}`).toBe(true);
    expect(near(r.at.ellipse, r.png.ellipse), `ellipse ${r.at.ellipse} ~ ${r.png.ellipse}`).toBe(true);
    expect(r.at.ellipse[2]).toBeLessThan(r.at.ellipse[0] - 20);
    // the inset shows the dark disk, magnified
    expect(Math.max(...r.at.inset)).toBeLessThan(90);
    // viridis: dark purple at the bottom, yellow at the top
    expect(near(r.at.cbarBottom, [68, 1, 84]) || r.at.cbarBottom[1] < 60, `${r.at.cbarBottom}`).toBe(true);
    expect(r.at.cbarTop[0] > 180 && r.at.cbarTop[1] > 180 && r.at.cbarTop[2] < 100, `${r.at.cbarTop}`).toBe(true);
});

test('PDF of a canvas has its physical size', async ({
    page
}) => {
    await openApp(page);
    await closeStartPopup(page);
    await menu(page, 'File', 'New Canvas...');
    await page.selectOption('#new-canvas-preset', 'journal-1');
    await page.locator('#new-canvas-create').click();
    await expect(page.locator('#annotations-sidebar')).toBeVisible();
    await addObjects(page);
    const pdf = (await download(page, () => page.locator('#annotation-export-pdf').click())).bytes();
    const box = /\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/.exec(pdf.toString('latin1'));
    // 85 mm wide
    expect(Math.abs(parseFloat(box[1]) - 85 * 72 / 25.4)).toBeLessThan(0.01);
    const png = (await download(page, () => page.locator('#annotation-export-png').click())).bytes();
    const size = await page.evaluate(() => wpd.graphicsWidget.getImageSize());
    const r = await compare(page, pdf, png, size.width / parseFloat(box[1]));
    expect(r.off, 'pixels that differ from the PNG').toBeLessThan(0.02);
});
