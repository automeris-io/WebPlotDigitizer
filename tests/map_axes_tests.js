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

QUnit.module("Axes tests: Map");

QUnit.test("Simple Map, top-left origin", function(assert) {
    const calib = new wpd.Calibration(2);
    calib.addPoint(10, 10);
    calib.addPoint(10, 20);

    const mapAxes = new wpd.MapAxes();
    mapAxes.calibrate(calib, "100", "m");

    const data = mapAxes.pixelToData(0, 10);
    assert.equal(data[0], 0, "pixelToData, X");
    assert.equal(data[1], 100, "pixelToData, Y");

    const distancePx = mapAxes.pixelToDataDistance(20);
    assert.equal(distancePx, 200, "pixelToDataDistance");

    const areaPx = mapAxes.pixelToDataArea(20);
    assert.equal(areaPx, 2000, "pixelToDataArea");
});

QUnit.test("Simple Map, bottom-left origin", function(assert) {
    const calib = new wpd.Calibration(2);
    calib.addPoint(10, 10);
    calib.addPoint(10, 20);

    const mapAxes = new wpd.MapAxes();
    mapAxes.calibrate(calib, "100", "m", "bottom-left", 500);

    const data = mapAxes.pixelToData(0, 10);
    assert.equal(data[0], 0, "pixelToData, X");
    assert.equal(data[1], 4890, "pixelToData, Y");

    const distancePx = mapAxes.pixelToDataDistance(20);
    assert.equal(distancePx, 200, "pixelToDataDistance");

    const areaPx = mapAxes.pixelToDataArea(20);
    assert.equal(areaPx, 2000, "pixelToDataArea");
});

QUnit.module("Map projections");

QUnit.test("Coordinate parsing supports decimal, cardinal letters, and DMS/DM", function(assert) {
    const p = wpd.mapProjections.parseCoordinate;
    assert.ok(Math.abs(p("-122.4194", "lon") - (-122.4194)) < 1e-6, "decimal lon");
    assert.ok(Math.abs(p("37.7749° N", "lat") - 37.7749) < 1e-6, "cardinal N");
    assert.ok(Math.abs(p("122.42W", "lon") - (-122.42)) < 1e-6, "cardinal W");
    assert.ok(Math.abs(p("S 33.8688", "lat") - (-33.8688)) < 1e-6, "prefix S");
    assert.ok(Math.abs(p("37°46'30\"N", "lat") - 37.775) < 1e-6, "DMS N");
    assert.ok(Math.abs(p("122° 25' W", "lon") - (-122 - 25 / 60)) < 1e-6, "DM W");
    assert.ok(Number.isNaN(p("95", "lat")), "lat > 90 rejected");
    assert.ok(Number.isNaN(p("45 E", "lat")), "E on lat rejected");
    assert.ok(Number.isNaN(p("45 N", "lon")), "N on lon rejected");
    assert.equal(wpd.mapProjections.formatCoordinate(-122.5, "lon", 2), "122.50° W");
    assert.equal(wpd.mapProjections.formatCoordinate(37.25, "lat", 2), "37.25° N");
});

