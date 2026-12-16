/*
    WebPlotDigitizer - web based chart data extraction software (and more)

    Copyright (C) 2026 Ankit Rohatgi

    This file is part of WebPlotDigitizer.

    WebPlotDigitizer is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    WebPlotDigitizer is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with WebPlotDigitizer.  If not, see <http://www.gnu.org/licenses/>.
*/

var wpd = wpd || {};

// Long straight, nearly horizontal/vertical lines (axes, frames, grid lines)
// and the tick marks on them, with sub-pixel positions in WPD pixel
// coordinates (pixel x spans x..x+1). Lines may be tilted by up to maxAngle
// degrees (scans). DOM-free; used by the plot frame detection and the
// digitize tool's `lines`.
wpd.lineDetection = (function() {
    function pixelAt(data, width, x, y) {
        const i = (y * width + x) * 4;
        return [data[i], data[i + 1], data[i + 2]];
    }

    function dist(a, b) {
        return Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);
    }

    // the most common color (5 bits per channel) in box [x0, y0, x1, y1)
    function backgroundColor(imageData, box) {
        const counts = new Map();
        const [x0, y0, x1, y1] = box;
        const stride = Math.max(1, Math.floor(Math.sqrt((x1 - x0) * (y1 - y0) / 40000)));
        for (let y = y0; y < y1; y += stride) {
            for (let x = x0; x < x1; x += stride) {
                const c = pixelAt(imageData.data, imageData.width, x, y);
                const key = (c[0] >> 3) << 10 | (c[1] >> 3) << 5 | (c[2] >> 3);
                counts.set(key, (counts.get(key) || 0) + 1);
            }
        }
        let best = 0,
            bestKey = 0;
        for (const [k, n] of counts) {
            if (n > best) {
                best = n;
                bestKey = k;
            }
        }
        return [((bestKey >> 10) & 31) * 8 + 4, ((bestKey >> 5) & 31) * 8 + 4, (bestKey & 31) * 8 + 4];
    }

    // imageData: {data, width, height}; box: [x0, y0, x1, y1) (default: the
    // whole image); minLength: share of the box's side (0.2); inkDistance:
    // from the background (30); maxAngle: degrees (3); maxGap: px bridged
    // along a line (3). Returns {box, background, horizontal, vertical}.
    function detect(imageData, {
        box = null,
        minLength = 0.2,
        inkDistance = 30,
        maxAngle = 3,
        maxGap = 3
    } = {}) {
        const im = imageData;
        box = box || [0, 0, im.width, im.height];
        const [bx0, by0, bx1, by1] = box;
        const bg = backgroundColor(im, box);
        const W = im.width;
        const ink = new Uint8Array(W * im.height); // 0 none, 1 faint, 2 dark
        for (let y = by0; y < by1; y++) {
            for (let x = bx0; x < bx1; x++) {
                const c = pixelAt(im.data, W, x, y);
                const d = dist(c, bg);
                if (d >= inkDistance) {
                    const lum = 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
                    ink[y * W + x] = lum < 140 && d >= 90 ? 2 : 1;
                }
            }
        }

        // horizontal: u = x (along the line), v = y; vertical: u = y, v = x
        function detectDir(horizontal) {
            const u0 = horizontal ? bx0 : by0,
                u1 = horizontal ? bx1 : by1;
            const v0 = horizontal ? by0 : bx0,
                v1 = horizontal ? by1 : bx1;
            const at = (u, v) => {
                if (u < u0 || u >= u1 || v < v0 || v >= v1) {
                    return 0;
                }
                return horizontal ? ink[v * W + u] : ink[u * W + v];
            };
            const minRun = Math.max(20, minLength * (u1 - u0));
            const uc = (u0 + u1) / 2;

            // vote: for each small angle, how many ink pixels fall on each
            // line v = b + (u - uc) * slope (1 px bins)
            const pts = [];
            for (let v = v0; v < v1; v++) {
                for (let u = u0; u < u1; u++) {
                    if (at(u, v)) {
                        pts.push(u, v);
                    }
                }
            }
            const nBins = v1 - v0 + 2 * Math.ceil((u1 - u0) * Math.tan(maxAngle * Math.PI / 180)) + 4;
            const shift = Math.ceil((u1 - u0) * Math.tan(maxAngle * Math.PI / 180)) + 2 - v0;
            const best = new Float64Array(nBins);
            const bestSlope = new Float64Array(nBins);
            const steps = Math.max(1, Math.round(maxAngle / 0.05));
            const acc = new Uint32Array(nBins);
            for (let k = -steps; k <= steps; k++) {
                const slope = Math.tan(k * 0.05 * Math.PI / 180);
                acc.fill(0);
                for (let i = 0; i < pts.length; i += 2) {
                    const b = Math.round(pts[i + 1] - (pts[i] - uc) * slope) + shift;
                    if (b >= 0 && b < nBins) {
                        acc[b]++;
                    }
                }
                for (let b = 0; b < nBins; b++) {
                    // prefer the flattest angle on ties
                    if (acc[b] > best[b] || (acc[b] === best[b] && Math.abs(slope) < Math.abs(bestSlope[b]))) {
                        best[b] = acc[b];
                        bestSlope[b] = slope;
                    }
                }
            }

            // candidate lines: bins with enough votes that are local maxima
            const cands = [];
            for (let b = 0; b < nBins; b++) {
                if (best[b] >= minRun && (b === 0 || best[b] >= best[b - 1]) && (b === nBins - 1 || best[b] > best[b + 1])) {
                    cands.push({
                        b: b - shift,
                        slope: bestSlope[b],
                        votes: best[b]
                    });
                }
            }
            cands.sort((a, c) => c.votes - a.votes);

            const found = [];
            const taken = (b, uA, uB) => found.some((f) => Math.abs(f.b - b) <= f.thickness / 2 + 2 &&
                Math.min(f.uB, uB) - Math.max(f.uA, uA) > 0);
            for (const c of cands.slice(0, 400)) {
                // walk along the line; per position, the ink band around it
                const band = [];
                for (let u = u0; u < u1; u++) {
                    const vc = c.b + (u - uc) * c.slope;
                    const vr = Math.round(vc);
                    let lo = null,
                        hi = null,
                        dark = 0;
                    for (let dv = -6; dv <= 6; dv++) {
                        const val = at(u, vr + dv);
                        if (val && Math.abs(dv) <= 1 + (lo == null ? 0 : 6)) {
                            if (lo == null || vr + dv < lo) {
                                lo = vr + dv;
                            }
                            if (hi == null || vr + dv > hi) {
                                hi = vr + dv;
                            }
                            if (val === 2) {
                                dark++;
                            }
                        } else if (lo != null && vr + dv > hi + 1) {
                            break;
                        }
                    }
                    band.push(lo == null ? null : {
                        u,
                        lo,
                        hi,
                        dark: dark > 0,
                        // band centre, in pixel-centre coordinates (pixel v spans v..v+1)
                        mid: (lo + hi + 1) / 2
                    });
                }
                // runs along the line, bridging small gaps
                let i = 0;
                while (i < band.length) {
                    if (band[i] == null) {
                        i++;
                        continue;
                    }
                    let j = i,
                        gap = 0,
                        last = i;
                    while (j < band.length && gap <= maxGap) {
                        if (band[j] != null) {
                            gap = 0;
                            last = j;
                        } else {
                            gap++;
                        }
                        j++;
                    }
                    const uA = u0 + i,
                        uB = u0 + last + 1;
                    if (uB - uA >= minRun) {
                        const seg = band.slice(i, last + 1).filter((x) => x != null);
                        // thickness: the most common band width (ticks and crossings are wider)
                        const widths = seg.map((x) => x.hi - x.lo + 1).sort((a, d) => a - d);
                        const thickness = widths[Math.floor(widths.length / 2)];
                        // least-squares fit of the band centres (without ticks
                        // and crossings): mid = b + (u + 0.5 - uc) * slope
                        const core = seg.filter((x) => x.hi - x.lo + 1 <= thickness);
                        let slope = c.slope,
                            b = c.b;
                        if (core.length >= 2) {
                            const n = core.length;
                            const mu = core.reduce((s, x) => s + x.u + 0.5 - uc, 0) / n;
                            const mv = core.reduce((s, x) => s + x.mid, 0) / n;
                            let sxx = 0,
                                sxy = 0;
                            for (const x of core) {
                                const du = x.u + 0.5 - uc - mu;
                                sxx += du * du;
                                sxy += du * (x.mid - mv);
                            }
                            slope = sxx > 0 && slope !== 0 ? sxy / sxx : 0;
                            b = mv - mu * slope;
                        }
                        if (thickness <= 12 && !taken(b, uA, uB)) {
                            found.push({
                                b,
                                slope,
                                uA,
                                uB,
                                thickness,
                                dark: seg.filter((x) => x.dark).length / seg.length
                            });
                        }
                    }
                    i = last + 1;
                }
                if (found.length >= 60) {
                    break;
                }
            }

            // ticks: short marks sticking out of a dark line (faint pixels
            // count: thin ticks are often anti-aliased gray)
            // line centre at pixel-centre coordinate u
            const vAt = (f, u) => f.b + (u - uc) * f.slope;

            function ticks(f, side) {
                const marks = [];
                for (let u = f.uA; u < f.uB; u++) {
                    const centre = vAt(f, u + 0.5);
                    const edge = side > 0 ? Math.ceil(centre + f.thickness / 2) - 1 : Math.floor(centre - f.thickness / 2);
                    let n = 0;
                    for (let k = 1; k <= 25; k++) {
                        if (at(u, edge + side * k) === 0) {
                            break;
                        }
                        n++;
                    }
                    marks.push(n);
                }
                const out = [];
                let i = 0;
                while (i < marks.length) {
                    if (marks[i] >= 3 && marks[i] <= 24) {
                        let j = i;
                        while (j < marks.length && marks[j] >= 3 && marks[j] <= 24) {
                            j++;
                        }
                        if (j - i <= 6) {
                            const u = f.uA + (i + j - 1) / 2 + 0.5;
                            out.push([u, Math.max(...marks.slice(i, j))]);
                        }
                        i = j;
                    } else {
                        i++;
                    }
                }
                return out;
            }

            const r2 = (v) => +v.toFixed(2);
            return found.sort((a, c) => a.b - c.b || a.uA - c.uA).map((f) => {
                // WPD pixel coordinates: x + 0.5 is the middle of pixel x
                const pos = (u) => vAt(f, u);
                const pair = (u) => horizontal ? [r2(u), r2(pos(u))] : [r2(pos(u)), r2(u)];
                const style = f.dark > 0.5 ? 'dark' : 'faint';
                // ticks: [x, y, length in px]
                const tick = (side) => style === 'dark' ? ticks(f, side).map(([u, len]) => [...pair(u), len]) : [];
                const angle = +(Math.atan(f.slope) * 180 / Math.PI).toFixed(2);
                return horizontal ? {
                    y: r2(pos((f.uA + f.uB) / 2)),
                    x0: f.uA,
                    x1: f.uB,
                    yAtX0: r2(pos(f.uA)),
                    yAtX1: r2(pos(f.uB)),
                    angle,
                    length: f.uB - f.uA,
                    thickness: f.thickness,
                    style,
                    ticksBelow: tick(1),
                    ticksAbove: tick(-1)
                } : {
                    x: r2(pos((f.uA + f.uB) / 2)),
                    y0: f.uA,
                    y1: f.uB,
                    xAtY0: r2(pos(f.uA)),
                    xAtY1: r2(pos(f.uB)),
                    angle,
                    length: f.uB - f.uA,
                    thickness: f.thickness,
                    style,
                    ticksRight: tick(1),
                    ticksLeft: tick(-1)
                };
            });
        }

        return {
            box,
            background: bg,
            horizontal: detectDir(true),
            vertical: detectDir(false)
        };
    }

    return {
        detect: detect,
        backgroundColor: backgroundColor
    };
})();
