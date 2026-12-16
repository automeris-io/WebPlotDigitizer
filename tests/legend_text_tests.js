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

QUnit.module("Text and legend detection");

// a 640×480 chart: frame 80..580 × 60..400, ticks with labels, a title, axis
// labels, a legend (block, stroke, marker) in the top right, a row of red
// circles and a gray dashed line
const LEGEND = [
    ['#1f77b4', 'block', 'Alpha'],
    ['#ff7f0e', 'stroke', 'Beta'],
    ['#2ca02c', 'marker', 'Gamma']
];

function legendChart(opts) {
    opts = opts || {};
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 480;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 640, 480);
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 2;
    ctx.strokeRect(80, 60, 500, 340);
    ctx.lineWidth = 1;
    ctx.fillStyle = '#000';
    ctx.font = '13px sans-serif';
    for (let k = 0; k <= 5; k++) {
        const x = 80 + k * 100,
            y = 400 - k * 68;
        ctx.beginPath();
        ctx.moveTo(x + 0.5, 400);
        ctx.lineTo(x + 0.5, 406);
        ctx.moveTo(80, y + 0.5);
        ctx.lineTo(74, y + 0.5);
        ctx.stroke();
        ctx.fillText(String(k), x - 3, 421);
        ctx.fillText(String(k * 20), 46, y + 5);
    }
    ctx.font = 'bold 20px sans-serif';
    ctx.fillText('Response of the system', 200, 40);
    ctx.font = '15px sans-serif';
    ctx.fillText('Time (s)', 300, 450);
    // a row of identical red circles: markers, not text
    ctx.fillStyle = '#d62728';
    for (let k = 0; k < 8; k++) {
        ctx.beginPath();
        ctx.arc(120 + k * 18, 300, 5, 0, 2 * Math.PI);
        ctx.fill();
    }
    // a gray dashed line
    ctx.strokeStyle = '#7f7f7f';
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 5]);
    ctx.beginPath();
    ctx.moveTo(100, 250);
    ctx.lineTo(560, 200);
    ctx.stroke();
    ctx.setLineDash([]);
    // the legend
    if (opts.legendFrame) {
        ctx.strokeStyle = '#999';
        ctx.lineWidth = 1;
        ctx.strokeRect(449.5, 74.5, 115, 76);
    }
    ctx.font = '14px sans-serif';
    LEGEND.forEach(([color, kind, label], k) => {
        const y = 90 + k * 22;
        ctx.fillStyle = color;
        ctx.strokeStyle = color;
        if (kind === 'block') {
            ctx.fillRect(458, y - 6, 20, 12);
        } else if (kind === 'stroke') {
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(456, y);
            ctx.lineTo(480, y);
            ctx.stroke();
        } else {
            ctx.beginPath();
            ctx.arc(468, y, 5, 0, 2 * Math.PI);
            ctx.fill();
        }
        ctx.fillStyle = '#222';
        ctx.fillText(label, 488, y + 5);
    });
    return ctx.getImageData(0, 0, 640, 480);
}

const inBox = (l, x, y) => x >= l.x0 && x <= l.x1 && y >= l.y0 && y <= l.y1;

