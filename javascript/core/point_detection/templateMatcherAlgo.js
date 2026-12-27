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

wpd.TemplateMatcherAlgo = class extends wpd.ExtractionAlgo {
    static get algoType() {
        return 'TemplateMatcherAlgo';
    }

    static get params() {
        return [{
            key: 'matchThreshold',
            label: 'Match Threshold',
            unit: 'Units',
            value: 0.5
        }];
    }

    constructor() {
        super();
        this._lastTemplate = null;
        this._oncompleteCallback = null;
        this._worker = null;
        this._seedPixel = {
            x: 0,
            y: 0
        };
    }

    // A template drawn from a marker shape instead of taken from the image:
    // shape circle, square, diamond, triangle, triangle-down, plus or cross;
    // size its width and height in px; hollow (outline only) and stroke (the
    // outline's or the plus/cross arms' width, default size / 5). The same
    // form as extractTemplate's result, centered in its box with a 2 px
    // margin.
    static syntheticTemplate(shape, size, options) {
        const opts = options || {};
        const r = size / 2;
        const t = opts.stroke != null ? opts.stroke : Math.max(1, size / 5);
        const margin = 2;
        const w = Math.ceil(size) + 2 * margin,
            h = w;
        const inside = (dx, dy, rr) => {
            if (rr <= 0) {
                return false;
            }
            switch (shape) {
                case 'square':
                    return Math.abs(dx) <= rr && Math.abs(dy) <= rr;
                case 'diamond':
                    return Math.abs(dx) + Math.abs(dy) <= rr;
                case 'triangle':
                case 'triangle-down': {
                    // apex at the top (or bottom), base across the box
                    const y = shape === 'triangle' ? dy : -dy;
                    return y >= -rr && y <= rr && Math.abs(dx) <= (y + rr) / 2;
                }
                case 'plus':
                    return (Math.abs(dx) <= t / 2 && Math.abs(dy) <= rr) || (Math.abs(dy) <= t / 2 && Math.abs(dx) <= rr);
                case 'cross':
                    return Math.abs(dx) <= rr && Math.abs(dy) <= rr &&
                        (Math.abs(dx - dy) <= t / Math.SQRT2 || Math.abs(dx + dy) <= t / Math.SQRT2);
                case 'circle':
                    return dx * dx + dy * dy <= rr * rr;
                default:
                    throw new Error('unknown marker shape "' + shape +
                        '" (circle, square, diamond, triangle, triangle-down, plus, cross)');
            }
        };
        const hollow = !!opts.hollow && shape !== 'plus' && shape !== 'cross';
        const data = new Set();
        for (let j = 0; j < h; j++) {
            for (let i = 0; i < w; i++) {
                const dx = i + 0.5 - w / 2,
                    dy = j + 0.5 - h / 2;
                if (inside(dx, dy, r) && !(hollow && inside(dx, dy, r - t))) {
                    data.add(j * w + i);
                }
            }
        }
        return {
            boundingBox: {
                xmin: 0,
                ymin: 0,
                xmax: w,
                ymax: h
            },
            originalBoundingBox: {
                xmin: 0.5,
                ymin: 0.5,
                xmax: w - 0.5,
                ymax: h - 0.5
            },
            data: data
        };
    }

    // What to add to a match position (the center of the template's box) to
    // get the marker's position: the center of the tight box around the
    // template's pixels, so a box with uneven margins doesn't shift markers
    static matchOffset(templ) {
        const w = templ.boundingBox.xmax - templ.boundingBox.xmin;
        const h = templ.boundingBox.ymax - templ.boundingBox.ymin;
        let x0 = Infinity,
            x1 = -Infinity,
            y0 = Infinity,
            y1 = -Infinity;
        for (const i of templ.data) {
            const x = i % w,
                y = Math.floor(i / w);
            x0 = Math.min(x0, x);
            x1 = Math.max(x1, x);
            y0 = Math.min(y0, y);
            y1 = Math.max(y1, y);
        }
        if (x0 === Infinity) {
            return [0, 0];
        }
        return [(x0 + x1 + 1) / 2 - w / 2, (y0 + y1 + 1) / 2 - h / 2];
    }

    setSeedPixel(seedPx) {
        this._seedPixel = {
            x: parseInt(seedPx.x, 10),
            y: parseInt(seedPx.y, 10)
        };
    }

    savedForm() {
        return Object.assign(super.savedForm(), {
            lastTemplate: this._lastTemplate
        });
    }

    setOnCompleteCallback(fn) {
        this._oncompleteCallback = fn;
    }

    deserialize(obj) {
        super.deserialize(obj);
        this._lastTemplate = obj.lastTemplate;
    }

    run(autoDetector, dataSeries, axes, imageData) {
        this._wasRun = true;
        dataSeries.clearAll();

        if (axes.dataPointsHaveLabels) {
            const mkeys = dataSeries.getMetadataKeys();
            if (mkeys == null || mkeys[0] !== 'label') {
                dataSeries.setMetadataKeys(['label']);
            }
        }

        // extract template based on seed pixel or bounding box
        let templ = null;
        if (this._lastTemplate != null) {
            templ = this.extractTemplateFromBBox(autoDetector, this._lastTemplate.originalBoundingBox);
        } else {
            templ = this.extractTemplate(autoDetector);
        }
        if (templ == null) {
            console.log("empty search template!");
            return;
        }

        const [xOffset, yOffset] = wpd.TemplateMatcherAlgo.matchOffset(templ);
        // match this template
        this.cancel();
        this._worker = new Worker("javascript/core/point_detection/templateMatcherWorker.js");
        this._worker.postMessage({
            templ: templ,
            matchThreshold: this._matchThreshold,
            // a typed-array mask is sent as its bytes
            binaryData: autoDetector.binaryData instanceof wpd.Mask ? autoDetector.binaryData.data : autoDetector.binaryData,
            imageWidth: autoDetector.imageWidth,
            imageHeight: autoDetector.imageHeight,
        });
        this._worker.onmessage = (msg) => {
            const matches = msg.data;
            if (matches == null) {
                return;
            }
            if (matches.length > 0) {
                let matchIdx = 0;
                for (let match of matches) {
                    if (axes.dataPointsHaveLabels) {
                        dataSeries.addPixel(match[0] + xOffset, match[1] + yOffset, {
                            "label": "Bar" + matchIdx
                        });
                    } else {
                        dataSeries.addPixel(match[0] + xOffset, match[1] + yOffset);
                    }
                    matchIdx++;
                }
            }
            if (this._oncompleteCallback != null) {
                this._oncompleteCallback();
            }
        }
    }

    cancel() {
        if (this._worker != null) {
            this._worker.terminate();
        }
    }

    xy2idx(x, y) {
        return y * this.imageWidth + x;
    }

    inBounds(x, y) {
        if (x >= 0 && x < this.imageWidth && y >= 0 && y < this.imageHeight) {
            return true;
        }
        return false;
    }

    hasBoundary(seedPx, searchPx) {
        for (let x = seedPx.x - searchPx; x < seedPx.x + searchPx; x++) {
            let ymin = seedPx.y - searchPx;
            if (this.inBounds(x, ymin)) {
                if (this.binaryData.has(this.xy2idx(x, ymin))) {
                    return false;
                }
            }
            let ymax = seedPx.y + searchPx;
            if (this.inBounds(x, ymax)) {
                if (this.binaryData.has(this.xy2idx(x, ymax))) {
                    return false;
                }
            }
        }

        for (let y = seedPx.y - searchPx; y < seedPx.y + searchPx; y++) {
            let xmin = seedPx.x - searchPx;
            if (this.inBounds(xmin, y)) {
                if (this.binaryData.has(this.xy2idx(xmin, y))) {
                    return false;
                }
            }
            let xmax = seedPx.x + searchPx;
            if (this.inBounds(xmax, y)) {
                if (this.binaryData.has(this.xy2idx(xmax, y))) {
                    return false;
                }
            }
        }
        return true;
    }

    isEmpty(seedPx, searchPx) {
        for (let x = seedPx.x - searchPx; x < seedPx.x + searchPx; x++) {
            for (let y = seedPx.y - searchPx; y < seedPx.y + searchPx; y++) {
                if (this.inBounds(x, y)) {
                    if (this.binaryData.has(this.xy2idx(x, y))) {
                        return false;
                    }
                }
            }
        }
        return true;
    }

    hasRingInk(seedPx, searchPx) {
        const xmin = seedPx.x - searchPx;
        const xmax = seedPx.x + searchPx - 1;
        const ymin = seedPx.y - searchPx;
        const ymax = seedPx.y + searchPx - 1;
        for (let x = xmin; x <= xmax; x++) {
            if (this.inBounds(x, ymin) && this.binaryData.has(this.xy2idx(x, ymin))) {
                return true;
            }
            if (this.inBounds(x, ymax) && this.binaryData.has(this.xy2idx(x, ymax))) {
                return true;
            }
        }
        for (let y = ymin + 1; y < ymax; y++) {
            if (this.inBounds(xmin, y) && this.binaryData.has(this.xy2idx(xmin, y))) {
                return true;
            }
            if (this.inBounds(xmax, y) && this.binaryData.has(this.xy2idx(xmax, y))) {
                return true;
            }
        }
        return false;
    }

    getBBoxData(bbox) {
        let data = new Set();
        let w = bbox.xmax - bbox.xmin;
        for (let y = bbox.ymin; y < bbox.ymax; y++) {
            for (let x = bbox.xmin; x < bbox.xmax; x++) {
                if (this.inBounds(x, y)) {
                    let i = y * this.imageWidth + x;
                    if (this.binaryData.has(i)) {
                        let bi = (y - bbox.ymin) * w + (x - bbox.xmin);
                        data.add(bi);
                    }
                }
            }
        }
        return data;
    }

    squeezeTemplate(bbox) {
        let newBBox = {
            xmin: bbox.xmin,
            xmax: bbox.xmax,
            ymin: bbox.ymin,
            ymax: bbox.ymax
        };

        // find xmin
        let hit = false;
        while (!hit && newBBox.xmin <= newBBox.xmax) {
            for (let y = bbox.ymin; y < bbox.ymax; y++) {
                if (this.inBounds(newBBox.xmin, y)) {
                    if (this.binaryData.has(this.xy2idx(newBBox.xmin, y))) {
                        hit = true;
                        break;
                    }
                }
            }
            if (!hit) {
                newBBox.xmin += 1;
            }
        }
        if (!hit) {
            return null;
        }

        // find xmax
        hit = false;
        while (!hit && newBBox.xmax >= newBBox.xmin) {
            for (let y = bbox.ymin; y < bbox.ymax; y++) {
                if (this.inBounds(newBBox.xmax, y)) {
                    if (this.binaryData.has(this.xy2idx(newBBox.xmax, y))) {
                        hit = true;
                        break;
                    }
                }
            }
            if (!hit) {
                newBBox.xmax -= 1;
            }
        }
        if (!hit) {
            return null;
        }

        // find ymin
        hit = false;
        while (!hit && newBBox.ymin <= newBBox.ymax) {
            for (let x = newBBox.xmin; x <= newBBox.xmax; x++) {
                if (this.inBounds(x, newBBox.ymin)) {
                    if (this.binaryData.has(this.xy2idx(x, newBBox.ymin))) {
                        hit = true;
                        break;
                    }
                }
            }
            if (!hit) {
                newBBox.ymin += 1;
            }
        }
        if (!hit) {
            return null;
        }

        // find ymax
        hit = false;
        while (!hit && newBBox.ymax >= newBBox.ymin) {
            for (let x = newBBox.xmin; x <= newBBox.xmax; x++) {
                if (this.inBounds(x, newBBox.ymax)) {
                    if (this.binaryData.has(this.xy2idx(x, newBBox.ymax))) {
                        hit = true;
                        break;
                    }
                }
            }
            if (!hit) {
                newBBox.ymax -= 1;
            }
        }
        if (!hit) {
            return null;
        }
        return newBBox;
    }

    extractTemplate(autoDetector) {
        this.imageWidth = autoDetector.imageWidth;
        this.imageHeight = autoDetector.imageHeight;
        this.binaryData = autoDetector.binaryData;
        this._lastTemplate = null;
        let maxBound = 0;
        let foundTemplateBounds = false;
        let hasInk = false;
        const maxSearch = Math.min(Math.floor(this.imageWidth / 2), 400);
        // todo: if started empty, then find nearest non-empty pixel
        for (let searchPx = 3; searchPx < maxSearch; searchPx++) {
            if (!hasInk) {
                hasInk = searchPx === 3 ? !this.isEmpty(this._seedPixel, 3) : this.hasRingInk(this._seedPixel, searchPx);
                if (!hasInk) {
                    continue;
                }
            }
            // todo: if started off empty then relocate _seedPixel to fist detection?
            if (this.hasBoundary(this._seedPixel, searchPx)) {
                foundTemplateBounds = true;
                maxBound = searchPx;
                break;
            }
        }
        if (foundTemplateBounds) {
            // todo: squeeze template
            let bbox = {
                xmin: this._seedPixel.x - maxBound,
                xmax: this._seedPixel.x + maxBound,
                ymin: this._seedPixel.y - maxBound,
                ymax: this._seedPixel.y + maxBound
            };
            let newBbox = this.squeezeTemplate(bbox);
            if (newBbox == null) {
                console.log("template bounds not found!")
                return null;
            }
            // add some breathing room
            const templBuffer = 2;
            newBbox.xmin -= templBuffer;
            newBbox.xmax += templBuffer;
            newBbox.ymin -= templBuffer;
            newBbox.ymax += templBuffer;

            let origBBox = {
                xmin: newBbox.xmin + 0.5,
                ymin: newBbox.ymin + 0.5,
                xmax: newBbox.xmax - 0.5,
                ymax: newBbox.ymax - 0.5,
            }
            let templ = {
                seedPixel: this._seedPixel,
                boundingBox: newBbox,
                originalBoundingBox: origBBox,
                data: this.getBBoxData(newBbox)
            };
            this._lastTemplate = templ;
            return templ;
        } else {
            console.log("template bounds not found!")
            return null;
        }
    }

    extractTemplateFromBBox(autoDetector, bbox) {
        this.imageWidth = autoDetector.imageWidth;
        this.imageHeight = autoDetector.imageHeight;
        this.binaryData = autoDetector.binaryData;
        this._seedPixel = {
            x: parseInt((bbox.xmin + bbox.xmax) / 2, 10),
            y: parseInt((bbox.ymin + bbox.ymax) / 2, 10),
        };
        // input bbox has floating pts, need to convert to int
        const intBbox = {
            xmin: parseInt(bbox.xmin, 10),
            ymin: parseInt(bbox.ymin, 10),
            xmax: parseInt(bbox.xmax + 1, 10),
            ymax: parseInt(bbox.ymax + 1, 10),
        };
        let templ = {
            seedPixel: this._seedPixel,
            boundingBox: intBbox,
            originalBoundingBox: bbox,
            data: this.getBBoxData(intBbox),
        };
        this._lastTemplate = templ;
        return templ;
    }

    getLastTemplate() {
        return this._lastTemplate;
    }
}

wpd.extractionAlgorithms.register({
    key: 'templateMatcher',
    type: 'TemplateMatcherAlgo',
    label: 'template-matcher',
    cls: () => wpd.TemplateMatcherAlgo,
    order: 30,
    applies: () => true,
    check: 'markers'
});
