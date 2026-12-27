QUnit.module("Vision primitives and template matcher");

// The template matcher before the summed-area version (WPD 5.4), kept here
// as the reference: on images under 1000 px with templates under 50 px it
// scored every window, so the new matcher must give the same matches.
function oldInBounds(x, y, imageWidth, imageHeight) {
    if (x >= 0 && x < imageWidth && y >= 0 && y < imageHeight) {
        return true;
    }
    return false;
}

function oldGetBBoxData(bbox, binaryData, imageWidth, imageHeight) {
    const data = new Set();
    const w = bbox.xmax - bbox.xmin;
    for (let y = bbox.ymin; y < bbox.ymax; y++) {
        for (let x = bbox.xmin; x < bbox.xmax; x++) {
            if (oldInBounds(x, y, imageWidth, imageHeight)) {
                const i = y * imageWidth + x;
                if (binaryData.has(i)) {
                    const bi = (y - bbox.ymin) * w + (x - bbox.xmin);
                    data.add(bi);
                }
            }
        }
    }
    return data;
}

function oldGetMatchScore(templData, sampleData, w, h, stride) {
    /*
        Normalized cross-correlation (TM_CCORR_NORMED in OpenCV) on binary
        masks: R = t1/sqrt(t2*t3), 1 for a perfect match
            t1 = sum(T_ij*I_ij)
            t2 = sum(T_ij^2)
            t3 = sum(I_ij^2)
    */
    let t1 = 0.0;
    let t2 = 0.0;
    let t3 = 0.0;
    for (let x = 0; x < w; x += stride) {
        for (let y = 0; y < h; y += stride) {
            const idx = y * w + x;
            const Tij = templData.has(idx) ? 1.0 : 0.0;
            const Iij = sampleData.has(idx) ? 1.0 : 0.0;

            t1 += Tij * Iij;
            t2 += Tij ** 2;
            t3 += Iij ** 2;
        }
    }
    const score = (t2 == 0.0 || t3 == 0.0) ? 0.0 : t1 / Math.sqrt(t2 * t3);
    return score;
}

function oldMatchTemplate(templ, matchThreshold, binaryData, imageWidth, imageHeight, raw) {
    const templData = templ.data;
    if (templData == null) {
        return null;
    }
    const w = templ.boundingBox.xmax - templ.boundingBox.xmin;
    const h = templ.boundingBox.ymax - templ.boundingBox.ymin;
    if (w <= 0 || h <= 0) {
        return null;
    }

    const matches = [];

    let matchStride = 1;
    let imageStride = 1;
    if (w > 50 && h > 50) {
        matchStride = 2;
    }
    if (w > 100 && h > 100) {
        matchStride = 4;
    }
    if (imageWidth > 1000 && imageHeight > 1000) {
        imageStride = 2;
    }
    if (imageWidth > 2000 && imageHeight > 2000) {
        imageStride = 4;
    }

    for (let x = 0; x < imageWidth; x += imageStride) {
        for (let y = 0; y < imageHeight; y += imageStride) {
            const sampleBbox = {
                xmin: x,
                ymin: y,
                xmax: x + w,
                ymax: y + h
            };
            const sampleData = oldGetBBoxData(sampleBbox, binaryData, imageWidth, imageHeight);
            if (sampleData.size === 0 || sampleData.size < templData.size / 2) {
                continue;
            }
            const score = oldGetMatchScore(templData, sampleData, w, h, matchStride);
            if (score > matchThreshold) {
                matches.push([x + w / 2, y + h / 2, score, false]);
            }
        }
    }

    // every window over the threshold (the scores to compare)
    if (raw) {
        return matches.map(m => m.slice(0, 3));
    }

    // filter matches - find the largest score in (w,h)
    const filteredMatches = [];
    const filteredSet = new Set();
    for (const m of matches) {
        if (m[3] === true) { // point was already considered
            continue;
        }
        const x = m[0];
        const y = m[1];
        let maxScore = m[2];
        m[3] = true;
        let xf = x;
        let yf = y;
        for (const mtest of matches) {
            const xt = mtest[0];
            const yt = mtest[1];
            const scoret = mtest[2];
            if (Math.abs(x - xt) < w / 2 && (Math.abs(y - yt) < h / 2)) {
                if (scoret > maxScore) {
                    maxScore = scoret;
                    xf = xt;
                    yf = yt;
                }
                mtest[3] = true;
            }
        }
        // add to filtered list only if it's never been added
        const i = yf * imageWidth + xf;
        if (!filteredSet.has(i)) {
            filteredSet.add(i);
            filteredMatches.push([xf, yf, maxScore]);
        }
    }
    return filteredMatches;
}