QUnit.test("text lines: title, axis label, tick labels, legend labels; not markers or dashes", function(assert) {
    const im = legendChart();
    const frame = wpd.plotFrame.detect(im);
    const text = wpd.textDetection.find(im, {
        frame: frame
    });
    const lineAt = (x, y) => text.lines.find(l => inBox(l, x, y));
    // what is near (x, y), for the failure message
    const around = (x, y) => JSON.stringify(text.components.filter(c => Math.abs((c.bbox.x0 + c.bbox.x1) / 2 - x) < 25 &&
        Math.abs((c.bbox.y0 + c.bbox.y1) / 2 - y) < 15).map(c => [c.bbox.x0, c.bbox.y0, c.w, c.h, c.area,
        +c.fill.toFixed(2), c.color.map(Math.round)
    ])) + ' lines ' + JSON.stringify(text.lines.filter(l => Math.abs(l.y0 - y) < 20 && Math.abs(l.x0 - x) < 40)
        .map(l => [l.x0, l.y0, l.x1, l.y1, l.members.length]));
    assert.ok(lineAt(300, 32), "the title");
    const title = lineAt(300, 32);
    assert.ok(title.x0 <= 202 && title.x1 >= 420, "the whole title is one line: " + title.x0 + ".." + title.x1);
    assert.ok(lineAt(320, 445), "the axis label");
    for (let k = 0; k <= 5; k++) {
        assert.ok(lineAt(80 + k * 100, 416), "tick label " + k + " (a lone digit, outside the plot area) " +
            around(80 + k * 100, 416));
        assert.ok(lineAt(50, 400 - k * 68), "tick label " + k * 20 + " " + around(52, 400 - k * 68));
    }
    for (let k = 0; k < 3; k++) {
        assert.ok(lineAt(500, 90 + k * 22), "legend label " + LEGEND[k][2]);
    }
    assert.notOk(text.lines.some(l => l.y0 <= 300 && l.y1 >= 300 && l.x1 >= 115 && l.x0 <= 250),
        "the red circles are markers");
    assert.notOk(text.lines.some(l => inBox(l, 300, 222) || inBox(l, 200, 239)), "the dashes are a line");
    const m = wpd.textDetection.mask(text, 640, 480);
    let titleMasked = 0;
    for (let y = title.y0; y <= title.y1; y++) {
        for (let x = title.x0; x <= title.x1; x++) {
            titleMasked += m.has(y * 640 + x) ? 1 : 0;
        }
    }
    assert.ok(titleMasked > 0.5 * (title.x1 - title.x0 + 1) * (title.y1 - title.y0 + 1), "title pixels masked");
    assert.notOk(m.has(300 * 640 + 120), "circle not masked");
});

QUnit.test("legend entries: colors, kinds, labels; the exclusion mask", function(assert) {
    const im = legendChart({
        legendFrame: true
    });
    const frame = wpd.plotFrame.detect(im);
    assert.equal(Math.round(frame.box.x0), 82, "the plot frame, not the legend frame");
    const text = wpd.textDetection.find(im, {
        frame: frame
    });
    const legend = wpd.legendDetection.find(im, {
        text: text,
        frame: frame
    });
    assert.equal(legend.entries.length, 3, "three entries");
    legend.entries.forEach((e, k) => {
        const want = LEGEND[k][0];
        const rgb = [1, 3, 5].map(i => parseInt(want.slice(i, i + 2), 16));
        assert.ok(Math.hypot(e.color[0] - rgb[0], e.color[1] - rgb[1], e.color[2] - rgb[2]) < 25,
            LEGEND[k][2] + " color " + e.color);
        assert.equal(e.kind, LEGEND[k][1], LEGEND[k][2] + " kind");
        assert.ok(e.label.x0 >= 486 && e.label.x0 <= 492, "label starts after the swatch");
    });
    assert.ok(legend.frameComponent, "the frame around the legend");
    const ex = wpd.legendDetection.exclusionMask(text, legend, 640, 480);
    assert.ok(ex.has(90 * 640 + 468), "a swatch is excluded");
    assert.ok(ex.has(75 * 640 + 500), "the legend frame is excluded");
    assert.notOk(ex.has(300 * 640 + 120), "data markers are not");
    assert.notOk(ex.has(250 * 640 + 101), "the dashed line is not");
});

QUnit.test("no legend: labels next to text-colored marks are not entries", function(assert) {
    const canvas = document.createElement('canvas');
    canvas.width = 300;
    canvas.height = 200;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 300, 200);
    ctx.fillStyle = '#000';
    ctx.font = '14px sans-serif';
    ctx.fillText('- a note in the margin', 40, 100);
    const im = ctx.getImageData(0, 0, 300, 200);
    const legend = wpd.legendDetection.find(im);
    assert.equal(legend.entries.length, 0);
    assert.equal(legend.box, null);
});
