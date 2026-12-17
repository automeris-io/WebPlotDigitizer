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

wpd.AxesCalibrator = class {
    constructor(calibration, isEditing) {
        this._calibration = calibration;
        this._isEditing = isEditing;
    }
};

wpd.XYAxesCalibrator = class extends wpd.AxesCalibrator {
    static get typeString() {
        return "xy";
    }
    static get axesClass() {
        return wpd.XYAxes;
    }
    static get calibrationSpec() {
        return {
            dimensions: 2,
            labels: ['X1', 'X2', 'Y1', 'Y2'],
            labelPositions: ['N', 'N', 'E', 'E'],
            maxPointCount: 4
        };
    }
    get calibrateButtonId() {
        return "xy-axes-calibrate";
    }

    pickCorners() {
        let tool = new wpd.AxesCornersTool(this._calibration, this._isEditing);
        wpd.graphicsWidget.setTool(tool);
        wpd.sidebar.show("xy-axes-sidebar");
        if (this._isEditing) {
            let axes = wpd.tree.getActiveAxes();
            let prevCal = axes.calibration;
            if (prevCal.getCount() == 4) {
                document.getElementById('xy-axes-x1').value = prevCal.getPoint(0).dx;
                document.getElementById('xy-axes-x2').value = prevCal.getPoint(1).dx;
                document.getElementById('xy-axes-y1').value = prevCal.getPoint(2).dy;
                document.getElementById('xy-axes-y2').value = prevCal.getPoint(3).dy;
                const $xscale = document.getElementById('xy-axes-xscale');
                if (axes.isLogX()) {
                    $xscale.value = "log";
                } else if (axes.isDate(0)) {
                    $xscale.value = "date";
                } else {
                    $xscale.value = "linear";
                }
                const $yscale = document.getElementById('xy-axes-yscale');
                if (axes.isLogY()) {
                    $yscale.value = "log";
                } else if (axes.isDate(1)) {
                    $yscale.value = "date";
                } else {
                    $yscale.value = "linear";
                }
                document.getElementById('xy-axes-skip-rotation').checked = axes.noRotation();
            }
            this._calibration.breakAxes = axes;
        }
        if (this._calibration.getCount() < this._calibration.maxPointCount) {
            document.getElementById("xy-axes-calibrate").disabled = true;
        }
    }

    align() {
        let xmin = document.getElementById('xy-axes-x1').value;
        let xmax = document.getElementById('xy-axes-x2').value;
        let ymin = document.getElementById('xy-axes-y1').value;
        let ymax = document.getElementById('xy-axes-y2').value;
        const $xscale = document.getElementById('xy-axes-xscale');
        const $yscale = document.getElementById('xy-axes-yscale');
        let xlog = ($xscale.value === "log");
        let ylog = ($yscale.value === "log");
        let noRotation = document.getElementById('xy-axes-skip-rotation').checked;
        let axes = this._isEditing ? wpd.tree.getActiveAxes() : new wpd.XYAxes();

        // validate log scale values
        if ((xlog && (parseFloat(xmin) == 0 || parseFloat(xmax) == 0)) ||
            (ylog && (parseFloat(ymin) == 0 || parseFloat(ymax) == 0))) {
            wpd.messagePopup.show(wpd.gettext('calibration-invalid-log-inputs'),
                wpd.gettext('calibration-enter-valid-log'),
                wpd.alignAxes.getCornerValues);
            return false;
        }

        this._calibration.setDataAt(0, xmin, ymin);
        this._calibration.setDataAt(1, xmax, ymin);
        this._calibration.setDataAt(2, xmin, ymin);
        this._calibration.setDataAt(3, xmax, ymax);
        if (!axes.calibrate(this._calibration, xlog, ylog, noRotation)) {
            wpd.messagePopup.show(wpd.gettext('calibration-invalid-inputs'),
                wpd.gettext('calibration-enter-valid'),
                wpd.alignAxes.getCornerValues);
            return false;
        }

        if (!this._isEditing) {
            axes.name = wpd.alignAxes.chooseAxesName(wpd.XYAxes);
            let plot = wpd.appData.getPlotData();
            plot.addAxes(axes, wpd.appData.isMultipage());
            wpd.alignAxes.postProcessAxesAdd(axes);
        }
        return true;
    }
};