function maskFromRects(W, H, rects) {
    const m = new wpd.Mask(W, H);
    for (const [x0, y0, x1, y1] of rects) {
        for (let y = y0; y < y1; y++) {
            for (let x = x0; x < x1; x++) {
                m.add(y * W + x);
            }
        }
    }
    return m;
}

QUnit.test("Mask works where a Set of indices did", function(assert) {
    const m = new wpd.Mask(4, 3);
    m.add(5).add(5).add(1).add(-1).add(12);
    assert.equal(m.size, 2);
    assert.ok(m.has(5) && !m.has(4));
    assert.deepEqual(Array.from(m), [1, 5], "iterates in index order");
    assert.ok(m.delete(5) && !m.delete(5));
    assert.equal(m.size, 1);
    const n = wpd.Mask.fromSet(new Set([0, 11]), 4, 3);
    assert.deepEqual(Array.from(n.toSet()), [0, 11]);
    const seen = [];
    n.forEach(i => seen.push(i));
    assert.deepEqual(seen, [0, 11]);
});

QUnit.test("binary data of an image is a Mask", function(assert) {
    const W = 5,
        H = 2;
    const data = new Uint8ClampedArray(W * H * 4).fill(255);
    data[(1 * W + 3) * 4] = 0; // a cyan-ish pixel: far from white
    data[(1 * W + 3) * 4 + 1] = 0;
    const ad = new wpd.AutoDetectionData();
    ad.fgColor = [0, 0, 255];
    ad.colorDistance = 10;
    ad.generateBinaryData({
        data: data,
        width: W,
        height: H
    });
    assert.ok(ad.binaryData instanceof wpd.Mask);
    assert.deepEqual(Array.from(ad.binaryData), [8]);
    ad.setMask(new Set([8, 9]));
    ad.generateBinaryData({
        data: data,
        width: W,
        height: H
    });
    assert.deepEqual(Array.from(ad.binaryData), [8], "inside the mask only");
});

QUnit.test("column and row runs", function(assert) {
    const m = maskFromRects(6, 10, [
        [2, 1, 3, 4],
        [2, 6, 3, 7]
    ]);
    assert.deepEqual(wpd.vision.columnRuns(m, 2), [{
        a: 1,
        b: 3,
        center: 2.5,
        weight: 3
    }, {
        a: 6,
        b: 6,
        center: 6.5,
        weight: 1
    }]);
    assert.deepEqual(wpd.vision.columnRuns(m, 0), []);
    assert.deepEqual(wpd.vision.rowRuns(m, 2).map(r => [r.a, r.b]), [
        [2, 2]
    ]);
    // a Set works too, with the size given
    assert.equal(wpd.vision.columnRuns(new Set([2 * 6 + 1]), 1, 6, 10)[0].center, 2.5);
});

QUnit.test("connected components", function(assert) {
    // a 3x2 block, a diagonal pair (one component with 8, two with 4) and a U
    const m = maskFromRects(12, 8, [
        [0, 0, 3, 2],
        [5, 0, 6, 1],
        [6, 1, 7, 2],
        [8, 3, 9, 7],
        [10, 3, 11, 7],
        [8, 6, 11, 7]
    ]);
    const c8 = wpd.vision.connectedComponents(m);
    assert.equal(c8.components.length, 3);
    const block = c8.components[0];
    assert.equal(block.area, 6);
    assert.deepEqual(block.centroid, [1.5, 1]);
    assert.deepEqual(block.bbox, {
        x0: 0,
        y0: 0,
        x1: 2,
        y1: 1
    });
    assert.ok(Math.abs(block.cov[0] - 2 / 3) < 1e-12 && Math.abs(block.cov[2] - 0.25) < 1e-12, "covariance");
    assert.equal(c8.components[2].area, 4 + 4 + 1, "the U is one component (merged at its bottom)");
    assert.equal(c8.labels[3 * 12 + 8], c8.labels[3 * 12 + 10], "both arms of the U have one label");
    assert.equal(wpd.vision.connectedComponents(m, {
        connectivity: 4
    }).components.length, 4, "the diagonal pair splits with 4-connectivity");
});

