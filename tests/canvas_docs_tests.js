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

QUnit.module("Canvas documents tests", {
    beforeEach: function() {
        this.file = 0;
        this.size = {
            width: 794,
            height: 1123
        };
        sinon.stub(wpd.appData, 'getFileManager').returns({
            currentFileIndex: () => this.file,
            getFiles: () => []
        });
        sinon.stub(wpd.graphicsWidget, 'getImageSize').callsFake(() => this.size);
        wpd.canvasDocs.clear();
    },
    afterEach: () => {
        wpd.canvasDocs.clear();
        sinon.restore();
    }
});

QUnit.test("sizes are drawn at 96 px per inch", (assert) => {
    assert.deepEqual(wpd.canvasDocs.pixelSize(210, 297, 'mm'), {
        width: 794,
        height: 1123
    }, "A4");
    assert.deepEqual(wpd.canvasDocs.pixelSize(8.5, 11, 'in'), {
        width: 816,
        height: 1056
    }, "US Letter");
    assert.deepEqual(wpd.canvasDocs.pixelSize(640, 480, 'px'), {
        width: 640,
        height: 480
    });
    assert.deepEqual(wpd.canvasDocs.pixelSize(1, 100000, 'px'), {
        width: 16,
        height: 10000
    }, "clamped to 16..10000 px");
    for (const key in wpd.canvasDocs.PRESETS) {
        const [w, h, unit] = wpd.canvasDocs.PRESETS[key];
        assert.ok(w > 0 && h > 0 && ['mm', 'in'].indexOf(unit) >= 0, key);
    }
});

QUnit.test("canvases are saved and loaded; physical size", function(assert) {
    assert.equal(wpd.canvasDocs.serialize(), null);
    assert.equal(wpd.canvasDocs.current(), null);
    const saved = {
        '1': {
            unit: 'mm',
            background: '#ffffff',
            width: 210,
            height: 297,
            px: [794, 1123]
        }
    };
    wpd.canvasDocs.load(saved);
    assert.notOk(wpd.canvasDocs.isCanvas(0));
    assert.ok(wpd.canvasDocs.isCanvas(1));
    this.file = 1;
    assert.equal(wpd.canvasDocs.current().background, '#ffffff');
    assert.deepEqual(wpd.canvasDocs.physicalSize(), {
        width: '210mm',
        height: '297mm'
    }, "the size it was made with");
    // the page was rotated: computed from its pixels
    this.size = {
        width: 1123,
        height: 794
    };
    assert.deepEqual(wpd.canvasDocs.physicalSize(), {
        width: '297.127mm',
        height: '210.079mm'
    });
    assert.deepEqual(wpd.canvasDocs.serialize(), saved);

    wpd.canvasDocs.load({
        '0': {
            unit: 'furlong'
        }
    });
    this.file = 0;
    assert.equal(wpd.canvasDocs.current().unit, 'px', "unknown units become px");
    assert.equal(wpd.canvasDocs.current().background, null, "transparent");
});