wpd.BarAxesCalibrator = class extends wpd.AxesCalibrator {
    static get typeString() {
        return "bar";
    }
    static get axesClass() {
        return wpd.BarAxes;
    }
    static get calibrationSpec() {
        return {
            dimensions: 2,
            labels: ['P1', 'P2'],
            labelPositions: ['S', 'S'],
            maxPointCount: 2
        };
    }
    get calibrateButtonId() {
        return "bar-axes-calibrate";
    }

    pickCorners() {
        let tool = new wpd.AxesCornersTool(this._calibration, this._isEditing);
        wpd.graphicsWidget.setTool(tool);
        wpd.sidebar.show("bar-axes-sidebar");
        if (this._isEditing) {
            let axes = wpd.tree.getActiveAxes();
            let prevCal = axes.calibration;
            if (prevCal.getCount() == 2) {
                document.getElementById('bar-axes-p1').value = prevCal.getPoint(0).dy;
                document.getElementById('bar-axes-p2').value = prevCal.getPoint(1).dy;
                const $scale = document.getElementById("bar-axes-scale");
                $scale.value = axes.isLog() ? "log" : "linear";
                document.getElementById('bar-axes-rotated').checked = axes.isRotated();
            }
        }
        document.getElementById('bar-axes-categories').value = this._isEditing ?
            wpd.BarExtractionAlgo.categoriesOf(wpd.tree.getActiveAxes()).join(', ') : '';
        if (this._calibration.getCount() < this._calibration.maxPointCount) {
            document.getElementById("bar-axes-calibrate").disabled = true;
        }
    }

    align() {
        let p1 = document.getElementById('bar-axes-p1').value;
        let p2 = document.getElementById('bar-axes-p2').value;
        const $scale = document.getElementById("bar-axes-scale");
        let isLogScale = ($scale.value == "log");
        let isRotated = document.getElementById('bar-axes-rotated').checked;
        let axes = this._isEditing ? wpd.tree.getActiveAxes() : new wpd.BarAxes();

        this._calibration.setDataAt(0, 0, p1);
        this._calibration.setDataAt(1, 0, p2);
        if (!axes.calibrate(this._calibration, isLogScale, isRotated)) {
            wpd.messagePopup.show(wpd.gettext('calibration-invalid-inputs'),
                wpd.gettext('calibration-enter-valid'),
                wpd.alignAxes.getCornerValues);
            return false;
        }
        // optional category names for the bars, in order (axes metadata)
        const categories = document.getElementById('bar-axes-categories').value.split(/[,;\n]/)
            .map(c => c.trim()).filter(c => c !== '');
        const meta = axes.getMetadata();
        if (categories.length) {
            meta.categories = categories;
        } else {
            delete meta.categories;
        }
        axes.setMetadata(meta);
        if (!this._isEditing) {
            axes.name = wpd.alignAxes.chooseAxesName(wpd.BarAxes);
            let plot = wpd.appData.getPlotData();
            plot.addAxes(axes, wpd.appData.isMultipage());
            wpd.alignAxes.postProcessAxesAdd(axes);
        }
        return true;
    }
};

