QUnit.module("Extraction regression suite (synthetic charts)");

// Every case of tests/regression/cases.js must do at least as well as the
// baseline in tests/files/regression_baseline.json (within small
// tolerances). After an improvement, update the baseline with
// `node scripts/regression.js --update`.
QUnit.test("no metric worse than the baseline", async function(assert) {
    const res = await fetch('/files/regression_baseline.json');
    const baseline = await res.json();
    const results = wpdRegression.runAll();
    assert.equal(results.length, wpdRegression.CASES.length);
    assert.ok(results.length >= 30, results.length + " cases");
    const missing = results.filter(r => baseline[r.name] == null).map(r => r.name);
    assert.deepEqual(missing, [], "every case has a baseline");
    const worse = wpdRegression.compare(baseline, results);
    assert.deepEqual(worse.map(w => `${w.name}: ${w.metric} ${w.baseline} -> ${w.now}`), [],
        "metrics worse than the baseline");
});
