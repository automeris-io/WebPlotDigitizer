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

QUnit.module("Name escaping tests (#272)");

QUnit.test("escapeHTML", function(assert) {
    assert.equal(wpd.utils.escapeHTML('<b>"a" & \'b\'</b>'),
        "&lt;b&gt;&quot;a&quot; &amp; &#39;b&#39;&lt;/b&gt;", "special characters escaped");
    assert.equal(wpd.utils.escapeHTML("grün"), "grün", "plain text unchanged");
    assert.equal(wpd.utils.escapeHTML(42), "42", "non-strings converted");
});

QUnit.test("createOptionsHTML escapes labels and values", function(assert) {
    const $select = document.createElement("select");
    $select.innerHTML = wpd.utils.createOptionsHTML(['a<b "c"'], ['v"1'], 'v"1');
    assert.equal($select.options.length, 1, "one option");
    assert.equal($select.options[0].text, 'a<b "c"', "label shown as typed");
    assert.equal($select.value, 'v"1', "value round-trips");
});

QUnit.test("Tree shows names with HTML characters as typed", function(assert) {
    const $elem = document.createElement("div");
    document.body.appendChild($elem);
    const tree = new wpd.TreeWidget($elem);
    const name = 'Red <i>"1"</i> & co';
    tree.render([{
        "Datasets": [name, "Blue"]
    }], {});

    const $items = $elem.querySelectorAll(".tree-item");
    assert.equal($items.length, 2, "both datasets rendered as items");
    assert.equal($items[0].textContent, name, "name displayed verbatim");
    assert.equal($items[0].parentElement.title, name, "title attribute verbatim");
    assert.equal($elem.querySelectorAll("i").length, 0, "no markup injected");

    let selectedPath = null;
    tree.itemSelectionCallback = (elem, path) => {
        selectedPath = path;
    };
    tree.selectPath("/Datasets/" + name);
    assert.equal(selectedPath, "/Datasets/" + name, "selection uses the raw name");
    document.body.removeChild($elem);
});
