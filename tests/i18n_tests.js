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

QUnit.module("Language switching tests (#319)");

QUnit.test("languagePagePath", function(assert) {
    const p = wpd.languagePagePath;
    assert.equal(p("/wpd/index.html", "de_DE"), "/wpd/index.de_DE.html", "English to German");
    assert.equal(p("/wpd/index.de_DE.html", "ja"), "/wpd/index.ja.html", "German to Japanese");
    assert.equal(p("/wpd/index.zh_CN.html", "en_US"), "/wpd/index.html", "back to English");
    assert.equal(p("/wpd/", "fr_FR"), "/wpd/index.fr_FR.html", "directory URL");
    assert.equal(p("/Apps/WPD/offline.html", "ru"), "/Apps/WPD/offline.ru.html", "desktop page");
    assert.equal(p("/dev.ja.html", "zh_CN"), "/dev.zh_CN.html", "dev page");
});
