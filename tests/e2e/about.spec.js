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

// Help > About: the version, the commit the app was built from (linked to
// GitHub) and a link to the source code.

const {
    test,
    expect,
    openApp,
    closeStartPopup,
    menu,
    expectPopupVisible,
} = require('./helpers');

test('About shows the build commit and links to GitHub', async ({
    page
}) => {
    await openApp(page);
    await closeStartPopup(page);
    await menu(page, 'Help', 'About WebPlotDigitizer');
    await expectPopupVisible(page, 'help-window');
    const $commit = page.locator('#about-commit');
    await expect($commit).toHaveText(/^[0-9a-f]{7}$/);
    const hash = await $commit.textContent();
    expect(await $commit.getAttribute('href')).toMatch(
        new RegExp('^https://github\\.com/automeris-io/WebPlotDigitizer/commit/' + hash + '[0-9a-f]{33}$'));
    await expect(page.locator('#about-build')).toContainText(/\(\d{4}-\d{2}-\d{2}\)/);
    await expect(page.locator('#about-github')).toHaveAttribute('href',
        'https://github.com/automeris-io/WebPlotDigitizer');
});