QUnit.test("distance transform", function(assert) {
    // a 7 px wide band: the centre is 4 px from the outside
    const m = maskFromRects(20, 9, [
        [0, 1, 20, 8]
    ]);
    const d = wpd.vision.distanceTransform(m);
    assert.equal(d[4 * 20 + 10], 4);
    assert.equal(d[1 * 20 + 10], 1);
    assert.equal(d[0], 0, "outside");
    const single = wpd.Mask.fromSet([5 * 10 + 5], 10, 10);
    const to = wpd.vision.distanceTransform(single, {
        to: 'mask'
    });
    assert.ok(Math.abs(to[8 * 10 + 9] - 5) < 1e-6, "3-4-5 triangle");
    assert.equal(to[5 * 10 + 5], 0);
});

QUnit.test("skeleton of a thick line and an L", function(assert) {
    const W = 40,
        H = 20;
    const m = maskFromRects(W, H, [
        [5, 8, 35, 13]
    ]);
    const s = wpd.vision.skeleton(m);
    for (let x = 10; x < 30; x++) {
        const runs = wpd.vision.columnRuns(s, x);
        assert.equal(runs.length, 1, "one pixel per column at x=" + x);
        assert.equal(runs[0].weight, 1);
        assert.equal(runs[0].a, 10, "in the middle");
    }
    // an L: no pixel with two 4-neighbours at a right angle and no others
    const L = maskFromRects(30, 30, [
        [5, 5, 9, 25],
        [5, 21, 25, 25]
    ]);
    const sk = wpd.vision.skeleton(L);
    let stairs = 0;
    for (const i of sk) {
        const x = i % 30,
            y = Math.floor(i / 30);
        const n = [sk.has(i - 30), sk.has(i + 1), sk.has(i + 30), sk.has(i - 1)];
        const diag = [sk.has(i - 29), sk.has(i + 31), sk.has(i + 29), sk.has(i - 31)];
        const count = n.filter(Boolean).length + diag.filter(Boolean).length;
        if (x > 0 && y > 0 && count === 2 && ((n[0] && n[1]) || (n[1] && n[2]) || (n[2] && n[3]) || (n[3] && n[0]))) {
            stairs++;
        }
    }
    assert.equal(stairs, 0, "no staircase corners");
    assert.ok(wpd.vision.connectedComponents(sk).components.length === 1, "still connected");
});

QUnit.test("robust line fit and evenly spaced positions", function(assert) {
    const xs = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
    const ys = xs.map(x => 2 * x + 1);
    ys[3] = 40; // an outlier
    const f = wpd.vision.huberFit(xs, ys);
    assert.ok(Math.abs(f.slope - 2) < 0.02 && Math.abs(f.intercept - 1) < 0.1, f.slope + ' ' + f.intercept);
    // ticks every 60 px from 100, with label glyph edges mixed in
    const ticks = [100.2, 160, 219.8, 280.1, 340, 400];
    const pos = ticks.concat([131, 187, 255]).sort((a, b) => a - b);
    const r = wpd.vision.ransac1D(pos, {
        tol: 1
    });
    assert.deepEqual(r.inliers.map(i => pos[i]), ticks);
    assert.ok(Math.abs(r.step - 60) < 0.1 && Math.abs(r.offset - 100) < 0.2, r.step + ' ' + r.offset);
    assert.deepEqual(r.k, [0, 1, 2, 3, 4, 5]);
    // seeded sampling for many positions gives the same answer each time
    const many = [];
    for (let k = 0; k < 60; k++) {
        many.push(10 + 7 * k);
    }
    const rnd = wpd.vision.random(7);
    for (let k = 0; k < 40; k++) {
        many.push(rnd() * 420);
    }
    many.sort((a, b) => a - b);
    const a = wpd.vision.ransac1D(many, {
            tol: 0.5,
            samples: 500,
            seed: 3
        }),
        b = wpd.vision.ransac1D(many, {
            tol: 0.5,
            samples: 500,
            seed: 3
        });
    assert.deepEqual(a, b, "deterministic");
    assert.ok(Math.abs(a.step - 7) < 0.01, String(a.step));
});

