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
    menu,
    download,
    closeStartPopup,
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

test('map projections: save and resume via .tar.gz project file and .json', async ({
    page
}) => {
    await openMapCalibration(page);

    // Calibrate LCC with custom parameters and miles units
    await page.selectOption('#map-axes-projection', 'lcc');
    await page.fill('#map-axes-param-lon0', '-96');
    await page.fill('#map-axes-param-lat1', '33');
    await page.fill('#map-axes-param-lat2', '45');
    await page.selectOption('#map-axes-geo-units', 'mi');
    await page.fill('#map-axes-name', 'US LCC');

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

    for (let i = 0; i < pixels.length; i++) {
        await clickImage(page, pixels[i][0], pixels[i][1]);
        await page.fill('#map-axes-gcp-lon-' + i, String(gcpCoords[i][0]));
        await page.fill('#map-axes-gcp-lat-' + i, String(gcpCoords[i][1]));
    }
    await page.locator('#map-axes-calibrate').click();
    await expect(page.locator('#acquire-data-sidebar')).toBeVisible();

    // Digitize a known point (-90, 40)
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

    // Add a geodesic distance measurement between P1 and P2 (~2330 mi)
    await selectTree(page, 'Measurements');
    await expect(page.locator('#measure-sidebar')).toBeVisible();
    await clickImage(page, pixels[0][0], pixels[0][1]);
    await clickImage(page, pixels[1][0], pixels[1][1]);
    const beforeDistText = await page.locator('#measure-list .measure-value').first().textContent();
    expect(beforeDistText).toMatch(/mi$/);

    // Also add a 5-point TPS projected MapAxes on the same image
    await page.locator('button[data-tooltip="Add Axes Calibration"]').click();
    await expectPopupVisible(page, 'calibrate-axes-options');
    await page.locator('#calibrate-axes-option-map').click();
    await calibrateAxesDialogButton(page, 'calibrate').click();
    await page.selectOption('#map-axes-projection', 'tps');
    await page.locator('#map-axes-add-point').click();
    await page.fill('#map-axes-name', 'Custom TPS');
    const tpsGcps = [
        [200, 450, '-10', '40'],
        [600, 450, '10', '40'],
        [600, 150, '10', '55'],
        [200, 150, '-10', '55'],
        [400, 300, '0', '47.5']
    ];
    for (let i = 0; i < tpsGcps.length; i++) {
        await clickImage(page, tpsGcps[i][0], tpsGcps[i][1]);
        await page.fill('#map-axes-gcp-lon-' + i, tpsGcps[i][2]);
        await page.fill('#map-axes-gcp-lat-' + i, tpsGcps[i][3]);
    }
    await page.locator('#map-axes-calibrate').click();

    // Save both .tar.gz and .json
    const saveAs = async (btnValue) => {
        await menu(page, 'File', 'Save Project To Disk');
        await expectPopupVisible(page, 'export-json-window');
        await page.fill('#project-name-input', 'map_proj_test');
        return download(page, () => page.locator(`#export-json-window input[value="${btnValue}"]`).click());
    };
    const tarFile = await saveAs('Download Project File (.tar.gz)');
    const jsonFile = await saveAs('Download JSON');

    const verifyRestored = async () => {
        // Verify both projected axes restored with exact metadata, params, and GCP counts
        const info = await page.evaluate(() => {
            const pd = wpd.appData.getPlotData();
            const axes = pd.getAxesColl();
            const ds = pd.getDatasets()[0];
            wpd.plotDataProvider.setDataSource(ds);
            const table = wpd.plotDataProvider.getData();
            return {
                axes: axes.map(a => ({
                    name: a.name,
                    projected: a.isProjected(),
                    projection: a.getProjection(),
                    params: a.getProjectionParams(),
                    units: a.getUnits(),
                    gcpCount: a.calibration.getCount(),
                    maxPointCount: a.calibration.maxPointCount
                })),
                fields: table.fields,
                firstPoint: table.rawData[0]
            };
        });
        expect(info.axes).toEqual([{
            name: 'US LCC',
            projected: true,
            projection: 'lcc',
            params: {
                lon0: -96,
                lat1: 33,
                lat2: 45
            },
            units: 'mi',
            gcpCount: 3,
            maxPointCount: 3
        }, {
            name: 'Custom TPS',
            projected: true,
            projection: 'tps',
            params: {},
            units: 'km',
            gcpCount: 5,
            maxPointCount: 5
        }]);
        expect(info.fields).toEqual(['Longitude', 'Latitude']);
        expect(Math.abs(info.firstPoint[0] - (-90))).toBeLessThan(0.5);
        expect(Math.abs(info.firstPoint[1] - 40)).toBeLessThan(0.5);

        // Verify geodesic distance measurement restored with exact value & units
        await selectTree(page, 'Measurements');
        await expect(page.locator('#measure-list .measure-value').first()).toHaveText(beforeDistText);

        // Verify re-opening the resumed LCC axes in the sidebar restores all fields & diagram
        await selectTree(page, 'US LCC');
        await expect(page.locator('#map-axes-sidebar')).toBeVisible();
        await expect(page.locator('#map-axes-projection')).toHaveValue('lcc');
        await expect(page.locator('#map-axes-param-lon0')).toHaveValue('-96');
        await expect(page.locator('#map-axes-param-lat1')).toHaveValue('33');
        await expect(page.locator('#map-axes-param-lat2')).toHaveValue('45');
        await expect(page.locator('#map-axes-geo-units')).toHaveValue('mi');
        await expect(page.locator('#map-axes-gcp-lon-0')).toHaveValue('-115');
        await expect(page.locator('#map-axes-fit-status')).toContainText('RMS:');

        // Verify re-opening the resumed 5-point TPS axes shows all 5 GCP rows
        await selectTree(page, 'Custom TPS');
        await expect(page.locator('#map-axes-projection')).toHaveValue('tps');
        await expect(page.locator('#map-axes-gcp-body tr')).toHaveCount(5);
    };

    // 1. Resume from .tar.gz after full page reload
    await page.reload();
    await openApp(page);
    await closeStartPopup(page);
    await menu(page, 'File', 'Load Project From Disk');
    await expectPopupVisible(page, 'import-json-window');
    await page.locator('#import-json-file').setInputFiles(tarFile.path);
    await expectPopupVisible(page, 'message-popup');
    await page.locator('#message-popup input[type=button]').click();
    await verifyRestored();

    // 2. Resume from .json onto a freshly loaded image
    await page.reload();
    await openApp(page);
    await loadImage(page, await makeChart(page));
    await calibrateAxesDialogButton(page, 'cancel').click();
    await menu(page, 'File', 'Load Project From Disk');
    await expectPopupVisible(page, 'import-json-window');
    await page.locator('#import-json-file').setInputFiles(jsonFile.path);
    await expectPopupVisible(page, 'message-popup');
    await page.locator('#message-popup input[type=button]').click();
    await verifyRestored();
});