wpd.PolarAxesCalibrator = class extends wpd.AxesCalibrator {
    static get typeString() {
        return "polar";
    }
    static get axesClass() {
        return wpd.PolarAxes;
    }
    static get calibrationSpec() {
        return {
            dimensions: 2,
            labels: ['Origin', 'P1', 'P2'],
            labelPositions: ['E', 'S', 'S'],
            maxPointCount: 3
        };
    }
    get calibrateButtonId() {
        return "polar-axes-calibrate";
    }

    pickCorners() {
        let tool = new wpd.AxesCornersTool(this._calibration, this._isEditing);
        wpd.graphicsWidget.setTool(tool);
        wpd.sidebar.show("polar-axes-sidebar");
        if (this._isEditing) {
            let axes = wpd.tree.getActiveAxes();
            let prevCal = axes.calibration;
            if (prevCal.getCount() == 3) {
                document.getElementById('polar-axes-r1').value = prevCal.getPoint(1).dx;
                document.getElementById('polar-axes-theta1').value = prevCal.getPoint(1).dy;
                document.getElementById('polar-axes-r2').value = prevCal.getPoint(2).dx;
                document.getElementById('polar-axes-theta2').value = prevCal.getPoint(2).dy;
                const $orientation = document.getElementById('polar-axes-angular-orientation');
                const $units = document.getElementById('polar-axes-angular-units');
                const $scale = document.getElementById('polar-axes-scale');
                $units.value = axes.isThetaDegrees() ? "degrees" : "radians";
                $orientation.value = axes.isThetaClockwise() ? "clockwise" : "anticlockwise";
                $scale.value = axes.isRadialLog() ? "log" : "linear";
            }
        }
        if (this._calibration.getCount() < this._calibration.maxPointCount) {
            document.getElementById("polar-axes-calibrate").disabled = true;
        }
    }

    align() {
        let r1 = parseFloat(document.getElementById('polar-axes-r1').value);
        let theta1 = parseFloat(document.getElementById('polar-axes-theta1').value);
        let r2 = parseFloat(document.getElementById('polar-axes-r2').value);
        let theta2 = parseFloat(document.getElementById('polar-axes-theta2').value);
        let angUnits = document.getElementById('polar-axes-angular-units').value;
        let orientation = document.getElementById('polar-axes-angular-orientation').value;
        let isClockwise = (orientation === "clockwise");
        let rscale = document.getElementById('polar-axes-scale').value;
        let isRLog = (rscale === "log");
        let axes = this._isEditing ? wpd.tree.getActiveAxes() : new wpd.PolarAxes();
        let isDegrees = (angUnits === "degrees");

        this._calibration.setDataAt(1, r1, theta1);
        this._calibration.setDataAt(2, r2, theta2);
        if (!axes.calibrate(this._calibration, isDegrees, isClockwise, isRLog)) {
            wpd.messagePopup.show(wpd.gettext('calibration-invalid-inputs'),
                wpd.gettext('calibration-enter-valid'),
                wpd.alignAxes.getCornerValues);
            return false;
        }
        if (!this._isEditing) {
            axes.name = wpd.alignAxes.chooseAxesName(wpd.PolarAxes);
            let plot = wpd.appData.getPlotData();
            plot.addAxes(axes, wpd.appData.isMultipage());
            wpd.alignAxes.postProcessAxesAdd(axes);
        }
        return true;
    }
};

wpd.TernaryAxesCalibrator = class extends wpd.AxesCalibrator {
    static get typeString() {
        return "ternary";
    }
    static get axesClass() {
        return wpd.TernaryAxes;
    }
    static get calibrationSpec() {
        return {
            dimensions: 2,
            labels: ['A', 'B', 'C'],
            labelPositions: ['S', 'S', 'E'],
            maxPointCount: 3
        };
    }
    get calibrateButtonId() {
        return "ternary-axes-calibrate";
    }

    pickCorners() {
        let tool = new wpd.AxesCornersTool(this._calibration, this._isEditing);
        wpd.graphicsWidget.setTool(tool);
        wpd.sidebar.show('ternary-axes-sidebar');
        if (this._isEditing) {
            let axes = wpd.tree.getActiveAxes();
            let prevCal = axes.calibration;
            if (prevCal.getCount() == 3) {
                const $range = document.getElementById('ternary-axes-scale');
                $range.value = axes.isRange100() ? "scale100" : "scale1";
                const $orient = document.getElementById('ternary-axes-normal');
                $orient.checked = axes.isNormalOrientation();
            }
        }
        if (this._calibration.getCount() < this._calibration.maxPointCount) {
            document.getElementById("ternary-axes-calibrate").disabled = true;
        }
    }

    align() {
        const $range = document.getElementById('ternary-axes-scale');
        const $orient = document.getElementById('ternary-axes-normal');
        let range100 = ($range.value == "scale100");
        let ternaryNormal = $orient.checked;
        let axes = this._isEditing ? wpd.tree.getActiveAxes() : new wpd.TernaryAxes();

        axes.calibrate(this._calibration, range100, ternaryNormal);
        if (!this._isEditing) {
            axes.name = wpd.alignAxes.chooseAxesName(wpd.TernaryAxes);
            let plot = wpd.appData.getPlotData();
            plot.addAxes(axes, wpd.appData.isMultipage());
            wpd.alignAxes.postProcessAxesAdd(axes);
        }

        return true;
    }
};

