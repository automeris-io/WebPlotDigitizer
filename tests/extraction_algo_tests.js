QUnit.module("Extraction algorithm base");

// a small algorithm on the base class: two numbers and a size that can be 'auto'
const TestAlgo = class extends wpd.ExtractionAlgo {
    static get algoType() {
        return 'TestAlgo';
    }

    static get params() {
        return [{
            key: 'step',
            label: 'Step',
            unit: 'Px',
            value: 10
        }, {
            key: 'width',
            label: 'Width',
            unit: (axes) => axes != null && axes instanceof wpd.MapAxes ? 'Units' : 'Px',
            value: 2,
            parse: wpd.ExtractionAlgo.parse.positive
        }, {
            key: 'size',
            label: 'Size',
            unit: 'Px',
            value: 'auto',
            parse: wpd.ExtractionAlgo.parse.positiveOrAuto,
            load: (v) => v == null ? 'auto' : v
        }];
    }

    setAxesDefaults(axes) {
        if (axes instanceof wpd.XYAxes) {
            this._step = axes.getBounds().x2 / 5;
        }
    }

    run() {
        this._wasRun = true;
    }
};

function extractionTestAxes() {
    const cal = new wpd.Calibration(2);
    cal.addPoint(40, 360, "0", "0");
    cal.addPoint(460, 360, "10", "0");
    cal.addPoint(40, 360, "0", "0");
    cal.addPoint(40, 40, "0", "100");
    const axes = new wpd.XYAxes();
    axes.calibrate(cal, false, false);
    return axes;
}

QUnit.test("getParamList: declared order, units by axes, defaults from the axes until run", function(assert) {
    const algo = new TestAlgo();
    assert.deepEqual(algo.getParamList(null), {
        step: ['Step', 'Px', 10],
        width: ['Width', 'Px', 2],
        size: ['Size', 'Px', 'auto']
    }, "starting values");
    assert.deepEqual(Object.keys(algo.getParamList(null)), ['step', 'width', 'size'], "in declared order");
    assert.equal(algo.getParamList(new wpd.MapAxes())['width'][1], 'Units', "unit from the axes");
    const axes = extractionTestAxes();
    assert.equal(algo.getParamList(axes).step[2], 2, "default from the axes");
    algo.setParams({
        step: '7'
    });
    algo.run();
    assert.equal(algo.getParamList(axes).step[2], 7, "kept once run");
});

QUnit.test("setParams parses strings; getParams gives the values", function(assert) {
    const algo = new TestAlgo();
    algo.setParams({
        step: '3.5',
        width: '4',
        size: '9'
    });
    assert.deepEqual(algo.getParams(), {
        step: 3.5,
        width: 4,
        size: 9
    }, "numbers");
    algo.setParams({
        step: 'x',
        width: '-1',
        size: ' auto '
    });
    const p = algo.getParams();
    assert.ok(Number.isNaN(p.step), "parseFloat by default (NaN kept)");
    assert.equal(p.width, 4, "positive: an invalid value keeps the current one");
    assert.equal(p.size, 'auto', "positiveOrAuto");
    assert.equal(wpd.ExtractionAlgo.parse.finite('Infinity', 1), 1, "finite: Infinity keeps the current value");
    assert.equal(wpd.ExtractionAlgo.parse.finite(null, 1), 1, "finite: null keeps the current value");
    assert.equal(wpd.ExtractionAlgo.parse.finite('-2', 1), -2, "finite: negative allowed");
});

QUnit.test("serialize/deserialize: null until run, algoType then params, round trip", function(assert) {
    const algo = new TestAlgo();
    assert.equal(algo.serialize(), null, "not run: not saved");
    algo.setParams({
        step: '5',
        width: '3',
        size: 'auto'
    });
    algo.run();
    const saved = algo.serialize();
    assert.equal(JSON.stringify(saved), '{"algoType":"TestAlgo","step":5,"width":3,"size":"auto"}', "saved form");
    const back = new TestAlgo();
    back.deserialize(JSON.parse(JSON.stringify(saved)));
    assert.equal(JSON.stringify(back.serialize()), JSON.stringify(saved), "round trip");
    const old = new TestAlgo();
    old.deserialize({
        step: 4
    });
    assert.deepEqual(old.getParams(), {
        step: 4,
        width: undefined,
        size: 'auto'
    }, "saved values as they are unless the param has load");
});

