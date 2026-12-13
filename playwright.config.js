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

// End-to-end UI tests (tests/e2e). They run against the built app, so run
// `npm run build` first. By default they use the installed Google Chrome; set
// WPD_E2E_BROWSER=chromium to use Playwright's own Chromium instead (install it
// with `npx playwright install chromium`).

const {
    defineConfig
} = require('@playwright/test');

const os = require('node:os');
const path = require('node:path');

const port = Number(process.env.WPD_E2E_PORT || 8091);
// a second server that lets the app save projects, into a temporary folder
const writablePort = port + 1;
const writableProjectsDir = path.join(os.tmpdir(), `wpd-e2e-projects-${writablePort}`);
process.env.WPD_E2E_WRITABLE_URL = `http://localhost:${writablePort}`;
process.env.WPD_E2E_WRITABLE_DIR = writableProjectsDir;
const browser = process.env.WPD_E2E_BROWSER || 'chrome';

module.exports = defineConfig({
    testDir: 'tests/e2e',
    globalSetup: require.resolve('./tests/e2e/globalSetup.js'),
    fullyParallel: true,
    forbidOnly: !!process.env.CI,
    retries: process.env.CI ? 1 : 0,
    reporter: [
        [process.env.CI ? 'line' : 'list'],
        ['html', {
            open: 'never'
        }]
    ],
    timeout: 60000,
    use: {
        baseURL: `http://localhost:${port}`,
        browserName: 'chromium',
        channel: browser === 'chromium' ? undefined : browser,
        viewport: {
            width: 1400,
            height: 900
        },
        acceptDownloads: true,
        trace: 'retain-on-failure',
        screenshot: 'only-on-failure',
    },
    webServer: [{
        // read-only, with the example projects in ./projects
        command: `node server.js --port ${port}`,
        url: `http://localhost:${port}/index.html`,
        reuseExistingServer: !process.env.CI,
    }, {
        command: `node server.js --port ${writablePort} --allow-project-writes --projects-dir "${writableProjectsDir}"`,
        url: `http://localhost:${writablePort}/api/config`,
        reuseExistingServer: !process.env.CI,
    }],
});