QUnit.test("template matcher: same matches as before, much faster", function(assert) {
    const rnd = wpd.vision.random(11);
    for (let trial = 0; trial < 6; trial++) {
        const W = 200 + trial * 30,
            H = 150;
        const set = new Set();
        const disk = (cx, cy, r) => {
            for (let y = -r; y <= r; y++) {
                for (let x = -r; x <= r; x++) {
                    if (x * x + y * y <= r * r && cx + x >= 0 && cy + y >= 0 && cx + x < W && cy + y < H) {
                        set.add((cy + y) * W + cx + x);
                    }
                }
            }
        };
        for (let k = 0; k < 15; k++) {
            disk(Math.floor(rnd() * W), Math.floor(rnd() * H), 3 + (k % 3));
        }
        // noise
        for (let k = 0; k < 200; k++) {
            set.add(Math.floor(rnd() * W * H));
        }
        const r = 4;
        const w = 2 * r + 5,
            h = 2 * r + 5;
        const templ = {
            boundingBox: {
                xmin: 0,
                ymin: 0,
                xmax: w,
                ymax: h
            },
            data: new Set()
        };
        for (let y = -r; y <= r; y++) {
            for (let x = -r; x <= r; x++) {
                if (x * x + y * y <= r * r) {
                    templ.data.add((y + 2 + r) * w + x + 2 + r);
                }
            }
        }
        const threshold = 0.4 + trial * 0.05;
        // the same window scores as before, kept by score-sorted NMS
        const before = filterMatches(oldMatchTemplate(templ, threshold, set, W, H, true), w, h, W);
        const now = matchTemplate(templ, threshold, wpd.Mask.fromSet(set, W, H).data, W, H);
        assert.ok(before.length > 0, "matches found");
        assert.deepEqual(now, before, `trial ${trial}: ${before.length} matches`);
        assert.deepEqual(matchTemplate(templ, threshold, set, W, H), before, "from a Set too");
    }
    // speed: 0.8 MP with 273 markers took ~10 s before
    const W = 999,
        H = 800;
    const data = new Uint8Array(W * H);
    let n = 0;
    for (let x = 30; x < W - 30; x += 45) {
        for (let y = 30; y < H - 30; y += 60) {
            for (let dx = -4; dx <= 4; dx++) {
                for (let dy = -4; dy <= 4; dy++) {
                    if (dx * dx + dy * dy <= 16) {
                        data[(y + dy) * W + x + dx] = 1;
                    }
                }
            }
            n++;
        }
    }
    const templ = {
        boundingBox: {
            xmin: 0,
            xmax: 12,
            ymin: 0,
            ymax: 12
        },
        data: new Set()
    };
    for (let x = -4; x <= 4; x++) {
        for (let y = -4; y <= 4; y++) {
            if (x * x + y * y <= 16) {
                templ.data.add((6 + y) * 12 + 6 + x);
            }
        }
    }
    const t0 = performance.now();
    const found = matchTemplate(templ, 0.5, data, W, H);
    const ms = performance.now() - t0;
    assert.equal(found.length, n, "every marker");
    assert.ok(ms < 1500, `0.8 MP in ${Math.round(ms)} ms`);
});

