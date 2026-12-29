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

wpd.dataTable = (function() {
    const controlPrefix = 'data-number-format';
    let dataProvider, dataCache, sortedData, tableText, selectedDataset, selectedMeasurement;


    function showPlotData() {
        dataProvider = wpd.plotDataProvider;
        selectedDataset = wpd.tree.getActiveDataset();
        selectedMeasurement = null;
        dataProvider.setDataSource(selectedDataset);
        show();
    }

    function showAngleData() {
        dataProvider = wpd.measurementDataProvider;
        selectedMeasurement = wpd.measurementModes.angle.getData();
        selectedDataset = null;
        dataProvider.setDataSource(selectedMeasurement);
        show();
    }

    function showDistanceData() {
        dataProvider = wpd.measurementDataProvider;
        selectedMeasurement = wpd.measurementModes.distance.getData();
        selectedDataset = null;
        dataProvider.setDataSource(selectedMeasurement);
        show();
    }

    function showAreaData() {
        dataProvider = wpd.measurementDataProvider;
        selectedMeasurement = wpd.measurementModes.area.getData();
        selectedDataset = null;
        dataProvider.setDataSource(selectedMeasurement);
        show();
    }

    function show() {
        wpd.graphicsWidget.removeTool();
        wpd.popup.show('csv-window');
        // restore the formatting settings used last time (also used by Export All)
        wpd.numberFormat.writeControls(controlPrefix, wpd.numberFormat.loadSettings());
        refresh();
    }

    // read the formatting controls, fix a column separator that clashes with
    // the decimal separator, and remember the settings for next time
    function readFormatSettings() {
        const settings = wpd.numberFormat.resolveConflicts(
            wpd.numberFormat.readControls(controlPrefix));
        wpd.numberFormat.writeControls(controlPrefix, settings);
        wpd.numberFormat.saveSettings(settings);
        return settings;
    }

    function refresh() {
        dataCache = dataProvider.getData();
        setupControls();
        sortRawData();
        makeTable();
    }

    function setupControls() {

        const $datasetList = document.getElementById('data-table-dataset-list');
        const $sortingVariables = document.getElementById('data-sort-variables');
        const $variableNames = document.getElementById('data-variables');
        const $dateFormattingContainer = document.getElementById('data-date-formatting-container');
        const $dateFormatting = document.getElementById('data-date-formatting');
        let datasetHTML = '';
        let sortingHTML = '';
        let dateFormattingHTML = '';
        let isAnyVariableDate = false;
        const showDatasets = selectedDataset != null;
        const showMeasurements = selectedMeasurement != null;

        // gather names
        if (showDatasets) {
            const plotData = wpd.appData.getPlotData();
            const datasets = plotData.getDatasets();
            const hints = wpd.utils.disambiguateHints(datasets, ds => ds.name, ds => {
                const ax = plotData.getAxesForDataset(ds);
                return ax != null ? ax.name : '';
            });
            datasets.forEach((ds, idx) => {
                const label = hints[idx] != null ? `${ds.name} (${hints[idx]})` : ds.name;
                datasetHTML += "<option value=\"" + idx + "\">" + wpd.utils.escapeHTML(label) + "</option>";
            });
            $datasetList.innerHTML = datasetHTML;
            const selectedIdx = datasets.indexOf(selectedDataset);
            if (selectedIdx >= 0) {
                $datasetList.value = String(selectedIdx);
            }
        } else if (showMeasurements) {
            if (wpd.appData.getPlotData().getMeasurementsByType(wpd.AreaMeasurement).length > 0) {
                datasetHTML +=
                    "<option value=\"area\">" + wpd.gettext("area-measurements") + "</option>";
            }
            if (wpd.appData.getPlotData().getMeasurementsByType(wpd.AngleMeasurement).length > 0) {
                datasetHTML +=
                    "<option value=\"angle\">" + wpd.gettext("angle-measurements") + "</option>";
            }
            if (wpd.appData.getPlotData().getMeasurementsByType(wpd.DistanceMeasurement).length >
                0) {
                datasetHTML += "<option value=\"distance\">" +
                    wpd.gettext("distance-measurements") + "</option>";
            }
            $datasetList.innerHTML = datasetHTML;
            if (selectedMeasurement instanceof wpd.AngleMeasurement) {
                $datasetList.value = "angle";
            } else if (selectedMeasurement instanceof wpd.DistanceMeasurement) {
                $datasetList.value = "distance";
            } else if (selectedMeasurement instanceof wpd.AreaMeasurement) {
                $datasetList.value = "area";
            }
        }

        // Variable Names
        // field names come from the project (metadata keys): text, not HTML
        $variableNames.textContent = dataCache.fields.join(', ');

        $dateFormattingContainer.style.display = 'none';
        sortingHTML += '<option value="raw">' + wpd.gettext('raw') + '</option>';
        for (let i = 0; i < dataCache.fields.length; i++) {
            const field = wpd.utils.escapeHTML(dataCache.fields[i]);

            // Sorting
            if (dataCache.isFieldSortable[i]) {
                sortingHTML += '<option value="' + field + '">' + field + '</option>';
            }

            // Date formatting
            if (dataCache.fieldDateFormat[i] != null) {
                dateFormattingHTML +=
                    '<p>' + field + ' <input type="text" length="15" value="' +
                    wpd.utils.escapeHTML(dataCache.fieldDateFormat[i]) + '" id="data-format-string-' + i + '"/></p>';
                isAnyVariableDate = true;
            }
        }
        if (dataCache.allowConnectivity) {
            sortingHTML +=
                '<option value="NearestNeighbor">' + wpd.gettext('nearest-neighbor') + '</option>';
        }
        $sortingVariables.innerHTML = sortingHTML;
        updateSortingControls();

        if (isAnyVariableDate) {
            $dateFormattingContainer.style.display = 'inline-block';
            $dateFormatting.innerHTML = dateFormattingHTML;
        } else {
            $dateFormattingContainer.style.display = 'hidden';
        }
    }

    function changeDataset() {
        const $datasetList = document.getElementById('data-table-dataset-list');
        if (selectedDataset != null) {
            const idx = parseInt($datasetList.value, 10);
            const datasets = wpd.appData.getPlotData().getDatasets();
            selectedDataset = datasets[!isNaN(idx) ? idx : $datasetList.selectedIndex];
            dataProvider.setDataSource(selectedDataset);
        } else if (selectedMeasurement != null) {
            if ($datasetList.value === "angle") {
                selectedMeasurement =
                    wpd.appData.getPlotData().getMeasurementsByType(wpd.AngleMeasurement)[0];
            } else if ($datasetList.value === "distance") {
                selectedMeasurement =
                    wpd.appData.getPlotData().getMeasurementsByType(wpd.DistanceMeasurement)[0];
            } else if ($datasetList.value === "area") {
                selectedMeasurement =
                    wpd.appData.getPlotData().getMeasurementsByType(wpd.AreaMeasurement)[0];
            }
            dataProvider.setDataSource(selectedMeasurement);
        }
        refresh();
    }

    function updateSortingControls() {
        const sortingKey = document.getElementById('data-sort-variables').value;
        const $sortingOrder = document.getElementById('data-sort-order');
        const isConnectivity = sortingKey === 'NearestNeighbor';
        const isRaw = sortingKey === 'raw';

        if (isConnectivity || isRaw) {
            $sortingOrder.setAttribute('disabled', true);
        } else {
            $sortingOrder.removeAttribute('disabled');
        }
    }

    function reSort() {
        updateSortingControls();
        sortRawData();
        makeTable();
    }

    function sortRawData() {

        if (dataCache == null || dataCache.rawData == null) {
            return;
        }

        sortedData = dataCache.rawData.slice(0);
        const sortingKey = document.getElementById('data-sort-variables').value;
        const sortingOrder = document.getElementById('data-sort-order').value;
        const isAscending = sortingOrder === 'ascending';
        const isRaw = sortingKey === 'raw';
        const isConnectivity = sortingKey === 'NearestNeighbor';

        if (isRaw) {
            return;
        }

        if (!isConnectivity) {
            const dataIndex = dataCache.fields.indexOf(sortingKey);
            if (dataIndex < 0) {
                return;
            }
            sortedData.sort((a, b) => {
                if (a[dataIndex] > b[dataIndex]) {
                    return isAscending ? 1 : -1;
                } else if (a[dataIndex] < b[dataIndex]) {
                    return isAscending ? -1 : 1;
                }
                return 0;
            });
            return;
        }

        if (isConnectivity) {
            const rowCount = sortedData.length;
            const connFieldIndices = dataCache.connectivityFieldIndices;

            for (let rowi = 0; rowi < rowCount - 1; rowi++) {
                let minindex = -1;
                let mindist = Infinity;

                // loop through all other points and find the nearest next neighbor
                for (let rowcompi = rowi + 1; rowcompi < rowCount; rowcompi++) {
                    let compdist = 0;
                    for (const cfi of connFieldIndices) {
                        const diff = sortedData[rowi][cfi] - sortedData[rowcompi][cfi];
                        compdist += diff * diff;
                    }

                    if (compdist < mindist || minindex === -1) {
                        mindist = compdist;
                        minindex = rowcompi;
                    }
                }

                // swap (minindex) and (rowi+1) rows
                for (let fi = 0; fi < dataCache.fields.length; fi++) {
                    [sortedData[minindex][fi], sortedData[rowi + 1][fi]] = [
                        sortedData[rowi + 1][fi], sortedData[minindex][fi]
                    ];
                }
            }
        }
    }

    function makeTable() {
        if (sortedData == null) {
            return;
        }

        const $digitizedDataTable = document.getElementById('digitized-data-table');
        const settings = readFormatSettings();
        const rows = formatDates(sortedData);

        tableText = '';
        for (let rowi = 0; rowi < rows.length; rowi++) {
            tableText += wpd.numberFormat.formatRow(rows[rowi], settings) + '\n';
        }
        $digitizedDataTable.value = tableText;
    }

    // copy of the rows with date columns formatted per the date format boxes
    function formatDates(data) {
        const dateFormats = [];
        for (let coli = 0; coli < dataCache.fields.length; coli++) {
            if (dataCache.fieldDateFormat[coli] != null) {
                dateFormats[coli] = document.getElementById('data-format-string-' + coli).value;
            }
        }
        return data.map(row => row.map((value, coli) =>
            dateFormats[coli] !== undefined ?
            wpd.dateConverter.formatDateNumber(value, dateFormats[coli]) : value));
    }

    // Same row/column values as makeTable(), but kept as native numbers/strings
    // (no decimal-separator substitution) for use by the MAT/Excel/Python exporters.
    function buildExportTable() {
        if (sortedData == null) {
            return null;
        }

        const settings = readFormatSettings();
        const digits = parseInt(settings.digits, 10);
        const rows = formatDates(sortedData).map(row => row.map(value =>
            wpd.numberFormat.roundNumber(value, settings.style, digits)));

        const datasetName = tableName();

        return {
            name: datasetName,
            headers: dataCache.fields,
            rows
        };
    }

    // the name of what is shown: the dataset's, or the kind of measurement
    function tableName() {
        if (selectedDataset != null) {
            return selectedDataset.name;
        }
        if (selectedMeasurement instanceof wpd.AngleMeasurement) {
            return "angles";
        }
        if (selectedMeasurement instanceof wpd.AreaMeasurement) {
            return "areas";
        }
        return "distances";
    }

    function download() {
        const format = document.getElementById('data-table-download-format').value;

        if (format === 'csv') {
            generateCSV();
            return;
        }

        const table = buildExportTable();
        if (table == null) {
            return;
        }
        wpd.tableExport.download(format, [table], table.name);
    }

    function copyToClipboard() {
        const $digitizedDataTable = document.getElementById('digitized-data-table');
        $digitizedDataTable.focus();
        $digitizedDataTable.select();
        try {
            document.execCommand('copy');
        } catch (ex) {
            console.log('copyToClipboard', ex.message);
        }
    }

    function generateCSV() {
        const datasetName = tableName();
        wpd.download.csv(tableText, `${datasetName}.csv`);
    }

    return {
        showTable: showPlotData,
        showAngleData: showAngleData,
        showAreaData: showAreaData,
        showDistanceData: showDistanceData,
        updateSortingControls: updateSortingControls,
        reSort: reSort,
        copyToClipboard: copyToClipboard,
        generateCSV: generateCSV,
        download: download,
        changeDataset: changeDataset
    };
})();
