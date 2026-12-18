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

QUnit.module("Paths and SVG import tests");

QUnit.test("paths: sampling, data, hit test, transform", function(assert) {
    const M = wpd.annotationModel;
    const p = M.create('path', {
        n: [{
            p: [0, 0],
            o: [0, 50]
        }, {
            p: [100, 0],
            i: [100, 50]
        }],
        closed: false
    }, {
        width: 2
    });
    assert.equal(M.pathData(p), 'M0 0 C0 50 100 50 100 0');
    const pts = M.samplePath(p, 16);
    assert.equal(pts.length, 17);
    const mid = pts[8];
    assert.ok(Math.abs(mid[0] - 50) < 1e-9 && Math.abs(mid[1] - 37.5) < 1e-9, "midpoint of the curve");
    assert.ok(M.hitTest(p, 50, 38, 2), "on the curve");
    assert.notOk(M.hitTest(p, 50, 5, 2), "not on the chord");
    const b = M.bounds(p);
    assert.ok(Math.abs(b.height - 37.5) < 0.5, "bounds follow the curve");

    const moved = M.translate(p, 10, 5);
    assert.deepEqual(moved.n[0].o, [10, 55]);
    const fitted = M.fitTo(p, {
        x: 0,
        y: 0,
        width: 100,
        height: 37.5
    }, {
        x: 0,
        y: 0,
        width: 50,
        height: 37.5
    });
    assert.deepEqual(fitted.n[1].i, [50, 50]);

    const tri = M.create('path', {
        n: [{
            p: [0, 0]
        }, {
            p: [10, 0]
        }, {
            p: [0, 10]
        }],
        closed: true
    }, {
        fill: '#ff0000'
    });
    assert.equal(M.pathData(tri), 'M0 0 L10 0 L0 10 Z');
    assert.ok(M.hitTest(tri, 2, 2, 0.5), "inside a filled closed path");
});

QUnit.test("freehand: simplify and smooth", function(assert) {
    const M = wpd.annotationModel;
    const line = [];
    for (let x = 0; x <= 100; x++) line.push([x, 0.2 * Math.sin(x)]);
    assert.equal(M.simplify(line, 1).length, 2, "a wobbly line is two points");
    const circle = [];
    for (let k = 0; k <= 64; k++) circle.push([50 + 40 * Math.cos(k / 64 * 2 * Math.PI), 50 + 40 * Math.sin(k / 64 * 2 * Math.PI)]);
    const obj = wpd.AnnotationPencilTool.toPath(circle, 1, 8, {
        color: '#000000',
        width: 2
    });
    assert.ok(obj.closed, "ends at the start: closed");
    assert.ok(obj.n.length >= 8 && obj.n.length <= 24, obj.n.length + " nodes");
    assert.ok(obj.n.every(nd => nd.s), "all smooth");
    let worst = 0;
    for (const q of M.samplePath(obj, 16)) worst = Math.max(worst, Math.abs(Math.hypot(q[0] - 50, q[1] - 50) - 40));
    assert.ok(worst < 1, "stays on the circle: " + worst);
    assert.equal(wpd.AnnotationPencilTool.toPath([
        [0, 0],
        [0.5, 0]
    ], 1, 8, {}), null, "a dot is not a stroke");
});

QUnit.test("path split", function(assert) {
    const U = wpd.annotationToolUtils;
    const M = wpd.annotationModel;
    const p = M.create('path', {
        n: [{
            p: [0, 0],
            o: [0, 50]
        }, {
            p: [100, 0],
            i: [100, 50]
        }],
        closed: false
    }, {});
    const split = U.splitPath(p, 0, 0.5);
    assert.equal(split.n.length, 3);
    assert.deepEqual(split.n[1].p, [50, 37.5]);
    // same shape
    const a = M.samplePath(p, 64),
        b = M.samplePath(split, 32);
    for (const q of b) {
        const d = Math.min.apply(null, a.map(r => Math.hypot(r[0] - q[0], r[1] - q[1])));
        assert.ok(d < 1.5, "on the original curve");
    }
    const near = U.nearestOnPath(p, 50, 40);
    assert.equal(near.k, 0);
    assert.ok(Math.abs(near.t - 0.5) < 0.03);
});