QUnit.test("synthetic marker templates", function(assert) {
    const T = wpd.TemplateMatcherAlgo.syntheticTemplate;
    const count = (t) => t.data.size;
    const circle = T('circle', 10);
    assert.equal(circle.boundingBox.xmax, 14, "size + 2 px margin each side");
    assert.ok(Math.abs(count(circle) - Math.PI * 25) < 8, "disc area " + count(circle));
    assert.equal(count(T('square', 8)), 64);
    assert.ok(Math.abs(count(T('diamond', 10)) - 50) < 12, "diamond area " + count(T('diamond', 10)));
    assert.ok(Math.abs(count(T('triangle', 10)) - 50) < 8, "triangle area " + count(T('triangle', 10)));
    // the triangle points up: more pixels in the bottom half
    const tri = T('triangle', 10);
    const w = tri.boundingBox.xmax;
    let top = 0,
        bottom = 0;
    tri.data.forEach(i => (Math.floor(i / w) < w / 2 ? top++ : bottom++));
    assert.ok(bottom > 2 * top, "apex at the top");
    const hollow = T('circle', 12, {
        hollow: true,
        stroke: 2
    });
    assert.ok(count(hollow) < 0.65 * count(T('circle', 12)), "a ring: " + count(hollow));
    assert.ok(!hollow.data.has(7 * 16 + 7) && !hollow.data.has(8 * 16 + 8), "empty middle");
    assert.ok(count(T('plus', 11)) < count(T('square', 11)) / 2);
    assert.ok(count(T('cross', 11)) < count(T('square', 11)) / 2);
    assert.throws(() => T('star', 10), /unknown marker shape/);
});

QUnit.test("markers matched with a drawn shape, to a fraction of a pixel", function(assert) {
    // discs of radius 5 at fractional centers, joined by a line of the same
    // color (one blob)
    const W = 300,
        H = 120;
    const m = new wpd.Mask(W, H);
    const centers = [
        [40.5, 60.5],
        [100.25, 40.75],
        [170.75, 80.25],
        [250, 50]
    ];
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            const px = x + 0.5,
                py = y + 0.5;
            if (centers.some(([cx, cy]) => (px - cx) ** 2 + (py - cy) ** 2 <= 25)) {
                m.add(y * W + x);
            }
        }
    }
    for (let k = 1; k < centers.length; k++) {
        const [ax, ay] = centers[k - 1],
            [bx, by] = centers[k];
        for (let t = 0; t <= 1; t += 0.002) {
            const x = Math.floor(ax + t * (bx - ax)),
                y = Math.floor(ay + t * (by - ay));
            m.add(y * W + x);
            m.add((y + 1) * W + x);
        }
    }
    const templ = wpd.TemplateMatcherAlgo.syntheticTemplate('circle', 10);
    const found = refineMatches(templ, matchTemplate(templ, 0.6, m.data, W, H), m, W, H);
    assert.equal(found.length, centers.length, "one match per disc");
    for (const [cx, cy] of centers) {
        const f = found.find(p => Math.hypot(p[0] - cx, p[1] - cy) < 2);
        assert.ok(f && Math.hypot(f[0] - cx, f[1] - cy) < 0.35, `(${cx}, ${cy}) -> ${f && f.slice(0, 2).map(v => v.toFixed(2))}`);
    }
});

QUnit.test("custom-x extends the end segment to the end of the ink", function(assert) {
    const E = wpd.CustomIndependents.extendEnd;
    const ink = [0, 1, 2, 3, 4, 5],
        xs = [0.5, 1.5, 2.5, 3.5, 4.5],
        ys = [1, 3, 5, 7, 9];
    assert.equal(E(ink, xs, ys, 0), 0, "before the first knot, along its segment");
    assert.equal(E(ink, xs, ys, 5), 10, "after the last knot");
    assert.equal(E(ink, xs, ys, 5.5), null, "beyond the ink");
    assert.equal(E(ink, xs, ys, -1), null);
    assert.equal(E([0, 1], [0.5], [4], 0.2), 4, "one knot: its value");
});

