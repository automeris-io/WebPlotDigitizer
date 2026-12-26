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

const {
    test,
    expect,
    openApp,
    makeChart,
    loadImage,
    clickImage,
    expectPopupVisible,
    calibrateAxesDialogButton,
    selectTree,
} = require('./helpers');

async function openMapCalibration(page) {
    await openApp(page);
    await loadImage(page, await makeChart(page));
    await page.evaluate(() => wpd.clickSnap.setOn(false));
    await expectPopupVisible(page, 'calibrate-axes-options');
    await page.locator('#calibrate-axes-option-map').click();
    // Diagram in Select Axes Type popup
    await expect(page.locator('#calibrate-axes-info-map img')).toHaveAttribute('src', 'images/map_projections.svg');
    await calibrateAxesDialogButton(page, 'calibrate').click();
    await expect(page.locator('#map-axes-sidebar')).toBeVisible();
}

test('map projections: visual gallery, LCC calibration, live preview, geodesic measurement, and re-editing', async ({
    page
}) => {
    await openMapCalibration(page);

    // Default mode is scale-bar with live SVG diagram
    await expect(page.locator('#map-axes-projection')).toHaveValue('scale-bar');
    await expect(page.locator('#map-axes-diagram svg')).toBeVisible();
    await expect(page.locator('#map-axes-scalebar-section')).toBeVisible();
    await expect(page.locator('#map-axes-projected-section')).toBeHidden();

    // Open Visual Projection Gallery popup and pick Lambert Conformal Conic
    await page.locator('#map-axes-browse-proj').click();
    await expectPopupVisible(page, 'map-projection-gallery-popup');
    const cardCount = await page.locator('#map-projection-gallery-body .map-gallery-card').count();
    expect(cardCount).toBe(20);
    await page.locator('.map-gallery-card[data-projection="lcc"]').click();

    await expect(page.locator('#map-axes-projection')).toHaveValue('lcc');
    await expect(page.locator('#map-axes-projected-section')).toBeVisible();
    await expect(page.locator('#map-axes-diagram svg')).toBeVisible();
    await expect(page.locator('#map-axes-param-lon0')).toBeVisible();
    await expect(page.locator('#map-axes-param-lat1')).toBeVisible();
    await expect(page.locator('#map-axes-param-lat2')).toBeVisible();

    // Compute exact synthetic LCC pixel positions for 3 GCPs
    const gcpCoords = [
        [-115, 32],
        [-75, 32],
        [-96, 48]
    ];
    const pixels = await page.evaluate((coords) => {
        const p = {
            lon0: -96,
            lat1: 33,
            lat2: 45
        };
        return coords.map(([lon, lat]) => {
            const xy = wpd.mapProjections.forward('lcc', lon, lat, p);
            return [400 + 350 * xy.x, 350 - 350 * xy.y];
        });
    }, gcpCoords);

    for (const [x, y] of pixels) {
        await clickImage(page, x, y);
    }

    // Enter Lon/Lat (mix of decimal and cardinal/DMS formats)
    await page.fill('#map-axes-gcp-lon-0', '115° W');
    await page.fill('#map-axes-gcp-lat-0', '32°00\'00"N');
    await page.fill('#map-axes-gcp-lon-1', '-75');
    await page.fill('#map-axes-gcp-lat-1', '32');
    await page.fill('#map-axes-gcp-lon-2', '-96');
    await page.fill('#map-axes-gcp-lat-2', '48');

    // Live fit status reports RMS error
    await expect(page.locator('#map-axes-fit-status')).toContainText('RMS:');
    await expect(page.locator('#map-axes-calibrate')).toBeEnabled();

    await page.locator('#map-axes-calibrate').click();
    await expect(page.locator('#acquire-data-sidebar')).toBeVisible();

    // Digitize a known query point (-90, 40) and verify extracted (Lon, Lat)
    const qpx = await page.evaluate(() => {
        const xy = wpd.mapProjections.forward('lcc', -90, 40, {
            lon0: -96,
            lat1: 33,
            lat2: 45
        });
        return [400 + 350 * xy.x, 350 - 350 * xy.y];
    });
    await page.locator('#manual-select-button').click();
    await clickImage(page, qpx[0], qpx[1]);

    const table = await page.evaluate(() => {
        wpd.plotDataProvider.setDataSource(wpd.tree.getActiveDataset());
        return wpd.plotDataProvider.getData();
    });
    expect(table.fields).toEqual(['Longitude', 'Latitude']);
    expect(Math.abs(table.rawData[0][0] - (-90))).toBeLessThan(0.5);
    expect(Math.abs(table.rawData[0][1] - 40)).toBeLessThan(0.5);

    // Geodesic distance measurement between P1 (-115, 32) and P2 (-75, 32) (~3750 km)
    await selectTree(page, 'Measurements');
    await expect(page.locator('#measure-sidebar')).toBeVisible();
    await clickImage(page, pixels[0][0], pixels[0][1]);
    await clickImage(page, pixels[1][0], pixels[1][1]);
    const measText = await page.locator('#measure-list .measure-value').first().textContent();
    expect(measText).toMatch(/km$/);
    const measVal = parseFloat(measText);
    expect(measVal).toBeGreaterThan(3600);
    expect(measVal).toBeLessThan(3900);

    // Re-open Map axes for editing: projection, params, and GCPs restored
    await selectTree(page, 'Map');
    await expect(page.locator('#map-axes-sidebar')).toBeVisible();
    await expect(page.locator('#map-axes-projection')).toHaveValue('lcc');
    await expect(page.locator('#map-axes-param-lat1')).toHaveValue('33');
    await expect(page.locator('#map-axes-gcp-lon-0')).toHaveValue('-115');
});

test('map projections: Thin-Plate Spline with + Add Point and Estimate button', async ({
    page
}) => {
    await openMapCalibration(page);
    await page.selectOption('#map-axes-projection', 'tps');
    await expect(page.locator('#map-axes-gcp-body tr')).toHaveCount(4);
    await expect(page.locator('#map-axes-params-wrap')).toBeHidden();

    // Add a 5th point, then remove it back to 4
    await page.locator('#map-axes-add-point').click();
    await expect(page.locator('#map-axes-gcp-body tr')).toHaveCount(5);
    await page.locator('#map-axes-gcp-body .map-gcp-del').last().click();
    await expect(page.locator('#map-axes-gcp-body tr')).toHaveCount(4);

    // Click 4 corners and enter Lon/Lat
    const gcps = [
        [200, 450, '-10', '40'],
        [600, 450, '10', '40'],
        [600, 150, '10', '55'],
        [200, 150, '-10', '55']
    ];
    for (let i = 0; i < gcps.length; i++) {
        await clickImage(page, gcps[i][0], gcps[i][1]);
        await page.fill('#map-axes-gcp-lon-' + i, gcps[i][2]);
        await page.fill('#map-axes-gcp-lat-' + i, gcps[i][3]);
    }
    await expect(page.locator('#map-axes-fit-status')).toContainText('RMS:');
    await page.locator('#map-axes-calibrate').click();
    await expect(page.locator('#acquire-data-sidebar')).toBeVisible();

    const mid = await page.evaluate(() => {
        const axes = wpd.appData.getPlotData().getAxesColl()[0];
        return axes.pixelToData(400, 300);
    });
    expect(Math.abs(mid[0] - 0)).toBeLessThan(0.5);
    expect(Math.abs(mid[1] - 47.5)).toBeLessThan(0.5);
});
