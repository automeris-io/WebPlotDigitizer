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

// The pages that load the app's scripts one by one from javascript/scripts.json.

const {
    test,
    expect,
    openApp,
    makeChart,
    loadImage,
    calibrateXY,
    addPoints,
} = require('./helpers');

test('dev.html loads every script and works', async ({
    page
}) => {
    await openApp(page, '/dev.html');
    // every script of the list is on the page, in the same order as the bundle
    const srcs = await page.evaluate(() => Array.from(document.querySelectorAll('script[src^="javascript/"]'), s => s.getAttribute('src')));
    const list = require('../../scripts/scriptList.js').appScripts();
    expect(srcs).toEqual(list);
    // a quick workflow: calibrate and add points
    await loadImage(page, await makeChart(page));
    await calibrateXY(page);
    await addPoints(page, [
        [200, 300],
        [300, 250]
    ]);
    expect(await page.evaluate(() => wpd.tree.getActiveDataset().getCount())).toBe(2);
});

test('tests/index.html runs the unit tests in the browser', async ({
    page
}) => {
    test.setTimeout(120000);
    // the regression suite's baselines are karma's (headless Chrome draws its
    // charts slightly differently from this browser), so it runs there only
    await page.goto('/tests/index.html?filter=' + encodeURIComponent('!Extraction regression suite'));
    const result = await page.waitForFunction(() => {
        const el = document.querySelector('#qunit-testresult-display');
        return el && /completed/.test(el.textContent) ? el.textContent : null;
    }, null, {
        timeout: 110000
    });
    const text = await result.jsonValue();
    expect(text).toMatch(/ 0 failed/);
});
