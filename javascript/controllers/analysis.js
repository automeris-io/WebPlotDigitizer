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

// Find scale bar (Annotations sidebar): a solid scale bar in the shown
// (edited) image becomes map axes ("Scale") once its length is typed.
wpd.analysis = (function() {

    let _bar = null;

    function $(id) {
        return document.getElementById(id);
    }

    function t(id) {
        const el = document.getElementById('i18n-string-' + id);
        return el ? el.textContent : id;
    }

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

    function round(v) {
        return typeof v === 'number' && isFinite(v) ? parseFloat(v.toPrecision(6)) : v;
    }

    // ------------------------------------------------------------ scale bar

    function findScaleBar() {
        const bar = wpd.imageAnalysis.detectScaleBar(wpd.graphicsWidget.getImageData());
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
        findScaleBar: findScaleBar,
        applyScaleBar: applyScaleBar,
        cancelScaleBar: cancelScaleBar
    };
})();
