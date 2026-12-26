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

// Shared entry point for exporting a set of "tables" (one per dataset or
// measurement) to a non-CSV format: MATLAB (.mat), Excel (.xlsx) or a
// dependency-free Python (.py) script. CSV export is left to the existing,
// already-working generateCSV() implementations in dataExport.js/dataTable.js.
//
// A table looks like: { name: string, headers: [string,...], rows: [[value,...],...] }
// where each value is a JS number, string, or null/undefined/'' for a blank cell.
var wpd = wpd || {};

wpd.tableExport = (function() {

    const PYTHON_KEYWORDS = new Set([
        "false", "none", "true", "and", "as", "assert", "async", "await",
        "break", "class", "continue", "def", "del", "elif", "else", "except",
        "finally", "for", "from", "global", "if", "import", "in", "is",
        "lambda", "nonlocal", "not", "or", "pass", "raise", "return", "try",
        "while", "with", "yield"
    ]);

    function sanitizePyName(name, usedNames) {
        let cleaned = String(name || 'dataset').replace(/[^A-Za-z0-9_]/g, '_');
        if (!/^[A-Za-z_]/.test(cleaned)) {
            cleaned = '_' + cleaned;
        }
        if (PYTHON_KEYWORDS.has(cleaned.toLowerCase())) {
            cleaned += '_';
        }

        const base = cleaned;
        let candidate = cleaned;
        let suffix = 1;
        while (usedNames.has(candidate)) {
            candidate = `${base}_${suffix}`;
            suffix++;
        }
        usedNames.add(candidate);
        return candidate;
    }

    function formatPythonValue(value) {
        if (value === null || value === undefined || value === '') {
            return 'None';
        }
        if (typeof value === 'number') {
            if (Number.isNaN(value)) {
                return "float('nan')";
            }
            if (!Number.isFinite(value)) {
                return value > 0 ? "float('inf')" : "float('-inf')";
            }
            return String(value);
        }
        return JSON.stringify(String(value));
    }

    function toPythonText(tables) {
        const lines = [
            '# Data exported from WebPlotDigitizer (https://automeris.io)',
            '# Each dataset below is a list of row dictionaries, ready to use directly',
            '# or via pandas, e.g.: import pandas as pd; df = pd.DataFrame(Dataset1)',
            ''
        ];

        const usedNames = new Set();
        for (const table of tables) {
            const varName = sanitizePyName(table.name, usedNames);
            lines.push(`${varName} = [`);
            for (const row of table.rows) {
                const fields = table.headers.map((header, i) =>
                    `${JSON.stringify(String(header))}: ${formatPythonValue(row[i])}`
                );
                lines.push(`    {${fields.join(', ')}},`);
            }
            lines.push(']');
            lines.push('');
        }

        return lines.join('\n');
    }

    // format: 'mat' | 'xlsx' | 'python'. CSV is handled separately by callers.
    async function download(format, tables, filenameBase) {
        if (format === 'mat') {
            wpd.download.file(wpd.matWriter.build(tables), `${filenameBase}.mat`,
                'application/x-matlab-data');
        } else if (format === 'xlsx') {
            const xlsxBytes = await wpd.xlsxWriter.build(tables);
            wpd.download.file(xlsxBytes, `${filenameBase}.xlsx`,
                'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        } else if (format === 'python') {
            wpd.download.file(toPythonText(tables), `${filenameBase}.py`, 'text/x-python');
        }
    }

    return {
        toPythonText,
        download
    };
})();
