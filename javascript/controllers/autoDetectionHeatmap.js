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

// Heatmaps in Automatic Extraction: the color bar from two clicked ticks (or
// found: wpd.heatmapFinder.findColorBar) and their values (row, preview of the bar, status line), and the result of a
// run. Shown by wpd.algoManager when the Heatmap algorithm is chosen.
wpd.heatmapControls = (function() {
    function status(text, warn) {
        const $s = document.getElementById('heatmap-status');
        $s.textContent = text || '';
        $s.classList.toggle('heatmap-warning', !!warn);
        $s.hidden = !text;
    }

    // the bar's values row, its preview (the bar's colors from end to end)
    // and the status
    function showColorBar(algo) {
        const bar = algo.getColorBar();
        const $values = document.getElementById('heatmap-colorbar-values');
        const $preview = document.getElementById('heatmap-colorbar-preview');
        $values.hidden = bar == null;
        if (bar == null) {
            $preview.hidden = true;
            status('');
            return;
        }
        document.getElementById('heatmap-v1').value = bar.v1 == null || isNaN(bar.v1) ? '' : String(bar.v1);
        document.getElementById('heatmap-v2').value = bar.v2 == null || isNaN(bar.v2) ? '' : String(bar.v2);
        document.getElementById('heatmap-log').checked = bar.log;
        if (!Number.isFinite(bar.v1) || !Number.isFinite(bar.v2)) {
            $preview.hidden = true;
            status(wpd.gettext('heatmap-values'));
            return;
        }
        const imageData = wpd.graphicsWidget.getImageData();
        const geom = algo.readColorBar(imageData);
        if (geom == null) {
            $preview.hidden = true;
            status(wpd.gettext('heatmap-bar-not-found'), true);
            wpd.graphicsWidget.forceHandlerRepaint();
            return;
        }
        // the bar from its low end to its high end
        const [a, b] = geom.lut[0].value <= geom.lut[geom.lut.length - 1].value ? geom.ends : geom.ends.slice().reverse();
        const ctx = $preview.getContext('2d');
        const w = $preview.width,
            h = $preview.height;
        for (let i = 0; i < w; i++) {
            const f = (i + 0.5) / w;
            const x = Math.max(0, Math.min(imageData.width - 1, Math.floor(a.x + (b.x - a.x) * f))),
                y = Math.max(0, Math.min(imageData.height - 1, Math.floor(a.y + (b.y - a.y) * f)));
            const k = (y * imageData.width + x) * 4;
            ctx.fillStyle = `rgb(${imageData.data[k]},${imageData.data[k + 1]},${imageData.data[k + 2]})`;
            ctx.fillRect(i, 0, 1, h);
        }
        $preview.hidden = false;
        const lo = Math.min(geom.lut[0].value, geom.lut[geom.lut.length - 1].value),
            hi = Math.max(geom.lut[0].value, geom.lut[geom.lut.length - 1].value);
        const fmt = (v) => String(+v.toPrecision(3));
        $preview.title = fmt(lo) + ' – ' + fmt(hi);
        if (geom.ambiguous) {
            status(wpd.gettext('heatmap-ambiguous').replace('{lo}', fmt(geom.ambiguous[0])).replace('{hi}', fmt(geom.ambiguous[1])), true);
        } else {
            status(wpd.gettext('heatmap-bar-range').replace('{lo}', fmt(lo)).replace('{hi}', fmt(hi)));
        }
        wpd.graphicsWidget.forceHandlerRepaint();
    }

    function pickColorBar() {
        const algo = wpd.algoManager.getAutoDetectionData().algorithm;
        if (!(algo instanceof wpd.HeatmapAlgo)) {
            return;
        }
        status(wpd.gettext('heatmap-pick-1'));
        wpd.graphicsWidget.setRepainter(new wpd.DataPointsRepainter(wpd.algoManager.getAxes(), wpd.algoManager.getDataset()));
        wpd.graphicsWidget.setTool(new wpd.ColorBarTool(algo, (n) => {
            if (n === 1) {
                status(wpd.gettext('heatmap-pick-2'));
                return;
            }
            showColorBar(algo);
            const $v1 = document.getElementById('heatmap-v1');
            if ($v1.value === '') {
                $v1.focus();
            }
        }));
    }

    // the bar and its outermost labeled ticks found by themselves: the
    // ticks are set as if clicked, only the values are left to type
    function findColorBar() {
        const algo = wpd.algoManager.getAutoDetectionData().algorithm;
        if (!(algo instanceof wpd.HeatmapAlgo)) {
            return;
        }
        if (wpd.graphicsWidget.getActiveTool() instanceof wpd.ColorBarTool) {
            wpd.graphicsWidget.removeTool();
        }
        wpd.graphicsWidget.setRepainter(new wpd.DataPointsRepainter(wpd.algoManager.getAxes(), wpd.algoManager.getDataset()));
        const found = wpd.heatmapFinder.findColorBar(wpd.graphicsWidget.getImageData());
        if (found == null || found.p1 == null) {
            status(wpd.gettext('heatmap-find-none'), true);
            return;
        }
        const old = algo.getColorBar();
        algo.setColorBar({
            p1: found.p1,
            p2: found.p2,
            v1: old ? old.v1 : null,
            v2: old ? old.v2 : null,
            log: old ? old.log : false
        });
        showColorBar(algo);
        const $v1 = document.getElementById('heatmap-v1');
        if ($v1.value === '') {
            $v1.focus();
        }
    }

    function colorBarValuesChanged() {
        const algo = wpd.algoManager.getAutoDetectionData().algorithm;
        const bar = algo instanceof wpd.HeatmapAlgo ? algo.getColorBar() : null;
        if (bar == null) {
            return;
        }
        const num = (id) => {
            const v = document.getElementById(id).value.trim();
            return v === '' ? null : parseFloat(v);
        };
        algo.setColorBar(Object.assign({}, bar, {
            v1: num('heatmap-v1'),
            v2: num('heatmap-v2'),
            log: document.getElementById('heatmap-log').checked
        }));
        showColorBar(algo);
    }

    function showResult(algo) {
        const r = algo.lastResult;
        if (r == null) {
            return;
        }
        if (r.error) {
            status(wpd.gettext(r.error === 'no-bar' ? 'heatmap-need-bar' :
                r.error === 'bar-not-found' ? 'heatmap-bar-not-found' : 'heatmap-no-cells'), true);
            return;
        }
        const fmt = (v) => String(+v.toPrecision(3));
        let text = wpd.gettext('heatmap-cells').replace('{cells}', r.cells).replace('{rows}', r.rows).replace('{cols}', r.cols);
        if (r.ambiguous) {
            text += ' · ' + wpd.gettext('heatmap-ambiguous').replace('{lo}', fmt(r.ambiguous[0])).replace('{hi}', fmt(r.ambiguous[1]));
        }
        status(text, !!r.ambiguous);
    }

    return {
        showColorBar: showColorBar,
        pickColorBar: pickColorBar,
        findColorBar: findColorBar,
        colorBarValuesChanged: colorBarValuesChanged,
        showResult: showResult
    };
})();
