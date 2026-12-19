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

QUnit.module("Label reader");

// a label drawn on a 200×60 canvas at (20.3, 40): text, or [base, exponent]
// drawn as a superscript; returns {imageData, box (the main text's ink)}
function drawLabel(label, font, size, opts) {
    opts = opts || {};
    const canvas = document.createElement('canvas');
    canvas.width = 200;
    canvas.height = 60;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = opts.paper || '#fff';
    ctx.fillRect(0, 0, 200, 60);
    ctx.fillStyle = opts.ink || '#222';
    const weight = opts.weight ? opts.weight + ' ' : '';
    ctx.font = `${weight}${size}px ${font}`;
    const base = 40;
    if (Array.isArray(label)) {
        ctx.fillText(label[0], 20.3, base);
        const w = ctx.measureText(label[0]).width;
        ctx.font = `${weight}${Math.round(0.7 * size)}px ${font}`;
        ctx.fillText(label[1].replace('-', '−'), 20.3 + w + 1, base - Math.round(0.45 * size));
    } else {
        ctx.fillText(label, 20.3, base);
    }
    const imageData = ctx.getImageData(0, 0, 200, 60);
    const paper = wpd.colorUtils.paperColor(imageData);
    let x0 = 200,
        y0 = 60,
        x1 = -1,
        y1 = -1;
    for (let y = 0; y < 60; y++) {
        for (let x = 0; x < 200; x++) {
            const i = 4 * (y * 200 + x);
            const d = wpd.colorUtils.rgbDist([imageData.data[i], imageData.data[i + 1], imageData.data[i + 2]], paper);
            // the main line only (not a superscript above it)
            if (d > 60 && (!Array.isArray(label) || y > base - 0.75 * size)) {
                x0 = Math.min(x0, x);
                x1 = Math.max(x1, x);
                y0 = Math.min(y0, y);
                y1 = Math.max(y1, y);
            }
        }
    }
    return {
        imageData: imageData,
        box: [x0, y0, x1 + 1, y1 + 1]
    };
}

const LABELS = ['0', '5', '10', '20', '25', '50', '100', '-2.5', '0.25', '1.5', '−0.5', '-10', '1,000', '0,5', '1e-3',
    '2E+04', ['10', '3'],
    ['10', '-2'],
    ['2×10', '4'], '50%', '1.5k', '3M', '12.75', '0.001', '360', '1984', '47', '68', '93'
];
const truthOf = (label) => Array.isArray(label) ? (label[0].length > 2 ? parseFloat(label[0]) : 1) * Math.pow(10, +label[1]) :
    wpd.labelReader.parse(label).value;

QUnit.test("parse: signs, separators, exponents, suffixes", function(assert) {
    const p = (t, o) => {
        const r = wpd.labelReader.parse(t, o);
        return r ? r.value : null;
    };
    assert.equal(p('-2.5'), -2.5);
    assert.equal(p('−2.5'), -2.5, 'U+2212 minus');
    assert.equal(p('1,000'), 1000, 'thousands');
    assert.ok(wpd.labelReader.parse('1,000').ambiguous, 'a comma before three digits may be either');
    assert.equal(p('0,5'), 0.5, 'decimal comma');
    assert.equal(p('1,000', {
        decimalComma: true
    }), 1, 'decimal comma for the axis');
    assert.equal(p('1.234,5'), 1234.5);
    assert.equal(p('1e-3'), 0.001);
    assert.equal(p('2E+04'), 20000);
    assert.equal(p('10^3'), 1000);
    assert.equal(p('10^-2'), 0.01);
    assert.equal(p('10⁻²'), 0.01, 'superscript characters');
    assert.equal(p('1.5×10^-3'), 0.0015);
    assert.equal(p('2x10^4'), 20000);
    assert.equal(p('50%'), 50);
    assert.equal(p('1.5k'), 1500);
    assert.equal(p('3M'), 3e6);
    assert.equal(p('.5'), 0.5);
    assert.equal(p('Jan'), null);
    assert.equal(p('1-2'), null);
    assert.equal(wpd.labelReader.parse('0.250').decimals, 3);
});

QUnit.test("read: labels in several fonts and sizes", function(assert) {
    const fonts = ['sans-serif', 'serif', 'monospace', 'bold sans-serif'];
    const sizes = [10, 11, 12, 14, 16, 20];
    let n = 0,
        right = 0,
        sure = 0,
        sureRight = 0;
    const wrong = [];
    for (const font of fonts) {
        for (const size of sizes) {
            for (const label of LABELS) {
                const l = drawLabel(label, font.replace('bold ', ''), size, {
                    weight: font.startsWith('bold') ? 'bold' : ''
                });
                const r = wpd.labelReader.read(l.imageData, l.box);
                const truth = truthOf(label);
                const ok = r.value != null && Math.abs(r.value - truth) <= 1e-9 * Math.max(1, Math.abs(truth));
                n++;
                right += ok ? 1 : 0;
                if (r.confidence >= 0.5) {
                    sure++;
                    sureRight += ok ? 1 : 0;
                }
                if (!ok) {
                    wrong.push(`${font} ${size}: ${Array.isArray(label) ? label.join('^') : label} -> ${r.text}`);
                }
            }
        }
    }
    const pct = (a, b) => (100 * a / b).toFixed(1) + '%';
    assert.ok(right >= 0.9 * n, `read right: ${pct(right, n)} of ${n} (${wrong.slice(0, 8).join('; ')})`);
    assert.ok(sure >= 0.8 * n, `confident (0.5): ${pct(sure, n)}`);
    assert.ok(sureRight >= 0.98 * sure, `confident and right: ${pct(sureRight, sure)} of ${sure}`);
});