wpd.MapAxesCalibrator = class extends wpd.AxesCalibrator {
    static get typeString() {
        return "map";
    }
    static get axesClass() {
        return wpd.MapAxes;
    }
    static get calibrationSpec() {
        return {
            dimensions: 2,
            labels: ['P1', 'P2'],
            labelPositions: ['S', 'S'],
            maxPointCount: 2
        };
    }
    get calibrateButtonId() {
        return "map-axes-calibrate";
    }

    pickCorners() {
        var tool = new wpd.AxesCornersTool(this._calibration, this._isEditing);
        wpd.graphicsWidget.setTool(tool);
        wpd.sidebar.show("map-axes-sidebar");
        if (this._isEditing) {
            let axes = wpd.tree.getActiveAxes();
            let prevCal = axes.calibration;
            if (prevCal.getCount() == 2) {
                document.getElementById('map-axes-scale').value = axes.getScaleLength();
                document.getElementById('map-axes-units').value = axes.getUnits();
                const $origin = document.getElementById('map-axes-origin');
                $origin.value = axes.getOriginLocation() == "bottom-left" ? "bottom-left" : "top-left";
            }
        }
        if (this._calibration.getCount() < this._calibration.maxPointCount) {
            document.getElementById("map-axes-calibrate").disabled = true;
        }
    }

    align() {
        let scaleLength = parseFloat(document.getElementById('map-axes-scale').value);
        let scaleUnits = document.getElementById('map-axes-units').value;
        let originLocation = document.getElementById('map-axes-origin').value;
        let imageHeight = wpd.graphicsWidget.getImageSize().height;
        let axes = this._isEditing ? wpd.tree.getActiveAxes() : new wpd.MapAxes();

        axes.calibrate(this._calibration, scaleLength, scaleUnits, originLocation, imageHeight);
        if (!this._isEditing) {
            axes.name = wpd.alignAxes.chooseAxesName(wpd.MapAxes);
            let plot = wpd.appData.getPlotData();
            plot.addAxes(axes, wpd.appData.isMultipage());
            wpd.alignAxes.postProcessAxesAdd(axes);
        }
        return true;
    }
};

wpd.CircularChartRecorderCalibrator = class extends wpd.AxesCalibrator {
    static get typeString() {
        return "circular-chart-recorder";
    }
    static get axesClass() {
        return wpd.CircularChartRecorderAxes;
    }
    static get calibrationSpec() {
        return {
            dimensions: 2,
            labels: ['(T0,R0)', '(T0,R1)', '(T0,R2)', '(T1,R2)', '(T2,R2)'],
            labelPositions: ['S', 'S', 'S', 'S', 'S'],
            maxPointCount: 5
        };
    }
    get calibrateButtonId() {
        return "ccr-axes-calibrate";
    }

    pickCorners() {
        let tool = new wpd.AxesCornersTool(this._calibration, this._isEditing);
        wpd.graphicsWidget.setTool(tool);
        wpd.sidebar.show('ccr-axes-sidebar');
        if (this._isEditing) {
            const axes = wpd.tree.getActiveAxes();
            const prevCal = axes.calibration;
            if (prevCal.getCount() == 5) {
                document.getElementById('ccr-t0').value = prevCal.getPoint(0).dx;
                document.getElementById('ccr-r0').value = prevCal.getPoint(0).dy;
                const startTime = axes.getStartTime();
                const rotationTime = axes.getRotationTime();
                const rotationDirection = axes.getRotationDirection();
                if (startTime != null) {
                    document.getElementById('ccr-tstart').value = startTime;
                    document.getElementById('ccr-rotation-time').value = rotationTime;
                    document.getElementById('ccr-direction').value = rotationDirection;
                }
                document.getElementById('ccr-r2').value = prevCal.getPoint(2).dy;
            }
        }
        if (this._calibration.getCount() < this._calibration.maxPointCount) {
            document.getElementById("ccr-axes-calibrate").disabled = true;
        }
    }

    align() {
        const t0 = document.getElementById('ccr-t0').value;
        const r0 = parseFloat(document.getElementById('ccr-r0').value);
        const r2 = parseFloat(document.getElementById('ccr-r2').value);
        const tstart = document.getElementById('ccr-tstart').value;
        const rotationTime = document.getElementById('ccr-rotation-time').value;
        const rotationDirection = document.getElementById('ccr-direction').value;
        const axes = this._isEditing ? wpd.tree.getActiveAxes() : new wpd.CircularChartRecorderAxes();

        this._calibration.setDataAt(0, t0, r0);
        this._calibration.setDataAt(1, t0, 0);
        this._calibration.setDataAt(2, t0, r2);
        this._calibration.setDataAt(3, 0, r2);
        this._calibration.setDataAt(4, 0, r2);

        axes.calibrate(this._calibration, tstart, rotationTime, rotationDirection);
        if (!this._isEditing) {
            axes.name = wpd.alignAxes.chooseAxesName(wpd.CircularChartRecorderAxes);
            const plot = wpd.appData.getPlotData();
            plot.addAxes(axes, wpd.appData.isMultipage());
            wpd.alignAxes.postProcessAxesAdd(axes);
        }
        return true;
    }
};

