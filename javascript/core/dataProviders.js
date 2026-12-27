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

wpd.plotDataProvider = (function() {
    let _ds = null;

    function setDataSource(ds) {
        _ds = ds;
    }

    function getData() {
        const axes = wpd.appData.getPlotData().getAxesForDataset(_ds);

        if (axes instanceof wpd.BarAxes) {
            return getBarAxesData(_ds, axes);
        } else if (axes instanceof wpd.PieAxes) {
            return getPieAxesData(_ds, axes);
        } else if (axes instanceof wpd.RadarAxes) {
            return getRadarAxesData(_ds, axes);
        } else {
            return getGeneralAxesData(_ds, axes);
        }
    }

    // A bar's stored label, or null if it has none. Point metadata is an
    // object ({label: ...}); older in-memory data may use the array form.
    function barLabel(metadata) {
        if (metadata == null) {
            return null;
        }
        const label = Array.isArray(metadata) ? metadata[0] : metadata.label;
        return (label != null && label !== '') ? label : null;
    }

    // which data value (index of pixelToData) an error bar measures: the
    // one that changes most along it, per pixel of that value's own scale
    // (so a vertical bar measures y, also in a turned image)
    function errorBarValueIndex(axes, pt, ends) {
        const n = axes.getDimensions();
        if (n < 2) {
            return 0;
        }
        const d0 = axes.pixelToData(pt.x, pt.y),
            dx = axes.pixelToData(pt.x + 1, pt.y),
            dy = axes.pixelToData(pt.x, pt.y + 1);
        const a = axes.pixelToData(ends[0].x, ends[0].y),
            b = axes.pixelToData(ends[1].x, ends[1].y);
        let best = 0,
            bestChange = -1;
        for (let i = 0; i < 2; i++) {
            const scale = Math.abs(dx[i] - d0[i]) + Math.abs(dy[i] - d0[i]);
            const change = scale > 0 ? Math.abs(b[i] - a[i]) / scale : 0;
            if (change > bestChange) {
                bestChange = change;
                best = i;
            }
        }
        return best;
    }

    // a dataset's boxes as data values: per point [whisker lo, Q1, Q3,
    // whisker hi] (a side with no whisker ends at its edge) or nulls; null
    // if no point has a box
    function boxColumns(dataSeries, axes) {
        if (!dataSeries.hasBoxes()) {
            return null;
        }
        const rows = [];
        for (let rowi = 0; rowi < dataSeries.getCount(); rowi++) {
            const box = dataSeries.getBox(rowi);
            if (box == null) {
                rows.push([null, null, null, null]);
                continue;
            }
            const pt = dataSeries.getPixel(rowi);
            const vi = errorBarValueIndex(axes, pt, box.edges);
            const val = (e) => axes.pixelToData(e.x, e.y)[vi];
            const q = box.edges.map(val);
            const w = box.whiskers.map((e, i) => e == null ? q[i] : val(e));
            rows.push([Math.min(w[0], w[1]), Math.min(q[0], q[1]), Math.max(q[0], q[1]), Math.max(w[0], w[1])]);
        }
        return rows;
    }

    const BOX_FIELDS = ['Whisker Lo', 'Q1', 'Q3', 'Whisker Hi'];

    // a dataset's error bars as data values: for each value index measured
    // (1 before 0: y before x), per point [lo, hi] or [null, null]
    function errorBarColumns(dataSeries, axes) {
        const byIndex = new Map();
        for (const dir of dataSeries.errorBarDirections()) {
            for (let rowi = 0; rowi < dataSeries.getCount(); rowi++) {
                const ends = dataSeries.getErrorBar(rowi, dir);
                if (ends == null) {
                    continue;
                }
                const pt = dataSeries.getPixel(rowi);
                const vi = errorBarValueIndex(axes, pt, ends);
                const a = axes.pixelToData(ends[0].x, ends[0].y)[vi],
                    b = axes.pixelToData(ends[1].x, ends[1].y)[vi];
                if (!byIndex.has(vi)) {
                    byIndex.set(vi, new Array(dataSeries.getCount()).fill(null).map(() => [null, null]));
                }
                byIndex.get(vi)[rowi] = [Math.min(a, b), Math.max(a, b)];
            }
        }
        return [...byIndex.keys()].sort((p, q) => q - p).map(vi => ({
            index: vi,
            values: byIndex.get(vi)
        }));
    }

    function getBarAxesData(dataSeries, axes) {
        const errorCols = errorBarColumns(dataSeries, axes);
        const boxCols = boxColumns(dataSeries, axes);
        const fieldDateFormat = [],
            rawData = [],
            isFieldSortable = [false, true],
            hasMetadata = dataSeries.hasMetadata();

        let fields = ['Label', 'Value'],
            // remove label from metadata
            metaKeys = dataSeries.getMetadataKeys().filter(key => key !== 'label');

        const hasOverrides = metaKeys.indexOf('overrides') > -1;

        if (hasOverrides) {
            // remove label and overrides key
            metaKeys = metaKeys.filter(key => key !== 'overrides');
        }

        const hasPointGroups = dataSeries.hasPointGroups();
        const pointGroupNames = dataSeries.getPointGroups();

        for (let rowi = 0; rowi < dataSeries.getCount(); rowi++) {
            const dataPt = dataSeries.getPixel(rowi);
            const transformedDataPt = axes.pixelToData(dataPt.x, dataPt.y);

            let tupleIdx;
            let groupIdx;
            if (hasPointGroups) {
                tupleIdx = dataSeries.getTupleIndex(rowi);
                groupIdx = dataSeries.getPointGroupIndexInTuple(tupleIdx, rowi);
            }

            rawData[rowi] = [];

            let lab = "Bar" + rowi;

            const ownLabel = barLabel(dataPt.metadata);
            if (ownLabel != null) {
                lab = ownLabel;
            } else if (hasPointGroups) {
                // for point groups, label each tuple as the bar in the primary group
                // if there isn't a label stored in the metadata
                if (tupleIdx > -1 && groupIdx > -1) {
                    const primaryPt = dataSeries.getPixel(dataSeries.getTuple(tupleIdx)[0]);
                    const primaryLabel = barLabel(primaryPt.metadata);
                    lab = primaryLabel != null ? primaryLabel : "Bar" + tupleIdx;
                }
            }
            rawData[rowi].push(lab);
            // transformed value
            rawData[rowi].push(transformedDataPt[0]);

            // point groups
            if (hasPointGroups) {
                let groupName = pointGroupNames[groupIdx];
                if (!groupName) {
                    if (groupIdx === -1) {
                        // not in a group
                        groupName = "";
                    } else if (groupIdx === 0) {
                        // unnamed primary group
                        groupName = wpd.gettext("point-group-primary-group");
                    } else {
                        // unnamed non-primary group
                        groupName = `${wpd.gettext("point-group-group")} ${groupIdx}`
                    }
                }
                rawData[rowi].push(tupleIdx);
                rawData[rowi].push(groupName);
            }

            // other metadata
            for (let metadi = 0; metadi < metaKeys.length; metadi++) {
                const key = metaKeys[metadi];
                let ptmetadata = null;
                if (dataPt.metadata != null && dataPt.metadata[key] != null) {
                    ptmetadata = dataPt.metadata[key];
                }
                rawData[rowi].push(ptmetadata);
            }

            // overrides
            if (hasOverrides) {
                const field = 'y';
                let ptoverride = null;
                if (
                    dataPt.metadata != null &&
                    dataPt.metadata.overrides != null &&
                    dataPt.metadata.overrides[field] != null
                ) {
                    ptoverride = dataPt.metadata.overrides[field];
                }
                rawData[rowi].push(ptoverride);
            }

            // error bars
            for (const col of errorCols) {
                rawData[rowi].push(...col.values[rowi]);
            }
            if (boxCols != null) {
                rawData[rowi].push(...boxCols[rowi]);
            }
        }

        if (hasPointGroups) {
            // add tuples and groups to fields
            fields = fields.concat("Tuple", "Group");
            isFieldSortable.push(true, true);
        }

        if (metaKeys.length) {
            // add metadata keys to fields
            fields = fields.concat(metaKeys.map(key => {
                isFieldSortable.push(true);
                return wpd.utils.toSentenceCase(key);
            }));
        }

        if (hasOverrides) {
            // add override field labels to fields
            fields = fields.concat(['Value-Override']);

            isFieldSortable.push(true);
        }

        for (let i = 0; i < errorCols.length; i++) {
            fields = fields.concat(['Value Lo', 'Value Hi']);
            isFieldSortable.push(true, true);
        }
        if (boxCols != null) {
            fields = fields.concat(BOX_FIELDS);
            isFieldSortable.push(true, true, true, true);
        }

        return {
            fields: fields,
            fieldDateFormat: fieldDateFormat,
            rawData: rawData,
            allowConnectivity: false,
            connectivityFieldIndices: [],
            isFieldSortable: isFieldSortable
        };
    }

    // Pie axes: a row per wedge (per boundary point, in point order): its
    // label, percent, start angle and sweep (degrees, from the axes' start
    // in its direction), then the other metadata (e.g. color)
    function getPieAxesData(dataSeries, axes) {
        const metaKeys = dataSeries.getMetadataKeys().filter(key => key !== 'label' && key !== 'overrides');
        const wedges = axes.wedgesOf(dataSeries);
        const rawData = wedges.map((w, rowi) => {
            const pt = dataSeries.getPixel(rowi);
            const own = barLabel(pt.metadata);
            const row = [own != null ? own : axes.dataPointsLabelPrefix + rowi, w.percent, w.start, w.sweep];
            metaKeys.forEach(key => {
                row.push(pt.metadata != null && pt.metadata[key] != null ? pt.metadata[key] : null);
            });
            return row;
        });
        const fields = ['Label', 'Percent', 'Start', 'Sweep'].concat(metaKeys.map(key => wpd.utils.toSentenceCase(key)));
        return {
            fields: fields,
            fieldDateFormat: [],
            rawData: rawData,
            allowConnectivity: false,
            connectivityFieldIndices: [],
            isFieldSortable: fields.map((f, i) => i > 0)
        };
    }

    // Radar axes: a row per point (in point order): its spoke's name, the
    // value and the spoke's number, then the other metadata
    function getRadarAxesData(dataSeries, axes) {
        const metaKeys = dataSeries.getMetadataKeys().filter(key => key !== 'label' && key !== 'overrides');
        const rawData = [];
        for (let rowi = 0; rowi < dataSeries.getCount(); rowi++) {
            const pt = dataSeries.getPixel(rowi);
            const [spoke, value] = axes.pixelToData(pt.x, pt.y);
            const row = [axes.spokeName(spoke - 1), value, spoke];
            metaKeys.forEach(key => {
                row.push(pt.metadata != null && pt.metadata[key] != null ? pt.metadata[key] : null);
            });
            rawData.push(row);
        }
        const fields = ['Label', 'Value', 'Spoke'].concat(metaKeys.map(key => wpd.utils.toSentenceCase(key)));
        return {
            fields: fields,
            fieldDateFormat: [],
            rawData: rawData,
            allowConnectivity: false,
            connectivityFieldIndices: [],
            isFieldSortable: fields.map((f, i) => i > 0)
        };
    }

    function getGeneralAxesData(dataSeries, axes) {
        // 2D XY, Polar, Ternary, Image, Map
        // error bars: on axes whose values are x and y (XY, Image, Map)
        const errorCols = axes.getDimensions() === 2 && !(axes instanceof wpd.PolarAxes) ?
            errorBarColumns(dataSeries, axes) : [];
        const boxCols = axes.getDimensions() === 2 && !(axes instanceof wpd.PolarAxes) ?
            boxColumns(dataSeries, axes) : null;
        const rawData = [],
            isFieldSortable = [],
            hasMetadata = dataSeries.hasMetadata();

        let fields = axes.getAxesLabels(),
            fieldDateFormat = [],
            connectivityFieldIndices = [],
            metaKeys = dataSeries.getMetadataKeys(),
            metaKeyCount = hasMetadata === true ? metaKeys.length : 0;

        const hasOverrides = metaKeys.indexOf('overrides') > -1;

        if (hasOverrides) {
            // remove overrides key
            metaKeys = metaKeys.filter(key => key !== 'overrides');
            metaKeyCount -= 1;
        }

        const hasPointGroups = dataSeries.hasPointGroups();
        const pointGroupNames = dataSeries.getPointGroups();

        // data points
        for (let rowi = 0; rowi < dataSeries.getCount(); rowi++) {
            const pt = dataSeries.getPixel(rowi);
            const ptData = axes.pixelToData(pt.x, pt.y);
            rawData[rowi] = [];

            // transformed coordinates
            for (let coli = 0; coli < ptData.length; coli++) {
                rawData[rowi].push(ptData[coli]);
            }

            // point groups
            if (hasPointGroups) {
                const tuplei = dataSeries.getTupleIndex(rowi)
                const groupi = dataSeries.getPointGroupIndexInTuple(tuplei, rowi);
                let groupName = pointGroupNames[groupi];
                if (!groupName) {
                    if (groupi === -1) {
                        // not in a group
                        groupName = "";
                    } else if (groupi === 0) {
                        // unnamed primary group
                        groupName = wpd.gettext("point-group-primary-group");
                    } else {
                        // unnamed non-primary group
                        groupName = `${wpd.gettext("point-group-group")} ${groupi}`
                    }
                }
                rawData[rowi].push(tuplei);
                rawData[rowi].push(groupName);
            }

            // metadata
            for (let metadi = 0; metadi < metaKeyCount; metadi++) {
                const key = metaKeys[metadi];
                let ptmetadata = null;
                if (pt.metadata != null && pt.metadata[key] != null) {
                    ptmetadata = pt.metadata[key];
                }
                rawData[rowi].push(ptmetadata);
            }

            // overrides
            if (hasOverrides) {
                for (let fieldi = 0; fieldi < fields.length; fieldi++) {
                    const field = fields[fieldi].toLowerCase();
                    let ptoverride = null;
                    if (
                        pt.metadata != null &&
                        pt.metadata.overrides != null &&
                        pt.metadata.overrides[field] != null
                    ) {
                        ptoverride = pt.metadata.overrides[field];
                    }
                    rawData[rowi].push(ptoverride);
                }
            }

            // error bars
            for (const col of errorCols) {
                rawData[rowi].push(...col.values[rowi]);
            }
            if (boxCols != null) {
                rawData[rowi].push(...boxCols[rowi]);
            }
        }

        // field labels
        if (hasPointGroups) {
            fields = fields.concat("Tuple", "Group");
            isFieldSortable.push(true, true);
        }
        if (hasMetadata) {
            fields = fields.concat(metaKeys.map(key => {
                return wpd.utils.toSentenceCase(key);
            }));

            if (hasOverrides) {
                // add override field labels to fields
                fields = fields.concat(axes.getAxesLabels().map(field => {
                    return wpd.utils.toSentenceCase(field) + '-Override';
                }));
            }
        }

        // error bar fields: "Y Lo", "Y Hi" (dates formatted as their axis)
        const errorFieldAxis = [];
        for (const col of errorCols) {
            const vi = col.index;
            const label = axes.getAxesLabels()[vi];
            errorFieldAxis[fields.length] = vi;
            errorFieldAxis[fields.length + 1] = vi;
            fields = fields.concat([label + ' Lo', label + ' Hi']);
        }
        if (boxCols != null) {
            // the value axis of the first box
            const first = dataSeries.getAllPixels().findIndex(p => p.box != null);
            const vi = errorBarValueIndex(axes, dataSeries.getPixel(first), dataSeries.getBox(first).edges);
            for (let i = 0; i < 4; i++) {
                errorFieldAxis[fields.length + i] = vi;
            }
            fields = fields.concat(BOX_FIELDS);
        }

        for (let coli = 0; coli < fields.length; coli++) {
            if (coli < axes.getDimensions()) {
                connectivityFieldIndices[coli] = coli;
                if (axes.isDate != null && axes.isDate(coli)) {
                    fieldDateFormat[coli] = axes.getInitialDateFormat(coli);
                }
            }
            if (errorFieldAxis[coli] != null && axes.isDate != null && axes.isDate(errorFieldAxis[coli])) {
                fieldDateFormat[coli] = axes.getInitialDateFormat(errorFieldAxis[coli]);
            }

            isFieldSortable[coli] = true; // all fields are sortable
        }

        return {
            fields: fields,
            fieldDateFormat: fieldDateFormat,
            rawData: rawData,
            allowConnectivity: true,
            connectivityFieldIndices: connectivityFieldIndices,
            isFieldSortable: isFieldSortable
        };
    }

    return {
        setDataSource: setDataSource,
        getData: getData
    };
})();

