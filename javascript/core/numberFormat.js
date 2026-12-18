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

var wpd = wpd || {};

// Number formatting shared by "View Data" and "Export All Datasets", plus the
// formatting settings (digits, style, separators), which are remembered
// between sessions in localStorage.
wpd.numberFormat = (function() {
    const storageKey = 'wpd-number-format';

    const defaults = {
        digits: 5,
        style: 'ignore', // ignore | fixed | precision | exponential
        decimalSeparator: 'auto', // auto | point | comma
        columnSeparator: ', '
    };

    function localeDecimalSeparator() {
        return (1.1).toLocaleString().replace(/\d/g, '') || '.';
    }

    // the actual character for a decimalSeparator setting
    function decimalSeparatorChar(setting) {
        if (setting === 'point') {
            return '.';
        }
        if (setting === 'comma') {
            return ',';
        }
        return localeDecimalSeparator();
    }

    // "\t" typed in the column separator box means a tab
    function columnSeparatorChar(setting) {
        return String(setting).replace(/[^\\]\\t/, "\t").replace(/^\\t/, "\t");
    }

    // Round a number per style/digits, keeping it a number (for .mat/.xlsx/.py).
    function roundNumber(value, style, digits) {
        if (typeof value !== 'number' || !(digits >= 0)) {
            return value;
        }
        if (style === 'fixed') {
            return parseFloat(value.toFixed(digits));
        } else if (style === 'precision' && digits >= 1) {
            return parseFloat(value.toPrecision(digits));
        } else if (style === 'exponential') {
            return parseFloat(value.toExponential(digits));
        }
        return value;
    }

    // Format one value as text. Strings (labels, dates already formatted)
    // pass through; null/undefined become empty.
    function formatValue(value, settings) {
        if (value == null) {
            return '';
        }
        if (typeof value !== 'number') {
            return String(value);
        }
        const digits = parseInt(settings.digits, 10);
        let text;
        if (settings.style === 'fixed' && digits >= 0) {
            text = value.toFixed(digits);
        } else if (settings.style === 'precision' && digits >= 1) {
            text = value.toPrecision(digits);
        } else if (settings.style === 'exponential' && digits >= 0) {
            text = value.toExponential(digits);
        } else {
            text = value.toString();
        }
        return text.replace('.', decimalSeparatorChar(settings.decimalSeparator));
    }

    // Quote a text cell if it contains the column separator, a quote or a
    // line break, so labels like "Smith, J." don't split into two columns.
    function quoteCell(text, columnSeparator) {
        const sep = columnSeparatorChar(columnSeparator).trim() || columnSeparatorChar(columnSeparator);
        if ((sep !== '' && text.indexOf(sep) >= 0) || /["\n\r]/.test(text)) {
            return '"' + text.replace(/"/g, '""') + '"';
        }
        return text;
    }

    // A text cell starting like a formula (= + - @, tab, CR) gets a ' in
    // front, so a spreadsheet opening the CSV shows it instead of running
    // it; numbers (-1.5) are left alone.
    function guardFormula(text) {
        return /^[=+\-@\t\r]/.test(text) && !isFinite(Number(text)) ? "'" + text : text;
    }

    function formatRow(values, settings) {
        return values.map(v => quoteCell(typeof v === 'string' ? guardFormula(formatValue(v, settings)) :
                formatValue(v, settings), settings.columnSeparator))
            .join(columnSeparatorChar(settings.columnSeparator));
    }

    // If the column separator is the decimal separator, numbers become
    // ambiguous; pick a different column separator.
    function resolveConflicts(settings) {
        const resolved = Object.assign({}, settings);
        if (columnSeparatorChar(resolved.columnSeparator).trim() ===
            decimalSeparatorChar(resolved.decimalSeparator)) {
            resolved.columnSeparator = decimalSeparatorChar(resolved.decimalSeparator) === ',' ?
                '; ' : ', ';
        }
        return resolved;
    }

    function loadSettings() {
        let saved = {};
        try {
            saved = JSON.parse(window.localStorage.getItem(storageKey)) || {};
        } catch (e) {
            saved = {};
        }
        return resolveConflicts(Object.assign({}, defaults, saved));
    }

    function saveSettings(settings) {
        try {
            window.localStorage.setItem(storageKey, JSON.stringify({
                digits: settings.digits,
                style: settings.style,
                decimalSeparator: settings.decimalSeparator,
                columnSeparator: settings.columnSeparator
            }));
        } catch (e) {
            // storage unavailable (e.g. private mode): settings last for this session only
        }
    }

    // Read/write a set of form controls named <prefix>-digits, -style,
    // -decimal-separator and -separator.
    function readControls(prefix) {
        return {
            digits: parseInt(document.getElementById(prefix + '-digits').value, 10),
            style: document.getElementById(prefix + '-style').value,
            decimalSeparator: document.getElementById(prefix + '-decimal-separator').value,
            columnSeparator: document.getElementById(prefix + '-separator').value
        };
    }

    function writeControls(prefix, settings) {
        document.getElementById(prefix + '-digits').value = settings.digits;
        document.getElementById(prefix + '-style').value = settings.style;
        document.getElementById(prefix + '-decimal-separator').value = settings.decimalSeparator;
        document.getElementById(prefix + '-separator').value = settings.columnSeparator;
    }

    return {
        defaults: defaults,
        decimalSeparatorChar: decimalSeparatorChar,
        columnSeparatorChar: columnSeparatorChar,
        roundNumber: roundNumber,
        formatValue: formatValue,
        quoteCell: quoteCell,
        formatRow: formatRow,
        resolveConflicts: resolveConflicts,
        loadSettings: loadSettings,
        saveSettings: saveSettings,
        readControls: readControls,
        writeControls: writeControls
    };
})();
