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

// Zip reader used only to verify wpd.zipWriter/wpd.xlsxWriter output
// without depending on a third-party unzip library. Understands both the
// "store" (method 0) and "deflate" (method 8, inflated via the browser's
// native DecompressionStream) entries zipWriter can produce.
async function readZip(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const entries = {};
    const methods = {};
    let offset = 0;
    while (view.getUint32(offset, true) === 0x04034b50) {
        const method = view.getUint16(offset + 8, true);
        const compSize = view.getUint32(offset + 18, true);
        const nameLen = view.getUint16(offset + 26, true);
        const extraLen = view.getUint16(offset + 28, true);
        const nameStart = offset + 30;
        const name = new TextDecoder().decode(bytes.subarray(nameStart, nameStart + nameLen));
        const dataStart = nameStart + nameLen + extraLen;
        const raw = bytes.subarray(dataStart, dataStart + compSize);

        methods[name] = method;
        entries[name] = method === 8 ? await wpd.compression.inflateRaw(raw) : raw;
        offset = dataStart + compSize;
    }
    return {
        entries,
        methods
    };
}

QUnit.module("Table export tests");

QUnit.test("zipWriter produces a readable, compressed archive", async (assert) => {
    const zipBytes = await wpd.zipWriter.build([{
        name: 'hello.txt',
        data: 'Hello, WPD!'
    }, {
        name: 'dir/nested.txt',
        data: 'nested content'
    }]);

    const zip = await readZip(zipBytes);
    assert.equal(new TextDecoder().decode(zip.entries['hello.txt']), 'Hello, WPD!',
        'first entry ok');
    assert.equal(new TextDecoder().decode(zip.entries['dir/nested.txt']), 'nested content',
        'second entry ok');

    if (wpd.compression.supportsDeflateRaw()) {
        assert.equal(zip.methods['hello.txt'], 8, 'entry is DEFLATE-compressed when supported');
    }

    // End of central directory record must be present.
    const eocdSig = 0x06054b50;
    const view = new DataView(zipBytes.buffer);
    let found = false;
    for (let i = zipBytes.length - 22; i >= 0; i--) {
        if (view.getUint32(i, true) === eocdSig) {
            found = true;
            break;
        }
    }
    assert.ok(found, 'end of central directory record found');
});

QUnit.test("xlsxWriter produces a valid package with expected cell values", async (assert) => {
    const tables = [{
        name: 'Dataset 1',
        headers: ['X', 'Y'],
        rows: [
            [1, 2.5],
            ['2020-01-01', 3]
        ]
    }];

    const xlsxBytes = await wpd.xlsxWriter.build(tables);
    const {
        entries
    } = await readZip(xlsxBytes);

    assert.ok(entries['[Content_Types].xml'] != null, 'content types part present');
    assert.ok(entries['xl/workbook.xml'] != null, 'workbook part present');
    assert.ok(entries['xl/worksheets/sheet1.xml'] != null, 'worksheet part present');

    const sheetXml = new TextDecoder().decode(entries['xl/worksheets/sheet1.xml']);
    assert.ok(sheetXml.includes('<is><t xml:space="preserve">X</t></is>'), 'header X present');
    assert.ok(sheetXml.includes('<is><t xml:space="preserve">Y</t></is>'), 'header Y present');
    assert.ok(sheetXml.includes('<v>1</v>'), 'numeric cell 1 present');
    assert.ok(sheetXml.includes('<v>2.5</v>'), 'numeric cell 2.5 present');
    assert.ok(sheetXml.includes('2020-01-01'), 'string cell present');

    const workbookXml = new TextDecoder().decode(entries['xl/workbook.xml']);
    assert.ok(workbookXml.includes('name="Dataset 1"'), 'sheet named after dataset');
});

QUnit.test("xlsxWriter sanitizes and de-duplicates sheet names", async (assert) => {
    const tables = [{
        name: 'a/b:c*d',
        headers: ['H'],
        rows: [
            [1]
        ]
    }, {
        name: 'a/b:c*d',
        headers: ['H'],
        rows: [
            [2]
        ]
    }];

    const xlsxBytes = await wpd.xlsxWriter.build(tables);
    const zip = await readZip(xlsxBytes);
    const workbookXml = new TextDecoder().decode(zip.entries['xl/workbook.xml']);

    assert.ok(workbookXml.includes('a_b_c_d'), 'illegal characters replaced');
    assert.ok(/name="[^"]+"[^>]*\/>.*name="[^"]+"/.test(workbookXml.replace(/\n/g, '')) ||
        (workbookXml.match(/<sheet /g) || []).length === 2, 'two distinct sheets written');
});

