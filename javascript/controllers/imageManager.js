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

    function loadFromFile(imageFile, resumedProject) {
        return new Promise((resolve, reject) => {
            if (imageFile.type.match("image.*")) {
                wpd.busyNote.show();
                // decoded straight from the file (no base64 copy of it)
                const url = URL.createObjectURL(imageFile);
                loadFromURL(url, resumedProject).then(resolve, reject).finally(() => URL.revokeObjectURL(url));
            } else if (imageFile.type == "application/pdf") {
                wpd.busyNote.show();
                const existingPageManager = wpd.appData.getPageManager();
                if (existingPageManager) {
                    // back to a PDF of the project: its document is open
                    existingPageManager.renderPage(existingPageManager.currentPage()).then(resolve, reject);
                    return;
                }
                openPDF(imageFile).then(function(pdf) {
                    const pdfManager = initializePDFManager(pdf);
                    pdfManager.renderPage(1).then(resolve);
                    wpd.appData.setPageManager(pdfManager);
                }).catch(function(err) {
                    showLoadError(err, reject);
                });
            } else {
                console.log(imageFile.type);
                wpd.messagePopup.show(wpd.gettext('invalid-file'),
                    wpd.gettext('invalid-file-text'));
                reject(new Error("unsupported file type: " + imageFile.type));
            }
        });
    }

    // The browser could not decode the file (e.g. a TIFF outside Safari, or
    // a corrupt image/PDF). Without this the busy note stays up forever.
    function showLoadError(err, reject) {
        console.log(err);
        wpd.busyNote.close();
        wpd.messagePopup.show(wpd.gettext('invalid-file'),
            wpd.gettext('image-decode-error-text'));
        reject(err instanceof Error ? err : new Error("could not load file"));
    }

    // A PDF file's pdf.js document (its own worker until `destroy()`).
    function openPDF(file) {
        if (pdfjsLib.GlobalWorkerOptions) {
            pdfjsLib.GlobalWorkerOptions.workerSrc = "node_modules/pdfjs-dist/build/pdf.worker.min.mjs";
        }
        return file.arrayBuffer().then((data) => pdfjsLib.getDocument({
            data: data
        }).promise);
    }

    // Show a rendered canvas (a PDF page) as the image.
    function loadFromCanvas(canvas, resumedProject) {
        _setImage(canvas, resumedProject);
        return Promise.resolve();
    }

    function loadFromURL(url, resumedProject) {
        return new Promise((resolve, reject) => {
            let image = new Image();
            image.onload = function() {
                _setImage(image, resumedProject);
                resolve();
            };
            image.onerror = function() {
                showLoadError(new Error("could not decode image"), reject);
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