wpd.PieAxesCalibrator = class extends wpd.AxesCalibrator {
    static get typeString() {
        return "pie";
    }
    static get axesClass() {
        return wpd.PieAxes;
    }
    static get calibrationSpec() {
        return {
            dimensions: 2,
            labels: ['Center', 'Start'],
            labelPositions: ['E', 'N'],
            maxPointCount: 2
        };
    }
    get calibrateButtonId() {
        return "pie-axes-calibrate";
    }

    pickCorners() {
        let tool = new wpd.AxesCornersTool(this._calibration, this._isEditing);
        wpd.graphicsWidget.setTool(tool);
        wpd.sidebar.show("pie-axes-sidebar");
        const $direction = document.getElementById('pie-axes-direction');
        const $categories = document.getElementById('pie-axes-categories');
        if (this._isEditing) {
            const axes = wpd.tree.getActiveAxes();
            $direction.value = axes.isClockwise() ? "clockwise" : "anticlockwise";
            $categories.value = wpd.BarExtractionAlgo.categoriesOf(axes).join(', ');
            this._calibration.pieShape = axes.getShape();
        } else {
            $direction.value = "clockwise";
            $categories.value = '';
            this._calibration.pieShape = null;
        }
        if (this._calibration.getCount() < this._calibration.maxPointCount) {
            document.getElementById("pie-axes-calibrate").disabled = true;
        }
    }

    // Detect Pie: the center, the shape (round, tilted, donut) and the start
    // on the rim (where a start was clicked, else at 12 o'clock)
    detect() {
        const cal = this._calibration;
        const hint = cal.getCount() > 0 ? {
            x: cal.getPoint(0).px,
            y: cal.getPoint(0).py
        } : null;
        const e = wpd.pieFinder.findDisc(wpd.graphicsWidget.getImageData(), {
            hint: hint
        });
        if (e == null) {
            wpd.messagePopup.show(wpd.gettext('pie-not-found'), wpd.gettext('pie-not-found-text'));
            return false;
        }
        cal.pieShape = {
            ratio: e.b / e.a,
            tilt: e.phi,
            inner: e.inner
        };
        let t = cal.getCount() >= 2 ? wpd.pieFinder.angleOf(e, cal.getPoint(1).px, cal.getPoint(1).py) : -Math.PI / 2;
        // on the wedge boundary there, if one is within a degree
        const wedges = wpd.pieFinder.wedges(wpd.graphicsWidget.getImageData(), e);
        for (const b of wedges.boundaries) {
            const d = Math.atan2(Math.sin(b - t), Math.cos(b - t));
            if (Math.abs(d) < Math.PI / 180 && wedges.boundaries.length > 1) {
                t = b;
                break;
            }
        }
        const start = wpd.pieFinder.pointAt(e, t, 1);
        if (cal.getCount() === 0) {
            cal.addPoint(e.cx, e.cy, 0, 0);
        } else {
            cal.changePointPx(0, e.cx, e.cy);
        }
        if (cal.getCount() === 1) {
            cal.addPoint(start.x, start.y, 0, 0);
        } else {
            cal.changePointPx(1, start.x, start.y);
        }
        cal.unselectAll();
        wpd.graphicsWidget.setTool(new wpd.AxesCornersTool(cal, true));
        wpd.graphicsWidget.forceHandlerRepaint();
        wpd.alignAxes.calibrationCompleted();
        return true;
    }

    align() {
        const isClockwise = document.getElementById('pie-axes-direction').value !== "anticlockwise";
        let axes = this._isEditing ? wpd.tree.getActiveAxes() : new wpd.PieAxes();
        if (!axes.calibrate(this._calibration, isClockwise, this._calibration.pieShape)) {
            wpd.messagePopup.show(wpd.gettext('calibration-invalid-inputs'),
                wpd.gettext('calibration-enter-valid'),
                wpd.alignAxes.getCornerValues);
            return false;
        }
        // optional wedge names, in order from the start
        const categories = document.getElementById('pie-axes-categories').value.split(/[,;\n]/)
            .map(c => c.trim()).filter(c => c !== '');
        const meta = axes.getMetadata();
        if (categories.length) {
            meta.categories = categories;
        } else {
            delete meta.categories;
        }
        axes.setMetadata(meta);
        if (!this._isEditing) {
            axes.name = wpd.alignAxes.chooseAxesName(wpd.PieAxes);
            let plot = wpd.appData.getPlotData();
            plot.addAxes(axes, wpd.appData.isMultipage());
            wpd.alignAxes.postProcessAxesAdd(axes);
        }
        return true;
    }
};

