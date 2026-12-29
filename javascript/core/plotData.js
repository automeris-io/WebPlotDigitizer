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

// Plot information

wpd.PlotData = class {
    constructor() {
        this._topColors = null;
        this._axesColl = [];
        this._datasetColl = [];
        this._measurementColl = [];
        this._objectAxesMap = new Map();
        this._datasetAutoDetectionDataMap = new Map();
        this._gridDetectionData = null;
    }

    reset() {
        this._axesColl = [];
        this._datasetColl = [];
        this._measurementColl = [];
        this._objectAxesMap = new Map();
        this._datasetAutoDetectionDataMap = new Map();
        this._gridDetectionData = null;
    }

    setTopColors(topColors) {
        this._topColors = topColors;
    }

    getTopColors(topColors) {
        return this._topColors;
    }

    addAxes(ax) {
        this._axesColl.push(ax);
    }

    getAxesColl() {
        return this._axesColl;
    }

    getAxesNames() {
        const names = [];
        this._axesColl.forEach((ax) => {
            names.push(ax.name);
        });
        return names;
    }

    deleteAxes(ax) {
        const axIdx = this._axesColl.indexOf(ax);
        if (axIdx >= 0) {
            this._axesColl.splice(axIdx, 1);

            // take care of dependents
            this._objectAxesMap.forEach((val, key, map) => {
                if (val === ax) {
                    map.set(key, null);
                }
            });
        }
    }

    getAxesCount() {
        return this._axesColl.length;
    }

    addDataset(ds) {
        this._datasetColl.push(ds);
    }

    getDatasets() {
        return this._datasetColl;
    }

    getDatasetNames() {
        const names = [];
        this._datasetColl.forEach((ds) => {
            names.push(ds.name);
        });
        return names;
    }

    getDatasetCount() {
        return this._datasetColl.length;
    }

    addMeasurement(ms, skipAutoAttach) {
        this._measurementColl.push(ms);

        // if this is a distance measurement, then attach to first existing image or map axes:
        if (!skipAutoAttach && ms instanceof wpd.DistanceMeasurement && this._axesColl.length > 0) {
            for (let aIdx = 0; aIdx < this._axesColl.length; aIdx++) {
                if (this._axesColl[aIdx] instanceof wpd.MapAxes || this._axesColl[aIdx] instanceof wpd.ImageAxes) {
                    this.setAxesForMeasurement(ms, this._axesColl[aIdx]);
                    break;
                }
            }
        }
    }

    getMeasurementColl() {
        return this._measurementColl;
    }

    getMeasurementsByType(mtype) {
        const mcoll = [];
        this._measurementColl.forEach(m => {
            if (m instanceof mtype) {
                mcoll.push(m);
            }
        });
        return mcoll;
    }

    deleteMeasurement(ms) {
        const msIdx = this._measurementColl.indexOf(ms);
        if (msIdx >= 0) {
            this._measurementColl.splice(msIdx, 1);
            this._objectAxesMap.delete(ms);
        }
    }

    setAxesForDataset(ds, ax) {
        this._objectAxesMap.set(ds, ax);
    }

    setAxesForMeasurement(ms, ax) {
        this._objectAxesMap.set(ms, ax);
    }

    setAutoDetectionDataForDataset(ds, autoDetectionData) {
        this._datasetAutoDetectionDataMap.set(ds, autoDetectionData);
    }

    getAxesForDataset(ds) {
        return this._objectAxesMap.get(ds);
    }

    getAxesForMeasurement(ms) {
        return this._objectAxesMap.get(ms);
    }

    // the dataset's auto-detection data, or null (none made)
    peekAutoDetectionDataForDataset(ds) {
        return this._datasetAutoDetectionDataMap.get(ds) || null;
    }

    getAutoDetectionDataForDataset(ds) {
        let ad = this._datasetAutoDetectionDataMap.get(ds);
        if (ad == null) { // create one if no autodetection data is present!
            ad = new wpd.AutoDetectionData();
            this.setAutoDetectionDataForDataset(ds, ad);
        }
        return ad;
    }

    getGridDetectionData() {
        if (this._gridDetectionData == null) {
            this._gridDetectionData = new wpd.GridDetectionData();
        }
        return this._gridDetectionData;
    }

    deleteDataset(ds) {
        const dsIdx = this._datasetColl.indexOf(ds);
        if (dsIdx >= 0) {
            this._datasetColl.splice(dsIdx, 1);
            this._objectAxesMap.delete(ds);
            this._datasetAutoDetectionDataMap.delete(ds);
        }
    }

    _deserializeVersion4(data) {
        // collect page data if it exists
        const documentMetadata = {};

        const collectMetadata = (group, type, key, object) => {
            if (!documentMetadata[group])
                documentMetadata[group] = {};
            if (!documentMetadata[group][type])
                documentMetadata[group][type] = {};
            if (!documentMetadata[group][type][key])
                documentMetadata[group][type][key] = [];
            documentMetadata[group][type][key].push(object);
        };

        // axes data (track file/page per axes so datasets/measurements on
        // multi-file or multi-page projects resolve duplicate axes names to
        // the axes on their own file/page first)
        const axesMeta = [];
        if (data.axesColl != null) {
            for (let axIdx = 0; axIdx < data.axesColl.length; axIdx++) {
                const axData = data.axesColl[axIdx];

                // each axes type reads its own settings (wpd.axesTypes)
                const axes = wpd.axesTypes.fromJSON(axData);
                if (axes != null) {
                    this._axesColl.push(axes);
                    axesMeta.push({
                        axes: axes,
                        file: axData.file,
                        page: axData.page
                    });

                    // collect document metadata
                    if (axData.file !== undefined) {
                        collectMetadata('file', 'axes', axData.file, axes);
                    }
                    if (axData.page !== undefined) {
                        collectMetadata('page', 'axes', axData.page, axes);
                    }
                }
            }
        }

        const findAxes = (name, file, page) => {
            if (name == null || name === '') {
                return null;
            }
            const exact = axesMeta.find(m => m.axes.name === name && m.file === file && m.page === page);
            if (exact != null) {
                return exact.axes;
            }
            if (file !== undefined) {
                const sameFile = axesMeta.find(m => m.axes.name === name && m.file === file);
                if (sameFile != null) {
                    return sameFile.axes;
                }
            }
            const byName = axesMeta.find(m => m.axes.name === name);
            return byName != null ? byName.axes : null;
        };

        // datasets
        if (data.datasetColl != null) {
            for (let dsIdx = 0; dsIdx < data.datasetColl.length; dsIdx++) {
                const dsData = data.datasetColl[dsIdx];
                const ds = wpd.Dataset.fromJSON(dsData);
                this._datasetColl.push(ds);

                // collect document metadata
                if (dsData.file !== undefined) {
                    collectMetadata('file', 'datasets', dsData.file, ds);
                }
                if (dsData.page !== undefined) {
                    collectMetadata('page', 'datasets', dsData.page, ds);
                }

                // set axes for this dataset
                const dsAxes = findAxes(dsData.axesName, dsData.file, dsData.page);
                if (dsAxes != null) {
                    this.setAxesForDataset(ds, dsAxes);
                }

                // autodetector
                if (dsData.autoDetectionData != null) {
                    const autoDetectionData = new wpd.AutoDetectionData();
                    autoDetectionData.deserialize(dsData.autoDetectionData);
                    this.setAutoDetectionDataForDataset(ds, autoDetectionData);
                }
            }
        }

        // measurements
        if (data.measurementColl != null) {
            for (let msIdx = 0; msIdx < data.measurementColl.length; msIdx++) {
                const msData = data.measurementColl[msIdx];
                const ms = wpd.ConnectedPoints.fromJSON(msData);
                if (ms != null) {
                    this._measurementColl.push(ms);
                    if (ms.constructor.usesAxes) {
                        const msAxes = findAxes(msData.axesName, msData.file, msData.page);
                        if (msAxes != null) {
                            this.setAxesForMeasurement(ms, msAxes);
                        }
                    }
                    // collect document metadata
                    if (msData.file !== undefined) {
                        collectMetadata('file', 'measurements', msData.file, ms);
                    }
                    if (msData.page !== undefined) {
                        collectMetadata('page', 'measurements', msData.page, ms);
                    }
                }
            }
        }

        // misc
        if (data.misc != null) {
            documentMetadata.misc = data.misc;
        }

        return documentMetadata;
    }

    // Read a project's data (any version: wpd.projectMigrations brings older
    // ones to the current form). Returns the document metadata (file, page,
    // misc), {} for data that isn't a project, false if it can't be read.
    deserialize(data) {
        this.reset();
        try {
            const current = wpd.projectMigrations.migrate(data);
            return current != null ? this._deserializeVersion4(current) : {};
        } catch (e) {
            console.log(e);
            return false;
        }
    }

    serialize(documentMetadata) {
        const data = {};
        data.version = wpd.projectMigrations.CURRENT.slice();
        data.axesColl = [];
        data.datasetColl = [];
        data.measurementColl = [];

        // axes data
        for (let axIdx = 0; axIdx < this._axesColl.length; axIdx++) {
            const axes = this._axesColl[axIdx];
            // name, type, settings, metadata and calibration points (wpd.axesTypes)
            const axData = wpd.axesTypes.toJSON(axes);

            // file and page metadata (array by index, or legacy name-keyed map)
            if (documentMetadata) {
                const fileAxes = documentMetadata.file && documentMetadata.file.axes;
                const axFile = Array.isArray(fileAxes) ? fileAxes[axIdx] : fileAxes?.[axes.name];
                if (axFile !== undefined) {
                    axData.file = axFile;
                }
                const pageAxes = documentMetadata.page && documentMetadata.page.axes;
                const axPage = Array.isArray(pageAxes) ? pageAxes[axIdx] : pageAxes?.[axes.name];
                if (axPage !== undefined) {
                    axData.page = axPage;
                }
            }

            data.axesColl.push(axData);
        }

        // datasets
        for (let dsIdx = 0; dsIdx < this._datasetColl.length; dsIdx++) {
            const ds = this._datasetColl[dsIdx];
            const axes = this.getAxesForDataset(ds);
            const autoDetectionData = this.getAutoDetectionDataForDataset(ds);

            // name, color, keys, groups, metadata and points (Dataset.toJSON)
            const json = ds.toJSON();
            const dsData = {
                name: json.name,
                axesName: axes != null ? axes.name : "",
                colorRGB: json.colorRGB,
                metadataKeys: json.metadataKeys
            };
            // include file and page information, if present (array by index,
            // or legacy name-keyed map)
            if (documentMetadata) {
                const fileDatasets = documentMetadata.file && documentMetadata.file.datasets;
                const dsFile = Array.isArray(fileDatasets) ? fileDatasets[dsIdx] : fileDatasets?.[ds.name];
                if (dsFile !== undefined) {
                    dsData.file = dsFile;
                }
                const pageDatasets = documentMetadata.page && documentMetadata.page.datasets;
                const dsPage = Array.isArray(pageDatasets) ? pageDatasets[dsIdx] : pageDatasets?.[ds.name];
                if (dsPage !== undefined) {
                    dsData.page = dsPage;
                }
            }
            if (json.groupNames !== undefined) {
                dsData.groupNames = json.groupNames;
            }
            if (json.metadata !== undefined) {
                dsData.metadata = json.metadata;
            }
            // the points, with their values in the axes
            dsData.data = json.data;
            if (axes != null) {
                dsData.data.forEach(p => {
                    p.value = axes.pixelToData(p.x, p.y);
                });
            }
            dsData.autoDetectionData =
                autoDetectionData != null ? autoDetectionData.serialize() : null;
            data.datasetColl.push(dsData);
        }

        // measurements
        for (let msIdx = 0; msIdx < this._measurementColl.length; msIdx++) {
            const ms = this._measurementColl[msIdx];
            const axes = this.getAxesForMeasurement(ms);
            const json = ms.toJSON();
            const msData = {
                type: json.type,
                name: json.name
            };
            if (ms.constructor.usesAxes) {
                msData.axesName = axes != null ? axes.name : "";
            }
            if (documentMetadata) {
                if (documentMetadata.file && documentMetadata.file.measurements[msIdx] !== undefined) {
                    msData.file = documentMetadata.file.measurements[msIdx];
                }
                if (documentMetadata.page && documentMetadata.page.measurements[msIdx] !== undefined) {
                    msData.page = documentMetadata.page.measurements[msIdx];
                }
            }
            msData.data = json.data;
            data.measurementColl.push(msData);
        }

        if (documentMetadata && documentMetadata.misc) {
            data.misc = documentMetadata.misc;
        }

        return data;
    }
};
