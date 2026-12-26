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

wpd.imageManager = (function() {
    let _firstLoad = true;
    let _newLoad = false;

    function saveImage() {
        wpd.graphicsWidget.saveImage();
    }

    function load() {
        let $input = document.getElementById('file-load-box');
        if ($input.files.length > 0) {
            _newLoad = true;
            initializeFileManager($input.files);
            wpd.appData.setPageManager(null);
            loadFromFile($input.files[0]);
        }
        wpd.popup.close('load-new-image');
    }

    async function loadFromFile(imageFile, resumedProject) {
        if (imageFile.type.match("image.*")) {
            wpd.busyNote.show();
            // decoded straight from the file (no base64 copy of it)
            const url = URL.createObjectURL(imageFile);
            try {
                await loadFromURL(url, resumedProject);
            } finally {
                URL.revokeObjectURL(url);
            }
        } else if (imageFile.type === "application/pdf") {
            wpd.busyNote.show();
            const existingPageManager = wpd.appData.getPageManager();
            if (existingPageManager) {
                // back to a PDF of the project: its document is open
                await existingPageManager.renderPage(existingPageManager.currentPage());
                return;
            }
            try {
                const pdf = await openPDF(imageFile);
                const pdfManager = initializePDFManager(pdf);
                wpd.appData.setPageManager(pdfManager);
                await pdfManager.renderPage(1);
            } catch (err) {
                showLoadError(err);
                throw err instanceof Error ? err : new Error("could not load file");
            }
        } else {
            console.log(imageFile.type);
            wpd.messagePopup.show(wpd.gettext('invalid-file'),
                wpd.gettext('invalid-file-text'));
            throw new Error("unsupported file type: " + imageFile.type);
        }
    }

    // The browser could not decode the file (e.g. a TIFF outside Safari, or
    // a corrupt image/PDF). Without this the busy note stays up forever.
    function showLoadError(err) {
        console.log(err);
        wpd.busyNote.close();
        wpd.messagePopup.show(wpd.gettext('invalid-file'),
            wpd.gettext('image-decode-error-text'));
    }

    // A PDF file's pdf.js document (its own worker until `destroy()`).
    async function openPDF(file) {
        if (pdfjsLib.GlobalWorkerOptions) {
            pdfjsLib.GlobalWorkerOptions.workerSrc = "node_modules/pdfjs-dist/build/pdf.worker.min.mjs";
        }
        const data = await file.arrayBuffer();
        return pdfjsLib.getDocument({
            data
        }).promise;
    }

    // Show a rendered canvas (a PDF page) as the image.
    function loadFromCanvas(canvas, resumedProject) {
        _setImage(canvas, resumedProject);
        return Promise.resolve();
    }

    function loadFromURL(url, resumedProject) {
        return new Promise((resolve, reject) => {
            const image = new Image();
            image.onload = () => {
                _setImage(image, resumedProject);
                resolve();
            };
            image.onerror = () => {
                const err = new Error("could not decode image");
                showLoadError(err);
                reject(err);
            };
            image.src = url;
        });
    }

    function _setImage(image, resumedProject) {
        if (_newLoad) {
            wpd.appData.reset();
            wpd.sidebar.clear();
        }
        const pageManager = wpd.appData.getPageManager();
        if (pageManager) {
            wpd.graphicsWidget.setRotation(pageManager.getRotation());
        }
        let imageData = wpd.graphicsWidget.loadImage(image);
        // apply this image's saved edits (crop, rotation, ...)
        imageData = wpd.imageEdits.onImageLoaded(imageData);
        wpd.appData.plotLoaded(imageData);
        // this image's annotations
        wpd.annotations.select(-1);
        wpd.busyNote.close();
        if (_newLoad) {
            wpd.tree.refresh();
        } else {
            wpd.tree.refreshPreservingSelection();
        }
        if (_firstLoad) {
            wpd.sidebar.show('start-sidebar');
        } else if (!resumedProject) {
            wpd.calibrateAxesDialog.open();
        }
        _firstLoad = false;
        _newLoad = false;
        wpd.canvasDocs.onImageShown();
    }

    // Open an image as a new project (like File > Load Image): asks for the
    // axes type once it is shown.
    function openImage(file) {
        _newLoad = true;
        initializeFileManager([file]);
        wpd.appData.setPageManager(null);
        return loadFromFile(file);
    }

    // Open `file` as a new session (after initializeFileManager), without
    // asking for the axes type; resolves once it is shown.
    function loadNewFile(file) {
        _newLoad = true;
        wpd.appData.setPageManager(null);
        return loadFromFile(file, true);
    }

    // size of the current (edited) image
    function getImageInfo() {
        return wpd.graphicsWidget.getImageSize();
    }

    function initializeFileManager(files) {
        const fileManager = wpd.appData.getFileManager();
        fileManager.reset();
        // image edits, annotations, canvases
        wpd.projectExtras.clearAll();
        fileManager.set(files);
    }

    function initializePDFManager(pdf, skipInputRefresh) {
        const pdfManager = new wpd.PDFManager();
        pdfManager.init(pdf, skipInputRefresh);
        return pdfManager;
    }

    return {
        saveImage: saveImage,
        loadFromURL: loadFromURL,
        loadFromCanvas: loadFromCanvas,
        openPDF: openPDF,
        loadFromFile: loadFromFile,
        loadNewFile: loadNewFile,
        openImage: openImage,
        load: load,
        getImageInfo: getImageInfo,
        initializeFileManager: initializeFileManager,
        initializePDFManager: initializePDFManager
    };
})();