// A secondary Y axis for XY axes (charts with a right-hand Y scale): two
// clicks on the other Y axis with their values make a new XY axes that
// shares the primary's X calibration (its X1, X2 points and values, log or
// date, rotation setting). Datasets read off it by choosing it as their
// axes. (Editing it later is ordinary XY editing.)
wpd.XYSecondaryYCalibrator = class extends wpd.AxesCalibrator {
    static get typeString() {
        return "xy-secondary-y";
    }
    static get axesClass() {
        return wpd.XYAxes;
    }
    static get calibrationSpec() {
        return {
            dimensions: 2,
            labels: ['Y1', 'Y2'],
            labelPositions: ['W', 'W'],
            maxPointCount: 2
        };
    }
    get calibrateButtonId() {
        return "xy2-axes-calibrate";
    }

    setPrimary(axes) {
        this._primary = axes;
    }

    pickCorners() {
        wpd.graphicsWidget.setTool(new wpd.AxesCornersTool(this._calibration, false));
        wpd.sidebar.show("xy2-axes-sidebar");
        document.getElementById('xy2-axes-primary').textContent = this._primary ? this._primary.name : '';
        document.getElementById('xy2-axes-name').value = this._primary ?
            wpd.gettext('secondary-y-name').replace('{axes}', this._primary.name) : '';
        if (this._calibration.getCount() < this._calibration.maxPointCount) {
            document.getElementById("xy2-axes-calibrate").disabled = true;
        }
    }

    align() {
        const primary = this._primary;
        if (primary == null || primary.calibration == null || primary.calibration.getCount() < 4) {
            return false;
        }
        const ymin = document.getElementById('xy2-axes-y1').value;
        const ymax = document.getElementById('xy2-axes-y2').value;
        const ylog = document.getElementById('xy2-axes-yscale').value === 'log';
        if (ylog && (parseFloat(ymin) == 0 || parseFloat(ymax) == 0)) {
            wpd.messagePopup.show(wpd.gettext('calibration-invalid-log-inputs'),
                wpd.gettext('calibration-enter-valid-log'));
            return false;
        }
        // the primary's X points, then the new Y points
        const pc = primary.calibration;
        const cal = new wpd.Calibration(2);
        cal.labels = ['X1', 'X2', 'Y1', 'Y2'];
        cal.labelPositions = ['N', 'N', 'W', 'W'];
        cal.maxPointCount = 4;
        const x1 = pc.getPoint(0),
            x2 = pc.getPoint(1);
        const y1 = this._calibration.getPoint(0),
            y2 = this._calibration.getPoint(1);
        cal.addPoint(x1.px, x1.py, x1.dx, ymin);
        cal.addPoint(x2.px, x2.py, x2.dx, ymin);
        cal.addPoint(y1.px, y1.py, x1.dx, ymin);
        cal.addPoint(y2.px, y2.py, x1.dx, ymax);
        const axes = new wpd.XYAxes();
        if (!axes.calibrate(cal, primary.isLogX(), ylog, primary.noRotation())) {
            wpd.messagePopup.show(wpd.gettext('calibration-invalid-inputs'),
                wpd.gettext('calibration-enter-valid'));
            return false;
        }
        const name = document.getElementById('xy2-axes-name').value.trim();
        const plotData = wpd.appData.getPlotData();
        axes.name = name !== '' && plotData.getAxesNames().indexOf(name) < 0 ? name :
            wpd.alignAxes.chooseAxesName(wpd.XYAxes);
        axes.setMetadata(Object.assign({}, axes.getMetadata(), {
            secondaryOf: primary.name
        }));
        plotData.addAxes(axes, wpd.appData.isMultipage());
        wpd.alignAxes.postProcessAxesAdd(axes, true);
        return true;
    }
};