// Minimal MAT5 reader sufficient to validate matWriter output: walks a
// top-level cell-array variable (starting at `offset`, 128 = file start)
// and reconstructs its headers/rows. Returns `nextOffset` so callers can
// read subsequent top-level variables in the same file.
function readMatVariable(bytes, offset) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

    function readElement(off) {
        const dataType = view.getUint32(off, true);
        const numBytes = view.getUint32(off + 4, true);
        const dataStart = off + 8;
        const padLen = (8 - (numBytes % 8)) % 8;
        const nextOffset = dataStart + numBytes + padLen;
        return {
            dataType,
            numBytes,
            dataStart,
            nextOffset
        };
    }

    function readMatrix(off) {
        const outer = readElement(off);
        if (outer.dataType !== 14) {
            throw new Error(`expected miMATRIX, got ${outer.dataType}`);
        }
        let p = outer.dataStart;

        const flagsEl = readElement(p);
        const mxClass = bytes[flagsEl.dataStart];
        p = flagsEl.nextOffset;

        const dimsEl = readElement(p);
        const numDims = dimsEl.numBytes / 4;
        const dims = [];
        for (let d = 0; d < numDims; d++) {
            dims.push(view.getInt32(dimsEl.dataStart + d * 4, true));
        }
        p = dimsEl.nextOffset;

        const nameEl = readElement(p);
        const name = new TextDecoder().decode(bytes.subarray(nameEl.dataStart, nameEl.dataStart +
            nameEl.numBytes));
        p = nameEl.nextOffset;

        const result = {
            mxClass,
            dims,
            name,
            nextOffset: outer.nextOffset
        };

        if (mxClass === 6) { // double
            const doubleEl = readElement(p);
            result.value = view.getFloat64(doubleEl.dataStart, true);
        } else if (mxClass === 4) { // char
            const numChars = dims[0] * dims[1];
            const charEl = readElement(p);
            let chars = '';
            for (let c = 0; c < numChars; c++) {
                chars += String.fromCharCode(view.getUint16(charEl.dataStart + c * 2, true));
            }
            result.value = chars;
        } else if (mxClass === 1) { // cell
            const numCells = dims[0] * dims[1];
            const cells = [];
            let cellOffset = p;
            for (let i = 0; i < numCells; i++) {
                const cell = readMatrix(cellOffset);
                cells.push(cell);
                cellOffset = cell.nextOffset;
            }
            result.cells = cells;
        }
        return result;
    }

    return readMatrix(offset);
}

function readMatFileHeaderEndian(bytes) {
    return String.fromCharCode(bytes[126], bytes[127]);
}

QUnit.test("matWriter round-trips headers and mixed-type rows", (assert) => {
    const tables = [{
        name: 'My Dataset 1',
        headers: ['X', 'Label'],
        rows: [
            [1.5, 'alpha'],
            [2.25, null]
        ]
    }];

    const matBytes = wpd.matWriter.build(tables);
    assert.equal(readMatFileHeaderEndian(matBytes), 'IM', 'endian indicator marks little-endian');

    const top = readMatVariable(matBytes, 128);

    assert.equal(top.mxClass, 1, 'top-level variable is a cell array');
    assert.equal(top.name, 'My_Dataset_1', 'variable name sanitized');
    assert.deepEqual(top.dims, [3, 2], 'dims are (rows+1) x cols');

    // Column-major order: col0 = [X, 1.5, 2.25], col1 = [Label, alpha, '']
    const {
        cells
    } = top;
    assert.equal(cells[0].value, 'X', 'header col0');
    assert.equal(cells[1].value, 1.5, 'row0 col0');
    assert.equal(cells[2].value, 2.25, 'row1 col0');
    assert.equal(cells[3].value, 'Label', 'header col1');
    assert.equal(cells[4].value, 'alpha', 'row0 col1');
    assert.equal(cells[5].value, '', 'row1 col1 (null becomes empty string)');
});

QUnit.test("matWriter sanitizes and de-duplicates variable names", (assert) => {
    const tables = [{
        name: '1 bad name!',
        headers: ['A'],
        rows: [
            [1]
        ]
    }, {
        name: '1 bad name!',
        headers: ['A'],
        rows: [
            [2]
        ]
    }];

    const matBytes = wpd.matWriter.build(tables);
    const first = readMatVariable(matBytes, 128);
    assert.ok(/^[A-Za-z]/.test(first.name), 'sanitized name starts with a letter');

    const second = readMatVariable(matBytes, first.nextOffset);
    assert.notEqual(first.name, second.name, 'duplicate table names de-duplicated');
    assert.equal(second.cells[1].value, 2, 'second variable retains its own data');
});

QUnit.test("tableExport.toPythonText emits a usable python literal", (assert) => {
    const tables = [{
        name: 'Dataset 1',
        headers: ['X', 'Y'],
        rows: [
            [1, 2.5],
            [null, 'text']
        ]
    }];

    const text = wpd.tableExport.toPythonText(tables);

    assert.ok(/Dataset_1 = \[/.test(text), 'sanitized variable name assignment present');
    assert.ok(text.includes('"X": 1'), 'numeric field present');
    assert.ok(text.includes('"Y": 2.5'), 'float field present');
    assert.ok(text.includes('"X": None'), 'null becomes None');
    assert.ok(text.includes('"Y": "text"'), 'string field quoted');
});