QUnit.test("template matching: touching markers are two matches (best score first)", function(assert) {
    // 150 pairs of 9 px discs 5-9 px apart at random angles; the scan-order
    // filter lost about 1 in 18 of them
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const templ = {
        boundingBox: {
            xmin: 0,
            ymin: 0,
            xmax: 11,
            ymax: 11
        },
        data: new Set()
    };
    for (let y = 0; y < 11; y++) {
        for (let x = 0; x < 11; x++) {
            if ((x + 0.5 - 5.5) ** 2 + (y + 0.5 - 5.5) ** 2 <= 4.5 * 4.5) {
                templ.data.add(y * 11 + x);
            }
        }
    }
    let missed = 0,
        extra = 0;
    for (let t = 0; t < 150; t++) {
        const W = 60,
            H = 60;
        const d = new Uint8Array(W * H);
        const sep = 5 + 4 * rnd(),
            ang = Math.PI * rnd();
        const a = [25 + rnd(), 25 + rnd()],
            b = [a[0] + sep * Math.cos(ang), a[1] + sep * Math.sin(ang)];
        for (const [cx, cy] of [a, b]) {
            for (let y = 0; y < H; y++) {
                for (let x = 0; x < W; x++) {
                    if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= 4.5 * 4.5) {
                        d[y * W + x] = 1;
                    }
                }
            }
        }
        const m = refineMatches(templ, matchTemplate(templ, 0.6, d, W, H), d, W, H);
        const used = new Set();
        for (const p of [a, b]) {
            const k = m.findIndex((q, j) => !used.has(j) && Math.hypot(q[0] - p[0], q[1] - p[1]) < 3);
            if (k < 0) {
                missed++;
            } else {
                used.add(k);
            }
        }
        extra += m.length - used.size;
    }
    assert.equal(missed, 0, "no marker missed");
    assert.equal(extra, 0, "no extra matches");
});

// Zhang-Suen thinning and staircase pruning as written before the pixel
// list (WPD 5.5): the reference for the faster skeleton
function referenceSkeleton(mask, w, h) {
    const s = new Uint8Array(w * h);
    for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
            s[y * w + x] = mask.has(y * w + x) ? 1 : 0;
        }
    }
    const off = [-w, -w + 1, 1, w + 1, w, w - 1, -1, -w - 1];
    let changed = true;
    while (changed) {
        changed = false;
        for (let pass = 0; pass < 2; pass++) {
            const del = [];
            for (let i = 0; i < w * h; i++) {
                if (!s[i]) {
                    continue;
                }
                const p = off.map(o => s[i + o]);
                let b = 0,
                    a = 0;
                for (let k = 0; k < 8; k++) {
                    b += p[k];
                    if (!p[k] && p[(k + 1) % 8]) {
                        a++;
                    }
                }
                if (b < 2 || b > 6 || a !== 1) {
                    continue;
                }
                if (pass === 0 ? (p[0] && p[2] && p[4]) || (p[2] && p[4] && p[6]) :
                    (p[0] && p[2] && p[6]) || (p[0] && p[4] && p[6])) {
                    continue;
                }
                del.push(i);
            }
            del.forEach(i => (s[i] = 0));
            changed = changed || del.length > 0;
        }
    }
    const pairs = [
        [0, 2, 1],
        [2, 4, 3],
        [4, 6, 5],
        [6, 0, 7]
    ];
    for (let i = 0; i < w * h; i++) {
        if (!s[i]) {
            continue;
        }
        for (const [a, b, diag] of pairs) {
            if (!s[i + off[a]] || !s[i + off[b]]) {
                continue;
            }
            let others = 0;
            for (let k = 0; k < 8; k++) {
                if (k !== a && k !== b && k !== diag && s[i + off[k]]) {
                    others++;
                }
            }
            if (others === 0) {
                s[i] = 0;
                break;
            }
        }
    }
    return s;
}

