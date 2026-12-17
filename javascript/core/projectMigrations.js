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

var wpd = wpd || {};

// Older forms of a project's data (wpd.json) brought to the current one
// (version 4.2), so that PlotData reads only that. Each step applies to the
// forms it names and returns the data in a newer form; steps run in order.
// To change the saved form: bump CURRENT, write the new form, and add a step
// from the old one. (A project file's info.json has its own version, of the
// file's layout: 4.0.) DOM-free.
wpd.projectMigrations = (function() {
    const CURRENT = [4, 2];

    // the default name of an axes type (WPD 3 projects had one axes, with
    // no name)
    function defaultAxesName(type) {
        const Cls = wpd.axesTypes.get(type);
        return Cls != null ? new Cls().name : type;
    }

    // WPD 3: {wpd: {version: [3, x], axesType, axesParameters, calibration,
    // dataSeries, distanceMeasurementData, angleMeasurementData}}
    function fromVersion3(data) {
        const old = data.wpd;
        const out = {
            version: [4, 0],
            axesColl: [],
            datasetColl: [],
            measurementColl: []
        };
        if (old.axesType == null) {
            return out;
        }
        if (old.axesType !== "ImageAxes" && (old.calibration == null || old.axesParameters == null)) {
            throw new Error('WPD 3 project without calibration');
        }
        const axes = Object.assign({
            name: defaultAxesName(old.axesType),
            type: old.axesType
        }, old.axesParameters || {});
        if (old.axesType === "MapAxes") {
            axes.originLocation = "top-left";
            axes.imageHeight = 0;
        }
        if (old.axesType !== "ImageAxes") {
            axes.calibrationPoints = old.calibration.map(p => ({
                px: p.px,
                py: p.py,
                dx: p.dx,
                dy: p.dy,
                dz: p.dz
            }));
        }
        out.axesColl.push(axes);

        for (const ds of old.dataSeries || []) {
            // only a label key existed then, as an array
            const keys = (ds.metadataKeys || []).map(k => k.toLowerCase());
            out.datasetColl.push({
                name: ds.name,
                axesName: axes.name,
                metadataKeys: keys,
                data: ds.data.map(p => {
                    const point = {
                        x: p.x,
                        y: p.y
                    };
                    if (keys.length > 0) {
                        point.metadata = {
                            [keys[0]]: p.metadata[0]
                        };
                    }
                    return point;
                })
            });
        }

        // distances were in the units of map (or image) axes
        const scaled = old.axesType === "MapAxes" || old.axesType === "ImageAxes";
        if (old.distanceMeasurementData != null) {
            out.measurementColl.push({
                type: 'Distance',
                name: 'Distance',
                axesName: scaled ? axes.name : "",
                data: old.distanceMeasurementData
            });
        }
        if (old.angleMeasurementData != null) {
            out.measurementColl.push({
                type: 'Angle',
                name: 'Angle',
                data: old.angleMeasurementData
            });
        }
        return out;
    }

    // WPD 4 before point metadata became objects: arrays in the order of
    // the dataset's metadataKeys
    function metadataObjects(data) {
        for (const ds of data.datasetColl || []) {
            for (const p of ds.data || []) {
                if (Array.isArray(p.metadata)) {
                    p.metadata = p.metadata.reduce((obj, val, idx) => Object.assign(obj, {
                        [ds.metadataKeys[idx]]: val
                    }), {});
                }
            }
        }
        data.version = CURRENT.slice();
        return data;
    }

    const steps = [{
        name: 'WPD 3 to 4.0',
        applies: (d) => d.wpd != null && d.wpd.version != null && d.wpd.version[0] === 3,
        migrate: fromVersion3
    }, {
        name: '4.x point metadata arrays to objects',
        applies: (d) => d.version != null && d.version[0] === 4,
        migrate: metadataObjects
    }];

    // data in the current form (a copy; the saved data is left alone), or
    // null if it is no project data WPD knows; throws if it is broken
    function migrate(data) {
        let d = JSON.parse(JSON.stringify(data));
        for (const step of steps) {
            if (step.applies(d)) {
                d = step.migrate(d);
            }
        }
        return d.version != null && d.version[0] === CURRENT[0] ? d : null;
    }

    return {
        CURRENT: CURRENT,
        steps: steps,
        migrate: migrate
    };
})();
