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

// Move everything placed on an image (calibration points, data points,
// measurements and masks) through a geometric image edit, so that it stays on
// the same features of the picture. `map` is a function (x, y) -> {x, y} in
// continuous pixel coordinates (see wpd.imagePipeline).
//
// objects = {
//     axes: [], datasets: [], measurements: [],
//     detectionData: [wpd.AutoDetectionData], gridData: wpd.GridDetectionData | null
// }
wpd.imageTransform = (function() {

    // Re-run an axes' calibration after its calibration points moved.
    // `imageHeight` is the new image height (map axes measure from a corner).
    function recalibrate(axes, imageHeight) {
        const cal = axes.calibration;
        if (cal == null) {
            return true; // image axes: nothing to do
        }
        if (axes instanceof wpd.XYAxes) {
            return axes.calibrate(cal, axes.isLogX(), axes.isLogY(), axes.noRotation());
        }
        if (axes instanceof wpd.BarAxes) {
            return axes.calibrate(cal, axes.isLog(), axes.isRotated());
        }
        if (axes instanceof wpd.PolarAxes) {
            return axes.calibrate(cal, axes.isThetaDegrees(), axes.isThetaClockwise(),
                axes.isRadialLog());
        }
        if (axes instanceof wpd.TernaryAxes) {
            return axes.calibrate(cal, axes.isRange100(), axes.isNormalOrientation());
        }
        if (axes instanceof wpd.MapAxes) {
            return axes.calibrate(cal, axes.getScaleLength(), axes.getUnits(),
                axes.getOriginLocation(), imageHeight);
        }
        if (axes instanceof wpd.PieAxes) {
            return axes.calibrate(cal, axes.isClockwise(), axes.getShape());
        }
        if (axes instanceof wpd.RadarAxes) {
            return axes.calibrate(cal, axes.getOptions());
        }
        if (axes instanceof wpd.CircularChartRecorderAxes) {
            return axes.calibrate(cal, axes.getStartTime(), axes.getRotationTime(),
                axes.getRotationDirection());
        }
        return true;
    }

    // a pie's tilt, axis ratio and direction through an edit (rotations
    // turn the tilt, flips reverse the direction)
    function movePieShape(axes, map) {
        const e = axes.getEllipse();
        if (e == null) {
            return;
        }
        const c = map(e.cx, e.cy);
        const major = map(e.cx + e.a * Math.cos(e.phi), e.cy + e.a * Math.sin(e.phi));
        const minor = map(e.cx - e.b * Math.sin(e.phi), e.cy + e.b * Math.cos(e.phi));
        const ux = major.x - c.x,
            uy = major.y - c.y,
            vx = minor.x - c.x,
            vy = minor.y - c.y;
        const lu = Math.hypot(ux, uy),
            lv = Math.hypot(vx, vy);
        if (!(lu > 0 && lv > 0)) {
            return;
        }
        const shape = axes.getShape();
        if (lv <= lu) {
            shape.ratio = lv / lu;
            shape.tilt = Math.atan2(uy, ux);
        } else {
            shape.ratio = lu / lv;
            shape.tilt = Math.atan2(vy, vx);
        }
        axes.setShape(shape);
        if (ux * vy - uy * vx < 0) {
            axes.setClockwise(!axes.isClockwise());
        }
    }

    function movePoints(objects, map) {
        for (const axes of objects.axes || []) {
            const cal = axes.calibration;
            if (cal == null) {
                continue;
            }
            if (axes instanceof wpd.PieAxes) {
                movePieShape(axes, map);
            }
            if (axes instanceof wpd.RadarAxes && cal.getCount() > 0) {
                // a flip reverses the spokes' direction
                const p = cal.getPoint(0);
                const c = map(p.px, p.py),
                    u = map(p.px + 10, p.py),
                    v = map(p.px, p.py + 10);
                if ((u.x - c.x) * (v.y - c.y) - (u.y - c.y) * (v.x - c.x) < 0) {
                    axes.setClockwise(!axes.isClockwise());
                }
            }
            for (let i = 0; i < cal.getCount(); i++) {
                const p = cal.getPoint(i);
                const q = map(p.px, p.py);
                cal.changePointPx(i, q.x, q.y);
            }
            // the ticks of a broken axis' other parts
            if (axes instanceof wpd.XYAxes && axes.hasBreaks()) {
                const br = axes.getBreaks();
                for (const axis of ['x', 'y']) {
                    for (const b of br[axis]) {
                        b.p1 = map(b.p1.x, b.p1.y);
                        b.p2 = map(b.p2.x, b.p2.y);
                    }
                }
                axes.setBreaks(br);
            }
        }
        for (const ds of objects.datasets || []) {
            for (let i = 0; i < ds.getCount(); i++) {
                const p = ds.getPixel(i);
                const q = map(p.x, p.y);
                ds.setPixelAt(i, q.x, q.y);
                if (p.errorBars != null) {
                    // error bar ends move with the image; a rotation by a
                    // quarter turn makes vertical ones horizontal
                    const moved = {};
                    for (const dir of Object.keys(p.errorBars)) {
                        const ends = p.errorBars[dir].map(e => Object.assign({}, e, map(e.x, e.y)));
                        const dx = Math.abs(ends[1].x - ends[0].x),
                            dy = Math.abs(ends[1].y - ends[0].y);
                        const newDir = dx > dy ? 'x' : (dy > dx ? 'y' : dir);
                        const key = newDir === 'x' ? 'x' : 'y';
                        moved[newDir] = ends.slice().sort((a, b) => a[key] - b[key]);
                    }
                    p.errorBars = moved;
                }
                if (p.box != null) {
                    // the box's ends and width through the edit
                    const b = p.box;
                    const mid = map((b.edges[0].x + b.edges[1].x) / 2, (b.edges[0].y + b.edges[1].y) / 2);
                    const edges = b.edges.map(e => map(e.x, e.y));
                    const whiskers = b.whiskers.map(e => e == null ? null : map(e.x, e.y));
                    const vertical = b.dir !== 'x';
                    const m0 = (b.edges[0].x + b.edges[1].x) / 2,
                        m1 = (b.edges[0].y + b.edges[1].y) / 2;
                    const side = vertical ? map(m0 + b.half, m1) : map(m0, m1 + b.half);
                    const dx = Math.abs(edges[1].x - edges[0].x),
                        dy = Math.abs(edges[1].y - edges[0].y);
                    const dir = dx > dy ? 'x' : (dy > dx ? 'y' : b.dir);
                    const key = dir === 'x' ? 'x' : 'y';
                    // edges (with their whiskers) in order along the value axis
                    let order = [0, 1];
                    if (edges[0][key] > edges[1][key]) {
                        order = [1, 0];
                    }
                    p.box = {
                        dir: dir,
                        edges: order.map(i => edges[i]),
                        whiskers: order.map(i => whiskers[i]),
                        half: Math.hypot(side.x - mid.x, side.y - mid.y)
                    };
                }
            }
        }
        for (const ms of objects.measurements || []) {
            for (let c = 0; c < ms.connectionCount(); c++) {
                const conn = ms.getConnectionAt(c);
                const moved = conn.slice();
                for (let k = 0; k + 1 < conn.length; k += 2) {
                    const q = map(conn[k], conn[k + 1]);
                    moved[k] = q.x;
                    moved[k + 1] = q.y;
                }
                ms.replaceConnectionAt(c, moved);
            }
        }
    }

    // Raster mask (Set of pixel indices in a srcW-wide image) through `map`
    // (forward) / `inverse` into an image of dstW x dstH: a destination pixel
    // is in the mask when its center maps back into a masked source pixel.
    function transformMask(mask, srcW, srcH, inverse, forward, dstW, dstH) {
        const out = new Set();
        if (mask == null || mask.size === 0) {
            return out;
        }
        // bounding box of the mask in the destination image
        let xmin = Infinity,
            ymin = Infinity,
            xmax = -Infinity,
            ymax = -Infinity;
        for (const idx of mask) {
            const x = idx % srcW,
                y = (idx - x) / srcW;
            for (const [cx, cy] of [
                    [x, y],
                    [x + 1, y],
                    [x, y + 1],
                    [x + 1, y + 1]
                ]) {
                const q = forward(cx, cy);
                if (q.x < xmin) xmin = q.x;
                if (q.x > xmax) xmax = q.x;
                if (q.y < ymin) ymin = q.y;
                if (q.y > ymax) ymax = q.y;
            }
        }
        const x0 = Math.max(0, Math.floor(xmin)),
            y0 = Math.max(0, Math.floor(ymin));
        const x1 = Math.min(dstW - 1, Math.ceil(xmax)),
            y1 = Math.min(dstH - 1, Math.ceil(ymax));
        for (let y = y0; y <= y1; y++) {
            for (let x = x0; x <= x1; x++) {
                const p = inverse(x + 0.5, y + 0.5);
                const sx = Math.floor(p.x),
                    sy = Math.floor(p.y);
                if (sx >= 0 && sy >= 0 && sx < srcW && sy < srcH && mask.has(sy * srcW + sx)) {
                    out.add(y * dstW + x);
                }
            }
        }
        return out;
    }

    function maskBounds(pixels, width) {
        let xmin = null,
            xmax = null,
            ymin = null,
            ymax = null;
        for (const idx of pixels) {
            const x = idx % width,
                y = (idx - x) / width;
            xmin = xmin == null || x < xmin ? x : xmin;
            xmax = xmax == null || x > xmax ? x : xmax;
            ymin = ymin == null || y < ymin ? y : ymin;
            ymax = ymax == null || y > ymax ? y : ymax;
        }
        return {
            xmin,
            xmax,
            ymin,
            ymax
        };
    }

    // Masks are rasters, so moving them back and forth is not exact; keep
    // what they were so that undo can put them back exactly.
    function snapshotMasks(objects) {
        const snap = [];
        for (const dd of objects.detectionData || []) {
            snap.push({
                target: dd,
                mask: dd.mask,
                width: dd.imageWidth,
                height: dd.imageHeight
            });
        }
        const gd = objects.gridData;
        if (gd != null) {
            snap.push({
                target: gd,
                mask: gd.gridMask,
                width: gd.imageWidth,
                height: gd.imageHeight
            });
        }
        return snap;
    }

    function currentMask(target) {
        return target instanceof wpd.GridDetectionData ? target.gridMask : target.mask;
    }

    function restoreMask(entry) {
        if (entry.target instanceof wpd.GridDetectionData) {
            entry.target.gridMask = entry.mask;
        } else {
            entry.target.mask = entry.mask;
        }
        entry.target.imageWidth = entry.width;
        entry.target.imageHeight = entry.height;
    }

    function moveMasks(objects, g, skip) {
        for (const dd of objects.detectionData || []) {
            if (skip != null && skip.has(dd)) {
                continue;
            }
            if (dd.mask != null && dd.mask.size > 0) {
                dd.mask = transformMask(dd.mask, g.inputWidth, g.inputHeight, g.inverse, g.forward,
                    g.width, g.height);
            }
            dd.imageWidth = g.width;
            dd.imageHeight = g.height;
        }
        const gd = objects.gridData;
        if (gd != null && (skip == null || !skip.has(gd))) {
            if (gd.gridMask != null && gd.gridMask.pixels != null && gd.gridMask.pixels.size > 0) {
                const pixels = transformMask(gd.gridMask.pixels, g.inputWidth, g.inputHeight,
                    g.inverse, g.forward, g.width, g.height);
                gd.gridMask = Object.assign({
                    pixels: pixels
                }, maskBounds(pixels, g.width));
            }
            gd.imageWidth = g.width;
            gd.imageHeight = g.height;
        }
    }

    // Apply geometry g = {forward, inverse, width, height, inputWidth,
    // inputHeight} (output size and input size) to all objects.
    function apply(objects, g) {
        movePoints(objects, g.forward);
        moveMasks(objects, g);
        for (const axes of objects.axes || []) {
            recalibrate(axes, g.height);
        }
    }

    function invertGeometry(g) {
        return {
            forward: g.inverse,
            inverse: g.forward,
            width: g.inputWidth,
            height: g.inputHeight,
            inputWidth: g.width,
            inputHeight: g.height
        };
    }

    // Reverse of apply(). `before` and `after` are snapshotMasks() taken
    // around apply(): a mask that is still the one apply() produced gets its
    // exact earlier value back; any other mask is moved back.
    function unapply(objects, g, before, after) {
        movePoints(objects, g.inverse);
        const restored = new Set();
        for (const b of before || []) {
            const a = (after || []).find(e => e.target === b.target);
            if (a != null && currentMask(b.target) === a.mask) {
                restoreMask(b);
                restored.add(b.target);
            }
        }
        moveMasks(objects, invertGeometry(g), restored);
        for (const axes of objects.axes || []) {
            recalibrate(axes, g.inputHeight);
        }
    }

    function isEmpty(objects) {
        const count = (objects.axes || []).filter(a => a.calibration != null).length +
            (objects.datasets || []).reduce((n, ds) => n + ds.getCount(), 0) +
            (objects.measurements || []).reduce((n, ms) => n + ms.connectionCount(), 0);
        return count === 0;
    }

    return {
        recalibrate: recalibrate,
        transformMask: transformMask,
        snapshotMasks: snapshotMasks,
        invertGeometry: invertGeometry,
        apply: apply,
        unapply: unapply,
        isEmpty: isEmpty
    };
})();
