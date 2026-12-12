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

QUnit.module("Measurement tests", {
    beforeEach: function() {
        this.plotData = new wpd.PlotData();
        this.axesColl = [];
        sinon.stub(this.plotData, "getAxesColl").callsFake(() => this.axesColl);
        sinon.stub(wpd.appData, "getPlotData").returns(this.plotData);
        sinon.stub(wpd.appData, "isMultipage").returns(false);
        sinon.stub(wpd.appData, "getFileManager").returns({
            filterToCurrentFileAxes: (axes) => axes
        });
    },
    afterEach: () => {
        sinon.restore();
    }
});

QUnit.test("New measurements use the latest Map axes (#334)", function(assert) {
    const imageAxes = new wpd.ImageAxes();
    const mapAxes1 = new wpd.MapAxes();
    const mapAxes2 = new wpd.MapAxes();
    const xyAxes = new wpd.XYAxes();
    this.axesColl = [mapAxes1, mapAxes2, imageAxes, xyAxes];

    const area = new wpd.AreaMeasurement();
    wpd.measurementModes.assignDefaultAxes(area);
    assert.strictEqual(this.plotData.getAxesForMeasurement(area), mapAxes2,
        "latest Map axes preferred over Image and XY axes");

    this.axesColl = [xyAxes, imageAxes];
    const dist = new wpd.DistanceMeasurement();
    wpd.measurementModes.assignDefaultAxes(dist);
    assert.strictEqual(this.plotData.getAxesForMeasurement(dist), imageAxes,
        "falls back to Image axes");

    this.axesColl = [xyAxes];
    const dist2 = new wpd.DistanceMeasurement();
    wpd.measurementModes.assignDefaultAxes(dist2);
    assert.notOk(this.plotData.getAxesForMeasurement(dist2), "no axes when only XY exists");
});

QUnit.test("Clear All keeps the measurement and its axes (#333)", function(assert) {
    const mapAxes = new wpd.MapAxes();
    const area = new wpd.AreaMeasurement();
    this.plotData.setAxesForMeasurement(area, mapAxes);
    area.addConnection([0, 0, 10, 0, 10, 10]);

    const mode = {
        init: () => {},
        sidebarId: "measure-area-sidebar",
        getData: () => area
    };
    sinon.stub(wpd.graphicsWidget, "removeTool");
    sinon.stub(wpd.graphicsWidget, "resetData");
    sinon.stub(wpd.graphicsWidget, "setTool");
    sinon.stub(wpd.graphicsWidget, "setRepainter");
    sinon.stub(wpd.graphicsWidget, "forceHandlerRepaint");
    sinon.stub(wpd.sidebar, "show");
    sinon.stub(wpd, "MeasurementRepainter");
    sinon.stub(wpd, "AddMeasurementTool");

    wpd.measurement.start(mode);
    wpd.measurement.clearAll();

    assert.equal(area.connectionCount(), 0, "points cleared");
    assert.strictEqual(this.plotData.getAxesForMeasurement(area), mapAxes, "axes kept");
    assert.ok(wpd.graphicsWidget.setTool.lastCall.args[0] instanceof wpd.AddMeasurementTool,
        "ready to add new points");
});
