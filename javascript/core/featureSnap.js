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

// Snap to feature (DOM-free): the exact position of what a click is near,
// to a fraction of a pixel. In a window around the click, ink is weighted by
// its contrast to the paper (or by likeness to a color); the nearest piece
// of ink decides: a small piece is a marker (its weighted center), a long
// thin one a line (the foot of the click on its center line), two lines a
// crossing (their intersection), a filled area an edge (the foot on the
// edge, at half coverage) or a corner (two edges). A solid marker larger than
// the window is followed out to its edge (largeMarker).
wpd.featureSnap = (function() {
    const median = (v) => wpd.stats.median(v, {
        upper: true,
        empty: 0
    });

    // ink weights 0..1 in the window [x0, x1) × [y0, y1)
    function weights(imageData, x0, y0, x1, y1, opts) {
        const W = imageData.width,
            d = imageData.data;
        const w = x1 - x0,
            h = y1 - y0;
        const wt = new Float32Array(w * h);
        const px = (x, y) => wpd.colorUtils.rgbAt(d, 4 * (y * W + x), 'over-white');
        if (opts.color) {
            const c = opts.color,
                dist = opts.distance || wpd.tuning.colorDistance;
            for (let y = 0; y < h; y++) {
                for (let x = 0; x < w; x++) {
                    const p = px(x + x0, y + y0);
                    const dd = wpd.colorUtils.rgbDist(p, c);
                    wt[y * w + x] = dd <= dist / 2 ? 1 : dd >= dist ? 0 : (dist - dd) / (dist / 2);
                }
            }
            return wt;
        }
        // contrast to the paper: the median color of the window's border
        const paper = wpd.colorUtils.paperColor(imageData, {
            rect: [x0, y0, x1, y1],
            upper: true,
            alpha: 'over-white'
        });
        let top = 0;
        const dev = new Float32Array(w * h);
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                const p = px(x + x0, y + y0);
                const v = wpd.colorUtils.rgbDist(p, paper);
                dev[y * w + x] = v;
                top = Math.max(top, v);
            }
        }
        if (top < 40) {
            return wt;
        }
        // the ink's full contrast: the median of the strong pixels
        const strong = [];
        for (const v of dev) {
            if (v >= 0.6 * top) {
                strong.push(v);
            }
        }
        const full = Math.max(40, median(strong));
        for (let i = 0; i < w * h; i++) {
            const v = dev[i] / full;
            wt[i] = v < 0.12 ? 0 : Math.min(1, v);
        }
        return wt;
    }

    // projection of weighted pixels on the normal of angle th: the angle
    // whose histogram (0.5 px bins) has the most weight within 1.5 px (one
    // line, not the bisector of two crossing at an acute angle), 1° steps
    function bestAngle(pts) {
        let best = 0,
            bestE = -1;
        for (let deg = 0; deg < 180; deg++) {
            const th = deg * Math.PI / 180;
            const nx = -Math.sin(th),
                ny = Math.cos(th);
            const hist = new Map();
            for (const [x, y, v] of pts) {
                const b = Math.round(2 * (x * nx + y * ny));
                hist.set(b, (hist.get(b) || 0) + v);
            }
            // ties (short pieces): the most concentrated histogram
            let e = 0,
                e2 = 0;
            for (const [k, v] of hist) {
                e = Math.max(e, v + (hist.get(k + 1) || 0) + (hist.get(k + 2) || 0));
                e2 += v * v;
            }
            e += 1e-6 * e2;
            if (e > bestE) {
                bestE = e;
                best = th;
            }
        }
        return best;
    }

    // a line through weighted pixels at about angle th: slices 2 px long
    // along it, each one's weighted center across; slices with atypical ink
    // (ticks, crossings) left out; least squares. Returns {p: [x, y] on the
    // line, t: [tx, ty] its direction, width, pixels: the band} or null.
    function fitLine(pts, th) {
        const tx = Math.cos(th),
            ty = Math.sin(th),
            nx = -ty,
            ny = tx;
        // the band: within the half-maximum width of the projection's peak
        const hist = new Map();
        for (const [x, y, v] of pts) {
            const b = Math.round(2 * (x * nx + y * ny));
            hist.set(b, (hist.get(b) || 0) + v);
        }
        let peakB = 0,
            peakV = -1;
        for (const [b, v] of hist) {
            if (v > peakV) {
                peakV = v;
                peakB = b;
            }
        }
        let lo = peakB,
            hi = peakB;
        // (pixel centers fill every other bin on axis-aligned lines: a
        // single empty bin is stepped over)
        const at = (b) => Math.max(hist.get(b) || 0, 0);
        for (;;) {
            if (at(lo - 1) >= 0.25 * peakV) {
                lo--;
            } else if (at(lo - 2) >= 0.25 * peakV) {
                lo -= 2;
            } else {
                break;
            }
        }
        for (;;) {
            if (at(hi + 1) >= 0.25 * peakV) {
                hi++;
            } else if (at(hi + 2) >= 0.25 * peakV) {
                hi += 2;
            } else {
                break;
            }
        }
        const off0 = lo / 2 - 0.75,
            off1 = hi / 2 + 0.75;
        const band = pts.filter(([x, y]) => {
            const o = x * nx + y * ny;
            return o >= off0 && o <= off1;
        });
        if (band.length < 3) {
            return null;
        }
        const slices = new Map();
        for (const [x, y, v] of band) {
            const s = Math.floor((x * tx + y * ty) / 2);
            const e = slices.get(s) || [0, 0, 0];
            e[0] += v;
            e[1] += v * (x * nx + y * ny);
            e[2] += v * (x * tx + y * ty);
            slices.set(s, e);
        }
        const sums = Array.from(slices.values()).map(e => e[0]);
        const typical = median(sums);
        const keep = Array.from(slices.values()).filter(e => e[0] >= 0.5 * typical && e[0] <= 1.5 * typical);
        if (keep.length < 2) {
            return null;
        }
        // offset across = a + b * position along (weighted by the ink)
        const fit = wpd.vision.linearFit(keep.map(e => e[2] / e[0]), keep.map(e => e[1] / e[0]), keep.map(e => e[0]), {
            eps: 1e-9
        });
        const b = fit.slope,
            a = fit.intercept;
        // direction corrected by the slope across
        const ang = th + Math.atan(b);
        const s0 = fit.meanX;
        const o0 = a + b * s0;
        return {
            p: [s0 * tx + o0 * nx, s0 * ty + o0 * ny],
            t: [Math.cos(ang), Math.sin(ang)],
            width: (off1 - off0) - 1.5,
            // the stroke: ink per px along, in typical slices
            stroke: typical / 2,
            band: band,
            off: [off0, off1],
            th: th
        };
    }

    const foot = (line, x, y) => {
        const [px, py] = line.p, [tx, ty] = line.t;
        const s = (x - px) * tx + (y - py) * ty;
        return [px + s * tx, py + s * ty];
    };

    const intersect = (a, b) => {
        const [ax, ay] = a.p, [atx, aty] = a.t, [bx, by] = b.p, [btx, bty] = b.t;
        const den = atx * bty - aty * btx;
        if (Math.abs(den) < 1e-6) {
            return null;
        }
        const s = ((bx - ax) * bty - (by - ay) * btx) / den;
        return [ax + s * atx, ay + s * aty];
    };

    // the second line in what the first leaves (a crossing, or a corner)
    function secondLine(pts, first) {
        const [nx, ny] = [-first.t[1], first.t[0]];
        const [px, py] = first.p;
        const half = Math.max(1, first.stroke / 2) + 1.5;
        const rest = pts.filter(([x, y]) => Math.abs((x - px) * nx + (y - py) * ny) > half);
        const restW = rest.reduce((s, q) => s + q[2], 0);
        if (rest.length < 3 || restW < 1.5) {
            return null;
        }
        const th = bestAngle(rest);
        let dth = Math.abs(th - first.th) % Math.PI;
        dth = Math.min(dth, Math.PI - dth);
        if (dth < 20 * Math.PI / 180) {
            return null;
        }
        return fitLine(rest, th);
    }

    // A solid marker larger than snap's window (a chart exported at high
    // resolution: 70 px markers), of which the window shows only the inside
    // or a part of the rim (s: what snap made of that, or null): the ink of
    // the color under the click followed out to its edge, without the thin
    // lines and stems leaving it. Returns its center or null: bars, areas,
    // wedges and paper closed in by lines are not markers.
    function largeMarker(imageData, x, y, opts, s) {
        const W = imageData.width,
            H = imageData.height,
            d = imageData.data;
        // a marker or crossing the window shows is right unless it is a part
        // of a marker larger than the window
        const least = s != null && (s.kind === 'marker' || s.kind === 'crossing') ? 2 * Math.max(opts.radius || 10, 12) : 0;
        const limit = Math.round(Math.min(160, Math.max(40, 0.1 * Math.min(W, H))));
        // the ink clicked: at the click, or just past the edge beside it
        const seeds = [
            [x, y]
        ];
        if (s != null) {
            const gap = Math.hypot(s.x - x, s.y - y);
            if (gap > 0) {
                seeds.push([s.x + 3 * (s.x - x) / gap, s.y + 3 * (s.y - y) / gap]);
            }
        }
        for (const [sx, sy] of seeds) {
            const cx = Math.floor(sx),
                cy = Math.floor(sy);
            if (cx < 0 || cy < 0 || cx >= W || cy >= H) {
                continue;
            }
            const rgb = (px, py) => wpd.colorUtils.rgbAt(d, 4 * (py * W + px), 'over-white');
            const color = rgb(cx, cy);
            if (opts.color && wpd.colorUtils.rgbDist(color, opts.color) > (opts.distance || wpd.tuning.colorDistance)) {
                continue;
            }
            const isAlike = (px, py) => {
                const i = 4 * (py * W + px);
                if (d[i + 3] !== 255) {
                    return wpd.colorUtils.rgbDist(rgb(px, py), color) <= 40;
                }
                const r = d[i] - color[0],
                    g = d[i + 1] - color[1],
                    b = d[i + 2] - color[2];
                return r * r + g * g + b * b <= 1600;
            };
            // how far the ink goes on from the click, both ways along 4
            // directions: on paper or in an area, past the limit nearly everywhere; along
            // a line through a marker, two ways only
            const chords = [];
            for (const [dx, dy] of [
                    [1, 0],
                    [0, 1],
                    [1, 1],
                    [1, -1]
                ]) {
                let len = 1;
                for (const way of [1, -1]) {
                    for (let k = 1; k <= limit; k++) {
                        const px = cx + way * k * dx,
                            py = cy + way * k * dy;
                        if (px < 0 || py < 0 || px >= W || py >= H || !isAlike(px, py)) {
                            break;
                        }
                        len++;
                    }
                }
                chords.push(len * Math.hypot(dx, dy));
            }
            chords.sort((a, b) => a - b);
            if (chords[1] > 1.5 * limit || chords[1] < 5) {
                continue;
            }
            const reach = Math.min(limit, Math.ceil(1.5 * chords[2]) + 8);
            const x0 = Math.max(0, cx - reach),
                y0 = Math.max(0, cy - reach),
                w = Math.min(W, cx + reach + 1) - x0,
                h = Math.min(H, cy + reach + 1) - y0;
            const alike = new Uint8Array(w * h);
            for (let j = 0; j < w * h; j++) {
                alike[j] = isAlike(j % w + x0, Math.floor(j / w) + y0) ? 1 : 0;
            }
            const size = {
                width: w,
                height: h
            };
            // the depth inside the ink, climbed from the click to its top
            const depth = wpd.vision.distanceTransform(alike, size);
            const seed = (cy - y0) * w + cx - x0;
            let top = seed;
            for (;;) {
                let next = top;
                const tx = top % w,
                    ty = Math.floor(top / w);
                for (let ky = Math.max(0, ty - 1); ky <= Math.min(h - 1, ty + 1); ky++) {
                    for (let kx = Math.max(0, tx - 1); kx <= Math.min(w - 1, tx + 1); kx++) {
                        if (depth[ky * w + kx] > depth[next]) {
                            next = ky * w + kx;
                        }
                    }
                }
                if (next === top) {
                    break;
                }
                top = next;
            }
            // an opening by a bit under half the depth takes lines away
            const r = Math.floor(0.45 * depth[top]);
            if (!isFinite(depth[top]) || r < 2) {
                continue;
            }
            const core = wpd.vision.connectedComponents(Uint8Array.from(depth, (v) => v > r ? 1 : 0), size);
            const label = core.labels[top];
            const body = wpd.vision.dilateDisc(Uint8Array.from(core.labels, (l) => l === label ? 1 : 0), r, size);
            if (!body[seed]) {
                continue;
            }
            let n = 0,
                mx = 0,
                my = 0,
                bx0 = w,
                by0 = h,
                bx1 = -1,
                by1 = -1;
            for (let j = 0; j < w * h; j++) {
                if (body[j]) {
                    const jx = j % w,
                        jy = (j - jx) / w;
                    n++;
                    mx += jx;
                    my += jy;
                    bx0 = Math.min(bx0, jx);
                    by0 = Math.min(by0, jy);
                    bx1 = Math.max(bx1, jx);
                    by1 = Math.max(by1, jy);
                }
            }
            mx /= n;
            my /= n;
            const bw = bx1 - bx0 + 1,
                bh = by1 - by0 + 1;
            if (bx0 === 0 || by0 === 0 || bx1 === w - 1 || by1 === h - 1 ||
                Math.max(bw, bh) > limit || Math.max(bw, bh) < least || Math.max(bw, bh) > 1.2 * Math.min(bw, bh)) {
                continue;
            }
            // another color than the paper around it
            const m = Math.ceil(0.3 * Math.max(bw, bh));
            const paper = wpd.colorUtils.paperColor(imageData, {
                rect: [Math.max(0, bx0 + x0 - m), Math.max(0, by0 + y0 - m),
                    Math.min(W, bx1 + x0 + m + 1), Math.min(H, by1 + y0 + m + 1)
                ],
                upper: true,
                alpha: 'over-white'
            });
            if (wpd.colorUtils.rgbDist(color, paper) <= 40) {
                continue;
            }
            // the same turned half around (circles, squares, diamonds)
            let same = 0;
            for (let j = 0; j < w * h; j++) {
                if (body[j]) {
                    const jx = Math.round(2 * mx - j % w),
                        jy = Math.round(2 * my - Math.floor(j / w));
                    same += jx >= 0 && jy >= 0 && jx < w && jy < h && body[jy * w + jx] ? 1 : 0;
                }
            }
            const symmetric = same >= 0.95 * n;
            if (n >= 0.86 * bw * bh || !symmetric) {
                // a rectangle, or a triangle: only from well inside, and
                // with paper all around
                if (s != null) {
                    continue;
                }
                const onPaper = (jx, jy) => {
                    const px = jx + x0,
                        py = jy + y0;
                    return px >= 0 && py >= 0 && px < W && py < H && wpd.colorUtils.rgbDist(rgb(px, py), paper) <= 40;
                };
                // (each side, 2 to 4 px out, half or more paper: lines and
                // stems leave it there, an axis runs along all of it)
                let clear = true;
                for (let k = 2; k <= 4 && clear; k++) {
                    const sides = [0, 0, 0, 0];
                    for (let jx = bx0; jx <= bx1; jx++) {
                        sides[0] += onPaper(jx, by0 - k) ? 1 : 0;
                        sides[1] += onPaper(jx, by1 + k) ? 1 : 0;
                    }
                    for (let jy = by0; jy <= by1; jy++) {
                        sides[2] += onPaper(bx0 - k, jy) ? 1 : 0;
                        sides[3] += onPaper(bx1 + k, jy) ? 1 : 0;
                    }
                    clear = Math.min(sides[0], sides[1]) >= 0.5 * bw && Math.min(sides[2], sides[3]) >= 0.5 * bh;
                }
                if (!clear) {
                    continue;
                }
            }
            return {
                x: mx + x0 + 0.5,
                y: my + y0 + 0.5,
                kind: 'marker'
            };
        }
        return null;
    }

    // imageData, click (x, y) in image pixels; opts: radius (px, 10), color
    // and distance (ink of that color only). Returns {x, y, kind: 'marker',
    // 'line', 'crossing', 'edge', 'corner'} or null (nothing near).
    function snap(imageData, x, y, opts) {
        opts = opts || {};
        const s = snapInWindow(imageData, x, y, opts);
        return largeMarker(imageData, x, y, opts, s) || s;
    }

    function snapInWindow(imageData, x, y, opts) {
        const W = imageData.width,
            H = imageData.height;
        const R = opts.radius || 10;
        // the window seen: at least 12 px around the click (lines need some
        // length to fit), what is snapped to: within R
        const A = Math.max(R, 12);
        const x0 = Math.max(0, Math.floor(x - A)),
            y0 = Math.max(0, Math.floor(y - A)),
            x1 = Math.min(W, Math.ceil(x + A) + 1),
            y1 = Math.min(H, Math.ceil(y + A) + 1);
        const w = x1 - x0,
            h = y1 - y0;
        if (w < 3 || h < 3) {
            return null;
        }
        const wt = weights(imageData, x0, y0, x1, y1, opts);
        // pieces of ink (weight ≥ 0.3), 8-connected; the nearest one
        const ink = new Uint8Array(w * h);
        for (let i = 0; i < w * h; i++) {
            ink[i] = wt[i] >= 0.3 ? 1 : 0;
        }
        const cc = wpd.vision.connectedComponents(ink, {
            width: w,
            height: h
        });
        const pieces = cc.components.map(() => []);
        const nearest = cc.components.map(() => Infinity);
        for (let j = 0; j < w * h; j++) {
            const l = cc.labels[j];
            if (l) {
                const jx = j % w,
                    jy = (j - jx) / w;
                pieces[l - 1].push(j);
                nearest[l - 1] = Math.min(nearest[l - 1], Math.hypot(jx + x0 + 0.5 - x, jy + y0 + 0.5 - y));
            }
        }
        let best = null,
            bestD = Infinity;
        pieces.forEach((pix, k) => {
            if (nearest[k] < bestD) {
                bestD = nearest[k];
                best = {
                    label: k + 1,
                    pix: pix
                };
            }
        });
        if (best == null || bestD > R) {
            return null;
        }
        // the piece's pixels, with the faint edge pixels around it
        const inPiece = new Uint8Array(w * h);
        for (const j of best.pix) {
            inPiece[j] = 1;
        }
        const pts = [];
        let bx0 = w,
            by0 = h,
            bx1 = -1,
            by1 = -1;
        for (let j = 0; j < w * h; j++) {
            if (wt[j] <= 0) {
                continue;
            }
            const jx = j % w,
                jy = (j - jx) / w;
            let touches = inPiece[j] === 1;
            for (let dy = -1; dy <= 1 && !touches; dy++) {
                for (let dx = -1; dx <= 1 && !touches; dx++) {
                    const kx = jx + dx,
                        ky = jy + dy;
                    touches = kx >= 0 && ky >= 0 && kx < w && ky < h && inPiece[ky * w + kx] === 1;
                }
            }
            if (touches) {
                pts.push([jx + x0 + 0.5, jy + y0 + 0.5, wt[j]]);
                if (inPiece[j]) {
                    bx0 = Math.min(bx0, jx);
                    by0 = Math.min(by0, jy);
                    bx1 = Math.max(bx1, jx);
                    by1 = Math.max(by1, jy);
                }
            }
        }
        const atBorder = bx0 === 0 || by0 === 0 || bx1 === w - 1 || by1 === h - 1;
        const extent = Math.max(bx1 - bx0 + 1, by1 - by0 + 1);
        const centroid = (list) => {
            let sw = 0,
                sx = 0,
                sy = 0;
            for (const [px, py, v] of list) {
                sw += v;
                sx += v * px;
                sy += v * py;
            }
            return [sx / sw, sy / sw];
        };
        // long and thin: the variance along 9× the variance across or more
        // the principal axes: [ratio of the variances, direction, center]
        const shape = (list) => {
            const [mx, my] = centroid(list);
            let sxx = 0,
                syy = 0,
                sxy = 0,
                sw = 0;
            for (const [px, py, v] of list) {
                sw += v;
                sxx += v * (px - mx) ** 2;
                syy += v * (py - my) ** 2;
                sxy += v * (px - mx) * (py - my);
            }
            const tr = (sxx + syy) / sw,
                det = (sxx * syy - sxy * sxy) / (sw * sw);
            const disc = Math.sqrt(Math.max(0, tr * tr / 4 - det));
            const l1 = tr / 2 + disc,
                l2 = Math.max(tr / 2 - disc, 0.05);
            return {
                ratio: l1 / l2,
                dir: 0.5 * Math.atan2(2 * sxy, sxx - syy),
                c: [mx, my]
            };
        };
        // a dash: long and thin, or longish with another piece of its size
        // along its axis
        const isDash = (list) => {
            const sh = shape(list);
            if (sh.ratio > 9) {
                return true;
            }
            if (sh.ratio < 2.5) {
                return false;
            }
            const nx = -Math.sin(sh.dir),
                ny = Math.cos(sh.dir);
            return pieces.some(pix => {
                if (pix === best.pix || pix.length < 0.3 * best.pix.length || pix.length > 2 * best.pix.length) {
                    return false;
                }
                let sx = 0,
                    sy = 0;
                for (const j of pix) {
                    sx += j % w;
                    sy += Math.floor(j / w);
                }
                const qx = sx / pix.length + x0 + 0.5,
                    qy = sy / pix.length + y0 + 0.5;
                return Math.abs((qx - sh.c[0]) * nx + (qy - sh.c[1]) * ny) < 1.5;
            });
        };
        // a marker: a small piece inside the window, not a dash
        if (!atBorder && extent <= 1.2 * A && !isDash(pts)) {
            const [mx, my] = centroid(pts);
            return {
                x: mx,
                y: my,
                kind: 'marker'
            };
        }
        const th = bestAngle(pts);
        const line = fitLine(pts, th);
        if (line == null) {
            return null;
        }
        // a marker on lines: a core of ink thicker than the strokes that
        // leave the window (erosion depth 2 more than theirs), compact and
        // inside the window
        if (atBorder) {
            const depth = new Uint8Array(w * h);
            let cur = [];
            for (const j of best.pix) {
                if (wt[j] >= 0.5) {
                    cur.push(j);
                }
            }
            // if every pixel in the window is covered, the border counts as
            // inside so erosion would never shrink (avoid an infinite loop)
            if (cur.length > 0 && cur.length < w * h) {
                const on = new Uint8Array(w * h);
                cur.forEach(j => on[j] = 1);
                let d = 0;
                const maxDepth = w + h;
                while (cur.length && d < maxDepth) {
                    d++;
                    const next = [];
                    for (const j of cur) {
                        depth[j] = d;
                        const jx = j % w,
                            jy = (j - jx) / w;
                        const inside = (kx, ky) => kx < 0 || ky < 0 || kx >= w || ky >= h || on[ky * w + kx] === 1;
                        if (inside(jx - 1, jy) && inside(jx + 1, jy) && inside(jx, jy - 1) && inside(jx, jy + 1)) {
                            next.push(j);
                        }
                    }
                    if (next.length === cur.length) {
                        break;
                    }
                    on.fill(0);
                    next.forEach(j => on[j] = 1);
                    cur = next;
                }
            }
            // the strokes' depth where they leave the window
            let edgeDepth = 0;
            for (const j of best.pix) {
                const jx = j % w,
                    jy = (j - jx) / w;
                if (jx <= 1 || jy <= 1 || jx >= w - 2 || jy >= h - 2) {
                    edgeDepth = Math.max(edgeDepth, depth[j]);
                }
            }
            const core = best.pix.filter(j => depth[j] >= edgeDepth + 2);
            if (core.length) {
                let cx = 0,
                    cy = 0,
                    cx0 = w,
                    cy0 = h,
                    cx1 = -1,
                    cy1 = -1,
                    top = 0;
                for (const j of core) {
                    const jx = j % w,
                        jy = (j - jx) / w;
                    cx += jx;
                    cy += jy;
                    cx0 = Math.min(cx0, jx);
                    cy0 = Math.min(cy0, jy);
                    cx1 = Math.max(cx1, jx);
                    cy1 = Math.max(cy1, jy);
                    top = Math.max(top, depth[j]);
                }
                const inner = cx0 > 1 && cy0 > 1 && cx1 < w - 2 && cy1 < h - 2;
                if (inner && Math.max(cx1 - cx0, cy1 - cy0) + 1 <= 1.2 * A) {
                    // the marker's body: ink thicker than the strokes, grown
                    // back to its edge (whose anti-aliasing places it)
                    const body = new Uint8Array(w * h);
                    for (const j of best.pix) {
                        if (depth[j] > edgeDepth) {
                            body[j] = 1;
                        }
                    }
                    // only the body piece around the core (4-connected)
                    body[core[0]] = 1;
                    const bodyCC = wpd.vision.connectedComponents(body, {
                        width: w,
                        height: h,
                        connectivity: 4
                    });
                    const coreLabel = bodyCC.labels[core[0]];
                    const keep = bodyCC.labels.map(l => l === coreLabel ? 1 : 0);
                    const grow = edgeDepth + 1.5;
                    const kept = [];
                    for (let j = 0; j < w * h; j++) {
                        if (keep[j]) {
                            kept.push([j % w + x0 + 0.5, Math.floor(j / w) + y0 + 0.5]);
                        }
                    }
                    const c = centroid(pts.filter(([qx, qy]) => kept.some(([kx, ky]) => Math.abs(kx - qx) <= grow && Math.abs(ky - qy) <= grow)));
                    // the click on (or near) the marker's ink
                    const onMarker = kept.some(([kx, ky]) => Math.hypot(kx - x, ky - y) <= R + 1);
                    if (onMarker) {
                        return {
                            x: c[0],
                            y: c[1],
                            kind: 'marker'
                        };
                    }
                }
            }
        }
        // a filled area: solid ink 6 px or more across (it survives three
        // erosions; lines, even crossing, do not)
        let cur = inPiece;
        for (let k = 0; k < 3; k++) {
            const next = new Uint8Array(w * h);
            let any = false;
            for (let j = 0; j < w * h; j++) {
                if (!cur[j]) {
                    continue;
                }
                const jx = j % w,
                    jy = (j - jx) / w;
                // the window's border counts as inside (the area goes on)
                const inside = (kx, ky) => kx < 0 || ky < 0 || kx >= w || ky >= h || cur[ky * w + kx] === 1;
                if (inside(jx - 1, jy) && inside(jx + 1, jy) && inside(jx, jy - 1) && inside(jx, jy + 1)) {
                    next[j] = 1;
                    any = true;
                }
            }
            cur = next;
            if (!any) {
                break;
            }
        }
        // (and reaches on past the window: a marker on a line is not one)
        let reaches = false;
        for (let j = 0; j < w * h && !reaches; j++) {
            if (cur[j]) {
                const jx = j % w,
                    jy = (j - jx) / w;
                reaches = jx === 0 || jy === 0 || jx === w - 1 || jy === h - 1;
            }
        }
        // (a thick line is not one: across it, its ink stops inside the
        // window on both sides, and it runs on through the click)
        if (reaches) {
            const [nx, ny] = [-line.t[1], line.t[0]];
            const across = pts.filter(q => q[2] >= 0.5).map(([qx, qy]) => (qx - x) * nx + (qy - y) * ny);
            const corners = [
                [x0, y0],
                [x1, y0],
                [x0, y1],
                [x1, y1]
            ].map(([qx, qy]) => (qx - x) * nx + (qy - y) * ny);
            const inside = Math.min(...across) > Math.min(...corners) + 3 && Math.max(...across) < Math.max(...corners) - 3;
            const along = line.band.map(([qx, qy]) => (qx - x) * line.t[0] + (qy - y) * line.t[1]);
            const through = Math.min(...along) < -3 && Math.max(...along) > 3;
            if (!(inside && through && line.stroke <= 11)) {
                return edgeSnap(pts, wt, w, h, x0, y0, x, y, R);
            }
        }
        // a marker on the line: ink off the line that stays inside the
        // window (a crossing line runs on to its border)
        {
            const [nx, ny] = [-line.t[1], line.t[0]];
            const [px, py] = line.p;
            const half = Math.max(1, line.stroke / 2) + 1;
            const off = pts.filter(([qx, qy, v]) => v >= 0.3 && Math.abs((qx - px) * nx + (qy - py) * ny) > half);
            const offW = off.reduce((sum, q) => sum + q[2], 0);
            const inside = off.every(([qx, qy]) => qx > x0 + 1.5 && qy > y0 + 1.5 && qx < x1 - 1.5 && qy < y1 - 1.5);
            if (off.length >= 4 && offW >= 6 && inside) {
                const along = (qx, qy) => (qx - px) * line.t[0] + (qy - py) * line.t[1];
                const a = off.map(([qx, qy]) => along(qx, qy));
                const a0 = Math.min(...a) - 0.5,
                    a1 = Math.max(...a) + 0.5;
                // wider along the line than a stroke (a tick across it is
                // a stroke wide: a crossing)
                if (a1 - a0 > Math.max(1, line.stroke) + 2.5 && a1 - a0 <= 1.5 * A) {
                    const c = centroid(pts.filter(([qx, qy]) => {
                        const t = along(qx, qy);
                        return t >= a0 && t <= a1;
                    }));
                    return {
                        x: c[0],
                        y: c[1],
                        kind: 'marker'
                    };
                }
            }
        }
        const second = secondLine(pts, line);
        if (second) {
            const c = intersect(line, second);
            if (c && Math.hypot(c[0] - x, c[1] - y) <= R) {
                return {
                    x: c[0],
                    y: c[1],
                    kind: 'crossing'
                };
            }
        }
        const f = foot(line, x, y);
        // a stroke that ends near the click (a narrow bar's top, a curve's
        // end): the end, where the ink stops at half coverage
        if (atBorder) {
            const along = line.band.map(([qx, qy, v]) => [(qx - x) * line.t[0] + (qy - y) * line.t[1], v]);
            const amin = Math.min(...along.map(a => a[0])),
                amax = Math.max(...along.map(a => a[0]));
            if (amax < 1.5 || amin > -1.5) {
                const dir = amax < 1.5 ? 1 : -1;
                const tip = dir > 0 ? amax : amin;
                const ref = tip - 3 * dir;
                // the ink past ref (a pixel counted by the part of it past
                // ref) over the ink per px along
                let ink = 0;
                for (const [a, v] of along) {
                    ink += v * Math.min(1, Math.max(0, (a - ref) * dir + 0.5));
                }
                const end = ref + dir * ink / Math.max(line.stroke, 0.5);
                const e = [f[0] + end * line.t[0], f[1] + end * line.t[1]];
                if (Math.hypot(e[0] - x, e[1] - y) <= R) {
                    return {
                        x: e[0],
                        y: e[1],
                        kind: 'end'
                    };
                }
            }
        }
        return Math.hypot(f[0] - x, f[1] - y) <= R ? {
            x: f[0],
            y: f[1],
            kind: 'line'
        } : null;
    }

    // a filled area: its boundary near the click; the edge at half
    // coverage (the boundary pixels' partial weights), a corner where two
    // edges meet
    function edgeSnap(pts, wt, w, h, x0, y0, x, y, R) {
        const on = (px, py) => {
            const jx = Math.floor(px) - x0,
                jy = Math.floor(py) - y0;
            return jx >= 0 && jy >= 0 && jx < w && jy < h ? wt[jy * w + jx] : -1;
        };
        // boundary pixels: set, with a 4-neighbor below half (not the
        // window's border)
        const edge = [];
        for (const [px, py, v] of pts) {
            if (v < 0.5) {
                continue;
            }
            let b = false;
            for (const [dx, dy] of [
                    [1, 0],
                    [-1, 0],
                    [0, 1],
                    [0, -1]
                ]) {
                const u = on(px + dx, py + dy);
                if (u >= 0 && u < 0.5) {
                    b = true;
                }
            }
            if (b) {
                edge.push([px, py, 1]);
            }
        }
        if (edge.length < 3) {
            return null;
        }
        const first = fitLine(edge, bestAngle(edge));
        if (first == null) {
            return null;
        }
        // half coverage: the boundary line moved across by the weight
        // outside it (a pixel half covered moves it half a pixel)
        const place = (line) => {
            const [nx0, ny0] = [-line.t[1], line.t[0]];
            const [px, py] = line.p;
            // which side is the area: the weights a pixel inside
            const inside = on(px - nx0, py - ny0) >= on(px + nx0, py + ny0) ? -1 : 1;
            const out = [-inside * nx0, -inside * ny0];
            // the edge from a boundary pixel's inner side: its own coverage
            // plus the next pixel's outward
            let sum = 0,
                cnt = 0;
            for (const [ex, ey] of line.band) {
                const u = on(ex + out[0], ey + out[1]);
                if (u >= 0) {
                    sum += on(ex, ey) + u;
                    cnt++;
                }
            }
            const shift = (cnt ? sum / cnt : 1) - 0.5;
            return {
                p: [px + shift * out[0], py + shift * out[1]],
                t: line.t
            };
        };
        // up to three boundary lines (a narrow bar: both sides and the top)
        const lines = [first];
        let rest = edge;
        for (let k = 0; k < 2; k++) {
            const last = lines[lines.length - 1];
            const [nx, ny] = [-last.t[1], last.t[0]];
            const [px, py] = last.p;
            rest = rest.filter(([ex, ey]) => Math.abs((ex - px) * nx + (ey - py) * ny) > 1);
            if (rest.length < 3) {
                break;
            }
            const l = fitLine(rest, bestAngle(rest));
            if (l == null) {
                break;
            }
            lines.push(l);
        }
        const placed = lines.map(place);
        // a corner when the click is close to one
        let corner = null,
            cornerD = Math.min(0.6 * R, 2);
        for (let a = 0; a < placed.length; a++) {
            for (let b = a + 1; b < placed.length; b++) {
                const cos = Math.abs(placed[a].t[0] * placed[b].t[0] + placed[a].t[1] * placed[b].t[1]);
                if (cos > Math.cos(20 * Math.PI / 180)) {
                    continue;
                }
                const c = intersect(placed[a], placed[b]);
                if (c && Math.hypot(c[0] - x, c[1] - y) <= cornerD) {
                    cornerD = Math.hypot(c[0] - x, c[1] - y);
                    corner = c;
                }
            }
        }
        if (corner) {
            return {
                x: corner[0],
                y: corner[1],
                kind: 'corner'
            };
        }
        // else the edge nearest the click (a narrow bar: its top)
        let f = null,
            fd = Infinity;
        for (const e of placed) {
            const g = foot(e, x, y);
            const d = Math.hypot(g[0] - x, g[1] - y);
            if (d < fd) {
                fd = d;
                f = g;
            }
        }
        return fd <= R ? {
            x: f[0],
            y: f[1],
            kind: 'edge'
        } : null;
    }

    return {
        snap: snap
    };
})();