// Radar (spider) charts: the center, the end of the first spoke, the number
// of spokes (Detect Spokes counts them), direction, the values at the center
// and the tips, optional per-spoke ranges and names
wpd.RadarAxesCalibrator = class extends wpd.AxesCalibrator {
    static get typeString() {
        return "radar";
    }
    static get axesClass() {
        return wpd.RadarAxes;
    }
    static get calibrationSpec() {
        return {
            dimensions: 2,
            labels: ['Center', 'Tip'],
            labelPositions: ['E', 'N'],
            maxPointCount: 2
        };
    }
    get calibrateButtonId() {
        return "radar-axes-calibrate";
    }

    pickCorners() {
        wpd.graphicsWidget.setTool(new wpd.AxesCornersTool(this._calibration, this._isEditing));
        wpd.sidebar.show("radar-axes-sidebar");
        const $ = (id) => document.getElementById(id);
        if (this._isEditing) {
            const axes = wpd.tree.getActiveAxes();
            const o = axes.getOptions();
            $('radar-axes-spokes').value = o.spokes;
            $('radar-axes-direction').value = o.clockwise ? "clockwise" : "anticlockwise";
            $('radar-axes-min').value = o.min;
            $('radar-axes-max').value = o.max;
            $('radar-axes-ranges').value = wpd.RadarAxes.formatRanges(o.ranges);
            $('radar-axes-categories').value = wpd.BarExtractionAlgo.categoriesOf(axes).join(', ');
        } else {
            $('radar-axes-spokes').value = 5;
            $('radar-axes-direction').value = "clockwise";
            $('radar-axes-min').value = 0;
            $('radar-axes-max').value = 100;
            $('radar-axes-ranges').value = '';
            $('radar-axes-categories').value = '';
        }
        $('radar-axes-status').textContent = '';
        this.optionsChanged();
        if (this._calibration.getCount() < this._calibration.maxPointCount) {
            $("radar-axes-calibrate").disabled = true;
        }
    }

    readOptions() {
        const $ = (id) => document.getElementById(id);
        return {
            spokes: parseInt($('radar-axes-spokes').value, 10),
            clockwise: $('radar-axes-direction').value !== "anticlockwise",
            min: parseFloat($('radar-axes-min').value),
            max: parseFloat($('radar-axes-max').value),
            ranges: wpd.RadarAxes.parseRanges($('radar-axes-ranges').value)
        };
    }

    // the spokes drawn while calibrating follow the fields
    optionsChanged() {
        const o = this.readOptions();
        this._calibration.radarOptions = {
            spokes: o.spokes >= 3 ? o.spokes : 5,
            clockwise: o.clockwise,
            min: Number.isFinite(o.min) ? o.min : 0,
            max: Number.isFinite(o.max) && o.max !== o.min ? o.max : (Number.isFinite(o.min) ? o.min + 1 : 1),
            ranges: o.ranges
        };
        wpd.graphicsWidget.forceHandlerRepaint();
    }

    // Detect Spokes: their number, the center moved to where the spokes
    // meet and the tip onto the first spoke's line and the outer ring
    // (needs the center and the tip)
    detectSpokes() {
        const cal = this._calibration;
        const $status = document.getElementById('radar-axes-status');
        if (cal.getCount() < 2) {
            $status.textContent = wpd.gettext('radar-click-first');
            return false;
        }
        const c = cal.getPoint(0),
            t = cal.getPoint(1);
        const res = wpd.radarFinder.spokes(wpd.graphicsWidget.getImageData(), c.px, c.py, t.px, t.py);
        if (res == null) {
            $status.textContent = wpd.gettext('radar-no-spokes');
            return false;
        }
        // the center where the spokes meet, the end on the first spoke's
        // line (on the outer ring when there is one)
        cal.changePointPx(0, res.center.x, res.center.y);
        cal.changePointPx(1, res.center.x + res.radius * Math.cos(res.start), res.center.y + res.radius * Math.sin(res.start));
        document.getElementById('radar-axes-spokes').value = res.count;
        $status.textContent = wpd.gettext('radar-spokes-found').replace('{n}', res.count);
        this.optionsChanged();
        return true;
    }

    align() {
        const o = this.readOptions();
        const axes = this._isEditing ? wpd.tree.getActiveAxes() : new wpd.RadarAxes();
        if (!axes.calibrate(this._calibration, o)) {
            wpd.messagePopup.show(wpd.gettext('calibration-invalid-inputs'),
                wpd.gettext('calibration-enter-valid'),
                wpd.alignAxes.getCornerValues);
            return false;
        }
        const categories = document.getElementById('radar-axes-categories').value.split(/[,;\n]/)
            .map(c => c.trim()).filter(c => c !== '');
        const meta = axes.getMetadata();
        if (categories.length) {
            meta.categories = categories;
        } else {
            delete meta.categories;
        }
        axes.setMetadata(meta);
        if (!this._isEditing) {
            axes.name = wpd.alignAxes.chooseAxesName(wpd.RadarAxes);
            const plot = wpd.appData.getPlotData();
            plot.addAxes(axes, wpd.appData.isMultipage());
            wpd.alignAxes.postProcessAxesAdd(axes);
        }
        return true;
    }
};

