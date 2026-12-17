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

// Automatic Extraction advice: the area its checks look at
QUnit.module("Extraction advice", {
    afterEach: () => sinon.restore()
});

QUnit.test("checkArea finds the plot area once per image and calibration", (assert) => {
    const img = {
        width: 40,
        height: 30,
        data: new Uint8ClampedArray(40 * 30 * 4).fill(255)
    };
    let calibration = [
        [1, 2]
    ];
    sinon.stub(wpd.appData, "getPlotData").returns({
        getAxesForDataset: () => ({
            calibration: {
                getCount: () => calibration.length,
                getPoint: (i) => ({
                    px: calibration[i][0],
                    py: calibration[i][1]
                })
            }
        })
    });
    sinon.stub(wpd.tree, "getActiveDataset").returns(null);
    const frame = sinon.stub(wpd.dataMask, "detectFrame").returns(null);
    const text = sinon.spy(wpd.textDetection, "find");
    const ad = new wpd.AutoDetectionData();
    const a = wpd.extractionAdvice.checkArea(img, ad);
    const b = wpd.extractionAdvice.checkArea(img, ad);
    assert.strictEqual(b, a, "the same image: found once");
    assert.equal(frame.callCount, 1);
    assert.equal(text.callCount, 1);
    calibration = [
        [5, 6]
    ];
    wpd.extractionAdvice.checkArea(img, ad);
    assert.equal(frame.callCount, 2, "other calibration points: found again (the panel may differ)");
    const other = Object.assign({}, img);
    wpd.extractionAdvice.checkArea(other, ad);
    assert.equal(frame.callCount, 3, "another image: found again");
    ad.setMask(wpd.Mask.fromSet([3], 40, 30));
    assert.strictEqual(wpd.extractionAdvice.checkArea(img, ad).area, ad.mask, "a mask is the area");
});