QUnit.test("skeleton is the reference Zhang-Suen thinning on random masks", function(assert) {
    let seed = 11;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let t = 0; t < 12; t++) {
        const W = 20 + Math.floor(rnd() * 60),
            H = 20 + Math.floor(rnd() * 50);
        const m = new wpd.Mask(W, H);
        // blobs, thick strokes and noise, up to the image's edges
        for (let k = 0; k < 6; k++) {
            const cx = rnd() * W,
                cy = rnd() * H,
                r = 1 + rnd() * 8;
            for (let y = 0; y < H; y++) {
                for (let x = 0; x < W; x++) {
                    if (Math.hypot(x - cx, y - cy) <= r) {
                        m.add(y * W + x);
                    }
                }
            }
        }
        for (let x = 0; x < W; x++) {
            const y0 = Math.round(H / 2 + H / 3 * Math.sin(x / 7 + t));
            for (let d = 0; d < 1 + t % 4; d++) {
                m.add((Math.min(H - 1, y0 + d)) * W + x);
            }
        }
        for (let i = 0; i < W * H; i++) {
            if (rnd() < 0.08 * (t % 3)) {
                m.add(i);
            }
        }
        const got = wpd.vision.skeleton(m).data;
        const want = referenceSkeleton(m, W, H);
        assert.ok(got.every((v, i) => v === want[i]), `mask ${t} (${W}×${H}, ${m.size} px)`);
    }
});

QUnit.test("dilateDisc is the distance transform within r, and its complement erodes", function(assert) {
    let seed = 21;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const masks = [];
    for (let t = 0; t < 6; t++) {
        const W = 15 + Math.floor(rnd() * 40),
            H = 10 + Math.floor(rnd() * 30);
        const m = new Uint8Array(W * H);
        const p = [0.01, 0.05, 0.3, 0.7, 0.97, 0.5][t];
        for (let i = 0; i < m.length; i++) {
            m[i] = rnd() < p ? 1 : 0;
        }
        masks.push([m, W, H]);
    }
    masks.push([new Uint8Array(12 * 9), 12, 9], [new Uint8Array(12 * 9).fill(1), 12, 9]);
    for (const [m, W, H] of masks) {
        const opts = {
            width: W,
            height: H
        };
        const to = wpd.vision.distanceTransform(m, Object.assign({
            to: 'mask'
        }, opts));
        const off = wpd.vision.distanceTransform(m, opts);
        for (const r of [1, 2, 3, 4, 6]) {
            const d = wpd.vision.dilateDisc(m, r, opts);
            assert.ok(d.every((v, i) => v === (to[i] <= r ? 1 : 0)), `dilate ${W}×${H}, r ${r}`);
            const flipped = m.map(v => 1 - v);
            const e = wpd.vision.dilateDisc(flipped, r, opts).map(v => 1 - v);
            assert.ok(e.every((v, i) => v === (off[i] > r ? 1 : 0)), `erode ${W}×${H}, r ${r}`);
        }
    }
});

QUnit.test("template matcher squeezeTemplate and extractTemplate do not hang on 1-px or empty regions (#499)", function(assert) {
    const W = 100,
        H = 100;
    const ad = new wpd.AutoDetectionData();
    ad.imageWidth = W;
    ad.imageHeight = H;
    // single 1-px-wide vertical stroke: previously triggered an infinite loop in squeezeTemplate
    ad.binaryData = wpd.Mask.fromSet([40 * W + 50, 41 * W + 50, 42 * W + 50], W, H);
    const algo = new wpd.TemplateMatcherAlgo();
    algo.setSeedPixel({
        x: 50,
        y: 41
    });
    const templ = algo.extractTemplate(ad);
    assert.ok(templ != null && templ.data.size === 3, "1-px-wide feature extracted cleanly");

    // empty bbox in squeezeTemplate returns null instead of looping forever
    algo.imageWidth = W;
    algo.imageHeight = H;
    algo.binaryData = new wpd.Mask(W, H);
    assert.strictEqual(algo.squeezeTemplate({
        xmin: 10,
        xmax: 20,
        ymin: 10,
        ymax: 20
    }), null, "empty bbox returns null");

    // skeleton respects maxPasses on a large solid mask
    const solid = maskFromRects(100, 100, [
        [2, 2, 98, 98]
    ]);
    const partial = wpd.vision.skeleton(solid, {
        maxPasses: 3
    });
    assert.ok(partial.size > 0 && partial.size < solid.size, "skeleton stops cleanly at maxPasses");
});
