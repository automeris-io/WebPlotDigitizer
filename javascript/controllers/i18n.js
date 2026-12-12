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

var wpd = wpd || {};

// Each translation is built as its own page (index.html, index.de_DE.html,
// offline.ja.html, ...). Return the page for `lang` that corresponds to
// `pathname`, e.g. ("/wpd/index.html", "de_DE") -> "/wpd/index.de_DE.html".
wpd.languagePagePath = function(pathname, lang) {
    const slash = pathname.lastIndexOf('/');
    const dir = pathname.substring(0, slash + 1);
    const file = pathname.substring(slash + 1) || 'index.html';
    const match = file.match(/^(.*?)(\.(zh_CN|fr_FR|de_DE|ru|ja))?\.html$/);
    const base = match ? match[1] : 'index';
    return dir + base + (lang === 'en_US' ? '' : '.' + lang) + '.html';
};

wpd.switchLanguage = function(lang) {
    const path = wpd.languagePagePath(window.location.pathname, lang);
    if (path !== window.location.pathname) {
        // the usual "leave page?" prompt still guards unsaved work
        window.location.href = path + window.location.search + window.location.hash;
    }
};

wpd.gettext = function(stringId) {
    let $str = document.getElementById('i18n-string-' + stringId);
    if ($str) {
        return $str.innerHTML;
    }
    return 'i18n string';
};
