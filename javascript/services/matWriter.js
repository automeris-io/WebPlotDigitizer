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

// Builds an uncompressed MAT-file (Level 5, MATLAB 5.0), the binary format
// read by `load()` in MATLAB/Octave and `scipy.io.loadmat` in Python. Each
// exported table becomes one workspace variable: a 2-D cell array whose
// first row holds the column headers, so mixed numeric/text columns (e.g.
// dates or bar labels) round-trip without loss.
//
// Reference: MathWorks "MAT-File Format" (Level 5), R2020a.
var wpd = wpd || {};

wpd.matWriter = (function() {

    const MI_INT8 = 1;
    const MI_INT32 = 5;
    const MI_UINT16 = 4;
    const MI_UINT32 = 6;
    const MI_DOUBLE = 9;
    const MI_MATRIX = 14;

    const MX_CELL_CLASS = 1;
    const MX_DOUBLE_CLASS = 6;
    const MX_CHAR_CLASS = 4;

    class ByteWriter {
        constructor() {
            this.chunks = [];
            this.length = 0;
        }

        pushBytes(bytes) {
            this.chunks.push(bytes);
            this.length += bytes.length;
        }

        toUint8Array() {
            const out = new Uint8Array(this.length);
            let offset = 0;
            for (const chunk of this.chunks) {
                out.set(chunk, offset);
                offset += chunk.length;
            }
            return out;
        }
    }

    function uint32LE(val) {
        return new Uint8Array([val & 0xff, (val >>> 8) & 0xff, (val >>> 16) & 0xff, (val >>> 24) &
            0xff
        ]);
    }

    function int32ArrayLE(values) {
        const out = new Uint8Array(values.length * 4);
        const view = new DataView(out.buffer);
        for (let i = 0; i < values.length; i++) {
            view.setInt32(i * 4, values[i], true);
        }
        return out;
    }

    function doubleLE(val) {
        const buf = new ArrayBuffer(8);
        new DataView(buf).setFloat64(0, val, true);
        return new Uint8Array(buf);
    }

    function uint16ArrayLE(codes) {
        const out = new Uint8Array(codes.length * 2);
        const view = new DataView(out.buffer);
        for (let i = 0; i < codes.length; i++) {
            view.setUint16(i * 2, codes[i], true);
        }
        return out;
    }

    function concatBytes(arrays) {
        let total = 0;
        for (const arr of arrays) {
            total += arr.length;
        }
        const out = new Uint8Array(total);
        let offset = 0;
        for (const arr of arrays) {
            out.set(arr, offset);
            offset += arr.length;
        }
        return out;
    }

    // Tag (8 bytes: data type + byte count) followed by the data, padded so
    // the data length is a multiple of 8 bytes.
    function writeElement(dataType, payload) {
        const padLen = (8 - (payload.length % 8)) % 8;
        return concatBytes([uint32LE(dataType), uint32LE(payload.length), payload, new Uint8Array(
            padLen)]);
    }

    function buildArrayFlagsElement(mxClass) {
        const flags = new Uint8Array([mxClass, 0, 0, 0, 0, 0, 0, 0]);
        return writeElement(MI_UINT32, flags);
    }

    function buildDimensionsElement(dims) {
        return writeElement(MI_INT32, int32ArrayLE(dims));
    }

    function buildNameElement(name) {
        const bytes = new Uint8Array(name.length);
        for (let i = 0; i < name.length; i++) {
            bytes[i] = name.charCodeAt(i) & 0xff;
        }
        return writeElement(MI_INT8, bytes);
    }

    function buildMatrixElement(name, mxClass, dims, dataElements) {
        const payload = concatBytes([
            buildArrayFlagsElement(mxClass),
            buildDimensionsElement(dims),
            buildNameElement(name),
            ...dataElements
        ]);
        return writeElement(MI_MATRIX, payload);
    }

    function buildDoubleScalar(value) {
        const dataEl = writeElement(MI_DOUBLE, doubleLE(value));
        return buildMatrixElement('', MX_DOUBLE_CLASS, [1, 1], [dataEl]);
    }

    function buildCharRow(str) {
        const text = str == null ? '' : String(str);
        const codes = [];
        for (let i = 0; i < text.length; i++) {
            codes.push(text.charCodeAt(i));
        }
        const dims = codes.length === 0 ? [0, 0] : [1, codes.length];
        const dataEl = writeElement(MI_UINT16, uint16ArrayLE(codes));
        return buildMatrixElement('', MX_CHAR_CLASS, dims, [dataEl]);
    }

    function buildCellValue(value) {
        if (typeof value === 'number') {
            return buildDoubleScalar(value);
        }
        return buildCharRow(value);
    }

    // MATLAB variable names: start with a letter, then letters/digits/underscores,
    // max 63 characters (namelengthmax), unique per file.
    function sanitizeVarName(name, usedNames) {
        let cleaned = String(name || 'table').replace(/[^A-Za-z0-9_]/g, '_');
        if (!/^[A-Za-z]/.test(cleaned)) {
            cleaned = 'v_' + cleaned;
        }
        cleaned = cleaned.substring(0, 63);

        const base = cleaned;
        let candidate = cleaned;
        let suffix = 1;
        while (usedNames.has(candidate)) {
            const suffixStr = '_' + suffix;
            candidate = base.substring(0, 63 - suffixStr.length) + suffixStr;
            suffix++;
        }
        usedNames.add(candidate);
        return candidate;
    }

    // tables: [{ name: string, headers: [string,...], rows: [[value,...],...] }, ...]
    // Each table becomes one workspace variable: a (rows+1) x cols cell
    // array with the header names in row 1.
    function build(tables) {
        const usedNames = new Set();
        const writer = new ByteWriter();

        // 128-byte header
        const descriptor = 'MATLAB 5.0 MAT-file, Created by WebPlotDigitizer (automeris.io)';
        const headerText = new Uint8Array(116);
        headerText.fill(0x20); // space-pad
        for (let i = 0; i < Math.min(descriptor.length, 116); i++) {
            headerText[i] = descriptor.charCodeAt(i);
        }
        writer.pushBytes(headerText);
        writer.pushBytes(new Uint8Array(8)); // subsystem-specific data (unused)
        writer.pushBytes(new Uint8Array([0x00, 0x01])); // version 0x0100
        writer.pushBytes(new Uint8Array([0x49, 0x4d])); // endian indicator: "IM" marks little-endian

        for (const table of tables) {
            const varName = sanitizeVarName(table.name, usedNames);
            const numRows = table.rows.length + 1;
            const numCols = table.headers.length;

            // Column-major cell contents: row 0 is the header row.
            const cells = [];
            for (let c = 0; c < numCols; c++) {
                for (let r = 0; r < numRows; r++) {
                    const value = (r === 0) ? table.headers[c] : table.rows[r - 1][c];
                    cells.push(buildCellValue(value));
                }
            }

            writer.pushBytes(buildMatrixElement(varName, MX_CELL_CLASS, [numRows, numCols],
                cells));
        }

        return writer.toUint8Array();
    }

    return {
        build
    };
})();
