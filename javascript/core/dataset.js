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

// Data from a series.
//
// Every edit of its points reports itself through wpd.Dataset.onChange
// (dataset, {kind, index}) when that is set: kind 'add' (index of the new
// point), 'delete' (index it had), 'move', 'update' (flags, error bars, box,
// metadata of the point at index) or 'reset' (all points replaced). The app
// turns these into events (services/events.js); core stays DOM-free.
wpd.Dataset = class {
    constructor(dim) {
        this._dim = dim;
        this._dataPoints = [];
        this._connections = [];
        this._selections = [];
        this._pixelMetadataCount = 0;
        this._pixelMetadataKeys = [];
        this._metadata = {};
        this._groupNames = []; // point group names
        // _tuples is an array of arrays
        // each inner array contains pixel indexes, indexed by group indexes
        this._tuples = [];

        // public:
        this.name = 'Default Dataset';
        this.variableNames = ['x', 'y'];
        this.colorRGB = new wpd.Color(200, 0, 0);
    }

    _changed(kind, index) {
        if (wpd.Dataset.onChange != null) {
            wpd.Dataset.onChange(this, {
                kind: kind,
                index: index
            });
        }
    }

    hasMetadata() {
        return this._pixelMetadataCount > 0;
    }

    setMetadataKeys(metakeys) {
        this._pixelMetadataKeys = metakeys;
    }

    getMetadataKeys() {
        return this._pixelMetadataKeys;
    }

    addPixel(pxi, pyi, mdata) {
        let dlen = this._dataPoints.length;
        this._dataPoints[dlen] = {
            x: pxi,
            y: pyi,
            metadata: mdata
        };
        if (mdata != null) {
            this._pixelMetadataCount++;
        }
        this._changed('add', dlen);
        return dlen;
    }

    getPixel(index) {
        return this._dataPoints[index];
    }

    // points placed or moved by hand: an algorithm run keeps them (saved as
    // "manual": true on the point)
    setManual(index, manual) {
        if (index >= 0 && index < this._dataPoints.length) {
            if (manual) {
                this._dataPoints[index].manual = true;
                // placed by hand: no longer interpolated
                delete this._dataPoints[index].interpolated;
            } else {
                delete this._dataPoints[index].manual;
            }
            this._changed('update', index);
        }
    }

    isManual(index) {
        return index >= 0 && index < this._dataPoints.length && this._dataPoints[index].manual === true;
    }

    // a point not seen on the ink but estimated (e.g. where curves cross);
    // drawn hollow, saved on the point like the manual flag
    setInterpolated(index, interpolated) {
        if (index >= 0 && index < this._dataPoints.length) {
            if (interpolated) {
                this._dataPoints[index].interpolated = true;
            } else {
                delete this._dataPoints[index].interpolated;
            }
            this._changed('update', index);
        }
    }

    isInterpolated(index) {
        return index >= 0 && index < this._dataPoints.length && this._dataPoints[index].interpolated === true;
    }

    // add a copy of a point (as getPixel gives it, or as saved) with all it
    // carries: its metadata, flags, box and error bars; its index
    addCopyOf(p) {
        const added = this.addPixel(p.x, p.y, p.metadata);
        if (p.manual === true) {
            this.setManual(added, true);
        }
        if (p.interpolated === true) {
            this.setInterpolated(added, true);
        }
        if (p.box != null && Array.isArray(p.box.edges) && p.box.edges.length === 2) {
            this.setBox(added, p.box);
        }
        if (p.errorBars != null) {
            for (const dir of ['y', 'x']) {
                if (Array.isArray(p.errorBars[dir]) && p.errorBars[dir].length === 2) {
                    this.setErrorBar(added, dir, p.errorBars[dir]);
                }
            }
        }
        return added;
    }

    // Error bars of a point along dir ('y': vertical, 'x': horizontal): its
    // two ends in image pixels, [{x, y}, {x, y}] (toward smaller, then
    // larger image coordinates; an end copied from the other side has
    // mirrored: true, one placed by hand manual: true), saved on the point as
    // errorBars: {y: [...], x: [...]}; null removes them. kind: the change
    // reported, 'move' for an end being dragged or nudged
    setErrorBar(index, dir, ends, kind) {
        const pt = this._dataPoints[index];
        if (pt == null) {
            return;
        }
        if (ends == null) {
            if (pt.errorBars != null) {
                delete pt.errorBars[dir];
                if (Object.keys(pt.errorBars).length === 0) {
                    delete pt.errorBars;
                }
            }
            this._changed('update', index);
            return;
        }
        pt.errorBars = pt.errorBars || {};
        pt.errorBars[dir] = ends.map(e => {
            const end = {
                x: e.x,
                y: e.y
            };
            if (e.mirrored) {
                end.mirrored = true;
            }
            if (e.manual) {
                end.manual = true;
            }
            return end;
        });
        this._changed(kind || 'update', index);
    }

    getErrorBar(index, dir) {
        const pt = this._dataPoints[index];
        return pt != null && pt.errorBars != null && pt.errorBars[dir] != null ? pt.errorBars[dir] : null;
    }

    // A box plot's box at a point (the point is the median's middle): dir
    // ('y': vertical box), edges [{x, y}, {x, y}] (the middles of its two
    // value edges, Q1 and Q3), whiskers [{x, y} | null, {x, y} | null] (ends
    // beyond each edge), half (half its width), in image pixels; saved on
    // the point as box; null removes it
    setBox(index, box) {
        const pt = this._dataPoints[index];
        if (pt == null) {
            return;
        }
        if (box == null) {
            delete pt.box;
            this._changed('update', index);
            return;
        }
        const p = (e) => e == null ? null : {
            x: e.x,
            y: e.y
        };
        pt.box = {
            dir: box.dir === 'x' ? 'x' : 'y',
            edges: box.edges.map(p),
            whiskers: (box.whiskers || [null, null]).map(p),
            half: box.half
        };
        this._changed('update', index);
    }

    getBox(index) {
        const pt = this._dataPoints[index];
        return pt != null && pt.box != null ? pt.box : null;
    }

    hasBoxes() {
        return this._dataPoints.some(p => p.box != null);
    }

    // the directions ('y', 'x') any point has error bars in
    errorBarDirections() {
        const dirs = [];
        for (const dir of ['y', 'x']) {
            if (this._dataPoints.some(p => p.errorBars != null && p.errorBars[dir] != null)) {
                dirs.push(dir);
            }
        }
        return dirs;
    }

    getAllPixels() {
        return this._dataPoints;
    }

    // replace the points by these point objects (x, y, metadata and flags
    // kept), e.g. when curves are swapped between datasets
    setAllPixels(points) {
        this._dataPoints = points.slice();
        this._pixelMetadataCount = points.filter(p => p.metadata != null).length;
        this._selections = [];
        this._changed('reset');
    }

    setPixelAt(index, pxi, pyi) {
        if (index < this._dataPoints.length) {
            this._dataPoints[index].x = pxi;
            this._dataPoints[index].y = pyi;
            this._changed('move', index);
        }
    }

    setMetadataAt(index, mdata) {
        if (index < this._dataPoints.length) {
            if (mdata != null) {
                if (this._dataPoints[index].metadata == null) {
                    this._pixelMetadataCount++;
                }
            } else {
                if (this._dataPoints[index].metadata != null) {
                    this._pixelMetadataCount--;
                }
            }
            this._dataPoints[index].metadata = mdata;
            this._changed('update', index);
        }
    }

    insertPixel(index, pxi, pyi, mdata) {
        this._dataPoints.splice(index, 0, {
            x: pxi,
            y: pyi,
            metadata: mdata
        });
        if (mdata != null) {
            this._pixelMetadataCount++;
        }
        this._changed('add', index);
    }

    removePixelAtIndex(index) {
        if (index < this._dataPoints.length) {
            if (this._dataPoints[index].metadata != null) {
                this._pixelMetadataCount--;
            }
            this._dataPoints.splice(index, 1);
            this._changed('delete', index);
        }
    }

    removeLastPixel() {
        let pIndex = this._dataPoints.length - 1;
        this.removePixelAtIndex(pIndex);
        return pIndex;
    }

    findNearestPixel(x, y, threshold) {
        threshold = (threshold == null) ? 50 : parseFloat(threshold);
        let minDist = 0,
            minIndex = -1;
        for (let i = 0; i < this._dataPoints.length; i++) {
            let dist = Math.sqrt((x - this._dataPoints[i].x) * (x - this._dataPoints[i].x) +
                (y - this._dataPoints[i].y) * (y - this._dataPoints[i].y));
            if ((minIndex < 0 && dist <= threshold) || (minIndex >= 0 && dist < minDist)) {
                minIndex = i;
                minDist = dist;
            }
        }
        return minIndex;
    }

    removeNearestPixel(x, y, threshold) {
        let minIndex = this.findNearestPixel(x, y, threshold);
        if (minIndex >= 0) {
            this.removePixelAtIndex(minIndex);
        }
        return minIndex;
    }

    clearAll() {
        this._dataPoints = [];
        this._pixelMetadataCount = 0;
        this._pixelMetadataKeys = [];
        this._metadata = {};
        this._groupNames = [];
        this._tuples = [];
        this._changed('reset');
    }

    getCount() {
        return this._dataPoints.length;
    }

    selectPixel(index) {
        if (this._selections.indexOf(index) >= 0) {
            return;
        }
        this._selections.push(index);
    }

    selectPixels(indexes) {
        for (let i = 0; i < indexes.length; i++) {
            this.selectPixel(indexes[i]);
        }
    }

    unselectAll() {
        this._selections = [];
    }

    selectPixelsInRectangle(p1, p2) {
        // define tester functions for each quadrant
        const tester = {
            ne: function(x, y) {
                return x >= p1.x && x <= p2.x && y >= p1.y && y <= p2.y;
            },
            se: function(x, y) {
                return x >= p1.x && x <= p2.x && y <= p1.y && y >= p2.y;
            },
            sw: function(x, y) {
                return x <= p1.x && x >= p2.x && y <= p1.y && y >= p2.y;
            },
            nw: function(x, y) {
                return x <= p1.x && x >= p2.x && y >= p1.y && y <= p2.y;
            }
        };

        // determine directional relationship between p1 and p2
        const xDirection = (p1.x - p2.x) > 0 ? -1 : 1;
        const yDirection = (p1.y - p2.y) > 0 ? 1 : -1;

        // pick tester function based on relationship between p1 and p2
        let direction = null;
        if (yDirection > 0) { // south
            if (xDirection > 0) { // east
                direction = 'se';
            } else { // west
                direction = 'sw';
            }
        } else { // north
            if (xDirection > 0) { // east
                direction = 'ne';
            } else { // west
                direction = 'nw';
            }
        }

        // go through each data point and test if coordinates are inside rectangle
        // defined by p1 and p2
        for (let index = 0; index < this._dataPoints.length; index++) {
            if (tester[direction](this._dataPoints[index].x, this._dataPoints[index].y)) {
                this.selectPixel(index);
            }
        }
    }

    selectNearestPixel(x, y, threshold) {
        let minIndex = this.findNearestPixel(x, y, threshold);
        if (minIndex >= 0) {
            this.selectPixel(minIndex);
        }
        return minIndex;
    }

    selectNextPixel() {
        for (let i = 0; i < this._selections.length; i++) {
            this._selections[i] = (this._selections[i] + 1) % this._dataPoints.length;
        }
    }

    selectPreviousPixel() {
        for (let i = 0; i < this._selections.length; i++) {
            let newIndex = this._selections[i];
            if (newIndex === 0) {
                newIndex = this._dataPoints.length - 1;
            } else {
                newIndex = newIndex - 1;
            }
            this._selections[i] = newIndex;
        }
    }

    getSelectedPixels() {
        return this._selections;
    }

    getPointGroups() {
        return this._groupNames;
    }

    setPointGroups(pointGroups) {
        this._groupNames = pointGroups;
    }

    hasPointGroups() {
        return this._groupNames.length > 0;
    }

    getPointGroupsCount() {
        return this._groupNames.length;
    }

    getPointGroupIndexInTuple(tupleIndex, pixelIndex) {
        if (this._tuples[tupleIndex]) {
            return this._tuples[tupleIndex].indexOf(pixelIndex);
        }
        return -1;
    }

    getPixelIndexesInGroup(groupIndex) {
        if (groupIndex < this._groupNames.length) {
            return this._tuples.map(tuple => tuple[groupIndex]);
        }
        return [];
    }

    removePointGroupFromTuples(groupIndex) {
        if (groupIndex < this._groupNames.length) {
            this._tuples.forEach(tuple => {
                tuple.splice(groupIndex, 1);
            });
        }
    }

    addTuple(pixelIndex) {
        if (!this._tuples.some(tuple => tuple[0] === pixelIndex)) {
            // create a new array of nulls
            const tuple = Array(this._groupNames.length).fill(null);
            tuple[0] = pixelIndex;
            this._tuples.push(tuple);

            // return last index
            return this._tuples.length - 1;
        }

        return null;
    }

    addEmptyTupleAt(tupleIndex) {
        // create an "empty" tuple if it doesn't already exist
        // "empty" here means filled with nulls
        if (!this._tuples[tupleIndex]) {
            this._tuples[tupleIndex] = Array(this._groupNames.length).fill(null);
        }
    }

    addToTupleAt(tupleIndex, groupIndex, pixelIndex) {
        if (!this._tuples[tupleIndex].includes(pixelIndex)) {
            this._tuples[tupleIndex][groupIndex] = pixelIndex;
        }
    }

    removeTuple(tupleIndex) {
        if (tupleIndex < this._tuples.length) {
            this._tuples.splice(tupleIndex, 1);
        }
    }

    removeFromTupleAt(tupleIndex, pixelIndex) {
        const groupIndex = this._tuples[tupleIndex].indexOf(pixelIndex);

        if (groupIndex > -1) {
            // set group to null for the tuple
            this._tuples[tupleIndex][groupIndex] = null;
        }
    }

    getTupleIndex(pixelIndex) {
        return this._tuples.findIndex(tuple => tuple.includes(pixelIndex));
    }

    // every point's place in the point groups at once: pixel index ->
    // {tuple, group} (as getTupleIndex and getPointGroupIndexInTuple give
    // them, without a search per point)
    getTuplePlaces() {
        const places = new Map();
        this._tuples.forEach((tuple, t) => {
            if (tuple == null) {
                return;
            }
            tuple.forEach((pixelIndex, g) => {
                if (pixelIndex != null && !places.has(pixelIndex)) {
                    places.set(pixelIndex, {
                        tuple: t,
                        group: tuple.indexOf(pixelIndex)
                    });
                }
            });
        });
        return places;
    }

    getTuple(tupleIndex) {
        return this._tuples[tupleIndex];
    }

    getTupleCount() {
        return this._tuples.length;
    }

    getAllTuples() {
        return this._tuples;
    }

    isTupleEmpty(tupleIndex) {
        return this._tuples[tupleIndex].every(groupIndex => groupIndex === null);
    }

    refreshTuplesAfterGroupAdd(count) {
        this._tuples.forEach(tuple => tuple.push(...Array(count).fill(null)));
    }

    refreshTuplesAfterPixelRemoval(removedPixelIndex) {
        for (let tupleIndex = 0; tupleIndex < this._tuples.length; tupleIndex++) {
            const tuple = this._tuples[tupleIndex];

            for (let groupIndex = 0; groupIndex < tuple.length; groupIndex++) {
                if (tuple[groupIndex] !== null) {
                    if (tuple[groupIndex] === removedPixelIndex) {
                        // set to null
                        tuple[groupIndex] = null;
                    } else if (tuple[groupIndex] > removedPixelIndex) {
                        // decrement any index greater than the removed index
                        tuple[groupIndex]--;
                    }
                }
            }
        }
    }

    // The saved form: name, color, point metadata keys, point groups and
    // dataset metadata if any, and copies of the points (each with its
    // tuple and group when in a point group). The project adds its axes
    // name, file, page, values and auto-detection settings.
    toJSON() {
        const data = {
            name: this.name,
            colorRGB: this.colorRGB.serialize(),
            metadataKeys: this.getMetadataKeys()
        };
        if (this.hasPointGroups()) {
            data.groupNames = this.getPointGroups();
        }
        if (Object.keys(this._metadata).length > 0) {
            data.metadata = this.getMetadata();
        }
        const places = this.hasPointGroups() ? this.getTuplePlaces() : null;
        data.data = this._dataPoints.map((p, i) => {
            const point = Object.assign({}, p);
            const place = places && places.get(i);
            if (place) {
                point.tuple = place.tuple;
                point.group = place.group;
            }
            return point;
        });
        return data;
    }

    // a dataset from its saved form (see wpd.projectMigrations for older
    // forms)
    static fromJSON(data) {
        const ds = new wpd.Dataset();
        ds.name = data.name;
        if (data.colorRGB != null) {
            ds.colorRGB = new wpd.Color(data.colorRGB[0], data.colorRGB[1], data.colorRGB[2]);
        }
        if (data.metadata !== undefined) {
            ds.setMetadata(data.metadata);
        }
        if (data.groupNames !== undefined) {
            ds.setPointGroups(data.groupNames);
        }
        if (data.metadataKeys != null) {
            ds.setMetadataKeys(data.metadataKeys);
        }
        (data.data || []).forEach((p, pxIdx) => {
            if (ds.hasPointGroups() && p.tuple !== undefined && p.group !== undefined) {
                // addEmptyTupleAt checks if tuple exists
                ds.addEmptyTupleAt(p.tuple);
                ds.addToTupleAt(p.tuple, p.group, pxIdx);
            }
            ds.addCopyOf(p);
        });
        return ds;
    }

    // A copy of the points with their point groups (and the keys of their
    // metadata), e.g. for undo; setState puts one back (a 'reset' change)
    getState() {
        return JSON.parse(JSON.stringify({
            points: this._dataPoints,
            metadataKeys: this._pixelMetadataKeys,
            groupNames: this._groupNames,
            tuples: this._tuples
        }));
    }

    setState(state) {
        const copy = JSON.parse(JSON.stringify(state));
        this._pixelMetadataKeys = copy.metadataKeys;
        this._groupNames = copy.groupNames;
        this._tuples = copy.tuples;
        this.setAllPixels(copy.points);
    }

    getMetadata() {
        // deep clone
        return JSON.parse(JSON.stringify(this._metadata));
    }

    setMetadata(obj) {
        // deep clone
        this._metadata = JSON.parse(JSON.stringify(obj));
    }
};