wpd.measurementDataProvider = (function() {
    let _ms = null;

    function setDataSource(ms) {
        _ms = ms;
    }

    function getData() {
        let fields = [];
        const fieldDateFormat = [];
        const rawData = [];
        let isFieldSortable = [];
        const plotData = wpd.appData.getPlotData();
        const axes = plotData.getAxesForMeasurement(_ms);
        const isMap = axes != null && (axes instanceof wpd.MapAxes);
        let conni;

        if (_ms instanceof wpd.DistanceMeasurement) {
            for (conni = 0; conni < _ms.connectionCount(); conni++) {
                rawData[conni] = [];
                rawData[conni][0] = 'Dist' + conni;
                if (isMap) {
                    rawData[conni][1] = axes.isProjected() ?
                        axes.measureDistance(_ms.getConnectionAt(conni)) :
                        axes.pixelToDataDistance(_ms.getDistance(conni));
                } else {
                    rawData[conni][1] = _ms.getDistance(conni);
                }
            }

            fields = ['Label', 'Distance'];
            isFieldSortable = [false, true];

        } else if (_ms instanceof wpd.AngleMeasurement) {

            for (conni = 0; conni < _ms.connectionCount(); conni++) {
                rawData[conni] = [];
                rawData[conni][0] = 'Theta' + conni;
                rawData[conni][1] = _ms.getAngle(conni);
            }

            fields = ['Label', 'Angle'];
            isFieldSortable = [false, true];

        } else if (_ms instanceof wpd.AreaMeasurement) {

            for (conni = 0; conni < _ms.connectionCount(); conni++) {
                rawData[conni] = [];
                rawData[conni][0] = 'Poly' + conni;
                if (isMap) {
                    if (axes.isProjected()) {
                        const conn = _ms.getConnectionAt(conni);
                        rawData[conni][1] = axes.measureArea(conn);
                        rawData[conni][2] = axes.measurePerimeter(conn);
                    } else {
                        rawData[conni][1] = axes.pixelToDataArea(_ms.getArea(conni));
                        rawData[conni][2] = axes.pixelToDataDistance(_ms.getPerimeter(conni));
                    }
                } else {
                    rawData[conni][1] = _ms.getArea(conni);
                    rawData[conni][2] = _ms.getPerimeter(conni);
                }
            }

            fields = ['Label', 'Area', 'Perimeter'];
            isFieldSortable = [false, true, true];
        }

        return {
            fields: fields,
            fieldDateFormat: fieldDateFormat,
            rawData: rawData,
            allowConnectivity: false,
            connectivityFieldIndices: [],
            isFieldSortable: isFieldSortable
        };
    }

    return {
        getData: getData,
        setDataSource: setDataSource
    };
})();