QUnit.test("All Tier 1, Tier 2, and Tier 3 projections round-trip forward/inverse and calibrate MapAxes", function(assert) {
    const mp = wpd.mapProjections;
    // Representative test control points + a query point inside each projection's natural domain
    const cases = {
        'equirectangular': {
            gcps: [
                [-120, 20],
                [60, 50],
                [0, -30]
            ],
            query: [-30, 15]
        },
        'web-mercator': {
            gcps: [
                [-122.4, 37.8],
                [-74.0, 40.7],
                [-87.6, 41.9]
            ],
            query: [-100, 39]
        },
        'mercator': {
            gcps: [
                [-10, 35],
                [30, 60],
                [15, 45]
            ],
            query: [10, 50]
        },
        'utm': {
            params: {
                utmZone: 31,
                lon0: 3
            },
            gcps: [
                [0.5, 45],
                [5.5, 45],
                [3.0, 52]
            ],
            query: [2.35, 48.85]
        },
        'lcc': {
            params: {
                lon0: -96,
                lat1: 33,
                lat2: 45
            },
            gcps: [
                [-115, 32],
                [-75, 32],
                [-96, 48]
            ],
            query: [-90, 40]
        },
        'albers': {
            params: {
                lon0: -96,
                lat1: 29.5,
                lat2: 45.5
            },
            gcps: [
                [-118, 34],
                [-77, 38],
                [-95, 47]
            ],
            query: [-100, 40]
        },
        'robinson': {
            gcps: [
                [-120, 40],
                [120, 40],
                [0, -45]
            ],
            query: [30, 20]
        },
        'mollweide': {
            gcps: [
                [-120, 40],
                [120, 40],
                [0, -45]
            ],
            query: [-45, 10]
        },
        'equal-earth': {
            gcps: [
                [-120, 40],
                [120, 40],
                [0, -45]
            ],
            query: [60, -20]
        },
        'winkel-tripel': {
            gcps: [
                [-120, 40],
                [120, 40],
                [0, -45]
            ],
            query: [20, 35]
        },
        'natural-earth': {
            gcps: [
                [-120, 40],
                [120, 40],
                [0, -45]
            ],
            query: [-60, -15]
        },
        'sinusoidal': {
            gcps: [
                [-120, 40],
                [120, 40],
                [0, -45]
            ],
            query: [45, 30]
        },
        'polar-stereographic': {
            params: {
                hemisphere: 'north',
                lon0: 0
            },
            gcps: [
                [-90, 65],
                [90, 65],
                [0, 80]
            ],
            query: [45, 72]
        },
        'laea': {
            params: {
                lon0: 10,
                lat0: 52
            },
            gcps: [
                [-10, 40],
                [30, 40],
                [10, 65]
            ],
            query: [15, 50]
        },
        'orthographic': {
            params: {
                lon0: 0,
                lat0: 20
            },
            gcps: [
                [-40, 5],
                [40, 5],
                [0, 50]
            ],
            query: [15, 25]
        },
        'azimuthal-equidistant': {
            params: {
                lon0: 0,
                lat0: 90
            },
            gcps: [
                [-90, 50],
                [90, 50],
                [0, 75]
            ],
            query: [30, 65]
        },
        'cylindrical-equal-area': {
            params: {
                lon0: 0,
                lat1: 30
            },
            gcps: [
                [-100, -30],
                [100, 45],
                [0, 0]
            ],
            query: [25, 15]
        },
        'oblique-mercator': {
            params: {
                lon0: 0,
                lat0: 0,
                azimuth: 45
            },
            gcps: [
                [-20, -15],
                [20, 15],
                [-10, 15]
            ],
            query: [5, 5]
        }
    };

    // Synthetic rotated + scaled image transform from projection coords to pixels
    const cosR = Math.cos(0.12),
        sinR = Math.sin(0.12),
        scale = 200;
    const toPx = (u, v) => ({
        x: 500 + scale * (cosR * u + sinR * v),
        y: 400 + scale * (sinR * u - cosR * v)
    });

    for (const [id, c] of Object.entries(cases)) {
        const params = c.params || mp.defaultParams(id);
        const cal = new wpd.Calibration(2);
        for (const [lon, lat] of c.gcps) {
            const xy = mp.forward(id, lon, lat, params);
            assert.ok(xy != null, id + " forward");
            const px = toPx(xy.x, xy.y);
            cal.addPoint(px.x, px.y, lon, lat);
        }
        const axes = new wpd.MapAxes();
        assert.ok(axes.calibrateProjected(cal, id, params, "km"), id + " calibrateProjected");
        assert.ok(axes.isProjected(), id + " isProjected");
        assert.deepEqual(axes.getAxesLabels(), ["Longitude", "Latitude"], id + " labels");
        assert.ok(axes.getFitRmsErrorPx() < 1e-4, id + " RMS error ~0");

        const qxy = mp.forward(id, c.query[0], c.query[1], params);
        const qpx = toPx(qxy.x, qxy.y);
        const got = axes.pixelToData(qpx.x, qpx.y);
        assert.ok(Math.abs(got[0] - c.query[0]) < 1e-3, id + " lon accuracy: " + got[0]);
        assert.ok(Math.abs(got[1] - c.query[1]) < 1e-3, id + " lat accuracy: " + got[1]);

        const backPx = axes.dataToPixel(c.query[0], c.query[1]);
        assert.ok(Math.hypot(backPx.x - qpx.x, backPx.y - qpx.y) < 1e-3, id + " dataToPixel");
    }
});

