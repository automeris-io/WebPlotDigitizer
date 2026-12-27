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

// Calibrators: the sidebar of an axes type while its points are placed, and
// Align (axes from the points and the values typed). The form-based ones
// declare their fields instead of reading them one by one:
//   sidebarId, fieldPrefix: the sidebar and the prefix of its field ids
//   pointFields: per calibration point its [x, y] data values: a field
//     name, a number, or null (the point is left as it is); editing fills
//     each field from the first point that uses it, or the point editFrom
//     names for it ({name: point index})
//   editValues(axes): the other fields for editing an axes ({name: value})
//   onShow(axes): more set-up once the sidebar is shown (axes: when editing)
wpd.AxesCalibrator = class {
    constructor(calibration, isEditing) {
        this._calibration = calibration;
        this._isEditing = isEditing;
    }

    get pointFields() {
        return [];
    }

    get editFrom() {
        return {};
    }

    editValues(axes) {
        return {};
    }

    onShow(axes) {}

    // calibration point k was placed or moved
    pointPlaced(k) {}

    pickCorners() {
        wpd.graphicsWidget.setTool(new wpd.AxesCornersTool(this._calibration, this._isEditing));
        wpd.sidebar.show(this.sidebarId);
        const axes = this._isEditing ? wpd.tree.getActiveAxes() : null;
        if (axes != null && axes.calibration.getCount() === this._calibration.maxPointCount) {
            const values = {};
            const from = this.editFrom;
            this.pointFields.forEach((xy, k) => {
                (xy || []).forEach((f, c) => {
                    if (typeof f === 'string' && !(f in values) && (from[f] == null || from[f] === k)) {
                        values[f] = c === 0 ? axes.calibration.getPoint(k).dx : axes.calibration.getPoint(k).dy;
                    }
                });
            });
            wpd.dom.writeFields(this.fieldPrefix, Object.assign(values, this.editValues(axes)));
        }
        this.onShow(axes);
        if (this._calibration.getCount() < this._calibration.maxPointCount) {
            wpd.dom.byId(this.calibrateButtonId).disabled = true;
        }
    }

    // the fields' values, {name: value}
    readFields(names) {
        return wpd.dom.readFields(this.fieldPrefix, names);
    }

    // the calibration points' data values from the point fields (values:
    // the fields read, parsed as the axes need them)
    setPointData(values) {
        const v = (f) => typeof f === 'string' ? values[f] : f;
        this.pointFields.forEach((xy, k) => {
            if (xy != null) {
                this._calibration.setDataAt(k, v(xy[0]), v(xy[1]));
            }
        });
    }

    // the axes being edited, or new axes of this type
    axesToCalibrate() {
        return this._isEditing ? wpd.tree.getActiveAxes() : new this.constructor.axesClass();
    }

    // after calibrating: the message when it failed, else new axes added
    finish(axes, ok) {
        if (!ok) {
            wpd.messagePopup.show(wpd.gettext('calibration-invalid-inputs'),
                wpd.gettext('calibration-enter-valid'),
                wpd.alignAxes.getCornerValues);
            return false;
        }
        if (!this._isEditing) {
            axes.name = wpd.alignAxes.chooseAxesName(this.constructor.axesClass);
            wpd.alignAxes.addAxes(axes);
        }
        return true;
    }

    // optional names of the bars, wedges or spokes, in order (axes metadata
    // categories), from a list typed in a field
    setCategories(axes, text) {
        const categories = wpd.dom.listOf(text);
        const meta = axes.getMetadata();
        if (categories.length) {
            meta.categories = categories;
        } else {
            delete meta.categories;
        }
        axes.setMetadata(meta);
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
        return wpd.XYAxes.calibrationSpec;
    }
    get calibrateButtonId() {
        return "xy-axes-calibrate";
    }
    get sidebarId() {
        return "xy-axes-sidebar";
    }
    get fieldPrefix() {
        return "xy-axes-";
    }
    // X1, X2 on the X axis; Y1, Y2 on the Y axis
    get pointFields() {
        return [
            ['x1', 'y1'],
            ['x2', 'y1'],
            ['x1', 'y1'],
            ['x2', 'y2']
        ];
    }
    // Y1's value as typed for the Y1 point
    get editFrom() {
        return {
            y1: 2
        };
    }

    editValues(axes) {
        const scale = (log, k) => log ? "log" : axes.isDate(k) ? "date" : "linear";
        return {
            xscale: scale(axes.isLogX(), 0),
            yscale: scale(axes.isLogY(), 1),
            'skip-rotation': axes.noRotation()
        };
    }

    onShow(axes) {
        if (axes != null) {
            this._calibration.breakAxes = axes;
        }
        wpd.tickLabelFill.start(this.fieldPrefix, ['x1', 'x2', 'y1', 'y2'], this._isEditing);
    }

    // the value of X1, X2 (label below) or Y1, Y2 (label left) read from its
    // tick label, unless the scale is dates
    pointPlaced(k) {
        const field = ['x1', 'x2', 'y1', 'y2'][k];
        const scale = wpd.dom.readFields(this.fieldPrefix, [k < 2 ? 'xscale' : 'yscale']);
        if (field == null || Object.values(scale)[0] === 'date') {
            return;
        }
        const p = this._calibration.getPoint(k);
        wpd.tickLabelFill.fill(this.fieldPrefix, field, p.px, p.py, k < 2 ? 'below' : 'left');
    }

    align() {
        const f = this.readFields(['x1', 'x2', 'y1', 'y2', 'xscale', 'yscale', 'skip-rotation']);
        const xlog = f.xscale === "log",
            ylog = f.yscale === "log";
        const axes = this.axesToCalibrate();

        // validate log scale values
        if ((xlog && (parseFloat(f.x1) == 0 || parseFloat(f.x2) == 0)) ||
            (ylog && (parseFloat(f.y1) == 0 || parseFloat(f.y2) == 0))) {
            wpd.messagePopup.show(wpd.gettext('calibration-invalid-log-inputs'),
                wpd.gettext('calibration-enter-valid-log'),
                wpd.alignAxes.getCornerValues);
            return false;
        }

        this.setPointData(f);
        return this.finish(axes, axes.calibrate(this._calibration, xlog, ylog, f['skip-rotation']));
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
        return wpd.BarAxes.calibrationSpec;
    }
    get calibrateButtonId() {
        return "bar-axes-calibrate";
    }
    get sidebarId() {
        return "bar-axes-sidebar";
    }
    get fieldPrefix() {
        return "bar-axes-";
    }
    get pointFields() {
        return [
            [0, 'p1'],
            [0, 'p2']
        ];
    }

    editValues(axes) {
        return {
            scale: axes.isLog() ? "log" : "linear",
            rotated: axes.isRotated()
        };
    }

    onShow(axes) {
        wpd.dom.writeFields(this.fieldPrefix, {
            categories: axes != null ? wpd.BarExtractionAlgo.categoriesOf(axes).join(', ') : ''
        });
    }

    align() {
        const f = this.readFields(['p1', 'p2', 'scale', 'rotated', 'categories']);
        const axes = this.axesToCalibrate();
        this.setPointData(f);
        if (!axes.calibrate(this._calibration, f.scale == "log", f.rotated)) {
            return this.finish(axes, false);
        }
        this.setCategories(axes, f.categories);
        return this.finish(axes, true);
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
        return wpd.PolarAxes.calibrationSpec;
    }
    get calibrateButtonId() {
        return "polar-axes-calibrate";
    }
    get sidebarId() {
        return "polar-axes-sidebar";
    }
    get fieldPrefix() {
        return "polar-axes-";
    }
    // the origin, then two points with their radius and angle
    get pointFields() {
        return [null, ['r1', 'theta1'],
            ['r2', 'theta2']
        ];
    }

    editValues(axes) {
        return {
            'angular-units': axes.isThetaDegrees() ? "degrees" : "radians",
            'angular-orientation': axes.isThetaClockwise() ? "clockwise" : "anticlockwise",
            scale: axes.isRadialLog() ? "log" : "linear"
        };
    }

    // the origin at the center of the grid's circles (wpd.polarFinder);
    // the other points are still clicked
    detect() {
        const cal = this._calibration;
        const res = wpd.polarFinder.detect(wpd.graphicsWidget.getImageData());
        if (res == null) {
            wpd.messagePopup.show(wpd.gettext('polar-not-found'), wpd.gettext('polar-not-found-text'));
            return false;
        }
        if (cal.getCount() === 0) {
            cal.addPoint(res.center.x, res.center.y, 0, 0);
        } else {
            cal.changePointPx(0, res.center.x, res.center.y);
        }
        cal.unselectAll();
        cal.selectPoint(0);
        const done = cal.getCount() === cal.maxPointCount;
        const tool = new wpd.AxesCornersTool(cal, done);
        if (!done) {
            // go on with P1, P2
            tool.pointCount = cal.getCount();
        }
        wpd.graphicsWidget.setTool(tool);
        wpd.graphicsWidget.forceHandlerRepaint();
        wpd.graphicsWidget.updateZoomToImagePosn(res.center.x, res.center.y);
        return true;
    }

    align() {
        const f = this.readFields(['r1', 'theta1', 'r2', 'theta2', 'angular-units', 'angular-orientation', 'scale']);
        for (const k of ['r1', 'theta1', 'r2', 'theta2']) {
            f[k] = parseFloat(f[k]);
        }
        const axes = this.axesToCalibrate();
        this.setPointData(f);
        return this.finish(axes, axes.calibrate(this._calibration, f['angular-units'] === "degrees",
            f['angular-orientation'] === "clockwise", f.scale === "log"));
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
        return wpd.TernaryAxes.calibrationSpec;
    }
    get calibrateButtonId() {
        return "ternary-axes-calibrate";
    }
    get sidebarId() {
        return "ternary-axes-sidebar";
    }
    get fieldPrefix() {
        return "ternary-axes-";
    }

    editValues(axes) {
        return {
            scale: axes.isRange100() ? "scale100" : "scale1",
            normal: axes.isNormalOrientation()
        };
    }

    align() {
        const f = this.readFields(['scale', 'normal']);
        const axes = this.axesToCalibrate();
        axes.calibrate(this._calibration, f.scale == "scale100", f.normal);
        return this.finish(axes, true);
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
        return wpd.MapAxes.calibrationSpec;
    }
    get calibrateButtonId() {
        return "map-axes-calibrate";
    }
    get sidebarId() {
        return "map-axes-sidebar";
    }
    get fieldPrefix() {
        return "map-axes-";
    }

    _projectionId() {
        const $sel = wpd.dom.byId('map-axes-projection');
        return $sel != null ? $sel.value : 'scale-bar';
    }

    editValues(axes) {
        if (axes != null && axes.isProjected && axes.isProjected()) {
            return {};
        }
        return {
            scale: axes.getScaleLength(),
            units: axes.getUnits(),
            origin: axes.getOriginLocation() == "bottom-left" ? "bottom-left" : "top-left"
        };
    }

    onShow(axes) {
        this._params = {};
        this._gcpValues = [];
        const $sel = wpd.dom.byId('map-axes-projection');
        if ($sel == null) {
            return;
        }
        if (axes != null && axes.isProjected && axes.isProjected()) {
            const projId = axes.getProjection();
            $sel.value = projId;
            this._params = axes.getProjectionParams();
            const $units = wpd.dom.byId('map-axes-geo-units');
            if ($units != null && axes.getUnits()) {
                $units.value = axes.getUnits();
            }
            for (let i = 0; i < this._calibration.getCount(); i++) {
                const p = this._calibration.getPoint(i);
                this._gcpValues.push({
                    lon: p.dx != null ? String(p.dx) : '',
                    lat: p.dy != null ? String(p.dy) : ''
                });
            }
            this._syncCalibrationSpec(projId, Math.max(this._calibration.getCount(),
                wpd.mapProjections.getMeta(projId).minPoints));
            this._renderSidebar(projId);
            this.updatePreview();
        } else {
            $sel.value = 'scale-bar';
            const $units = wpd.dom.byId('map-axes-geo-units');
            if ($units != null) {
                $units.value = 'km';
            }
            const $showGrat = wpd.dom.byId('map-axes-show-graticule');
            if ($showGrat != null) {
                $showGrat.checked = true;
            }
            this._syncCalibrationSpec('scale-bar', 2);
            this._renderSidebar('scale-bar');
            this._clearPreview();
        }
    }

    _syncCalibrationSpec(projId, count) {
        const cal = this._calibration;
        const labels = [];
        const positions = [];
        for (let i = 0; i < count; i++) {
            labels.push('P' + (i + 1));
            positions.push('S');
        }
        while (cal.getCount() > count) {
            cal.removePoint(cal.getCount() - 1);
        }
        cal.labels = labels;
        cal.labelPositions = positions;
        cal.maxPointCount = count;
        while (this._gcpValues.length < count) {
            this._gcpValues.push({
                lon: '',
                lat: ''
            });
        }
        if (this._gcpValues.length > count) {
            this._gcpValues.length = count;
        }
    }

    _reattachTool() {
        const cal = this._calibration;
        const done = cal.getCount() >= cal.maxPointCount;
        const tool = new wpd.AxesCornersTool(cal, done);
        if (!done) {
            tool.pointCount = cal.getCount();
            tool.isCapturingCorners = true;
        }
        wpd.graphicsWidget.setTool(tool);
        wpd.graphicsWidget.forceHandlerRepaint();
    }

    projectionChanged(forcedId) {
        const $sel = wpd.dom.byId('map-axes-projection');
        if ($sel == null) {
            return;
        }
        if (forcedId != null) {
            $sel.value = forcedId;
        }
        const projId = $sel.value;
        const meta = wpd.mapProjections.getMeta(projId);
        if (meta == null) {
            return;
        }
        this._params = wpd.mapProjections.defaultParams(projId);
        const targetCount = projId === 'scale-bar' ? 2 : Math.max(meta.defaultPoints, this._calibration.getCount());
        this._syncCalibrationSpec(projId, targetCount);
        this._renderSidebar(projId);
        this._reattachTool();
        if (projId === 'scale-bar') {
            this._clearPreview();
            const $btn = wpd.dom.byId(this.calibrateButtonId);
            if ($btn) {
                $btn.disabled = this._calibration.getCount() < 2;
            }
        } else {
            this.updatePreview();
        }
    }

    openGallery() {
        if (wpd.mapProjectionDiagrams) {
            wpd.mapProjectionDiagrams.openGallery(this._projectionId(), (projId) => {
                this.projectionChanged(projId);
            });
        }
    }

    _decodeText(html) {
        const $t = document.createElement('textarea');
        $t.innerHTML = html;
        return $t.value;
    }

    _renderDiagram(projId) {
        const $box = wpd.dom.byId('map-axes-diagram');
        const $desc = wpd.dom.byId('map-axes-proj-desc');
        if ($box != null && wpd.mapProjectionDiagrams) {
            $box.innerHTML = wpd.mapProjectionDiagrams.renderSvg(projId, this._params, {
                width: 224,
                height: 92,
                showPoints: true
            });
        }
        if ($desc != null) {
            $desc.textContent = this._decodeText(wpd.gettext('map-proj-hint-' + projId));
        }
    }

    _renderParams(projId) {
        const $wrap = wpd.dom.byId('map-axes-params-wrap');
        const $table = wpd.dom.byId('map-axes-params-table');
        if ($wrap == null || $table == null) {
            return;
        }
        const meta = wpd.mapProjections.getMeta(projId);
        const params = meta ? meta.params : [];
        $wrap.hidden = params.length === 0;
        $table.innerHTML = '';
        for (const spec of params) {
            const $tr = document.createElement('tr');
            const $tdL = document.createElement('td');
            $tdL.textContent = wpd.gettext('map-param-' + spec.key);
            const $tdV = document.createElement('td');
            let $in;
            if (spec.type === 'select') {
                $in = document.createElement('select');
                for (const opt of spec.options) {
                    const $o = document.createElement('option');
                    $o.value = opt;
                    $o.textContent = wpd.gettext('map-hemi-' + opt);
                    $in.appendChild($o);
                }
                $in.value = this._params[spec.key] != null ? this._params[spec.key] : spec.default;
                $in.onchange = () => this._onParamInput(projId, spec.key, $in.value);
            } else {
                $in = document.createElement('input');
                $in.type = 'number';
                $in.step = 'any';
                if (spec.min != null) $in.min = String(spec.min);
                if (spec.max != null) $in.max = String(spec.max);
                $in.value = this._params[spec.key] != null ? String(this._params[spec.key]) : String(spec.default);
                $in.oninput = () => this._onParamInput(projId, spec.key, $in.value);
            }
            $in.id = 'map-axes-param-' + spec.key;
            $tdV.appendChild($in);
            $tr.appendChild($tdL);
            $tr.appendChild($tdV);
            $table.appendChild($tr);
        }
    }

    _onParamInput(projId, key, rawVal) {
        if (key === 'hemisphere') {
            this._params[key] = rawVal;
        } else {
            const num = parseFloat(rawVal);
            if (Number.isFinite(num)) {
                this._params[key] = num;
                if (projId === 'utm' && key === 'utmZone') {
                    const z = Math.max(1, Math.min(60, Math.round(num)));
                    const lon0 = (z - 1) * 6 - 180 + 3;
                    this._params.lon0 = lon0;
                    const $lon0 = wpd.dom.byId('map-axes-param-lon0');
                    if ($lon0) {
                        $lon0.value = String(lon0);
                    }
                }
            }
        }
        this._renderDiagram(projId);
        this.updatePreview();
    }

    estimateParams() {
        const projId = this._projectionId();
        if (projId === 'scale-bar') {
            return;
        }
        const pts = [];
        for (const row of this._gcpValues) {
            const lon = wpd.mapProjections.parseCoordinate(row.lon, 'lon');
            const lat = wpd.mapProjections.parseCoordinate(row.lat, 'lat');
            if (Number.isFinite(lon) && Number.isFinite(lat)) {
                pts.push({
                    lon: lon,
                    lat: lat
                });
            }
        }
        if (pts.length === 0) {
            return;
        }
        this._params = wpd.mapProjections.estimateParams(projId, pts);
        this._renderParams(projId);
        this._renderDiagram(projId);
        this.updatePreview();
    }

    _renderGcpRows(projId) {
        const $body = wpd.dom.byId('map-axes-gcp-body');
        if ($body == null) {
            return;
        }
        const meta = wpd.mapProjections.getMeta(projId);
        const minPts = meta ? meta.minPoints : 2;
        const cal = this._calibration;
        const n = cal.maxPointCount;
        $body.innerHTML = '';

        for (let i = 0; i < n; i++) {
            const row = this._gcpValues[i] || {
                lon: '',
                lat: ''
            };
            this._gcpValues[i] = row;
            const placed = i < cal.getCount();
            const selected = placed && cal.isPointSelected(i);

            const $tr = document.createElement('tr');
            const $tdB = document.createElement('td');
            const $badge = document.createElement('button');
            $badge.type = 'button';
            $badge.className = 'map-gcp-badge' + (placed ? ' placed' : '') + (selected ? ' selected' : '');
            $badge.textContent = 'P' + (i + 1);
            $badge.onclick = () => this._focusPoint(i);
            $tdB.appendChild($badge);

            const $tdLon = document.createElement('td');
            const $inLon = document.createElement('input');
            $inLon.type = 'text';
            $inLon.className = 'map-gcp-input';
            $inLon.id = 'map-axes-gcp-lon-' + i;
            $inLon.placeholder = '0';
            $inLon.value = row.lon;
            $inLon.oninput = () => {
                this._gcpValues[i].lon = $inLon.value;
                this._validateGcpInput($inLon, 'lon');
                this.updatePreview();
            };
            this._validateGcpInput($inLon, 'lon');
            $tdLon.appendChild($inLon);

            const $tdLat = document.createElement('td');
            const $inLat = document.createElement('input');
            $inLat.type = 'text';
            $inLat.className = 'map-gcp-input';
            $inLat.id = 'map-axes-gcp-lat-' + i;
            $inLat.placeholder = '0';
            $inLat.value = row.lat;
            $inLat.oninput = () => {
                this._gcpValues[i].lat = $inLat.value;
                this._validateGcpInput($inLat, 'lat');
                this.updatePreview();
            };
            this._validateGcpInput($inLat, 'lat');
            $tdLat.appendChild($inLat);

            const $tdDel = document.createElement('td');
            if (n > minPts) {
                const $del = document.createElement('button');
                $del.type = 'button';
                $del.className = 'map-gcp-del';
                $del.innerHTML = '&times;';
                $del.onclick = () => this.removePoint(i);
                $tdDel.appendChild($del);
            }

            $tr.appendChild($tdB);
            $tr.appendChild($tdLon);
            $tr.appendChild($tdLat);
            $tr.appendChild($tdDel);
            $body.appendChild($tr);
        }
    }

    _validateGcpInput($el, axis) {
        const v = $el.value.trim();
        if (v === '') {
            $el.classList.remove('invalid');
            return;
        }
        const parsed = wpd.mapProjections.parseCoordinate(v, axis);
        $el.classList.toggle('invalid', !Number.isFinite(parsed));
    }

    _refreshBadges() {
        const $body = wpd.dom.byId('map-axes-gcp-body');
        if ($body == null) {
            return;
        }
        const cal = this._calibration;
        const badges = $body.querySelectorAll('.map-gcp-badge');
        badges.forEach(($b, i) => {
            const placed = i < cal.getCount();
            const sel = placed && cal.isPointSelected(i);
            $b.classList.toggle('placed', placed);
            $b.classList.toggle('selected', sel);
        });
    }

    _focusPoint(index) {
        const cal = this._calibration;
        if (index < cal.getCount()) {
            cal.unselectAll();
            cal.selectPoint(index);
            const pt = cal.getPoint(index);
            wpd.graphicsWidget.updateZoomToImagePosn(pt.px, pt.py);
            wpd.graphicsWidget.forceHandlerRepaint();
            this._refreshBadges();
        }
    }

    addPoint() {
        const projId = this._projectionId();
        if (projId === 'scale-bar') {
            return;
        }
        this._syncCalibrationSpec(projId, this._calibration.maxPointCount + 1);
        this._renderGcpRows(projId);
        this._reattachTool();
        this.updatePreview();
    }

    removePoint(index) {
        const projId = this._projectionId();
        const meta = wpd.mapProjections.getMeta(projId);
        if (meta == null || this._calibration.maxPointCount <= meta.minPoints) {
            return;
        }
        if (index < this._calibration.getCount()) {
            this._calibration.removePoint(index);
        }
        this._gcpValues.splice(index, 1);
        this._syncCalibrationSpec(projId, this._calibration.maxPointCount - 1);
        this._renderGcpRows(projId);
        this._reattachTool();
        this.updatePreview();
    }

    _renderSidebar(projId) {
        const isScaleBar = projId === 'scale-bar';
        const $sb = wpd.dom.byId('map-axes-scalebar-section');
        const $pr = wpd.dom.byId('map-axes-projected-section');
        if ($sb) $sb.hidden = !isScaleBar;
        if ($pr) $pr.hidden = isScaleBar;
        this._renderDiagram(projId);
        if (!isScaleBar) {
            this._renderParams(projId);
            this._renderGcpRows(projId);
        }
    }

    _clearPreview() {
        delete this._calibration.mapPreviewAxes;
        delete this._calibration.showMapGraticule;
        const $status = wpd.dom.byId('map-axes-fit-status');
        if ($status) {
            $status.textContent = '';
            $status.className = 'map-fit-status';
        }
    }

    pointPlaced() {
        const projId = this._projectionId();
        if (projId === 'scale-bar') {
            return;
        }
        this._refreshBadges();
        this.updatePreview();
    }

    updatePreview() {
        const projId = this._projectionId();
        if (projId === 'scale-bar') {
            this._clearPreview();
            return;
        }
        const meta = wpd.mapProjections.getMeta(projId);
        const cal = this._calibration;
        const $status = wpd.dom.byId('map-axes-fit-status');
        const $btn = wpd.dom.byId(this.calibrateButtonId);
        const $showGrat = wpd.dom.byId('map-axes-show-graticule');
        cal.showMapGraticule = $showGrat == null ? true : $showGrat.checked;

        if (cal.getCount() < meta.minPoints) {
            delete cal.mapPreviewAxes;
            if ($btn) $btn.disabled = true;
            if ($status) {
                $status.textContent = wpd.gettext('map-fit-need-points')
                    .replace('{n}', String(meta.minPoints - cal.getCount()));
                $status.className = 'map-fit-status';
            }
            wpd.graphicsWidget.forceHandlerRepaint();
            return;
        }

        // Build a temporary calibration with all placed points that have valid Lon/Lat
        const tempCal = new wpd.Calibration(2);
        let allValid = true;
        for (let i = 0; i < cal.getCount(); i++) {
            const p = cal.getPoint(i);
            const row = this._gcpValues[i] || {
                lon: '',
                lat: ''
            };
            const lon = wpd.mapProjections.parseCoordinate(row.lon, 'lon');
            const lat = wpd.mapProjections.parseCoordinate(row.lat, 'lat');
            if (!Number.isFinite(lon) || !Number.isFinite(lat)) {
                allValid = false;
                break;
            }
            tempCal.addPoint(p.px, p.py, lon, lat);
        }

        if (!allValid) {
            delete cal.mapPreviewAxes;
            if ($btn) $btn.disabled = false;
            if ($status) {
                $status.textContent = wpd.gettext('map-fit-need-coords');
                $status.className = 'map-fit-status';
            }
            wpd.graphicsWidget.forceHandlerRepaint();
            return;
        }

        const $units = wpd.dom.byId('map-axes-geo-units');
        const units = $units ? $units.value : 'km';
        const preview = new wpd.MapAxes();
        const ok = preview.calibrateProjected(tempCal, projId, this._params, units);
        if (!ok) {
            delete cal.mapPreviewAxes;
            if ($btn) $btn.disabled = false;
            if ($status) {
                $status.textContent = wpd.gettext('map-fit-invalid');
                $status.className = 'map-fit-status fit-error';
            }
            wpd.graphicsWidget.forceHandlerRepaint();
            return;
        }

        cal.mapPreviewAxes = preview;
        if ($btn) $btn.disabled = false;
        const rms = preview.getFitRmsErrorPx();
        if ($status) {
            if (rms > 8) {
                $status.textContent = wpd.gettext('map-fit-warn').replace('{rms}', rms.toFixed(2));
                $status.className = 'map-fit-status fit-warn';
            } else {
                $status.textContent = wpd.gettext('map-fit-ok').replace('{rms}', rms.toFixed(2));
                $status.className = 'map-fit-status fit-ok';
            }
        }
        wpd.graphicsWidget.forceHandlerRepaint();
    }

    align() {
        const projId = this._projectionId();
        delete this._calibration.mapPreviewAxes;
        delete this._calibration.showMapGraticule;

        if (projId === 'scale-bar') {
            const f = this.readFields(['scale', 'units', 'origin']);
            const axes = this.axesToCalibrate();
            axes.calibrate(this._calibration, parseFloat(f.scale), f.units, f.origin,
                wpd.graphicsWidget.getImageSize().height);
            return this.finish(axes, true);
        }

        const meta = wpd.mapProjections.getMeta(projId);
        const cal = this._calibration;
        const axes = this.axesToCalibrate();
        if (meta == null || cal.getCount() < meta.minPoints) {
            return this.finish(axes, false);
        }
        // Trim any unclicked trailing point slots before saving
        if (cal.maxPointCount > cal.getCount()) {
            this._syncCalibrationSpec(projId, cal.getCount());
        }
        for (let i = 0; i < cal.getCount(); i++) {
            const row = this._gcpValues[i] || {
                lon: '',
                lat: ''
            };
            const lon = wpd.mapProjections.parseCoordinate(row.lon, 'lon');
            const lat = wpd.mapProjections.parseCoordinate(row.lat, 'lat');
            if (!Number.isFinite(lon) || !Number.isFinite(lat)) {
                return this.finish(axes, false);
            }
            cal.setDataAt(i, lon, lat);
        }
        const $units = wpd.dom.byId('map-axes-geo-units');
        const units = $units ? $units.value : 'km';
        const ok = axes.calibrateProjected(cal, projId, this._params, units);
        return this.finish(axes, ok);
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
        return wpd.CircularChartRecorderAxes.calibrationSpec;
    }
    get calibrateButtonId() {
        return "ccr-axes-calibrate";
    }
    get sidebarId() {
        return "ccr-axes-sidebar";
    }
    get fieldPrefix() {
        return "ccr-";
    }
    get pointFields() {
        return [
            ['t0', 'r0'],
            ['t0', 0],
            ['t0', 'r2'],
            [0, 'r2'],
            [0, 'r2']
        ];
    }

    editValues(axes) {
        if (axes.getStartTime() == null) {
            return {};
        }
        return {
            tstart: axes.getStartTime(),
            'rotation-time': axes.getRotationTime(),
            direction: axes.getRotationDirection()
        };
    }

    align() {
        const f = this.readFields(['t0', 'r0', 'r2', 'tstart', 'rotation-time', 'direction']);
        f.r0 = parseFloat(f.r0);
        f.r2 = parseFloat(f.r2);
        const axes = this.axesToCalibrate();
        this.setPointData(f);
        axes.calibrate(this._calibration, f.tstart, f['rotation-time'], f.direction);
        return this.finish(axes, true);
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
        return wpd.PieAxes.calibrationSpec;
    }
    get calibrateButtonId() {
        return "pie-axes-calibrate";
    }

    pickCorners() {
        const tool = new wpd.AxesCornersTool(this._calibration, this._isEditing);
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
        const axes = this._isEditing ? wpd.tree.getActiveAxes() : new wpd.PieAxes();
        if (!axes.calibrate(this._calibration, isClockwise, this._calibration.pieShape)) {
            return this.finish(axes, false);
        }
        // optional wedge names, in order from the start
        this.setCategories(axes, wpd.dom.byId('pie-axes-categories').value);
        return this.finish(axes, true);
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
        wpd.alignAxes.addAxes(axes, true);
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
        return wpd.RadarAxes.calibrationSpec;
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
            return this.finish(axes, false);
        }
        this.setCategories(axes, wpd.dom.byId('radar-axes-categories').value);
        return this.finish(axes, true);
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