QUnit.test("SVG path data: all commands", function(assert) {
    const S = wpd.svgImport;
    const [a] = S.parsePathData('M10 10 h20 v20 H10 z');
    assert.ok(a.closed);
    assert.deepEqual(a.n.map(n => n.p), [
        [10, 10],
        [30, 10],
        [30, 30],
        [10, 30]
    ]);
    const [b] = S.parsePathData('m0,0 c10,0 20,10 20,20 s-10,20 -20,20');
    assert.deepEqual(b.n.map(n => n.p), [
        [0, 0],
        [20, 20],
        [0, 40]
    ]);
    assert.deepEqual(b.n[1].o, [20, 30], "S reflects the previous control point");
    assert.ok(b.n[1].s, "a smooth node");
    const [q] = S.parsePathData('M0 0 Q 30 30 60 0 T 120 0');
    assert.deepEqual(q.n[0].o, [20, 20], "quadratic to cubic");
    assert.deepEqual(q.n[2].p, [120, 0]);
    // two subpaths, implicit lineto after M
    const two = S.parsePathData('M0 0 10 0 10 10 M50 50 L60 60');
    assert.equal(two.length, 2);
    assert.equal(two[0].n.length, 3);
    // arcs: a half circle of radius 10, flags without separators
    const [arc] = S.parsePathData('M0 0 a10 10 0 01 20 0');
    const M = wpd.annotationModel;
    let worst = 0;
    for (const pt of M.samplePath({
            type: 'path',
            n: arc.n,
            closed: false
        }, 32)) {
        worst = Math.max(worst, Math.abs(Math.hypot(pt[0] - 10, pt[1]) - 10));
    }
    assert.ok(worst < 0.01, "on the circle: " + worst);
    assert.deepEqual(arc.n[arc.n.length - 1].p, [20, 0]);
    const minY = Math.min.apply(null, M.samplePath({
        type: 'path',
        n: arc.n
    }, 32).map(p => p[1]));
    assert.ok(Math.abs(minY + 10) < 0.01, "sweep 1 goes up (y down): " + minY);
});