QUnit.test("Southern hemisphere Polar Stereographic, LCC, and Albers", function(assert) {
    const mp = wpd.mapProjections;
    const southCases = [{
        id: 'polar-stereographic',
        params: {
            hemisphere: 'south',
            lon0: 0
        },
        pt: [140, -75]
    }, {
        id: 'lcc',
        params: {
            lon0: 135,
            lat1: -18,
            lat2: -36
        },
        pt: [151.2, -33.87]
    }, {
        id: 'albers',
        params: {
            lon0: 135,
            lat1: -18,
            lat2: -36
        },
        pt: [144.96, -37.81]
    }];
    for (const c of southCases) {
        const xy = mp.forward(c.id, c.pt[0], c.pt[1], c.params);
        const inv = mp.inverse(c.id, xy.x, xy.y, c.params);
        assert.ok(Math.hypot(inv.lon - c.pt[0], inv.lat - c.pt[1]) < 1e-5, c.id + " south round-trip");
    }
});

QUnit.test("Thin-Plate Spline (TPS) fallback warps an unknown curved projection", function(assert) {
    const mp = wpd.mapProjections;
    // Generate 6 GCPs from an LCC map and calibrate with TPS without knowing LCC!
    const lccParams = {
        lon0: -96,
        lat1: 33,
        lat2: 45
    };
    const gcpCoords = [
        [-115, 30],
        [-96, 30],
        [-77, 30],
        [-115, 48],
        [-96, 48],
        [-77, 48]
    ];
    const cal = new wpd.Calibration(2);
    for (const [lon, lat] of gcpCoords) {
        const xy = mp.forward('lcc', lon, lat, lccParams);
        cal.addPoint(500 + 300 * xy.x, 400 - 300 * xy.y, lon, lat);
    }
    const axes = new wpd.MapAxes();
    assert.ok(axes.calibrateProjected(cal, 'tps', {}, 'km'), "TPS calibrated");

    const testLon = -90,
        testLat = 39;
    const txy = mp.forward('lcc', testLon, testLat, lccParams);
    const got = axes.pixelToData(500 + 300 * txy.x, 400 - 300 * txy.y);
    assert.ok(Math.abs(got[0] - testLon) < 0.15, "TPS lon within 0.15 deg: " + got[0]);
    assert.ok(Math.abs(got[1] - testLat) < 0.15, "TPS lat within 0.15 deg: " + got[1]);
});

QUnit.test("Geodesic distance, area, and perimeter measurements on projected MapAxes", function(assert) {
    // Equirectangular map: 10 px per degree
    const cal = new wpd.Calibration(2);
    cal.addPoint(0, 100, 0, 0);
    cal.addPoint(100, 0, 10, 10);
    const axes = new wpd.MapAxes();
    assert.ok(axes.calibrateProjected(cal, 'equirectangular', {
        lon0: 0
    }, 'km'));

    // 10 degrees along equator (~1113.19 km on WGS84)
    const p0 = axes.dataToPixel(0, 0);
    const p1 = axes.dataToPixel(10, 0);
    const distKm = axes.measureDistance([p0.x, p0.y, p1.x, p1.y]);
    assert.ok(Math.abs(distKm - 1113.19) < 2, "10 deg equator distance ~1113 km: " + distKm.toFixed(2));

    // 1 deg x 1 deg square at equator (~12308 km^2)
    const a0 = axes.dataToPixel(0, 0);
    const a1 = axes.dataToPixel(1, 0);
    const a2 = axes.dataToPixel(1, 1);
    const a3 = axes.dataToPixel(0, 1);
    const areaKm2 = axes.measureArea([a0.x, a0.y, a1.x, a1.y, a2.x, a2.y, a3.x, a3.y]);
    assert.ok(Math.abs(areaKm2 - 12308) < 100, "1x1 deg equatorial area ~12308 km^2: " + areaKm2.toFixed(1));

    // Same in miles
    const axesMi = new wpd.MapAxes();
    axesMi.calibrateProjected(cal, 'equirectangular', {
        lon0: 0
    }, 'mi');
    const distMi = axesMi.measureDistance([p0.x, p0.y, p1.x, p1.y]);
    assert.ok(Math.abs(distMi - distKm * 0.621371) < 0.5, "miles conversion");
});

