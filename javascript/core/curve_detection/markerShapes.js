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

// Markers of one color told apart by shape (DOM-free): several series drawn
// in one color (a black and white figure) with different markers, over
// lines of that color or not. The shapes are learned from the chart: the
// candidates are its compact pieces and, on lines, the thick spots left
// when the strokes are opened away (holes filled first, so hollow markers
// stay); alike candidates (size, fill, hollowness, which way the centroid
// leans, ink toward the diagonals, filled box corners) make a shape, its
// candidates averaged its template. Then every piece of ink is explained
// by templates, best first (as wpd.markerFinder does with one): a template
// is placed where it covers ink (within a pixel) and more of the piece's
// unexplained ink than paper, the shape chosen by the correlation over the
// marker's box (a marker on a candidate takes the candidate's shape), so
// overlapping markers and markers on lines go to their shape too. Legend
// swatches are matched to the shapes the same way.
wpd.markerShapes = (function() {
    const median = (v) => wpd.stats.median(v, {
        empty: 0
    });

    // features of a candidate from its ink pixels and hole pixels (absolute
    // indices): size, fill (filled area / box), hollow (holes / filled
    // area), lean (centroid of the filled shape off the box's middle, per
    // side length), diag (ink toward the diagonals: mean |sin 2θ| about the
    // middle, away from it), corner (the box's corners filled), aspect
    function describe(pix, holes, W) {
        let x0 = Infinity,
            y0 = Infinity,
            x1 = -Infinity,
            y1 = -Infinity,
            sx = 0,
            sy = 0;
        const all = holes.length ? pix.concat(holes) : pix;
        for (const i of all) {
            const x = i % W,
                y = (i - x) / W;
            x0 = Math.min(x0, x);
            x1 = Math.max(x1, x);
            y0 = Math.min(y0, y);
            y1 = Math.max(y1, y);
            sx += x + 0.5;
            sy += y + 0.5;
        }
        const w = x1 - x0 + 1,
            h = y1 - y0 + 1;
        const mx = (x0 + x1 + 1) / 2,
            my = (y0 + y1 + 1) / 2;
        const cx = sx / all.length,
            cy = sy / all.length;
        const rmin = 0.3 * Math.max(w, h) / 2;
        let ds = 0,
            dn = 0;
        for (const i of pix) {
            const x = i % W + 0.5 - mx,
                y = (i - i % W) / W + 0.5 - my;
            const rr = x * x + y * y;
            if (rr >= rmin * rmin) {
                ds += 2 * Math.abs(x * y) / rr;
                dn++;
            }
        }
        // the box's corners: how much of the triangles cut off them (legs
        // of 15% of the side, 1.5 px at least) is filled
        const filled = new Set(all);
        const leg = Math.max(1.5, 0.15 * (w + h) / 2);
        let cf = 0,
            cn = 0;
        for (let v = 0; v < leg; v++) {
            for (let u = 0; u + v < leg; u++) {
                for (const [x, y] of [
                        [x0 + u, y0 + v],
                        [x1 - u, y0 + v],
                        [x0 + u, y1 - v],
                        [x1 - u, y1 - v]
                    ]) {
                    cf += filled.has(y * W + x) ? 1 : 0;
                    cn++;
                }
            }
        }
        return {
            size: Math.max(w, h),
            aspect: w / h,
            corner: cf / cn,
            fill: all.length / (w * h),
            hollow: holes.length / all.length,
            leanX: (cx - mx) / w,
            leanY: (cy - my) / h,
            diag: dn ? ds / dn : 0,
            cx: cx,
            cy: cy
        };
    }

    // how unlike two candidates' features are (<= 1: the same shape)
    function unlike(a, b) {
        const d = [
            (a.fill - b.fill) / 0.12,
            (a.hollow - b.hollow) / 0.15,
            (a.leanX - b.leanX) / 0.045,
            (a.leanY - b.leanY) / 0.045,
            (a.diag - b.diag) / 0.18,
            (a.corner - b.corner) / 0.3,
            Math.log(a.size / b.size) / Math.log(1.3),
            Math.log(a.aspect / b.aspect) / Math.log(1.35)
        ];
        return Math.sqrt(d.reduce((s, v) => s + v * v, 0) / 2);
    }

    // the shape's name from its features
    function nameOf(f) {
        let shape;
        if (f.fill < 0.45 && f.hollow < 0.05) {
            shape = f.diag < 0.4 ? 'plus' : f.diag > 0.6 ? 'cross' : 'star';
        } else if (Math.abs(f.leanY) >= 0.05 && Math.abs(f.leanY) >= Math.abs(f.leanX)) {
            // the centroid is toward the base
            shape = f.leanY > 0 ? 'triangle-up' : 'triangle-down';
        } else if (Math.abs(f.leanX) >= 0.05) {
            shape = f.leanX > 0 ? 'triangle-left' : 'triangle-right';
        } else if (f.fill >= 0.84 && f.corner >= 0.6) {
            shape = 'square';
        } else if (f.fill >= 0.64) {
            shape = 'circle';
        } else {
            shape = 'diamond';
        }
        return {
            shape: shape,
            hollow: f.hollow >= 0.12 && shape !== 'plus' && shape !== 'cross' && shape !== 'star'
        };
    }

    // pixels of a background region inside the box of the piece (not
    // reached from the box's edge, 4-connected): its holes
    function holesOf(ink, W, H, b, isInk) {
        const bx0 = Math.max(0, b.x0 - 1),
            by0 = Math.max(0, b.y0 - 1),
            bx1 = Math.min(W - 1, b.x1 + 1),
            by1 = Math.min(H - 1, b.y1 + 1);
        const bw = bx1 - bx0 + 1,
            bh = by1 - by0 + 1;
        const seen = new Uint8Array(bw * bh);
        const stack = [];
        const push = (x, y) => {
            const k = (y - by0) * bw + x - bx0;
            if (!seen[k] && !isInk(y * W + x)) {
                seen[k] = 1;
                stack.push(x, y);
            }
        };
        for (let x = bx0; x <= bx1; x++) {
            push(x, by0);
            push(x, by1);
        }
        for (let y = by0; y <= by1; y++) {
            push(bx0, y);
            push(bx1, y);
        }
        while (stack.length) {
            const y = stack.pop(),
                x = stack.pop();
            if (x > bx0) push(x - 1, y);
            if (x < bx1) push(x + 1, y);
            if (y > by0) push(x, y - 1);
            if (y < by1) push(x, y + 1);
        }
        const out = [];
        for (let y = by0; y <= by1; y++) {
            for (let x = bx0; x <= bx1; x++) {
                if (!seen[(y - by0) * bw + x - bx0] && !isInk(y * W + x)) {
                    out.push(y * W + x);
                }
            }
        }
        return out;
    }

    // Box b less its edge rows and columns of a pixel or two off their
    // middle (a stub where a line joins the marker; a triangle's tip is in
    // the middle); isIn(pixel index) tells the marker's pixels. In place.
    function trimStubs(b, isIn, W) {
        const stubAt = (x0, y0, x1, y1, horizontal) => {
            let n = 0,
                sum = 0;
            for (let y = y0; y <= y1; y++) {
                for (let x = x0; x <= x1; x++) {
                    if (isIn(y * W + x)) {
                        n++;
                        sum += horizontal ? x : y;
                    }
                }
            }
            const len = horizontal ? x1 - x0 + 1 : y1 - y0 + 1;
            const mid = horizontal ? (x0 + x1) / 2 : (y0 + y1) / 2;
            return n <= 2 && n <= 0.3 * len && (n === 0 || Math.abs(sum / n - mid) > Math.max(1, 0.12 * len));
        };
        for (let guard = 0; guard < 4; guard++) {
            let cut = false;
            if (b.y1 - b.y0 >= 3 && stubAt(b.x0, b.y0, b.x1, b.y0, true)) {
                b.y0++;
                cut = true;
            }
            if (b.y1 - b.y0 >= 3 && stubAt(b.x0, b.y1, b.x1, b.y1, true)) {
                b.y1--;
                cut = true;
            }
            if (b.x1 - b.x0 >= 3 && stubAt(b.x0, b.y0, b.x0, b.y1, false)) {
                b.x0++;
                cut = true;
            }
            if (b.x1 - b.x0 >= 3 && stubAt(b.x1, b.y0, b.x1, b.y1, false)) {
                b.x1--;
                cut = true;
            }
            if (!cut) {
                break;
            }
        }
        return b;
    }

    // Is a candidate a piece of line rather than a marker? Stroke-like ink
    // (little filled, no hole) with fewer than three arms reaching its box's
    // edge (a plus or a cross has four), or with lines of the ink leaving
    // it on four sides or more (lines crossing).
    function lineLike(cand, f, ink, W, H) {
        let x0 = Infinity,
            y0 = Infinity,
            x1 = -Infinity,
            y1 = -Infinity;
        const own = new Set(cand);
        for (const i of cand) {
            const x = i % W,
                y = (i - x) / W;
            x0 = Math.min(x0, x);
            x1 = Math.max(x1, x);
            y0 = Math.min(y0, y);
            y1 = Math.max(y1, y);
        }
        // runs of ink around a box's edge, as a loop
        const runsAround = (bx0, by0, bx1, by1, take) => {
            const ring = [];
            for (let x = bx0; x <= bx1; x++) ring.push([x, by0]);
            for (let y = by0 + 1; y <= by1; y++) ring.push([bx1, y]);
            for (let x = bx1 - 1; x >= bx0; x--) ring.push([x, by1]);
            for (let y = by1 - 1; y > by0; y--) ring.push([bx0, y]);
            const on = ring.map(([x, y]) => x >= 0 && y >= 0 && x < W && y < H && take(y * W + x));
            let runs = 0;
            on.forEach((v, k) => {
                if (v && !on[(k + on.length - 1) % on.length]) {
                    runs++;
                }
            });
            return runs || (on.length && on[0] ? 1 : 0);
        };
        if (f.fill < 0.5 && f.hollow < 0.05 && runsAround(x0, y0, x1, y1, (i) => own.has(i)) < 3) {
            return true;
        }
        return runsAround(x0 - 2, y0 - 2, x1 + 2, y1 + 2, (i) => ink[i] === 1) >= 4;
    }

    // The candidates: compact pieces, and the thick spots of the other
    // pieces (lines with markers). Returns [{pix (ink), holes, f
    // (features), piece}].
    function candidates(ink, W, H, cc) {
        const list = [];
        const comps = cc.components;
        const other = new Uint8Array(W * H);
        let anyOther = false;
        for (const c of comps) {
            const w = c.bbox.x1 - c.bbox.x0 + 1,
                h = c.bbox.y1 - c.bbox.y0 + 1;
            const ext = Math.max(w, h);
            const compact = ext >= 4 && ext <= 40 && ext <= 1.6 * Math.min(w, h) && c.area >= 6;
            c.compact = compact;
            if (!compact) {
                if (c.area >= 6) {
                    for (let y = c.bbox.y0; y <= c.bbox.y1; y++) {
                        for (let x = c.bbox.x0; x <= c.bbox.x1; x++) {
                            if (cc.labels[y * W + x] === c.label) {
                                other[y * W + x] = 1;
                            }
                        }
                    }
                    anyOther = true;
                }
                continue;
            }
            // (a bit of a line of the color left on it trimmed off)
            const inPiece = (i) => cc.labels[i] === c.label;
            const allHoles = new Set(holesOf(ink, W, H, c.bbox, inPiece));
            const b = trimStubs(Object.assign({}, c.bbox), (i) => inPiece(i) || allHoles.has(i), W);
            const pix = [],
                holes = [];
            for (let y = b.y0; y <= b.y1; y++) {
                for (let x = b.x0; x <= b.x1; x++) {
                    const i = y * W + x;
                    if (inPiece(i)) {
                        pix.push(i);
                    } else if (allHoles.has(i)) {
                        holes.push(i);
                    }
                }
            }
            const f = describe(pix, holes, W);
            if (f.size >= 4 && !lineLike(pix, f, ink, W, H)) {
                list.push({
                    pix: pix,
                    holes: holes,
                    f: f,
                    piece: c.label
                });
            }
        }
        if (!anyOther) {
            return list;
        }
        // the other pieces with their small holes filled (hollow markers on
        // lines), opened by a disc a little wider than the strokes
        const bg = new Uint8Array(W * H);
        for (let i = 0; i < W * H; i++) {
            bg[i] = other[i] ? 0 : 1;
        }
        const bcc = wpd.vision.connectedComponents(bg, {
            width: W,
            height: H,
            connectivity: 4
        });
        const smallHole = new Uint8Array(bcc.components.length + 1);
        for (const c of bcc.components) {
            const b = c.bbox;
            if (b.x0 > 0 && b.y0 > 0 && b.x1 < W - 1 && b.y1 < H - 1 && c.area <= 900 &&
                Math.max(b.x1 - b.x0, b.y1 - b.y0) <= 40) {
                smallHole[c.label] = 1;
            }
        }
        const filled = new Uint8Array(W * H);
        for (let i = 0; i < W * H; i++) {
            filled[i] = other[i] || smallHole[bcc.labels[i]] ? 1 : 0;
        }
        const dt = wpd.vision.distanceTransform(filled, {
            width: W,
            height: H
        });
        // the strokes' width, on the lines (not the markers)
        const sw = Math.min(4, wpd.strokeClass.strokeWidth(new wpd.Mask(W, H, other), W, H) || 1.5);
        // (pixels k deep and more, grown back by k: strokes up to 2k wide
        // go, a marker's edges come back where they were)
        const re = Math.max(2, Math.round(sw / 2 + 1));
        const core = new Uint8Array(W * H);
        for (let i = 0; i < W * H; i++) {
            core[i] = dt[i] > re ? 1 : 0;
        }
        const opened = wpd.vision.dilateDisc(core, re, {
            width: W,
            height: H
        });
        for (let i = 0; i < W * H; i++) {
            opened[i] = opened[i] && filled[i] ? 1 : 0;
        }
        const occ = wpd.vision.connectedComponents(opened, {
            width: W,
            height: H
        });
        for (const c of occ.components) {
            const w = c.bbox.x1 - c.bbox.x0 + 1,
                h = c.bbox.y1 - c.bbox.y0 + 1;
            const ext = Math.max(w, h);
            if (!(ext >= 4 && ext <= 40 && ext <= 1.6 * Math.min(w, h))) {
                continue;
            }
            // the marker: the spot and what the opening took off it within
            // re + 1 px (corners, a triangle's tip): the pieces of that
            // fringe that end there; those that go on are the line
            const e = re + 1;
            const bx0 = Math.max(0, c.bbox.x0 - e - 1),
                by0 = Math.max(0, c.bbox.y0 - e - 1),
                bx1 = Math.min(W - 1, c.bbox.x1 + e + 1),
                by1 = Math.min(H - 1, c.bbox.y1 + e + 1);
            const ww = bx1 - bx0 + 1,
                wh = by1 - by0 + 1;
            const spot = [];
            for (let y = c.bbox.y0; y <= c.bbox.y1; y++) {
                for (let x = c.bbox.x0; x <= c.bbox.x1; x++) {
                    if (occ.labels[y * W + x] === c.label) {
                        spot.push([x, y]);
                    }
                }
            }
            // 0 outside, 1 the spot, 2 the fringe, 3 filled beyond it
            const zone = new Uint8Array(ww * wh);
            for (let y = by0; y <= by1; y++) {
                for (let x = bx0; x <= bx1; x++) {
                    const i = y * W + x;
                    if (!filled[i]) {
                        continue;
                    }
                    let z = 3;
                    if (occ.labels[i] === c.label) {
                        z = 1;
                    } else {
                        for (const [sx, sy] of spot) {
                            if ((sx - x) * (sx - x) + (sy - y) * (sy - y) <= e * e) {
                                z = 2;
                                break;
                            }
                        }
                    }
                    zone[(y - by0) * ww + x - bx0] = z;
                }
            }
            // fringe pieces touching what is beyond are the line's
            const keep = new Uint8Array(ww * wh);
            const seen = new Uint8Array(ww * wh);
            for (let k = 0; k < ww * wh; k++) {
                if (zone[k] === 1) {
                    keep[k] = 1;
                }
                if (zone[k] !== 2 || seen[k]) {
                    continue;
                }
                const piece = [k];
                seen[k] = 1;
                let stub = false;
                for (let q = 0; q < piece.length; q++) {
                    const kx = piece[q] % ww,
                        ky = (piece[q] - kx) / ww;
                    for (let dy = -1; dy <= 1; dy++) {
                        for (let dx = -1; dx <= 1; dx++) {
                            const x = kx + dx,
                                y = ky + dy;
                            if (x < 0 || y < 0 || x >= ww || y >= wh) {
                                continue;
                            }
                            const j = y * ww + x;
                            if (zone[j] === 3) {
                                stub = true;
                            } else if (zone[j] === 2 && !seen[j]) {
                                seen[j] = 1;
                                piece.push(j);
                            }
                        }
                    }
                }
                if (!stub) {
                    piece.forEach((j) => {
                        keep[j] = 1;
                    });
                }
            }
            // what fills their box (a corner the line leaves from comes
            // back), less an edge row or column of a pixel or two off its
            // middle (a stub where the line joins)
            const b = {
                x0: Infinity,
                y0: Infinity,
                x1: -Infinity,
                y1: -Infinity
            };
            for (let k = 0; k < ww * wh; k++) {
                if (keep[k]) {
                    const x = bx0 + k % ww,
                        y = by0 + Math.floor(k / ww);
                    b.x0 = Math.min(b.x0, x);
                    b.x1 = Math.max(b.x1, x);
                    b.y0 = Math.min(b.y0, y);
                    b.y1 = Math.max(b.y1, y);
                }
            }
            trimStubs(b, (i) => filled[i] === 1, W);
            const pix = [],
                holes = [];
            for (let y = b.y0; y <= b.y1; y++) {
                for (let x = b.x0; x <= b.x1; x++) {
                    const i = y * W + x;
                    if (filled[i]) {
                        (ink[i] ? pix : holes).push(i);
                    }
                }
            }
            const f = pix.length >= 6 ? describe(pix, holes, W) : null;
            if (!f || f.size < 4 || lineLike(pix, f, ink, W, H)) {
                continue;
            }
            list.push({
                pix: pix,
                holes: holes,
                f: f,
                piece: cc.labels[pix[0]]
            });
        }
        return list;
    }

    // the median features of candidates
    function featuresOf(list, members) {
        const f = {};
        for (const k of ['size', 'aspect', 'fill', 'hollow', 'leanX', 'leanY', 'diag', 'corner']) {
            f[k] = median(members.map(b => list[b].f[k]));
        }
        return f;
    }

    // Clustering of the candidates by their features: average linkage up to
    // a distance, then each candidate to the nearest shape's median (as
    // k-means), then shapes with alike medians merged.
    function cluster(list, minCount) {
        // (a sample of the candidates when there are many)
        const step = Math.max(1, Math.ceil(list.length / 400));
        const idx = [];
        for (let b = 0; b < list.length; b += step) {
            idx.push(b);
        }
        const n = idx.length;
        const D = new Float64Array(n * n);
        for (let a = 0; a < n; a++) {
            for (let b = a + 1; b < n; b++) {
                D[a * n + b] = D[b * n + a] = unlike(list[idx[a]].f, list[idx[b]].f);
            }
        }
        const size = new Int32Array(n).fill(1);
        const alive = new Uint8Array(n).fill(1);
        const members = idx.map(b => [b]);
        for (;;) {
            let bi = -1,
                bj = -1,
                bd = Infinity;
            for (let i = 0; i < n; i++) {
                if (!alive[i]) {
                    continue;
                }
                for (let j = i + 1; j < n; j++) {
                    if (alive[j] && D[i * n + j] < bd) {
                        bd = D[i * n + j];
                        bi = i;
                        bj = j;
                    }
                }
            }
            if (bi < 0 || bd > 1.2) {
                break;
            }
            // j into i; average linkage
            for (let k = 0; k < n; k++) {
                if (alive[k] && k !== bi && k !== bj) {
                    const d = (size[bi] * D[bi * n + k] + size[bj] * D[bj * n + k]) / (size[bi] + size[bj]);
                    D[bi * n + k] = D[k * n + bi] = d;
                }
            }
            size[bi] += size[bj];
            members[bi] = members[bi].concat(members[bj]);
            alive[bj] = 0;
        }
        const groups = members.filter((m, i) => alive[i]);
        // the mean features of each, and every candidate to the nearest
        const meanOf = (members) => featuresOf(list, members);
        // then (as k-means) each candidate to the nearest shape's median
        // features, three times; the shapes of fewer than minCount go
        let shapes = groups.filter(g => g.length >= minCount);
        for (let round = 0; round < 3 && shapes.length; round++) {
            const means = shapes.map(meanOf);
            const out = shapes.map(() => []);
            list.forEach((c, b) => {
                let best = -1,
                    bd = Infinity;
                means.forEach((m, k) => {
                    const d = unlike(c.f, m);
                    if (d < bd) {
                        bd = d;
                        best = k;
                    }
                });
                if (best >= 0 && bd <= 2) {
                    out[best].push(b);
                }
            });
            shapes = out.filter(m => m.length >= minCount);
        }
        // shapes whose medians are alike are one, and so are those of one
        // name a little less alike (markers on a line lose a tip or a
        // corner to it on one side or the other)
        const sameName = (a, b) => {
            const na = nameOf(a),
                nb = nameOf(b);
            return na.shape === nb.shape && na.hollow === nb.hollow;
        };
        for (let merged = true; merged;) {
            merged = false;
            const means = shapes.map(meanOf);
            for (let a = 0; a < shapes.length && !merged; a++) {
                for (let b = a + 1; b < shapes.length && !merged; b++) {
                    const d = unlike(means[a], means[b]);
                    if (d <= 1.5 || d <= 1.9 && sameName(means[a], means[b])) {
                        shapes[a] = shapes[a].concat(shapes[b]);
                        shapes.splice(b, 1);
                        merged = true;
                    }
                }
            }
        }
        return shapes.map(members => ({
            members: members,
            f: meanOf(members)
        }));
    }

    // a template from candidates: their ink averaged around the filled
    // shapes' centroids; cells (offsets from the pixel the template is
    // placed on, with weights), the window the shape is told by (the
    // marker's box and a pixel around), the energy and the offset of the
    // marker's middle (the half-coverage box's)
    function template(list, members, W) {
        const ext = Math.max(...members.map(b => list[b].f.size));
        const r = Math.ceil(ext / 2) + 1;
        const tw = 2 * r + 1;
        const T = new Float32Array(tw * tw);
        for (const b of members) {
            const c = list[b];
            for (const i of c.pix) {
                const x = i % W,
                    y = (i - x) / W;
                const tx = Math.round(x + 0.5 - c.f.cx) + r,
                    ty = Math.round(y + 0.5 - c.f.cy) + r;
                if (tx >= 0 && ty >= 0 && tx < tw && ty < tw) {
                    T[ty * tw + tx] += 1 / members.length;
                }
            }
        }
        const on = [];
        let energy = 0,
            mx0 = Infinity,
            mx1 = -Infinity,
            my0 = Infinity,
            my1 = -Infinity;
        for (let ty = 0; ty < tw; ty++) {
            for (let tx = 0; tx < tw; tx++) {
                const t = T[ty * tw + tx];
                if (t > 0.1) {
                    on.push([tx - r, ty - r, t]);
                    energy += t;
                }
                if (t >= 0.5) {
                    mx0 = Math.min(mx0, tx - r);
                    mx1 = Math.max(mx1, tx - r);
                    my0 = Math.min(my0, ty - r);
                    my1 = Math.max(my1, ty - r);
                }
            }
        }
        if (!isFinite(mx0)) {
            mx0 = my0 = 0;
            mx1 = my1 = 0;
        }
        // the window the shape is told by: the marker's box and a pixel
        // around it (a line through it adds less)
        const win = [];
        let sumT = 0,
            sumTT = 0;
        for (let ty = 0; ty < tw; ty++) {
            for (let tx = 0; tx < tw; tx++) {
                if (tx - r < mx0 - 1 || tx - r > mx1 + 1 || ty - r < my0 - 1 || ty - r > my1 + 1) {
                    continue;
                }
                const t = T[ty * tw + tx];
                win.push([tx - r, ty - r, t]);
                sumT += t;
                sumTT += t * t;
            }
        }
        const flat = (cells) => ({
            x: Int32Array.from(cells.map(c => c[0])),
            y: Int32Array.from(cells.map(c => c[1])),
            t: Float64Array.from(cells.map(c => c[2] || 0))
        });
        return {
            r: r,
            on: flat(on),
            win: flat(win),
            sumT: sumT,
            varT: sumTT - sumT * sumT / win.length,
            energy: energy,
            // the marker's middle from the pixel it is placed on (its corner)
            midX: (mx0 + mx1 + 1) / 2,
            midY: (my0 + my1 + 1) / 2
        };
    }

    // the pixels next to ink (8-neighbors), not ink
    function nearOf(ink, W, H) {
        const out = new Uint8Array(W * H);
        for (let y = 0; y < H; y++) {
            for (let x = 0; x < W; x++) {
                if (ink[y * W + x]) {
                    continue;
                }
                let n = 0;
                for (let dy = -1; dy <= 1 && !n; dy++) {
                    for (let dx = -1; dx <= 1 && !n; dx++) {
                        const xx = x + dx,
                            yy = y + dy;
                        if (xx >= 0 && yy >= 0 && xx < W && yy < H && ink[yy * W + xx]) {
                            n = 1;
                        }
                    }
                }
                out[y * W + x] = n;
            }
        }
        return out;
    }

    // the small holes of the pieces: Map piece label -> [pixel]
    function holesByPiece(ink, labels, W, H) {
        const bg = new Uint8Array(W * H);
        for (let i = 0; i < W * H; i++) {
            bg[i] = ink[i] ? 0 : 1;
        }
        const bcc = wpd.vision.connectedComponents(bg, {
            width: W,
            height: H,
            connectivity: 4
        });
        const out = new Map();
        const of = new Map();
        for (const c of bcc.components) {
            const b = c.bbox;
            if (b.x0 > 0 && b.y0 > 0 && b.x1 < W - 1 && b.y1 < H - 1 && c.area <= 900) {
                of.set(c.label, []);
            }
        }
        if (!of.size) {
            return out;
        }
        for (let i = 0; i < W * H; i++) {
            const list = bcc.labels[i] ? of.get(bcc.labels[i]) : null;
            if (list) {
                list.push(i);
            }
        }
        for (const list of of.values()) {
            // the first pixel's upper neighbor is ink: the piece
            const L = labels[list[0] - W];
            if (!out.has(L)) {
                out.set(L, []);
            }
            out.get(L).push(...list);
        }
        return out;
    }

    // Explain the ink of one piece with the templates, best first: at each
    // of its pixels and holes, a template counts if it covers ink or a
    // pixel next to it with 85% of its weight and the piece's unexplained
    // ink under it outweighs the paper by 35% of its energy; the shape is
    // the one whose window correlates best with the unexplained ink.
    // Returns [{x, y, shape (index), likeness}].
    function explain(piece, ctx) {
        const {
            W,
            H,
            ink,
            near,
            labels,
            explained,
            templates
        } = ctx;
        // giant filled/background blobs are not markers
        if (piece.area > Math.min(250000, 0.35 * W * H)) {
            return [];
        }
        const L = piece.label;
        const b = piece.bbox;
        // the template goes on the piece's pixels or in its holes (a
        // hollow marker's middle)
        const centers = (ctx.holes.get(L) || []).slice();
        for (let y = b.y0; y <= b.y1; y++) {
            for (let x = b.x0; x <= b.x1; x++) {
                if (labels[y * W + x] === L) {
                    centers.push(y * W + x);
                }
            }
        }
        // the best template at pixel i: [value, template] or null
        const evaluate = (i) => {
            const x0 = i % W,
                y0 = (i - x0) / W;
            let best = null;
            templates.forEach((tp, k) => {
                const on = tp.on;
                let s = 0,
                    cov = 0;
                for (let q = 0; q < on.x.length; q++) {
                    const x = x0 + on.x[q],
                        y = y0 + on.y[q],
                        t = on.t[q];
                    if (x < 0 || y < 0 || x >= W || y >= H) {
                        s -= t;
                        continue;
                    }
                    const j = y * W + x;
                    if (ink[j]) {
                        cov += t;
                        if (labels[j] === L && !explained[j]) {
                            s += t;
                        }
                    } else if (near[j]) {
                        // a pixel off (thin outlines, the template's blur)
                        cov += t;
                    } else {
                        s -= t;
                    }
                }
                if (cov < 0.85 * tp.energy || s < 0.35 * tp.energy) {
                    return;
                }
                // the shape: the correlation of the template's window with
                // the piece's unexplained ink in it
                const win = tp.win;
                let sI = 0,
                    sTI = 0;
                for (let q = 0; q < win.x.length; q++) {
                    const x = x0 + win.x[q],
                        y = y0 + win.y[q];
                    if (x >= 0 && y >= 0 && x < W && y < H) {
                        const j = y * W + x;
                        if (labels[j] === L && !explained[j]) {
                            sI++;
                            sTI += win.t[q];
                        }
                    }
                }
                const n = win.x.length;
                const den = Math.sqrt(tp.varT * (sI - sI * sI / n));
                const v = den > 0 ? (sTI - tp.sumT * sI / n) / den : 0;
                if (best == null || v > best[0]) {
                    best = [v, k, s / tp.energy];
                }
            });
            return best;
        };
        const nC = centers.length;
        const vals = new Array(nC);
        const alive = new Uint8Array(nC).fill(1);
        for (let q = 0; q < nC; q++) {
            vals[q] = evaluate(centers[q]);
        }
        const out = [];
        for (let guard = 0; guard < 10000; guard++) {
            let bq = -1,
                bv = -Infinity;
            for (let q = 0; q < nC; q++) {
                if (alive[q] && vals[q] && vals[q][0] > bv) {
                    bv = vals[q][0];
                    bq = q;
                }
            }
            if (bq < 0) {
                break;
            }
            const bi = centers[bq],
                bx = bi % W,
                by = (bi - bx) / W;
            const k = vals[bq][1];
            const tp = templates[k];
            // sub-pixel: a parabola through the values either side (same
            // template)
            const vAt = (x, y) => {
                if (x < 0 || y < 0 || x >= W || y >= H) {
                    return -Infinity;
                }
                const v = evaluate(y * W + x);
                return v && v[1] === k ? v[0] : -Infinity;
            };
            const peak = (a, c) => {
                const den = a - 2 * bv + c;
                return isFinite(a) && isFinite(c) && den < 0 ? Math.max(-0.5, Math.min(0.5, 0.5 * (a - c) / den)) : 0;
            };
            const ox = peak(vAt(bx - 1, by), vAt(bx + 1, by)),
                oy = peak(vAt(bx, by - 1), vAt(bx, by + 1));
            out.push({
                x: bx + tp.midX + ox,
                y: by + tp.midY + oy,
                shape: k,
                likeness: +Math.min(1, vals[bq][2]).toFixed(3)
            });
            for (let q = 0; q < tp.on.x.length; q++) {
                if (tp.on.t[q] >= 0.25) {
                    const x = bx + tp.on.x[q],
                        y = by + tp.on.y[q];
                    if (x >= 0 && y >= 0 && x < W && y < H && labels[y * W + x] === L) {
                        explained[y * W + x] = 1;
                    }
                }
            }
            // no second marker on this one; values change only near it
            const rr = 0.35 * (2 * tp.r - 1);
            const reach = 2 * Math.max(...templates.map(t => t.r)) + 1;
            for (let q = 0; q < nC; q++) {
                if (!alive[q]) {
                    continue;
                }
                const i = centers[q],
                    x = i % W,
                    y = (i - x) / W;
                if (Math.abs(x - bx) <= rr && Math.abs(y - by) <= rr) {
                    alive[q] = 0;
                } else if (Math.abs(x - bx) <= reach && Math.abs(y - by) <= reach) {
                    vals[q] = evaluate(i);
                }
            }
        }
        return out;
    }

    // a context for explain() on a few pixels (a candidate, a swatch): their
    // window of the image, with the templates
    function localCtx(pix, W, templates, pad) {
        let x0 = Infinity,
            y0 = Infinity,
            x1 = -Infinity,
            y1 = -Infinity;
        for (const i of pix) {
            const x = i % W,
                y = (i - x) / W;
            x0 = Math.min(x0, x);
            x1 = Math.max(x1, x);
            y0 = Math.min(y0, y);
            y1 = Math.max(y1, y);
        }
        x0 -= pad;
        y0 -= pad;
        const w = x1 + pad - x0 + 1,
            h = y1 + pad - y0 + 1;
        const ink = new Uint8Array(w * h);
        for (const i of pix) {
            const x = i % W,
                y = (i - x) / W;
            ink[(y - y0) * w + x - x0] = 1;
        }
        const cc = wpd.vision.connectedComponents(ink, {
            width: w,
            height: h
        });
        return {
            W: w,
            H: h,
            ink: ink,
            near: nearOf(ink, w, h),
            holes: holesByPiece(ink, cc.labels, w, h),
            labels: cc.labels,
            explained: new Uint8Array(w * h),
            templates: templates,
            components: cc.components
        };
    }

    // Shapes that are two smaller ones overlapping: most of their candidates
    // are explained by two or more markers of the smaller shapes (85% of
    // the ink). They are left out (their ink is explained later).
    function dropComposites(list, shapes, W) {
        const order = shapes.map((g, k) => k).sort((a, b) => shapes[a].f.size - shapes[b].f.size);
        const kept = [];
        for (const k of order) {
            const g = shapes[k];
            const smaller = kept.filter(j => shapes[j].f.size <= 0.8 * g.f.size);
            if (smaller.length) {
                const tps = smaller.map(j => template(list, shapes[j].members, W));
                const pad = Math.max(...tps.map(t => t.r)) + 1;
                let composite = 0;
                for (const b of g.members) {
                    const ctx = localCtx(list[b].pix, W, tps, pad);
                    let placed = 0;
                    for (const c of ctx.components) {
                        placed += explain(c, ctx).length;
                    }
                    let left = 0;
                    for (let i = 0; i < ctx.ink.length; i++) {
                        left += ctx.ink[i] && !ctx.explained[i] ? 1 : 0;
                    }
                    if (placed >= 2 && left <= 0.15 * list[b].pix.length) {
                        composite++;
                    }
                }
                if (composite >= 0.5 * g.members.length) {
                    continue;
                }
            }
            kept.push(k);
        }
        return kept.sort((a, b) => a - b).map(k => shapes[k]);
    }

    // mask: the color's pixels (wpd.Mask, Set); opts: minCount (markers a
    // shape needs, 2). Returns {groups: [{shape ('circle', 'square',
    // 'diamond', 'triangle-up'/'-down'/'-left'/'-right', 'plus', 'cross',
    // 'star'), hollow, name (e.g. 'hollow circle'), size (px), markers: [{x,
    // y, likeness}] (sub-pixel; the middle of the marker's box)}] (most
    // markers first)}. Each group also carries its template
    // (for matchLegend).
    function find(mask, W, H, opts) {
        opts = opts || {};
        const minCount = opts.minCount || 2;
        const ink = new Uint8Array(W * H);
        mask.forEach((i) => {
            ink[i] = 1;
        });
        const cc = wpd.vision.connectedComponents(ink, {
            width: W,
            height: H
        });
        const list = candidates(ink, W, H, cc);
        const shapes = dropComposites(list, cluster(list, minCount), W);
        const templates = shapes.map(g => template(list, g.members, W));
        const ctx = {
            W: W,
            H: H,
            ink: ink,
            near: nearOf(ink, W, H),
            holes: holesByPiece(ink, cc.labels, W, H),
            labels: cc.labels,
            explained: new Uint8Array(W * H),
            templates: templates
        };
        // a marker placed on a candidate is of the candidate's shape (its
        // features tell small shapes apart better than the templates)
        const owner = [];
        shapes.forEach((g, k) => g.members.forEach(b => owner.push([list[b].f.cx, list[b].f.cy, k, 0.3 * g.f.size])));
        const shapeAt = (m) => {
            let best = m.shape,
                bd = Infinity;
            for (const [x, y, k, tol] of owner) {
                const d = Math.hypot(x - m.x, y - m.y);
                if (d <= tol && d < bd) {
                    bd = d;
                    best = k;
                }
            }
            return best;
        };
        const found = templates.map(() => []);
        if (templates.length) {
            for (const c of cc.components) {
                if (c.area >= 6) {
                    for (const m of explain(c, ctx)) {
                        found[shapeAt(m)].push({
                            x: m.x,
                            y: m.y,
                            likeness: m.likeness
                        });
                    }
                }
            }
        }
        const groups = [];
        shapes.forEach((g, k) => {
            if (found[k].length < minCount) {
                return;
            }
            const nm = nameOf(g.f);
            found[k].sort((a, b) => a.x - b.x || a.y - b.y);
            groups.push({
                shape: nm.shape,
                hollow: nm.hollow,
                name: (nm.hollow ? 'hollow ' : '') + nm.shape,
                size: +g.f.size.toFixed(1),
                markers: found[k],
                template: templates[k]
            });
        });
        groups.sort((a, b) => b.markers.length - a.markers.length);
        return {
            groups: groups
        };
    }

    // Legend entries whose swatch is a marker (or a line with a marker) of
    // the color: each matched to the shape whose template explains its
    // swatch best (one entry per shape). imageData; entries from
    // wpd.legendDetection.find; color [r, g, b] and distance. Sets
    // group.legend (the entry's index) on the matched groups.
    function matchLegend(result, imageData, entries, color, distance) {
        const groups = result.groups;
        if (!groups.length || !entries || !entries.length) {
            return result;
        }
        const templates = groups.map(g => g.template);
        const pad = Math.max(...templates.map(t => t.r)) + 2;
        const pairs = [];
        entries.forEach((e, ei) => {
            if (e.kind !== 'marker' && e.kind !== 'stroke') {
                return;
            }
            const s = e.swatch;
            const x0 = Math.max(0, s.x0 - pad),
                y0 = Math.max(0, s.y0 - pad),
                x1 = Math.min(imageData.width - 1, s.x1 + pad),
                y1 = Math.min(imageData.height - 1, s.y1 + pad);
            const w = x1 - x0 + 1,
                h = y1 - y0 + 1;
            const ink = new Uint8Array(w * h);
            for (let y = s.y0; y <= s.y1; y++) {
                for (let x = s.x0; x <= s.x1; x++) {
                    const rgb = wpd.colorUtils.rgbAt(imageData.data, 4 * (y * imageData.width + x), 'over-white');
                    if (wpd.colorUtils.rgbDist(rgb, color) <= distance) {
                        ink[(y - y0) * w + x - x0] = 1;
                    }
                }
            }
            const cc = wpd.vision.connectedComponents(ink, {
                width: w,
                height: h
            });
            const ctx = {
                W: w,
                H: h,
                ink: ink,
                near: nearOf(ink, w, h),
                holes: holesByPiece(ink, cc.labels, w, h),
                labels: cc.labels,
                explained: new Uint8Array(w * h),
                templates: templates
            };
            let best = null;
            for (const c of cc.components) {
                for (const m of explain(c, ctx)) {
                    if (best == null || m.likeness > best.likeness) {
                        best = m;
                    }
                }
            }
            if (best) {
                pairs.push([best.likeness, ei, best.shape]);
            }
        });
        // best first, one entry per shape
        pairs.sort((a, b) => b[0] - a[0]);
        const usedE = new Set(),
            usedG = new Set();
        for (const [, ei, k] of pairs) {
            if (!usedE.has(ei) && !usedG.has(k)) {
                usedE.add(ei);
                usedG.add(k);
                groups[k].legend = ei;
            }
        }
        return result;
    }

    const SHAPES = ['circle', 'square', 'diamond', 'triangle-up', 'triangle-down', 'triangle-left',
        'triangle-right', 'plus', 'cross', 'star'
    ];

    // a shape name as find() gives them ('circle', 'hollow circle', ...)
    function isName(v) {
        if (typeof v !== 'string') {
            return false;
        }
        const n = v.trim().toLowerCase();
        return SHAPES.includes(n.replace(/^hollow /, ''));
    }

    return {
        find: find,
        matchLegend: matchLegend,
        nameOf: nameOf,
        isName: isName,
        SHAPES: SHAPES
    };
})();
