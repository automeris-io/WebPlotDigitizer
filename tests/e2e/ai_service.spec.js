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

// Top toolbar AI button, API key management popup (save/forget, 0% grayed-out
// usage meter, automeris.io signup link), and AI Assist entry points on the
// toolbar and post-load Select Axes Type dialog.

const {
    test,
    expect,
    openApp,
    closeStartPopup,
    makeChart,
    loadImage,
    expectPopupVisible,
} = require('./helpers');

test('top toolbar replaces Add Axes Calibration and Add Dataset with AI button', async ({
    page
}) => {
    await openApp(page);
    await closeStartPopup(page);

    await expect(page.locator('#quick-actions-toolbar button[data-tooltip="Add Axes Calibration"]')).toHaveCount(0);
    await expect(page.locator('#quick-actions-toolbar button[data-tooltip="Add Dataset"]')).toHaveCount(0);
    await expect(page.locator('#ai-settings-toolbar-btn')).toBeVisible();
    await expect(page.locator('#ai-settings-toolbar-btn')).toContainText('AI');
    await expect(page.locator('#ai-assist-toolbar-btn')).toBeHidden();
    await expect(page.locator('#ai-toolbar-key-dot')).toBeHidden();
});

test('AI popup: save and forget API key, 0% usage meter, signup link, and AI Assist flows', async ({
    page
}) => {
    await openApp(page);
    await closeStartPopup(page);

    // Open AI settings popup from toolbar
    await page.locator('#ai-settings-toolbar-btn').click();
    await expectPopupVisible(page, 'ai-service-popup');

    // Initial state: no key saved, Forget disabled, 0% grayed-out usage, automeris.io signup link
    await expect(page.locator('#ai-key-status-pill')).toContainText('Not set');
    await expect(page.locator('#ai-api-key-forget-btn')).toBeDisabled();
    await expect(page.locator('#ai-usage-card')).toHaveClass(/ai-usage-disabled/);
    await expect(page.locator('#ai-usage-percent')).toHaveText('0%');
    await expect(page.locator('#ai-signup-link')).toHaveAttribute('href', 'https://automeris.io');
    await expect(page.locator('#ai-service-popup .ai-heading-badge')).toContainText('Coming Soon');
    await expect(page.locator('#ai-popup-assist-btn')).toBeHidden();

    // Saving empty key shows validation feedback
    await page.locator('#ai-api-key-save-btn').click();
    await expect(page.locator('#ai-key-feedback')).toBeVisible();
    await expect(page.locator('#ai-api-key-forget-btn')).toBeDisabled();

    // Enter API key, toggle visibility, and save
    await page.fill('#ai-api-key-input', 'cds_test_key_12345');
    await expect(page.locator('#ai-api-key-input')).toHaveAttribute('type', 'password');
    await page.locator('#ai-api-key-toggle-btn').click();
    await expect(page.locator('#ai-api-key-input')).toHaveAttribute('type', 'text');

    await page.locator('#ai-api-key-save-btn').click();
    await expect(page.locator('#ai-key-status-pill')).toContainText('Saved');
    await expect(page.locator('#ai-api-key-forget-btn')).toBeEnabled();
    await expect(page.locator('#ai-api-key-input')).toHaveAttribute('type', 'password');
    await expect(page.locator('#ai-popup-assist-btn')).toBeVisible();
    await expect(page.locator('#ai-assist-toolbar-btn')).toBeVisible();
    await expect(page.locator('#ai-toolbar-key-dot')).toBeVisible();

    // Usage stays at 0% and grayed out while service is not live
    await expect(page.locator('#ai-usage-card')).toHaveClass(/ai-usage-disabled/);
    await expect(page.locator('#ai-usage-percent')).toHaveText('0%');

    // Close popup and invoke AI Assist from toolbar -> Coming Soon message
    await page.locator('#ai-popup-close-btn').click();
    await expectPopupVisible(page, 'ai-service-popup', false);
    await page.locator('#ai-assist-toolbar-btn').click();
    await expectPopupVisible(page, 'message-popup');
    await expect(page.locator('#message-popup-heading')).toContainText('Coming Soon');
    await expect(page.locator('#message-popup-text')).toContainText('WebPlotDigitizer project');
    await page.locator('#message-popup input[type=button]').click();
    await expectPopupVisible(page, 'message-popup', false);

    // Loading an image offers AI Assist directly in Select Axes Type dialog
    await loadImage(page, await makeChart(page));
    await expectPopupVisible(page, 'calibrate-axes-options');
    await expect(page.locator('#calibrate-ai-ready')).toBeVisible();
    await expect(page.locator('#calibrate-ai-setup')).toBeHidden();
    await page.locator('#calibrate-ai-assist-btn').click();
    await expectPopupVisible(page, 'calibrate-axes-options', false);
    await expectPopupVisible(page, 'message-popup');
    await expect(page.locator('#message-popup-heading')).toContainText('Coming Soon');
    await page.locator('#message-popup input[type=button]').click();

    // Reloading persists the saved key in localStorage
    await page.reload();
    await closeStartPopup(page);
    await expect(page.locator('#ai-assist-toolbar-btn')).toBeVisible();
    await expect(page.locator('#ai-toolbar-key-dot')).toBeVisible();

    // Forget removes the key and resets toolbar + popup state
    await page.locator('#ai-settings-toolbar-btn').click();
    await expectPopupVisible(page, 'ai-service-popup');
    await expect(page.locator('#ai-api-key-input')).toHaveValue('cds_test_key_12345');
    await page.locator('#ai-api-key-forget-btn').click();
    await expect(page.locator('#ai-api-key-input')).toHaveValue('');
    await expect(page.locator('#ai-key-status-pill')).toContainText('Not set');
    await expect(page.locator('#ai-api-key-forget-btn')).toBeDisabled();
    await expect(page.locator('#ai-assist-toolbar-btn')).toBeHidden();
    await expect(page.locator('#ai-toolbar-key-dot')).toBeHidden();
    await expect(page.locator('#ai-popup-assist-btn')).toBeHidden();
    await page.locator('#ai-popup-close-btn').click();

    // Loading an image with no key shows the Configure AI prompt
    await loadImage(page, await makeChart(page));
    await expectPopupVisible(page, 'calibrate-axes-options');
    await expect(page.locator('#calibrate-ai-setup')).toBeVisible();
    await expect(page.locator('#calibrate-ai-ready')).toBeHidden();
    await page.locator('#calibrate-ai-setup-btn').click();
    await expectPopupVisible(page, 'calibrate-axes-options', false);
    await expectPopupVisible(page, 'ai-service-popup');
});
