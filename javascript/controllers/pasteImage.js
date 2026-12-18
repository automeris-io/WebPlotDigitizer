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

// Paste an image (Ctrl/Cmd+V). With nothing done yet it opens like a loaded
// image; with work in the project (axes, data, annotations, edits, more
// images) a small popup asks: add it to the project as another image,
// replace the project, or cancel. While annotating, a pasted image is
// placed on the page instead (wpd.annotations), and pastes into fields are
// left to the field.
wpd.pasteImage = (function() {
    let pending = null;
    let count = 0;

    function typingInField() {
        const a = document.activeElement;
        return a != null && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.isContentEditable);
    }

    // anything that replacing the project would lose
    function hasWork() {
        const files = wpd.appData.getFileManager().getFiles();
        const plotData = wpd.appData.getPlotData();
        if (files.length === 0) {
            return false;
        }
        return files.length > 1 || plotData.getAxesColl().length > 0 ||
            plotData.getDatasets().some((ds) => ds.getCount() > 0) ||
            plotData.getMeasurementColl().some((m) => m.connectionCount() > 0) ||
            wpd.annotations.serialize() != null || wpd.imageEdits.serialize() != null;
    }

    // a readable name for the pasted file ("image.png" otherwise)
    function named(file) {
        count++;
        const ext = (file.type.split('/')[1] || 'png').replace('jpeg', 'jpg').replace(/[^a-z0-9]/gi, '');
        return new File([file], `${wpd.gettext('pasted-image')} ${count}.${ext}`, {
            type: file.type
        });
    }

    // the first image on the clipboard, or null
    function imageOf(ev) {
        const items = ev.clipboardData && ev.clipboardData.items;
        if (items == null) {
            return null;
        }
        for (let i = 0; i < items.length; i++) {
            if (items[i].kind === 'file' && items[i].type.indexOf('image') === 0) {
                return items[i].getAsFile();
            }
        }
        return null;
    }

    // the window's paste handler; true when it took the paste
    function onPaste(ev) {
        if (typingInField()) {
            return false;
        }
        const file = imageOf(ev);
        if (file == null) {
            return false;
        }
        ev.preventDefault();
        if (wpd.annotations.isActive()) {
            // while annotating or drawing, a pasted image is placed on it
            wpd.annotations.insertImageFile(file);
            return true;
        }
        receive(file);
        return true;
    }

    function receive(file) {
        wpd.popup.close('load-new-image');
        if (!hasWork()) {
            replace(named(file));
            return;
        }
        pending = file;
        wpd.popup.show('paste-image-popup');
    }

    // a new project with only this image
    function replace(file) {
        wpd.sidebar.clear();
        return wpd.imageManager.openImage(file);
    }

    // the popup's buttons
    function add() {
        wpd.popup.close('paste-image-popup');
        const file = pending;
        pending = null;
        if (file == null) {
            return Promise.resolve();
        }
        const fileManager = wpd.appData.getFileManager();
        const index = fileManager.append(named(file));
        return fileManager.switch(index).then(() => wpd.calibrateAxesDialog.open());
    }

    function replaceProject() {
        wpd.popup.close('paste-image-popup');
        const file = pending;
        pending = null;
        return file == null ? Promise.resolve() : replace(named(file));
    }

    function cancel() {
        wpd.popup.close('paste-image-popup');
        pending = null;
    }

    return {
        onPaste: onPaste,
        receive: receive,
        add: add,
        replace: replaceProject,
        cancel: cancel
    };
})();