QUnit.test("read: colored ink on colored paper, and the glyphs", function(assert) {
    const l = drawLabel('-12.5', 'sans-serif', 14, {
        ink: '#c03020',
        paper: '#f4f0d8'
    });
    const r = wpd.labelReader.read(l.imageData, l.box);
    assert.equal(r.value, -12.5);
    assert.equal(r.text, '-12.5');
    assert.equal(r.decimals, 1);
    assert.equal(r.glyphs.length, 5);
    assert.ok(r.glyphs.every((g) => g.box[0] >= l.box[0] - 1 && g.box[2] <= l.box[2] + 1), 'glyph boxes in the label');
    const sup = drawLabel(['10', '-2'], 'sans-serif', 16);
    const s = wpd.labelReader.read(sup.imageData, sup.box);
    assert.equal(s.text, '10^-2', 'superscript beside the box');
    assert.equal(s.value, 0.01);
    // words are not numbers (some letters look like digits: at most one of
    // these reads as a number with confidence)
    const words = ['Jan', 'Feb', 'Mar', 'Total', 'Group', 'Sun'].map((t) => {
        const l = drawLabel(t, 'sans-serif', 14);
        const r = wpd.labelReader.read(l.imageData, l.box);
        return `${t}: ${r.text} ${r.confidence.toFixed(2)}${r.value != null && r.confidence >= 0.5 ? ' (a number)' : ''}`;
    });
    assert.ok(words.filter((w) => /a number/.test(w)).length <= 1, words.join('; '));
    const word = drawLabel('Jan', 'sans-serif', 14);
    // nothing there
    assert.equal(wpd.labelReader.read(word.imageData, [150, 5, 190, 20]).value, null);
});

QUnit.test("checkAxis: a misread label fixed by the others, a wrong one flagged", function(assert) {
    const rd = (text, conf) => {
        const p = wpd.labelReader.parse(text);
        return {
            text: text,
            value: p ? p.value : null,
            decimals: p ? p.decimals : null,
            confidence: conf,
            glyphs: text.split('').map((ch) => ({
                ch: ch
            }))
        };
    };
    const pos = [100, 220, 340, 460, 580, 700];
    // "6" read as "8" with low confidence
    let r = wpd.labelReader.checkAxis(pos, ['0', '2', '4', '8', '8', '10'].map((t, k) => rd(t, k === 3 ? 0.4 : 0.95)));
    assert.deepEqual(r.values, [0, 2, 4, 6, 8, 10]);
    assert.deepEqual(r.fixed, [3]);
    assert.equal(r.scale, 'linear');
    assert.ok(r.consistent && r.sure);
    // a label read as no number gets the value from the others
    r = wpd.labelReader.checkAxis(pos, ['0', '2', '4', 'M', '8', '10'].map((t) => rd(t, 0.95)));
    assert.equal(r.values[3], 6);
    assert.deepEqual(r.fixed, [3]);
    // decimals as written; a long label that cannot be the fixed value: flagged
    r = wpd.labelReader.checkAxis(pos, ['0.0', '0.5', '1.0', '1.5', '2.0', '25.0'].map((t) => rd(t, 0.95)));
    assert.deepEqual(r.fixed, [], 'a confident label of another length is not replaced');
    assert.deepEqual(r.flagged, [5]);
    assert.notOk(r.sure);
    // log: powers of ten up the y axis (pixels decrease)
    r = wpd.labelReader.checkAxis([500, 400, 300, 200, 100], ['0.1', '1', '10', '100', '1000'].map((t) => rd(t, 0.9)));
    assert.equal(r.scale, 'log');
    assert.ok(r.sure);
    r = wpd.labelReader.checkAxis([500, 400, 300, 200, 100], ['10^-1', '10^0', '10^1', '10^1', '10^3'].map((t, k) => rd(t, k === 3 ? 0.3 : 0.9)));
    assert.equal(r.values[3], 100, 'a misread exponent fixed');
    // a minus sign lost: fixed by the others
    r = wpd.labelReader.checkAxis([500, 400, 300, 200, 100], ['-40', '20', '0', '20', '40'].map((t) => rd(t, 0.95)));
    assert.deepEqual(r.values, [-40, -20, 0, 20, 40]);
    assert.deepEqual(r.fixed, [1]);
    // two labels only: sure only when very confident
    assert.ok(wpd.labelReader.checkAxis([100, 700], [rd('0', 0.95), rd('10', 0.9)]).sure);
    assert.notOk(wpd.labelReader.checkAxis([100, 700], [rd('0', 0.95), rd('10', 0.6)]).sure);
});

