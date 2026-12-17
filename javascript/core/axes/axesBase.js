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

// What every axes type shares, and the registry of the types by the name
// projects save them under ("XYAxes", ...). An axes type
//   - has a static `typeName` and `calibrationSpec` (dimensions, labels,
//     labelPositions, maxPointCount: what its calibration needs; null for
//     image axes), optionally `calibrationSpecFor(savedAxes)`;
//   - says which settings it saves besides its name, metadata and calibration
//     points (`getSettings()`), and calibrates from them
//     (`calibrateWithSettings(calibration, settings, context)`; context:
//     {imageHeight} where the image changed, {recalibrate: true} when only the
//     calibration points moved).
// Loading, saving and moving axes through image edits go through these, so a
// new axes type is added in its own file only.
wpd.AxesBase = class {
    getMetadata() {
        // deep clone
        return JSON.parse(JSON.stringify(this._metadata || {}));
    }

    setMetadata(obj) {
        // deep clone
        this._metadata = JSON.parse(JSON.stringify(obj));
    }

    getSettings() {
        return {};
    }

    calibrateWithSettings(calibration) {
        return this.calibrate(calibration);
    }
};

wpd.axesTypes = (function() {
    const types = {};

    // Make `Cls` (an ES class or an older constructor function) an axes type.
    function register(Cls, typeName, calibrationSpec) {
        if (!(Cls.prototype instanceof wpd.AxesBase)) {
            Object.setPrototypeOf(Cls.prototype, wpd.AxesBase.prototype);
        }
        Cls.typeName = typeName;
        // a fresh copy each time (calibrations keep the arrays)
        Object.defineProperty(Cls, 'calibrationSpec', {
            configurable: true,
            get: () => calibrationSpec == null ? null : JSON.parse(JSON.stringify(calibrationSpec))
        });
        types[typeName] = Cls;
    }

    function get(typeName) {
        return Object.prototype.hasOwnProperty.call(types, typeName) ? types[typeName] : null;
    }

    function typeNameOf(axes) {
        return axes == null ? null : axes.constructor.typeName || null;
    }

    // a calibration as the type needs it, empty
    function newCalibration(Cls, savedAxes) {
        const spec = Cls.calibrationSpecFor ? Cls.calibrationSpecFor(savedAxes || {}) : Cls.calibrationSpec;
        if (spec == null) {
            return null;
        }
        const cal = new wpd.Calibration(spec.dimensions);
        cal.labels = spec.labels;
        cal.labelPositions = spec.labelPositions;
        cal.maxPointCount = spec.maxPointCount;
        return cal;
    }

    // Axes from their saved form ({type, name, metadata, calibrationPoints,
    // ...settings}); null for an unknown type.
    function fromJSON(data) {
        const Cls = get(data.type);
        if (Cls == null) {
            return null;
        }
        const axes = new Cls();
        const cal = newCalibration(Cls, data);
        if (cal != null) {
            for (const p of data.calibrationPoints || []) {
                cal.addPoint(p.px, p.py, p.dx, p.dy, p.dz);
            }
            axes.calibrateWithSettings(cal, data, {});
        }
        axes.name = data.name;
        if (data.metadata !== undefined) {
            axes.setMetadata(data.metadata);
        }
        return axes;
    }

    // The saved form of axes (without file/page): type, name, settings,
    // metadata if any, calibration points.
    function toJSON(axes) {
        const data = {
            name: axes.name,
            type: typeNameOf(axes)
        };
        Object.assign(data, axes.getSettings());
        const metadata = axes.getMetadata();
        if (Object.keys(metadata).length > 0) {
            data.metadata = metadata;
        }
        if (axes.calibration != null && axes.constructor.calibrationSpec != null) {
            data.calibrationPoints = [];
            for (let i = 0; i < axes.calibration.getCount(); i++) {
                data.calibrationPoints.push(axes.calibration.getPoint(i));
            }
        }
        return data;
    }

    // Calibrate again after the calibration points moved (image edits);
    // `imageHeight`: the image's new height.
    function recalibrate(axes, imageHeight) {
        if (axes.calibration == null) {
            return true;
        }
        return axes.calibrateWithSettings(axes.calibration, axes.getSettings(), {
            imageHeight: imageHeight,
            recalibrate: true
        });
    }

    return {
        register: register,
        get: get,
        typeNameOf: typeNameOf,
        newCalibration: newCalibration,
        fromJSON: fromJSON,
        toJSON: toJSON,
        recalibrate: recalibrate
    };
})();
