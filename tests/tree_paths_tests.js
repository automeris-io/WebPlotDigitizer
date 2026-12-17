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

// The tree's item paths and selectors (U3).
QUnit.module("Tree paths", {
    afterEach: () => sinon.restore()
});

QUnit.test("paths of folders and items, in the user's language", (assert) => {
    sinon.stub(wpd, "gettext").callsFake((k) => ({
        datasets: 'Datensätze',
        axes: 'Achsen',
        measurements: 'Messungen',
        distance: 'Abstand'
    })[k] || k);
    const p = wpd.tree.paths;
    assert.equal(p.datasets(), '/Datensätze');
    assert.equal(p.dataset('Run 1'), '/Datensätze/Run 1');
    assert.equal(p.axesItem('XY'), '/Achsen/XY');
    assert.equal(p.measurement('distance'), '/Messungen/Abstand');
    assert.equal(p.annotations(), '/annotations');
});

QUnit.test("selectDataset and selectAxes select their item's path", (assert) => {
    const select = sinon.stub(wpd.tree, "selectPath");
    wpd.tree.selectDataset('A', true);
    wpd.tree.selectAxes('XY');
    assert.deepEqual(select.args, [
        [wpd.tree.paths.dataset('A'), true],
        [wpd.tree.paths.axesItem('XY'), undefined]
    ]);
});
