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

// Projects in the server's projects folder (server.js): opening one with
// ?project=, the "Load Project From Server" list, and "Save to Server" on a
// server that allows it. The default test server is read-only and serves the
// example projects in ./projects; a second one (see playwright.config.js)
// saves into a temporary folder.

const fs = require('node:fs');
const path = require('node:path');
const {
    test,
    expect,
    openApp,
    waitForAppReady,
    makeChart,
    loadImage,
    calibrateXY,
    addPoints,
    projectSummary,
    expectPopupVisible,
    isPopupVisible,
    closeStartPopup,
    menu,
    CHART,
} = require('./helpers');

const writableURL = process.env.WPD_E2E_WRITABLE_URL;
const writableDir = process.env.WPD_E2E_WRITABLE_DIR;

async function openProject(page, url) {
    await page.goto(url);
    await page.waitForFunction(() => window.wpd && wpd.appData &&
        wpd.appData.getPlotData().getDatasetCount() > 0);
    await expect(page.locator('#loading-curtain')).toBeHidden();
}

test('?project= opens an example project from the projects folder', async ({
    page
}) => {
    await openProject(page, '/index.html?project=example_line_chart.tar.gz');
    const summary = await projectSummary(page);
    expect(summary.axes).toEqual(['Step Response']);
    expect(summary.datasets.map((d) => d.name)).toEqual(['Overdamped', 'Underdamped', 'Measured']);
    expect(summary.datasets.every((d) => d.count > 0)).toBe(true);
    // opened quietly: no "loaded" message and no "Load Image" popup
    expect(await isPopupVisible(page, 'message-popup')).toBe(false);
    expect(await isPopupVisible(page, 'load-new-image')).toBe(false);
    await expect(page.locator('#project-name-input')).toHaveValue('example_line_chart');
});

test('an unknown ?project= reports the error and starts as usual', async ({
    page
}) => {
    await page.goto('/index.html?project=no_such_project.tar.gz');
    await waitForAppReady(page);
    await expectPopupVisible(page, 'message-popup');
    await expect(page.locator('#message-popup')).toContainText('no_such_project.tar.gz');
    expect(await isPopupVisible(page, 'load-new-image')).toBe(false);
    expect(await page.evaluate(() => wpd.appData.getPlotData().getDatasetCount())).toBe(0);
});

test('Load Project From Server lists and opens the example projects', async ({
    page
}) => {
    await openApp(page);
    await closeStartPopup(page);
    await menu(page, 'File', 'Load Project From Server');
    await expectPopupVisible(page, 'server-projects-window');
    const items = page.locator('#server-projects-list li a');
    // the folder can also hold the user's own projects (git-ignored)
    await expect(items.filter({
        hasText: /^example_/
    })).toHaveText(['example_bar_chart.tar.gz', 'example_line_chart.tar.gz',
        'example_polar_chart.tar.gz'
    ]);
    await items.filter({
        hasText: 'example_bar_chart'
    }).click();
    await expectPopupVisible(page, 'message-popup');
    await page.locator('#message-popup input[type=button]').click();
    const summary = await projectSummary(page);
    expect(summary.datasets).toEqual([{
        name: 'Rainfall (mm)',
        axes: 'Rainfall',
        count: 12
    }]);
    // reloading the page opens the same project
    expect(new URL(page.url()).searchParams.get('project')).toBe('example_bar_chart.tar.gz');
});

test('a read-only server does not offer Save to Server', async ({
    page,
    request
}) => {
    await openApp(page);
    await closeStartPopup(page);
    await menu(page, 'File', 'Save Project To Disk');
    await expectPopupVisible(page, 'export-json-window');
    expect(await page.evaluate(() => wpd.serverProjects.canSave())).toBe(false);
    await expect(page.locator('#save-to-server-button')).toBeHidden();

    const res = await request.put('/api/projects/hacked.tar.gz', {
        headers: {
            'X-WPD-Request': '1'
        },
        data: Buffer.from([0x1f, 0x8b, 0, 0])
    });
    expect(res.status()).toBe(403);
    expect(fs.existsSync(path.join(__dirname, '..', '..', 'projects', 'hacked.tar.gz'))).toBe(false);
});

