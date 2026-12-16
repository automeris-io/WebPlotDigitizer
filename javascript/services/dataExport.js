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

wpd.dataExport = (function() {
    const controlPrefix = 'export-all-number-format';

    function show() {
        // same formatting settings as View Data, remembered between sessions
        wpd.numberFormat.writeControls(controlPrefix, wpd.numberFormat.loadSettings());
        wpd.popup.show('export-all-data-popup');
    }

    function readFormatSettings() {
        const settings = wpd.numberFormat.resolveConflicts(
            wpd.numberFormat.readControls(controlPrefix));
        wpd.numberFormat.saveSettings(settings);
        return settings;
    }

    // One table per dataset that has axes: {name, headers, rows}. Uses the
    // same data provider as View Data, so point groups (Tuple/Group columns),
    // metadata and overrides are included. Date columns are formatted using
    // the axes' date format; numbers are left as numbers.
    function getDatasetTables() {
        const plotData = wpd.appData.getPlotData();
        const dsColl = plotData.getDatasets();
        const dataProvider = wpd.plotDataProvider;
        const tables = [];

        for (let i = 0; i < dsColl.length; i++) {
            if (plotData.getAxesForDataset(dsColl[i]) == null) {
                continue;
            }
            dataProvider.setDataSource(dsColl[i]);
            const data = dataProvider.getData();
            const rows = data.rawData.map(row => row.map((value, coli) =>
                (data.fieldDateFormat[coli] != null && value != null) ?
                wpd.dateConverter.formatDateNumber(value, data.fieldDateFormat[coli]) : value));
            tables.push({
                name: dsColl[i].name,
                headers: data.fields,
                rows: rows
            });
            const matrix = heatmapMatrix(dsColl[i].name, data);
            if (matrix != null) {
                tables.push(matrix);
            }
        }

        return tables;
    }

    // a heatmap's cells (Value, Row and Col columns) as a matrix: a row per
    // cell row (top to bottom) headed by its Y, a column per cell column
    // headed by its X (the mean of its cells' values)
    function heatmapMatrix(name, data) {
        const col = (n) => data.fields.findIndex(f => String(f).toLowerCase() === n);
        const iv = col('value'),
            ir = col('row'),
            ic = col('col');
        if (iv < 0 || ir < 0 || ic < 0 || data.rawData.length === 0) {
            return null;
        }
        let rows = 0,
            cols = 0;
        for (const r of data.rawData) {
            rows = Math.max(rows, r[ir] + 1);
            cols = Math.max(cols, r[ic] + 1);
        }
        const sum = (n) => ({
            s: new Float64Array(n),
            k: new Float64Array(n)
        });
        const xs = sum(cols),
            ys = sum(rows);
        const cells = [];
        for (let r = 0; r < rows; r++) {
            cells.push(new Array(cols).fill(''));
        }
        for (const row of data.rawData) {
            const r = row[ir],
                c = row[ic];
            cells[r][c] = row[iv];
            xs.s[c] += row[0];
            xs.k[c]++;
            ys.s[r] += row[1];
            ys.k[r]++;
        }
        const mean = (a, i) => a.k[i] ? +(a.s[i] / a.k[i]).toPrecision(6) : '';
        const headers = [data.fields[1] + ' \\ ' + data.fields[0]];
        for (let c = 0; c < cols; c++) {
            headers.push(String(mean(xs, c)));
        }
        return {
            name: name + ' matrix',
            headers: headers,
            rows: cells.map((cellsRow, r) => [mean(ys, r)].concat(cellsRow))
        };
    }

    // Tables rounded per the digits/style setting (numbers stay numbers),
    // for the .mat/.xlsx/.py exporters.
    function roundTables(tables, settings) {
        const digits = parseInt(settings.digits, 10);
        return tables.map(table => ({
            name: table.name,
            headers: table.headers,
            rows: table.rows.map(row => row.map(value =>
                wpd.numberFormat.roundNumber(value, settings.style, digits)))
        }));
    }

    // Datasets side by side. The first header row repeats the dataset name
    // over each of its columns (so e.g. pandas can read both rows as a
    // MultiIndex), the second row has the column names.
    function makeCSV(tables, settings) {
        const nameRow = [];
        const headerRow = [];
        let rowCount = 0;
        tables.forEach(table => {
            table.headers.forEach(header => {
                nameRow.push(table.name);
                headerRow.push(header);
            });
            rowCount = Math.max(rowCount, table.rows.length);
        });

        const lines = [
            wpd.numberFormat.formatRow(nameRow, settings),
            wpd.numberFormat.formatRow(headerRow, settings)
        ];
        for (let rowi = 0; rowi < rowCount; rowi++) {
            let values = [];
            tables.forEach(table => {
                const row = table.rows[rowi] || [];
                for (let coli = 0; coli < table.headers.length; coli++) {
                    values.push(row[coli]);
                }
            });
            lines.push(wpd.numberFormat.formatRow(values, settings));
        }
        return lines.join('\n') + '\n';
    }

    function download() {
        const format = document.getElementById('export-all-data-format').value;
        const settings = readFormatSettings();
        wpd.popup.close('export-all-data-popup');

        const tables = getDatasetTables();
        if (tables.length === 0) {
            wpd.messagePopup.show(wpd.gettext('no-datasets-to-export-error'),
                wpd.gettext('no-datasets-to-export'));
            return;
        }

        if (format === 'csv') {
            wpd.download.csv(makeCSV(tables, settings), "wpd_datasets.csv");
            return;
        }
        wpd.tableExport.download(format, roundTables(tables, settings), 'wpd_datasets');
    }

    function generateCSV() {
        document.getElementById('export-all-data-format').value = 'csv';
        download();
    }

    function exportToPlotly() {
        wpd.popup.close('export-all-data-popup');

        // loop over all datasets
        var plotData = wpd.appData.getPlotData(),
            dsColl = plotData.getDatasets(),
            i, coli, rowi,
            dataProvider = wpd.plotDataProvider,
            pdata, plotlyData = {
                "data": []
            },
            colName;

        if (dsColl == null || dsColl.length === 0) {
            // axes is not aligned, show an error message?
            wpd.messagePopup.show(wpd.gettext('no-datasets-to-export-error'),
                wpd.gettext('no-datasets-to-export'));
            return;
        }

        for (i = 0; i < dsColl.length; i++) {
            dataProvider.setDataSource(dsColl[i]);
            pdata = dataProvider.getData();
            plotlyData.data[i] = {};

            // loop over columns
            for (coli = 0; coli < 2; coli++) {
                colName = (coli === 0) ? 'x' : 'y';
                plotlyData.data[i][colName] = [];
                for (rowi = 0; rowi < pdata.rawData.length; rowi++) {
                    if (pdata.fieldDateFormat[coli] != null) {
                        plotlyData.data[i][colName][rowi] = wpd.dateConverter.formatDateNumber(
                            pdata.rawData[rowi][coli], "yyyy-mm-dd hh:ii:ss");
                    } else {
                        plotlyData.data[i][colName][rowi] = pdata.rawData[rowi][coli];
                    }
                }
            }
        }

        wpd.plotly.send(plotlyData);
    }

    return {
        show: show,
        generateCSV: generateCSV,
        makeCSV: makeCSV,
        exportToPlotly: exportToPlotly,
        download: download,
        getDatasetTables: getDatasetTables
    };
})();