QUnit.test("Projected MapAxes serializes, loads, and recalibrates cleanly via wpd.axesTypes", function(assert) {
    const cal = new wpd.Calibration(2);
    cal.labels = ['P1', 'P2', 'P3'];
    cal.labelPositions = ['S', 'S', 'S'];
    cal.maxPointCount = 3;
    cal.addPoint(100, 300, -10, 40);
    cal.addPoint(400, 300, 10, 40);
    cal.addPoint(250, 100, 0, 55);

    const axes = new wpd.MapAxes();
    axes.name = "Europe Map";
    assert.ok(axes.calibrateProjected(cal, 'lcc', {
        lon0: 0,
        lat1: 42,
        lat2: 52
    }, 'km'));

    const json = wpd.axesTypes.toJSON(axes);
    assert.equal(json.projection, 'lcc', "projection saved");
    assert.equal(json.unitString, 'km', "units saved");
    assert.equal(json.calibrationPoints.length, 3, "3 GCPs saved");

    const loaded = wpd.axesTypes.fromJSON(json);
    assert.ok(loaded instanceof wpd.MapAxes && loaded.isProjected(), "loaded as projected MapAxes");
    assert.equal(loaded.calibration.maxPointCount, 3, "dynamic calibrationSpecFor preserved 3 points");
    assert.deepEqual(loaded.pixelToData(250, 200), axes.pixelToData(250, 200), "same pixelToData after reload");

    // Simulate crop/shift and recalibrate
    for (let i = 0; i < loaded.calibration.getCount(); i++) {
        const pt = loaded.calibration.getPoint(i);
        loaded.calibration.changePointPx(i, pt.px + 50, pt.py + 25);
    }
    assert.ok(wpd.axesTypes.recalibrate(loaded, 600), "recalibrated after shift");
    const shifted = loaded.pixelToData(300, 225);
    const orig = axes.pixelToData(250, 200);
    assert.ok(Math.hypot(shifted[0] - orig[0], shifted[1] - orig[1]) < 1e-6, "coords preserved after image shift");
});

QUnit.test("Parameter estimation and SVG projection diagrams", function(assert) {
    const estLcc = wpd.mapProjections.estimateParams('lcc', [{
        lon: -120,
        lat: 30
    }, {
        lon: -80,
        lat: 48
    }]);
    assert.equal(estLcc.lon0, -100, "estimated central meridian");
    assert.equal(estLcc.lat1, 33, "estimated 1/6 standard parallel");
    assert.equal(estLcc.lat2, 45, "estimated 5/6 standard parallel");

    const estUtm = wpd.mapProjections.estimateParams('utm', [{
        lon: -122.4,
        lat: 37.8
    }]);
    assert.equal(estUtm.utmZone, 10, "SF is in UTM zone 10");
    assert.equal(estUtm.lon0, -123, "UTM zone 10 central meridian");

    for (const item of wpd.mapProjections.list()) {
        const svg = wpd.mapProjectionDiagrams.renderSvg(item.id, null, {
            width: 160,
            height: 90
        });
        assert.ok(svg.indexOf('<svg') === 0 && svg.indexOf('NaN') < 0, "valid SVG diagram for " + item.id);
    }
});