QUnit.test("the algorithms' saved forms", function(assert) {
    const cases = [
        [wpd.AveragingWindowAlgo, '{"algoType":"AveragingWindowAlgo","xStep":10,"yStep":10}'],
        [wpd.AreaFillAlgo, '{"algoType":"AreaFillAlgo","xStep":5}'],
        [wpd.BarExtractionAlgo, '{"algoType":"BarExtractionAlgo","version":2,"delVal":1.5,"minWidth":2}'],
        [wpd.AveragingWindowWithStepSizeAlgo, '{"algoType":"AveragingWindowWithStepSizeAlgo","xmin":0,"delx":0.1,"xmax":0,"ymin":0,"ymax":0,"lineWidth":30}'],
        [wpd.XStepWithInterpolationAlgo, '{"algoType":"XStepWithInterpolationAlgo","xmin":0,"delx":0.1,"xmax":1,"ymin":0,"ymax":0,"smoothing":0}'],
        [wpd.BlobDetectorAlgo, '{"algoType":"BlobDetectorAlgo","minDia":0,"maxDia":5000}'],
        [wpd.CustomIndependents, '{"algoType":"CustomIndependents","xvals":[],"ymin":0,"ymax":0,"curveWidth":5}'],
        [wpd.HeatmapAlgo, '{"algoType":"HeatmapAlgo","cell":"auto","colorBar":null}'],
        [wpd.MarkerFinderAlgo, '{"algoType":"MarkerFinderAlgo","markerSize":"auto","shape":"all"}'],
        [wpd.PieWedgesAlgo, '{"algoType":"PieWedgesAlgo","minWedge":0.4}'],
        [wpd.RadarAlgo, '{"algoType":"RadarAlgo"}'],
        [wpd.TemplateMatcherAlgo, '{"algoType":"TemplateMatcherAlgo","matchThreshold":0.5,"lastTemplate":null}']
    ];
    for (const [Algo, json] of cases) {
        const algo = new Algo();
        assert.ok(algo instanceof wpd.ExtractionAlgo, Algo.algoType + " extends the base");
        algo._wasRun = true;
        assert.equal(JSON.stringify(algo.serialize()), json, Algo.algoType + " saved form");
        const ad = new wpd.AutoDetectionData();
        ad.algorithm = algo;
        const ad2 = new wpd.AutoDetectionData();
        ad2.deserialize(JSON.parse(JSON.stringify(ad.serialize())));
        assert.equal(JSON.stringify(ad2.algorithm.serialize()), json, Algo.algoType + " loads and saves the same");
    }
});

QUnit.test("XColumnSampler: ink along a column in axes units", function(assert) {
    const W = 500,
        H = 400;
    const mask = new Set();
    // a horizontal line at y = 200 (value 50)
    for (let x = 0; x < W; x++) {
        mask.add(200 * W + x);
    }
    const sampler = new wpd.XColumnSampler({
        binaryData: mask,
        imageWidth: W,
        imageHeight: H
    }, extractionTestAxes());
    assert.ok(sampler.contains({
        x: 0,
        y: 0
    }) && !sampler.contains({
        x: W,
        y: 0
    }) && !sampler.contains({
        x: 1,
        y: -0.5
    }), "inside the image");
    assert.ok(sampler.isInk({
        x: 10.9,
        y: 200.9
    }), "the pixel holding the point");
    const dy = 100 / 320;
    const hits = sampler.column(5, 0, dy, 100);
    assert.ok(hits.length > 0 && hits.every((y) => Math.abs(y - 50) < 0.5), "hits at the line's value");
    assert.deepEqual(sampler.column(5, 0, 0, 100), [], "a step of 0: none");
    const down = sampler.column(5, 100, -dy, 0);
    assert.ok(down.length > 0 && down.every((y) => Math.abs(y - 50) < 0.5), "downward too");
});

QUnit.test("each registered algorithm's saved name is its class's algoType", function(assert) {
    for (const a of wpd.extractionAlgorithms.list()) {
        assert.equal(a.cls().algoType, a.type, a.key);
    }
});