// A break in an XY axes' X or Y axis (a broken axis): two labeled ticks of
// the other part and their values. The parts meet halfway between their
// nearest ticks; each reads with its own scale (wpd.XYAxes addBreak).
wpd.XYBreakCalibrator = class extends wpd.AxesCalibrator {
    static get typeString() {
        return "xy-break";
    }
    static get axesClass() {
        return wpd.XYAxes;
    }
    static get calibrationSpec() {
        return {
            dimensions: 2,
            labels: ['P1', 'P2'],
            labelPositions: ['W', 'W'],
            maxPointCount: 2
        };
    }
    get calibrateButtonId() {
        return "xy-break-apply";
    }

    setAxes(axes) {
        this._axes = axes;
    }

    pickCorners() {
        wpd.graphicsWidget.setTool(new wpd.AxesCornersTool(this._calibration, false));
        wpd.sidebar.show("xy-break-sidebar");
        document.getElementById('xy-break-v1').value = '';
        document.getElementById('xy-break-v2').value = '';
        this.showBreaks();
        if (this._calibration.getCount() < this._calibration.maxPointCount) {
            document.getElementById("xy-break-apply").disabled = true;
        }
    }

    // the breaks the axes has, and Remove Breaks
    showBreaks() {
        const br = this._axes ? this._axes.getBreaks() : {
            x: [],
            y: []
        };
        const n = br.x.length + br.y.length;
        const $list = document.getElementById('xy-break-list');
        $list.textContent = n === 0 ? '' : wpd.gettext('axis-breaks-count').replace('{x}', br.x.length).replace('{y}', br.y.length);
        document.getElementById('xy-break-remove').hidden = n === 0;
    }

    removeBreaks() {
        if (this._axes == null) {
            return;
        }
        this._axes.setBreaks({
            x: [],
            y: []
        });
        this.showBreaks();
        wpd.graphicsWidget.forceHandlerRepaint();
    }

    align() {
        const axes = this._axes;
        if (axes == null || this._calibration.getCount() < 2) {
            return false;
        }
        const axis = document.getElementById('xy-break-axis').value === 'x' ? 'x' : 'y';
        const p1 = this._calibration.getPoint(0),
            p2 = this._calibration.getPoint(1);
        const ok = axes.addBreak(axis, {
            p1: {
                x: p1.px,
                y: p1.py
            },
            p2: {
                x: p2.px,
                y: p2.py
            },
            v1: document.getElementById('xy-break-v1').value.trim(),
            v2: document.getElementById('xy-break-v2').value.trim()
        });
        if (!ok) {
            wpd.messagePopup.show(wpd.gettext('axis-break-invalid'), wpd.gettext('axis-break-invalid-text'));
            return false;
        }
        return true;
    }
};