test('Save to Server saves, asks before replacing, and reopens the project', async ({
    page
}) => {
    const name = `e2e_${Date.now()}_${test.info().workerIndex}`;
    const saved = path.join(writableDir, name + '.tar.gz');

    await openApp(page, writableURL + '/index.html');
    await loadImage(page, await makeChart(page));
    await calibrateXY(page, {
        name: 'Linear'
    });
    await addPoints(page, [CHART.toPixel(1, 10), CHART.toPixel(2, 20)]);

    const saveToServer = async () => {
        await menu(page, 'File', 'Save Project To Disk');
        await expectPopupVisible(page, 'export-json-window');
        await expect(page.locator('#save-to-server-button')).toBeVisible();
        await page.fill('#project-name-input', name);
        await page.locator('#save-to-server-button').click();
    };

    await saveToServer();
    await expectPopupVisible(page, 'message-popup');
    await expect(page.locator('#message-popup')).toContainText(name + '.tar.gz');
    await page.locator('#message-popup input[type=button]').click();
    expect([...fs.readFileSync(saved).subarray(0, 2)]).toEqual([0x1f, 0x8b]);
    expect(new URL(page.url()).searchParams.get('project')).toBe(name + '.tar.gz');

    // saving the open project again replaces it without asking
    await addPoints(page, [CHART.toPixel(3, 30)]);
    await saveToServer();
    await expectPopupVisible(page, 'message-popup');
    await page.locator('#message-popup input[type=button]').click();

    // reopen it from the URL
    await openProject(page, `${writableURL}/index.html?project=${name}.tar.gz`);
    expect((await projectSummary(page)).datasets).toEqual([{
        name: 'Default Dataset',
        axes: 'Linear',
        count: 3
    }]);

    // a different project with the same name: asks first
    await openApp(page, writableURL + '/index.html');
    await loadImage(page, await makeChart(page));
    await calibrateXY(page);
    await saveToServer();
    await expectPopupVisible(page, 'ok-cancel-popup');
    await page.locator('#ok-cancel-popup-cancel-button').click();
    expect(fs.statSync(saved).size).toBeGreaterThan(0);
    const before = fs.readFileSync(saved);
    await saveToServer();
    await expectPopupVisible(page, 'ok-cancel-popup');
    await page.locator('#ok-cancel-popup-ok-button').click();
    await expectPopupVisible(page, 'message-popup');
    await expect.poll(() => fs.readFileSync(saved).equals(before)).toBe(false);

    fs.rmSync(saved, {
        force: true
    });
});

test('the server refuses unsafe requests', async ({
    request
}) => {
    const gz = Buffer.from([0x1f, 0x8b, 8, 0, 0, 0, 0, 0]);
    const put = (url, headers = {}, data = gz) => request.put(writableURL + url, {
        headers: {
            'X-WPD-Request': '1',
            ...headers
        },
        data
    });

    // writes need the app's header, and no other site's origin
    expect((await request.put(writableURL + '/api/projects/a.tar.gz', {
        data: gz
    })).status()).toBe(403);
    expect((await put('/api/projects/a.tar.gz', {
        Origin: 'https://evil.example'
    })).status()).toBe(403);
    // a DNS rebinding site reaches the server under another host name
    expect((await put('/api/projects/a.tar.gz', {
        Host: 'evil.example:' + new URL(writableURL).port
    })).status()).toBe(403);
    // only project files, no folders
    expect((await put('/api/projects/..%2F..%2Fescape.tar.gz')).status()).toBe(400);
    expect((await put('/api/projects/notes.txt')).status()).toBe(400);
    expect((await put('/api/projects/.hidden.tar.gz')).status()).toBe(400);
    // only things that look like project files
    expect((await put('/api/projects/fake.tar.gz', {}, Buffer.from('hello'))).status()).toBe(400);
    expect((await put('/api/projects/fake.json', {}, Buffer.from('{not json'))).status()).toBe(400);

    // reading: no files outside the app, no hidden files
    for (const url of ['/%2e%2e/%2e%2e/etc/passwd', '/..%2Fpackage.json', '/.git/config', '/projects/..%2Fserver.js',
            '/digitized/fig1/spec.json', '/research/notes.md'
        ]) {
        expect((await request.get(writableURL + url)).status(), url).toBe(404);
    }
    expect((await request.get(writableURL + '/package.json')).status()).toBe(200);
    const written = fs.existsSync(writableDir) ? fs.readdirSync(writableDir) : [];
    expect(written.filter((f) => !f.startsWith('e2e_'))).toEqual([]);
});
