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

QUnit.module("Number formatting tests", {
    afterEach: () => {
        window.localStorage.removeItem('wpd-number-format');
    }
});

QUnit.test("formatValue styles and decimal separators (#212, #114)", (assert) => {
    const nf = wpd.numberFormat;
    const s = (style, digits, dec) => ({
        style: style,
        digits: digits,
        decimalSeparator: dec,
        columnSeparator: ', '
    });
    assert.equal(nf.formatValue(1.23456, s('fixed', 2, 'point')), "1.23");
    assert.equal(nf.formatValue(1.23456, s('fixed', 2, 'comma')), "1,23");
    assert.equal(nf.formatValue(1234.5, s('precision', 3, 'point')), "1.23e+3");
    assert.equal(nf.formatValue(0.5, s('ignore', 5, 'comma')), "0,5");
    assert.equal(nf.formatValue(1.5, s('precision', 0, 'point')), "1.5", "precision 0 is ignored, not an error");
    assert.equal(nf.formatValue("Bar 1.5", s('ignore', 5, 'comma')), "Bar 1.5", "labels untouched");
    assert.equal(nf.formatValue(null, s('ignore', 5, 'point')), "");
});

QUnit.test("quoting and row formatting", (assert) => {
    const nf = wpd.numberFormat;
    assert.equal(nf.quoteCell('a, b', ', '), '"a, b"');
    assert.equal(nf.quoteCell('say "hi"', ', '), '"say ""hi"""');
    assert.equal(nf.quoteCell('plain', ', '), 'plain');
    assert.equal(nf.formatRow(["x", 1.5], {
        style: 'ignore',
        digits: 5,
        decimalSeparator: 'comma',
        columnSeparator: '\\t'
    }), "x\t1,5", "\\t means tab");
});

QUnit.test("column separator clash is resolved", (assert) => {
    const r = wpd.numberFormat.resolveConflicts({
        style: 'ignore',
        digits: 5,
        decimalSeparator: 'comma',
        columnSeparator: ', '
    });
    assert.equal(r.columnSeparator, '; ');
});

QUnit.test("settings are remembered (#87)", (assert) => {
    const nf = wpd.numberFormat;
    window.localStorage.removeItem('wpd-number-format');
    assert.equal(nf.loadSettings().style, 'ignore', "defaults");
    nf.saveSettings({
        style: 'fixed',
        digits: 3,
        decimalSeparator: 'point',
        columnSeparator: '; '
    });
    const loaded = nf.loadSettings();
    assert.equal(loaded.style, 'fixed');
    assert.equal(loaded.digits, 3);
    assert.equal(loaded.columnSeparator, '; ');
});

QUnit.test("CSV text cells that look like formulas are not run", (assert) => {
    const nf = wpd.numberFormat;
    assert.equal(nf.formatRow(['=HYPERLINK("x")', '+1+2', '@SUM(A1)', '-x', '-1.5', 'Bar-1', -2], {
        style: 'ignore',
        digits: 5,
        decimalSeparator: 'point',
        columnSeparator: ';'
    }), "\"'=HYPERLINK(\"\"x\"\")\";'+1+2;'@SUM(A1);'-x;-1.5;Bar-1;-2", "numbers and ordinary text unchanged");
});
