QUnit.module("Secondary Y axis", {
    beforeEach: function() {
        wpd.appData.reset();
        // the sidebar's inputs
        document.getElementById('qunit-fixture').innerHTML =
            '<select id="xy2-axes-yscale"><option value="linear">linear</option><option value="log">log</option></select>' +
            '<input id="xy2-axes-y1"><input id="xy2-axes-y2"><input id="xy2-axes-name">';
        this.sandbox = sinon.createSandbox();
        this.sandbox.stub(wpd.alignAxes, 'addAxes').callsFake((axes) => wpd.appData.getPlotData().addAxes(axes));
        this.sandbox.stub(wpd.messagePopup, 'show');
        // the primary: x 0..10 over px 100..700, y 0..100 over px 500..100
        const cal = new wpd.Calibration(2);
        cal.addPoint(100, 500, "0", "0");
        cal.addPoint(700, 500, "10", "0");
        cal.addPoint(100, 500, "0", "0");
        cal.addPoint(100, 100, "0", "100");
        this.primary = new wpd.XYAxes();
        this.primary.calibrate(cal, false, false);
        this.primary.name = 'XY';
        wpd.appData.getPlotData().addAxes(this.primary, false);
        // two clicks on the right axis (x 700)
        this.secondary = (y1, y2, scale) => {
            const c = new wpd.Calibration(2);
            c.labels = ['Y1', 'Y2'];
            c.maxPointCount = 2;
            c.addPoint(700, 450, 0, 0);
            c.addPoint(700, 150, 0, 0);
            const calibrator = new wpd.XYSecondaryYCalibrator(c);
            calibrator.setPrimary(this.primary);
            document.getElementById('xy2-axes-y1').value = y1;
            document.getElementById('xy2-axes-y2').value = y2;
            document.getElementById('xy2-axes-yscale').value = scale || 'linear';
            document.getElementById('xy2-axes-name').value = 'XY (right Y)';
            return calibrator.align();
        };
    },
    afterEach: function() {
        this.sandbox.restore();
        wpd.appData.reset();
    }
});

QUnit.test("A second Y scale sharing the X calibration", function(assert) {
    assert.ok(this.secondary('1000', '4000'));
    const plotData = wpd.appData.getPlotData();
    const axes = plotData.getAxesColl()[1];
    assert.ok(axes instanceof wpd.XYAxes);
    assert.equal(axes.name, 'XY (right Y)');
    assert.equal(axes.getMetadata().secondaryOf, 'XY');
    // x as the primary's, y on the right scale (1000 at px 450, 4000 at
    // px 150: 10 per px)
    const [x, y] = axes.pixelToData(400, 300);
    assert.ok(Math.abs(x - 5) < 1e-9, `x ${x}`);
    assert.ok(Math.abs(y - 2500) < 1e-9, `y ${y}`);
    // the same pixel on the primary
    assert.ok(Math.abs(this.primary.pixelToData(400, 300)[1] - 50) < 1e-9);
    assert.ok(wpd.alignAxes.addAxes.calledWith(axes, true), 'no default dataset made');
});

QUnit.test("Log scale, a taken name, bad input", function(assert) {
    assert.ok(this.secondary('10', '1000', 'log'));
    const axes = wpd.appData.getPlotData().getAxesColl()[1];
    assert.ok(axes.isLogY());
    assert.ok(Math.abs(axes.pixelToData(400, 300)[1] - 100) < 1e-6, 'log midpoint');
    // the same name again: another name is chosen
    assert.ok(this.secondary('0', '1'));
    const names = wpd.appData.getPlotData().getAxesNames();
    assert.equal(new Set(names).size, names.length, `unique names: ${names}`);
    // zero on a log scale
    assert.notOk(this.secondary('0', '10', 'log'));
    assert.ok(wpd.messagePopup.show.called);
});