QUnit.test("SVG import: shapes, transforms, styles, viewBox, text, images", function(assert) {
    const S = wpd.svgImport;
    const refs = [];
    const objects = S.toObjects(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200" viewBox="0 0 200 100">
        <style>.blue { stroke: #0000ff; }</style>
        <defs><rect id="hidden" width="5" height="5"/></defs>
        <rect x="10" y="10" width="20" height="10" fill="#ff0000" stroke="none"/>
        <g transform="translate(50 0) scale(2)">
            <circle cx="10" cy="10" r="5" fill="none" stroke="#00ff00" stroke-width="1"/>
            <line class="blue" x1="0" y1="20" x2="10" y2="20" stroke-width="0.5" stroke-dasharray="2 2"/>
        </g>
        <polygon points="0,90 10,80 20,90" fill="#000000"/>
        <polyline points="100,0 110,10 120,0" fill="none" stroke="#000"/>
        <path d="M150 10 C160 0 170 20 180 10" fill="none" stroke="#123456" stroke-width="3"/>
        <text x="100" y="60" font-size="10" fill="#333333" font-weight="bold">Hello  world</text>
        <image x="150" y="60" width="20" height="10" href="data:image/png;base64,AAAA"/>
        <image x="0" y="0" width="5" height="5" href="http://example.com/a.png"/>
    </svg>`, (url) => {
        refs.push(url);
        return 'r' + refs.length;
    });
    assert.deepEqual(objects.map(o => o.type), ['rect', 'ellipse', 'line', 'polygon', 'path', 'path', 'text', 'image']);
    const [rect, circle, line, poly, polyline, path, text, image] = objects;
    assert.deepEqual(rect.p, [
        [10, 10],
        [30, 10],
        [30, 20],
        [10, 20]
    ], "viewBox units");
    assert.equal(rect.fill, '#ff0000');
    assert.equal(rect.fillOpacity, 1, "solid fill");
    assert.deepEqual(circle.c, [70, 20], "group transform");
    assert.deepEqual(circle.a, [10, 0]);
    assert.equal(circle.color, '#00ff00');
    assert.equal(circle.width, 2, "stroke scales with the transform");
    assert.equal(line.color, '#0000ff', "class from a <style>");
    assert.ok(line.dash);
    assert.equal(poly.fill, '#000000');
    assert.equal(polyline.n.length, 3);
    assert.notOk(polyline.closed);
    assert.equal(path.width, 3);
    assert.deepEqual(path.n[0].o, [160, 0]);
    assert.equal(text.text, 'Hello world');
    assert.ok(text.bold);
    assert.ok(Math.abs(text.size - 10) < 0.01);
    assert.ok(text.at[1] < 60 && text.at[1] > 45, "top of the text: " + text.at[1]);
    assert.equal(image.ref, 'r1');
    assert.deepEqual(refs, ['data:image/png;base64,AAAA'], "external images are skipped");

    assert.equal(S.toObjects('not svg', () => null), null);
});

QUnit.test("SVG import: WPD's own SVG comes back exactly; placing on the page", function(assert) {
    const S = wpd.svgImport;
    const M = wpd.annotationModel;
    const objects = [M.create('rect', {
        p: [
            [0, 0],
            [10, 0],
            [10, 10],
            [0, 10]
        ]
    }, {}), {
        type: 'image',
        color: '#000',
        width: 0,
        p: [
            [20, 20],
            [40, 20],
            [40, 30],
            [20, 30]
        ],
        ref: 'old'
    }];
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><metadata id="wpd-metadata">${
        JSON.stringify({generator: 'WebPlotDigitizer', annotations: objects})}</metadata>
        <g data-index="1"><image href="data:image/png;base64,BBBB"/></g></svg>`;
    const back = S.toObjects(svg, (url) => url === 'data:image/png;base64,BBBB' ? 'new' : null);
    assert.deepEqual(back[0], objects[0]);
    assert.equal(back[1].ref, 'new');

    // too large: scaled to 90% and centered
    const big = [M.create('rect', {
        p: [
            [0, 0],
            [1000, 0],
            [1000, 500],
            [0, 500]
        ]
    }, {
        width: 2
    })];
    const placed = S.place(big, 200, 200);
    const b = M.bounds(placed[0]);
    assert.ok(Math.abs(b.width - 180) < 1e-9 && Math.abs(b.x - 10) < 1e-9 && Math.abs(b.y - 55) < 1e-9);
    const small = S.place(objects.slice(0, 1), 200, 200);
    assert.deepEqual(small[0], objects[0], "fits: left as is");
});

QUnit.test("SVG import: nothing in the SVG runs", function(assert) {
    const done = assert.async();
    window.__svgImportRan = 0;
    const objects = wpd.svgImport.toObjects(`<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">
        <script>window.parent.__svgImportRan++; window.__svgImportRan++;</script>
        <foreignObject width="10" height="10"><img xmlns="http://www.w3.org/1999/xhtml" src="x:" onerror="window.parent.__svgImportRan++; window.__svgImportRan++"/></foreignObject>
        <image href="x:" width="5" height="5" onerror="window.parent.__svgImportRan++; window.__svgImportRan++"/>
        <style>rect { stroke: #00ff00; }</style>
        <rect x="10" y="10" width="20" height="10" fill="#ff0000" onload="window.parent.__svgImportRan++"/>
        <a href="javascript:window.parent.__svgImportRan++"><circle cx="50" cy="50" r="5" fill="#0000ff"/></a>
    </svg>`, () => 'r');
    assert.deepEqual(objects.map(o => o.type), ['rect', 'ellipse'], "the drawing is still imported");
    assert.equal(objects[0].color, '#00ff00', "its own styles still apply");
    assert.notEqual(getComputedStyle(document.body).getPropertyValue('stroke'), 'rgb(0, 255, 0)');
    // a WPD SVG's picture must be data too
    const linked = wpd.svgImport.toObjects(`<svg xmlns="http://www.w3.org/2000/svg">
        <metadata id="wpd-metadata">{"generator": "WebPlotDigitizer", "annotations": [{"type": "image", "p": [[0, 0], [5, 0], [5, 5], [0, 5]], "ref": "x"}]}</metadata>
        <g data-index="0"><image href="https://example.com/beacon.png"/></g>
    </svg>`, () => 'r');
    assert.deepEqual(linked, [], "a linked picture is left out");
    setTimeout(() => {
        assert.equal(window.__svgImportRan, 0, "no script or handler ran");
        delete window.__svgImportRan;
        done();
    }, 300);
});
