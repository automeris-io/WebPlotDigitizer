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

// Analysis tools in the Annotations sidebar: intensity profile along a
// line, statistics of a region, particle analysis, marker counts and scale
// bar detection. They work on the shown (edited) image and the selected
// annotation; results open in a popup as a table that can be copied or
// exported, in physical units when the image has a scale (map axes).
wpd.analysis = (function() {

    const A = () => wpd.imageAnalysis;
    let _result = null; // {kind, title, tables, plot, outlines}
    let _options = {
        width: 1,
        channel: 'l',
        polarity: 'dark',
        threshold: '',
        minArea: 10,
        excludeEdges: true
    };
    let _bar = null;

    function $(id) {
        return document.getElementById(id);
    }

    function t(id) {
        const el = document.getElementById('i18n-string-' + id);
        return el ? el.textContent : id;
    }

    function selected() {
        const i = wpd.annotations.getSelected();
        return i >= 0 ? wpd.annotations.getObjects()[i] : null;
    }

    function isLine(o) {
        return o != null && o.type === 'line';
    }

    function isRegion(o) {
        return o != null && (o.type === 'rect' || o.type === 'ellipse' || o.type === 'polygon');
    }

    // ------------------------------------------------------------ scale

    // {pxPerUnit, unit} of the image's scale, or null
    function scale() {
        let axes = [];
        try {
            axes = wpd.annotations.scaleAxes();
        } catch (e) {
            axes = [];
        }
        if (axes.length === 0) {
            return null;
        }
        const a = axes[axes.length - 1];
        const p0 = a.calibration.getPoint(0),
            p1 = a.calibration.getPoint(1);
        const px = Math.hypot(p1.px - p0.px, p1.py - p0.py);
        if (!(px > 0) || !(a.getScaleLength() > 0)) {
            return null;
        }
        return {
            pxPerUnit: px / a.getScaleLength(),
            unit: a.getUnits() || ''
        };
    }

    function lengthUnit(s) {
        return s ? s.unit : 'px';
    }

    function areaUnit(s) {
        return s ? s.unit + '²' : 'px²';
    }

    function len(v, s) {
        return s ? v / s.pxPerUnit : v;
    }

    function area(v, s) {
        return s ? v / (s.pxPerUnit * s.pxPerUnit) : v;
    }

    function round(v) {
        return typeof v === 'number' && isFinite(v) ? parseFloat(v.toPrecision(6)) : v;
    }

    // ------------------------------------------------------------ regions

    function outlineOf(o) {
        if (o.type === 'ellipse') {
            const pts = [];
            for (let k = 0; k < 180; k++) {
                const a = k / 180 * 2 * Math.PI;
                pts.push([o.c[0] + o.a[0] * Math.cos(a) + o.b[0] * Math.sin(a),
                    o.c[1] + o.a[1] * Math.cos(a) + o.b[1] * Math.sin(a)
                ]);
            }
            return pts;
        }
        return o.p;
    }

    function image() {
        return wpd.graphicsWidget.getImageData();
    }

    // ------------------------------------------------------------ analyses

    function computeProfile(o, img, opts) {
        const s = scale();
        const res = A().profile(img, o.p, opts);
        return {
            kind: 'profile',
            title: t('analysis-profile'),
            plot: {
                x: res.distance.map(d => len(d, s)),
                y: res.value,
                xLabel: t('analysis-distance') + ' (' + lengthUnit(s) + ')',
                yLabel: t('analysis-intensity')
            },
            tables: [{
                name: 'profile',
                headers: [t('analysis-distance') + ' (' + lengthUnit(s) + ')', t('analysis-intensity')],
                rows: res.distance.map((d, k) => [round(len(d, s)), round(res.value[k])])
            }]
        };
    }

    function computeStats(o, img, opts) {
        const s = scale();
        const pts = outlineOf(o);
        const region = A().polygonRegion(pts, img.width, img.height);
        const st = A().regionStats(img, region, opts.channel);
        const geom = o.type === 'ellipse' ? A().ellipseGeometry(o.a, o.b) : {
            area: A().polygonArea(pts),
            perimeter: A().polylineLength(pts, true)
        };
        return {
            kind: 'stats',
            title: t('analysis-stats'),
            tables: [{
                name: 'region',
                headers: [t('analysis-quantity'), t('analysis-value')],
                rows: [
                    [t('analysis-area') + ' (' + areaUnit(s) + ')', round(area(geom.area, s))],
                    [t('analysis-perimeter') + ' (' + lengthUnit(s) + ')', round(len(geom.perimeter, s))],
                    [t('analysis-pixels'), st.count],
                    [t('analysis-mean'), round(st.mean)],
                    [t('analysis-sd'), round(st.sd)],
                    [t('analysis-min'), round(st.min)],
                    [t('analysis-max'), round(st.max)],
                    [t('analysis-integrated') + ' (' + areaUnit(s) + ')', round(area(st.sum, s))]
                ]
            }]
        };
    }

    function computeParticles(o, img, opts) {
        const s = scale();
        const region = isRegion(o) ? A().polygonRegion(outlineOf(o), img.width, img.height) : null;
        const threshold = opts.threshold === '' || opts.threshold == null ? null : parseFloat(opts.threshold);
        const res = A().analyzeParticles(img, {
            channel: opts.channel,
            polarity: opts.polarity,
            threshold: isFinite(threshold) ? threshold : null,
            minArea: Math.max(1, parseFloat(opts.minArea) || 1),
            excludeEdges: !!opts.excludeEdges,
            region: region
        });
        const L = lengthUnit(s),
            AU = areaUnit(s);
        const rows = res.particles.map((p, k) => [k + 1, round(area(p.area, s)), round(len(p.perimeter, s)),
            round(p.circularity), round(len(p.diameter, s)), round(len(p.feretMax, s)),
            round(len(p.feretMin, s)), round(p.cx), round(p.cy)
        ]);
        const areas = res.particles.map(p => area(p.area, s));
        const mean = areas.length ? areas.reduce((a, b) => a + b, 0) / areas.length : 0;
        return {
            kind: 'particles',
            title: t('analysis-particles'),
            threshold: res.threshold,
            summary: res.particles.length + ' ' + t('analysis-found') + (areas.length ?
                ', ' + t('analysis-mean-area') + ' ' + round(mean) + ' ' + AU : ''),
            outlines: res.particles.map(p => p.outline),
            tables: [{
                name: 'particles',
                headers: ['#', t('analysis-area') + ' (' + AU + ')', t('analysis-perimeter') + ' (' + L + ')',
                    t('analysis-circularity'), t('analysis-diameter') + ' (' + L + ')',
                    t('analysis-feret-max') + ' (' + L + ')', t('analysis-feret-min') + ' (' + L + ')',
                    'x (px)', 'y (px)'
                ],
                rows: rows
            }]
        };
    }

    // Numbered markers by color: each color is a category.
    function computeCounts(objects) {
        const markers = objects.filter(o => o.type === 'callout' && !o.hidden);
        const byColor = new Map();
        for (const m of markers) {
            byColor.set(m.color, (byColor.get(m.color) || 0) + 1);
        }
        return {
            kind: 'counts',
            title: t('analysis-counts'),
            summary: markers.length + ' ' + t('analysis-markers'),
            tables: [{
                name: 'counts',
                headers: [t('analysis-category'), t('analysis-count')],
                rows: Array.from(byColor.entries()).map(([c, n]) => [c, n])
            }, {
                name: 'markers',
                headers: [t('analysis-label'), t('analysis-category'), 'x (px)', 'y (px)'],
                rows: markers.map(m => [m.text, m.color, round(m.at[0]), round(m.at[1])])
            }]
        };
    }

    // Every object of the image with its position, size, length, area and
    // angle (in the image's units when it has a scale).
    function computeObjects(objects, s) {
        const M = wpd.annotationModel;
        const pathLength = pts => {
            let l = 0;
            for (let k = 1; k < pts.length; k++) {
                l += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
            }
            return l;
        };
        const shoelace = pts => {
            let a = 0;
            for (let k = 0; k < pts.length; k++) {
                const p = pts[k],
                    q = pts[(k + 1) % pts.length];
                a += p[0] * q[1] - q[0] * p[1];
            }
            return Math.abs(a) / 2;
        };
        const closed = pts => pts.concat([pts[0]]);
        const rows = objects.map((o, k) => {
            const b = M.bounds(o);
            let length = '',
                perimeter = '',
                areaV = '',
                angle = '';
            if (o.type === 'line' || o.type === 'bracket') {
                const [p0, p1] = o.p;
                length = len(Math.hypot(p1[0] - p0[0], p1[1] - p0[1]), s);
                angle = round(Math.atan2(p0[1] - p1[1], p1[0] - p0[0]) * 180 / Math.PI);
            } else if (o.type === 'path') {
                const pts = M.samplePath(o, 24);
                if (o.closed && pts.length > 2) {
                    perimeter = len(pathLength(closed(pts)), s);
                    areaV = area(shoelace(pts), s);
                } else {
                    length = len(pathLength(pts), s);
                }
            } else if (o.type === 'rect' || o.type === 'polygon') {
                perimeter = len(pathLength(closed(o.p)), s);
                areaV = area(shoelace(o.p), s);
            } else if (o.type === 'ellipse') {
                perimeter = len(pathLength(closed(outlineOf(o))), s);
                areaV = area(Math.PI * Math.abs(o.a[0] * o.b[1] - o.a[1] * o.b[0]), s);
            } else if (o.type === 'scalebar') {
                length = o.length;
            }
            const label = wpd.annotations.objectLabel(o);
            const type = wpd.annotations.objectType(o);
            return [k + 1, type, label === type ? '' : label, round(len(b.x + b.width / 2, s)),
                round(len(b.y + b.height / 2, s)), round(len(b.width, s)), round(len(b.height, s)),
                round(length), round(perimeter), round(areaV), angle
            ];
        });
        const L = lengthUnit(s),
            A = areaUnit(s);
        return {
            kind: 'objects',
            title: t('analysis-objects'),
            summary: objects.length + ' ' + t('analysis-objects-count') + (s ? '' : ' · ' + t('analysis-no-scale')),
            tables: [{
                name: 'objects',
                headers: ['#', t('analysis-type'), t('analysis-label'), `x (${L})`, `y (${L})`,
                    `${t('analysis-width')} (${L})`, `${t('analysis-height')} (${L})`, `${t('analysis-length')} (${L})`,
                    `${t('analysis-perimeter')} (${L})`, `${t('analysis-area')} (${A})`, `${t('analysis-angle')} (°)`
                ],
                rows: rows
            }]
        };
    }

    // ------------------------------------------------------------ UI

    function updateButtons() {
        if ($('analysis-profile') == null) {
            return;
        }
        const o = selected();
        $('analysis-profile').disabled = !isLine(o);
        $('analysis-stats').disabled = !isRegion(o);
    }

    function run(kind) {
        const img = image();
        const o = selected();
        let res;
        if (kind === 'profile') {
            if (!isLine(o)) {
                return;
            }
            res = computeProfile(o, img, _options);
        } else if (kind === 'stats') {
            if (!isRegion(o)) {
                return;
            }
            res = computeStats(o, img, _options);
        } else if (kind === 'particles') {
            res = computeParticles(o, img, _options);
        } else if (kind === 'counts') {
            res = computeCounts(wpd.annotations.getObjects());
        } else if (kind === 'objects') {
            res = computeObjects(wpd.annotations.getObjects(), scale());
        }
        _result = res;
        show();
        return res;
    }

    // an option in the popup changed
    function rerun() {
        readOptions();
        if (_result) {
            run(_result.kind);
        }
    }

    function readOptions() {
        if ($('analysis-width') == null) {
            return;
        }
        _options.width = Math.max(1, parseInt($('analysis-width').value, 10) || 1);
        _options.channel = $('analysis-channel').value;
        _options.polarity = $('analysis-polarity').value;
        _options.threshold = $('analysis-threshold').value;
        _options.minArea = $('analysis-min-area').value;
        _options.excludeEdges = $('analysis-exclude-edges').checked;
    }

    function show() {
        const r = _result;
        $('analysis-title').textContent = r.title;
        const opt = (id, kinds) => {
            $(id).style.display = kinds.indexOf(r.kind) >= 0 ? '' : 'none';
        };
        opt('analysis-row-channel', ['profile', 'stats', 'particles']);
        opt('analysis-row-width', ['profile']);
        opt('analysis-row-particles', ['particles']);
        opt('analysis-outline', ['particles']);
        $('analysis-width').value = _options.width;
        $('analysis-channel').value = _options.channel;
        $('analysis-polarity').value = _options.polarity;
        $('analysis-threshold').value = _options.threshold;
        $('analysis-threshold').placeholder = r.threshold != null ? String(r.threshold) : '';
        $('analysis-min-area').value = _options.minArea;
        $('analysis-exclude-edges').checked = !!_options.excludeEdges;
        $('analysis-summary').textContent = r.summary || '';
        $('analysis-plot').innerHTML = r.plot ? plotSVG(r.plot) : '';
        $('analysis-tables').innerHTML = r.tables.map(tableHTML).join('');
        $('analysis-outline').disabled = !(r.outlines && r.outlines.length);
        wpd.popup.show('analysis-popup');
    }

    function esc(v) {
        return String(v == null ? '' : v).replace(/[&<>"]/g, c => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;'
        } [c]));
    }

    function tableHTML(table) {
        const head = '<tr>' + table.headers.map(h => '<th>' + esc(h) + '</th>').join('') + '</tr>';
        // 4 significant digits on screen; exports keep 6
        const show = v => typeof v === 'number' && isFinite(v) && !Number.isInteger(v) ?
            parseFloat(v.toPrecision(4)) : v;
        const body = table.rows.map(r => '<tr>' + r.map(v => '<td>' + esc(show(v)) + '</td>').join('') + '</tr>')
            .join('');
        return '<table class="analysis-table" data-name="' + esc(table.name) + '">' + head + body + '</table>';
    }

    // A small line plot with min/max labels on both axes.
    function plotSVG(p) {
        const W = 520,
            H = 170,
            L = 56,
            R = 8,
            T = 8,
            B = 34;
        if (p.x.length < 2) {
            return '';
        }
        const xmin = p.x[0],
            xmax = p.x[p.x.length - 1];
        let ymin = Math.min.apply(null, p.y),
            ymax = Math.max.apply(null, p.y);
        if (ymax === ymin) {
            ymax = ymin + 1;
        }
        const sx = v => L + (v - xmin) / (xmax - xmin || 1) * (W - L - R);
        const sy = v => T + (ymax - v) / (ymax - ymin) * (H - T - B);
        const pts = p.x.map((x, k) => sx(x).toFixed(1) + ',' + sy(p.y[k]).toFixed(1)).join(' ');
        const label = (x, y, text, anchor) => '<text x="' + x + '" y="' + y + '" text-anchor="' + anchor + '">' +
            esc(typeof text === 'number' ? parseFloat(text.toPrecision(4)) : text) + '</text>';
        return '<svg class="analysis-plot" viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '">' +
            '<rect x="' + L + '" y="' + T + '" width="' + (W - L - R) + '" height="' + (H - T - B) +
            '" fill="none" stroke="#999"/>' +
            '<polyline points="' + pts + '" fill="none" stroke="#1f77b4" stroke-width="1.5"/>' +
            label(L - 4, T + 10, round(ymax), 'end') + label(L - 4, H - B, round(ymin), 'end') +
            label(L, H - B + 14, round(xmin), 'start') + label(W - R, H - B + 14, round(xmax), 'end') +
            label((L + W - R) / 2, H - 4, p.xLabel, 'middle') + '</svg>';
    }

    function close() {
        wpd.popup.close('analysis-popup');
    }

    function tables() {
        return _result ? _result.tables : [];
    }

    function toCSV(table) {
        const cell = v => {
            const s = String(v == null ? '' : v);
            return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
        };
        return [table.headers].concat(table.rows).map(r => r.map(cell).join(',')).join('\n') + '\n';
    }

    function exportAs(format) {
        if (!_result) {
            return;
        }
        if (format === 'csv') {
            for (const table of _result.tables) {
                wpd.download.csv(toCSV(table), table.name + '.csv');
            }
        } else {
            wpd.tableExport.download(format, _result.tables, 'wpd_' + _result.kind);
        }
    }

    function copy() {
        if (!_result || !navigator.clipboard) {
            return;
        }
        const text = _result.tables.map(tb => [tb.headers].concat(tb.rows).map(r => r.join('\t')).join('\n'))
            .join('\n\n');
        return navigator.clipboard.writeText(text);
    }

    // Draw the particle outlines as polygon annotations (one undo step).
    function addOutlines() {
        if (!_result || !_result.outlines) {
            return;
        }
        const before = JSON.parse(JSON.stringify(wpd.annotations.getObjects()));
        const st = wpd.annotations.getStyle();
        const objects = before.slice();
        for (const loop of _result.outlines) {
            // fewer vertices: every other one is enough for display
            const p = loop.length > 40 ? loop.filter((v, k) => k % 2 === 0) : loop;
            objects.push(wpd.annotationModel.create('polygon', {
                p: p.map(([x, y]) => [round(x), round(y)])
            }, {
                color: st.color,
                width: 1,
                fill: null,
                dash: false
            }));
        }
        wpd.annotations.setObjects(objects);
        wpd.annotations.commit(before);
        close();
    }

    // ------------------------------------------------------------ scale bar

    function findScaleBar() {
        const bar = A().detectScaleBar(image());
        _bar = bar;
        if (bar == null) {
            wpd.messagePopup.show(t('analysis-scalebar'), t('analysis-no-scalebar'));
            return null;
        }
        $('scalebar-found-info').textContent = round(bar.length).toFixed(1) + ' px';
        const s = scale();
        $('scalebar-found-units').value = s ? s.unit : ($('scalebar-found-units').value || 'µm');
        $('scalebar-found-length').value = '';
        // show where it is
        wpd.annotations.showDraft({
            type: 'rect',
            color: '#00a0ff',
            width: 2,
            dash: true,
            p: [
                [bar.x0 - 3, bar.y - bar.thickness / 2 - 3],
                [bar.x1 + 3, bar.y - bar.thickness / 2 - 3],
                [bar.x1 + 3, bar.y + bar.thickness / 2 + 3],
                [bar.x0 - 3, bar.y + bar.thickness / 2 + 3]
            ]
        });
        wpd.popup.show('scalebar-found-popup');
        $('scalebar-found-length').focus();
        return bar;
    }

    // Make map axes ("Scale") from the found bar and the typed length.
    function applyScaleBar() {
        const length = parseFloat($('scalebar-found-length').value);
        const unit = $('scalebar-found-units').value.trim();
        if (_bar == null || !(length > 0)) {
            return;
        }
        const cal = new wpd.Calibration(2);
        cal.labels = ['P1', 'P2'];
        cal.addPoint(_bar.x0, _bar.y, 0, 0);
        cal.addPoint(_bar.x1, _bar.y, 0, 0);
        const axes = new wpd.MapAxes();
        axes.calibrate(cal, length, unit, 'top-left', wpd.graphicsWidget.getImageSize().height);
        axes.name = wpd.alignAxes.chooseAxesName(wpd.MapAxes);
        wpd.appData.getPlotData().addAxes(axes, wpd.appData.isMultipage());
        wpd.alignAxes.postProcessAxesAdd(axes, true);
        cancelScaleBar();
        wpd.tree.refresh();
        wpd.tree.selectPath('/' + wpd.gettext('annotations'));
        return axes;
    }

    function cancelScaleBar() {
        wpd.annotations.showDraft(null);
        wpd.popup.close('scalebar-found-popup');
    }

    return {
        scale: scale,
        computeProfile: computeProfile,
        computeStats: computeStats,
        computeParticles: computeParticles,
        computeCounts: computeCounts,
        computeObjects: computeObjects,
        updateButtons: updateButtons,
        run: run,
        rerun: rerun,
        close: close,
        tables: tables,
        toCSV: toCSV,
        exportAs: exportAs,
        copy: copy,
        addOutlines: addOutlines,
        findScaleBar: findScaleBar,
        applyScaleBar: applyScaleBar,
        cancelScaleBar: cancelScaleBar
    };
})();
