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

wpd.scriptInjector = (function() {
    function start() {
        wpd.popup.show('run-script-popup');
    }

    function cancel() {
        wpd.popup.close('run-script-popup');
    }

    function load() {
        const $scriptFileInput = document.getElementById('run-script-file-input');
        wpd.popup.close('run-script-popup');
        if ($scriptFileInput.files.length === 1) {
            const fileReader = new FileReader();
            fileReader.onload = () => {
                if (typeof window.wpdscript !== "undefined") {
                    window.wpdscript = null;
                }
                /* eslint-disable-next-line no-eval -- user-selected script injection feature */
                eval(fileReader.result);
                if (typeof window.wpdscript !== "undefined" && window.wpdscript != null) {
                    window.wpdscript.run();
                }
            };
            fileReader.readAsText($scriptFileInput.files[0]);
        }
    }

    return {
        start,
        cancel,
        load
    };
})();
