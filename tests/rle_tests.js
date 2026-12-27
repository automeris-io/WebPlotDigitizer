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

QUnit.module("RLE tests");

QUnit.test("Encode array", function(assert) {
    const array = [1, 2, 3, 6, 10, 11, 12, 13, 30, 31];
    const rleArray = wpd.rle.encode(array);
    assert.deepEqual(rleArray, [
        [1, 3],
        [6, 1],
        [10, 4],
        [30, 2]
    ], "encoded array");
});

QUnit.test("Decode RLE array", function(assert) {
    const rleArray = [
        [1, 3],
        [6, 1],
        [10, 4],
        [30, 2]
    ];
    const array = wpd.rle.decode(rleArray);
    assert.deepEqual(array, [1, 2, 3, 6, 10, 11, 12, 13, 30, 31], "decoded RLE array");
});

QUnit.test("Masks: runs as encode gives them, and back", function(assert) {
    const W = 37,
        H = 23;
    let seed = 7;
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const set = new Set();
    for (let i = 0; i < W * H; i++) {
        if (rand() < 0.4 || (i > 100 && i < 180)) {
            set.add(i);
        }
    }
    const mask = wpd.Mask.fromSet(set, W, H);
    const sorted = Array.from(set).sort((a, b) => a - b);
    assert.deepEqual(wpd.rle.encodeMask(mask), wpd.rle.encode(sorted), "same runs as the sorted pixels");
    assert.deepEqual(wpd.rle.encodeMask(set), wpd.rle.encode(sorted), "a Set too");
    const back = wpd.rle.decodeMask(wpd.rle.encodeMask(mask), W, H);
    assert.true(back instanceof wpd.Mask);
    assert.equal(back.size, set.size);
    assert.deepEqual(Array.from(back), sorted);
    assert.equal(wpd.rle.decodeMask([
        [W * H - 2, 10]
    ], W, H).size, 2, "runs past the end are cut");
    assert.deepEqual(wpd.rle.encodeMask(new wpd.Mask(3, 3)), []);
});

QUnit.test("AutoDetectionData keeps its mask as a wpd.Mask; saved form unchanged", function(assert) {
    const W = 20,
        H = 10;
    const pixels = [3, 4, 5, 40, 41, 199];
    const save = (mask) => {
        const ad = new wpd.AutoDetectionData();
        ad.imageWidth = W;
        ad.imageHeight = H;
        ad.algorithm = {
            serialize: () => ({
                algoType: 'X'
            })
        };
        ad.setMask(mask);
        ad.name = 'x';
        return ad.serialize();
    };
    const fromSet = save(new Set(pixels));
    const fromMask = save(wpd.Mask.fromSet(pixels, W, H));
    assert.deepEqual(fromMask, fromSet, "same saved form");
    const ad = new wpd.AutoDetectionData();
    ad.deserialize(Object.assign({}, fromMask, {
        algorithm: null
    }));
    assert.true(ad.mask instanceof wpd.Mask, "loaded as a wpd.Mask");
    assert.deepEqual(Array.from(ad.mask), pixels);
    const copy = wpd.AutoDetectionData.copyMask(ad.mask);
    copy.add(0);
    assert.false(ad.mask.has(0), "copyMask copies");
    assert.true(wpd.AutoDetectionData.copyMask(new Set([1])) instanceof Set);
});