QUnit.test("PlotData save/resume round-trip preserves all projected MapAxes, datasets, and geodesic measurements", function(assert) {
    const mp = wpd.mapProjections;
    const sampleCases = [{
        id: 'equirectangular',
        params: {
            lon0: 10
        },
        units: 'km',
        gcps: [
            [-10, 30],
            [30, 50]
        ],
        query: [10, 40]
    }, {
        id: 'web-mercator',
        params: {
            lon0: 0
        },
        units: 'mi',
        gcps: [
            [-122.4, 37.8],
            [-74.0, 40.7]
        ],
        query: [-95, 39]
    }, {
        id: 'utm',
        params: {
            utmZone: 10,
            lon0: -123
        },
        units: 'm',
        gcps: [
            [-125, 35],
            [-121, 35],
            [-123, 40]
        ],
        query: [-122.4, 37.8]
    }, {
        id: 'lcc',
        params: {
            lon0: -96,
            lat1: 33,
            lat2: 45
        },
        units: 'km',
        gcps: [
            [-115, 32],
            [-75, 32],
            [-96, 48]
        ],
        query: [-90, 40]
    }, {
        id: 'albers',
        params: {
            lon0: -96,
            lat1: 29.5,
            lat2: 45.5
        },
        units: 'km',
        gcps: [
            [-118, 34],
            [-77, 38],
            [-95, 47]
        ],
        query: [-100, 40]
    }, {
        id: 'robinson',
        params: {
            lon0: 0
        },
        units: 'km',
        gcps: [
            [-120, 40],
            [120, 40],
            [0, -45]
        ],
        query: [30, 20]
    }, {
        id: 'polar-stereographic',
        params: {
            hemisphere: 'south',
            lon0: 45
        },
        units: 'nmi',
        gcps: [
            [-45, -65],
            [135, -65],
            [45, -80]
        ],
        query: [90, -72]
    }, {
        id: 'oblique-mercator',
        params: {
            lon0: 10,
            lat0: 45,
            azimuth: 60
        },
        units: 'km',
        gcps: [
            [-5, 38],
            [25, 52],
            [5, 52]
        ],
        query: [10, 45]
    }, {
        id: 'tps',
        params: {},
        units: 'km',
        gcps: [
            [-10, 40],
            [10, 40],
            [10, 55],
            [-10, 55],
            [0, 47.5]
        ],
        query: [3, 46]
    }];

    for (const c of sampleCases) {
        const pd = new wpd.PlotData();
        const cal = new wpd.Calibration(2);
        cal.labels = c.gcps.map((_, i) => 'P' + (i + 1));
        cal.labelPositions = c.gcps.map(() => 'S');
        cal.maxPointCount = c.gcps.length;
        for (const [lon, lat] of c.gcps) {
            if (c.id === 'tps') {
                cal.addPoint(300 + lon * 10, 300 - (lat - 40) * 10, lon, lat);
            } else {
                const xy = mp.forward(c.id, lon, lat, c.params);
                cal.addPoint(400 + 250 * xy.x, 300 - 250 * xy.y, lon, lat);
            }
        }
        const axes = new wpd.MapAxes();
        axes.name = 'Map ' + c.id;
        assert.ok(axes.calibrateProjected(cal, c.id, c.params, c.units), c.id + ' calibrated');
        pd.addAxes(axes);

        const ds = new wpd.Dataset();
        ds.name = 'Points ' + c.id;
        const qpx = axes.dataToPixel(c.query[0], c.query[1]);
        ds.addPixel(qpx.x, qpx.y);
        pd.addDataset(ds);
        pd.setAxesForDataset(ds, axes);

        const distMs = new wpd.DistanceMeasurement();
        const p0 = axes.calibration.getPoint(0);
        const p1 = axes.calibration.getPoint(1);
        distMs.addConnection([p0.px, p0.py, p1.px, p1.py]);
        pd.addMeasurement(distMs, true);
        pd.setAxesForMeasurement(distMs, axes);
        const expectedDist = axes.measureDistance(distMs.getConnectionAt(0));

        // Full JSON serialize -> stringify -> parse -> deserialize round-trip
        const serialized = JSON.parse(JSON.stringify(pd.serialize()));
        const restored = new wpd.PlotData();
        assert.notStrictEqual(restored.deserialize(serialized), false, c.id + ' deserialized');

        const rAxes = restored.getAxesColl()[0];
        assert.ok(rAxes instanceof wpd.MapAxes && rAxes.isProjected(), c.id + ' restored as projected MapAxes');
        assert.equal(rAxes.getProjection(), c.id, c.id + ' projection id preserved');
        assert.deepEqual(rAxes.getProjectionParams(), axes.getProjectionParams(), c.id + ' params preserved');
        assert.equal(rAxes.getUnits(), c.units, c.id + ' units preserved');
        assert.equal(rAxes.calibration.getCount(), c.gcps.length, c.id + ' GCP count preserved');
        assert.equal(rAxes.calibration.maxPointCount, c.gcps.length, c.id + ' maxPointCount preserved');

        const rDs = restored.getDatasets()[0];
        assert.strictEqual(restored.getAxesForDataset(rDs), rAxes, c.id + ' dataset axes link preserved');
        const rPt = rDs.getPixel(0);
        const rVal = rAxes.pixelToData(rPt.x, rPt.y);
        assert.ok(Math.abs(rVal[0] - c.query[0]) < 1e-3 && Math.abs(rVal[1] - c.query[1]) < 1e-3,
            c.id + ' dataset lon/lat preserved');

        const rDist = restored.getMeasurementsByType(wpd.DistanceMeasurement)[0];
        assert.strictEqual(restored.getAxesForMeasurement(rDist), rAxes, c.id + ' measurement axes link preserved');
        assert.ok(Math.abs(rAxes.measureDistance(rDist.getConnectionAt(0)) - expectedDist) < 1e-6,
            c.id + ' geodesic distance preserved');
    }
});
