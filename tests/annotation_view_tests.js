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

// The annotation layer draws again only the objects that changed.
QUnit.module("Annotation view", {
    beforeEach: function() {
        this.$svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        this.$svg.id = 'annotation-layer';
        document.body.appendChild(this.$svg);
    },
    afterEach: function() {
        this.$svg.remove();
        sinon.restore();
    }
});

QUnit.test("renders only what changed, the same SVG as drawing everything", function(assert) {
    const V = wpd.annotationView;
    const AM = wpd.annotationModel;
    const objs = [];
    for (let i = 0; i < 6; i++) {
        objs.push(AM.create(i % 2 ? 'rect' : 'line', {
            p: [
                [i * 10, 0],
                [i * 10 + 5, 5],
                [i * 10 + 5, 10],
                [i * 10, 10]
            ].slice(0, i % 2 ? 4 : 2)
        }, {}));
    }
    // what drawing everything from scratch gives (from an empty layer)
    const fresh = (list, sel) => {
        V.render([], [], -1);
        V.render(list, [], sel);
        return this.$svg.innerHTML;
    };
    V.render(objs, [], -1);
    const groups = Array.from(this.$svg.querySelectorAll('g[data-index]'));

    // a draft added: the others kept
    const draft = AM.create('line', {
        p: [
            [0, 0],
            [50, 50]
        ]
    }, {});
    const withDraft = objs.concat([draft]);
    V.render(withDraft, [], -1);
    const after = Array.from(this.$svg.querySelectorAll('g[data-index]'));
    assert.deepEqual(after.slice(0, 6), groups, "the same elements for unchanged objects");
    const html = this.$svg.innerHTML;
    assert.equal(html, fresh(withDraft, -1), "same SVG");
    V.render(withDraft, [], -1);
    const kept = this.$svg.querySelector('g[data-index="0"]');

    // one moved, one deleted, a selection
    const moved = objs.map((o) => JSON.parse(JSON.stringify(o)));
    moved[2].p[0][0] += 3;
    moved.splice(4, 1);
    V.render(moved, [], 1);
    assert.strictEqual(this.$svg.querySelector('g[data-index="0"]'), kept, "the first object kept");
    const html2 = this.$svg.innerHTML;
    assert.equal(html2, fresh(moved, 1), "same SVG after a move and a delete");

    // hidden objects are left out
    const hidden = moved.map((o, i) => i === 0 ? Object.assign({}, o, {
        hidden: true
    }) : o);
    V.render(hidden, [], -1);
    const html3 = this.$svg.innerHTML;
    assert.equal(html3, fresh(hidden, -1), "hidden objects left out");
});