QUnit.test("readAxis and near: a drawn axis", function(assert) {
    const canvas = document.createElement('canvas');
    canvas.width = 400;
    canvas.height = 300;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 400, 300);
    ctx.strokeStyle = '#000';
    ctx.fillStyle = '#000';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(50, 200.5);
    ctx.lineTo(370, 200.5);
    ctx.moveTo(50.5, 20);
    ctx.lineTo(50.5, 200);
    ctx.stroke();
    ctx.font = '12px sans-serif';
    ctx.textAlign = 'center';
    const xs = [];
    ['0,0', '0,5', '1,0', '1,5', '2,0', '2,5'].forEach((t, k) => {
        const x = 60 + 60 * k + 0.5;
        ctx.beginPath();
        ctx.moveTo(x, 201);
        ctx.lineTo(x, 206);
        ctx.stroke();
        ctx.fillText(t, x, 220);
        xs.push(x);
    });
    ctx.textAlign = 'right';
    ['−20', '−10', '0', '10'].forEach((t, k) => {
        const y = 190 - 50 * k + 0.5;
        ctx.beginPath();
        ctx.moveTo(50, y);
        ctx.lineTo(45, y);
        ctx.stroke();
        ctx.fillText(t, 42, y + 4);
    });
    const imageData = ctx.getImageData(0, 0, 400, 300);
    // the labels' boxes from near(); decimal commas for the whole axis
    const items = xs.map((x) => {
        const r = wpd.labelReader.near(imageData, x, 200.5, 'below');
        return {
            pos: x,
            box: r ? r.box : null
        };
    });
    assert.ok(items.every((it) => it.box != null), 'every x label found');
    const r = wpd.labelReader.readAxis(imageData, items);
    assert.deepEqual(r.values, [0, 0.5, 1, 1.5, 2, 2.5]);
    assert.ok(r.sure);
    const y = wpd.labelReader.near(imageData, 50.5, 90.5, 'left');
    assert.equal(y && y.value, 0, 'the y label in the tick\'s row');
    const y2 = wpd.labelReader.near(imageData, 50.5, 190.5, 'left');
    assert.equal(y2 && y2.value, -20, 'U+2212 minus');
    assert.equal(wpd.labelReader.near(imageData, 300, 100, 'left'), null, 'no label in the plot');
});

QUnit.test("read: a faint minus sign left out of the label's box", function(assert) {
    const canvas = document.createElement('canvas');
    canvas.width = 120;
    canvas.height = 40;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 120, 40);
    ctx.fillStyle = '#000';
    ctx.font = '13px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('40', 50, 25);
    // a thin minus, half a pixel high on two rows (anti-aliased), 3 px apart
    ctx.fillRect(39, 19.5, 8, 1);
    const imageData = ctx.getImageData(0, 0, 120, 40);
    let x0 = 120,
        x1 = 0,
        y0 = 40,
        y1 = 0;
    for (let y = 0; y < 40; y++) {
        for (let x = 49; x < 120; x++) {
            if (imageData.data[4 * (y * 120 + x)] < 160) {
                x0 = Math.min(x0, x);
                x1 = Math.max(x1, x);
                y0 = Math.min(y0, y);
                y1 = Math.max(y1, y);
            }
        }
    }
    const r = wpd.labelReader.read(imageData, [x0, y0, x1 + 1, y1 + 1]);
    assert.equal(r.value, -40, r.text);
});

QUnit.test("dataLabels: values above bars and beside points, each to its point", function(assert) {
    const canvas = document.createElement('canvas');
    canvas.width = 400;
    canvas.height = 300;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 400, 300);
    ctx.strokeStyle = '#000';
    ctx.strokeRect(40.5, 20.5, 340, 240);
    ctx.font = '12px sans-serif';
    ctx.textAlign = 'center';
    const tops = [];
    [120, 55, 180].forEach((h, k) => {
        const x = 70 + 90 * k;
        ctx.fillStyle = '#4c72b0';
        ctx.fillRect(x, 260 - h, 50, h);
        ctx.fillStyle = '#222';
        ctx.fillText(['12', '5.5', '18'][k], x + 25, 260 - h - 5);
        tops.push({
            x: x + 25,
            y: 260 - h
        });
    });
    // a hollow black marker (reads like 0) on its own point, and a point
    // with no label
    ctx.strokeStyle = '#000';
    ctx.beginPath();
    ctx.arc(330.5, 60.5, 5, 0, 2 * Math.PI);
    ctx.stroke();
    const points = tops.concat([{
        x: 330.5,
        y: 60.5
    }, {
        x: 350,
        y: 200
    }]);
    const imageData = ctx.getImageData(0, 0, 400, 300);
    const found = wpd.labelReader.dataLabels(imageData, points, {
        box: [41, 21, 380, 260]
    });
    found.sort((a, b) => a.point - b.point);
    assert.deepEqual(found.map((f) => [f.point, f.value]), [
        [0, 12],
        [1, 5.5],
        [2, 18]
    ]);
    assert.equal(found[1].decimals, 1);
});
