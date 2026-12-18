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

wpd.saveResume = (function() {

    let gcloudProject = null;

    function save() {
        wpd.popup.show('export-json-window');
        wpd.serverProjects.updateSaveOptions();
    }

    function load() {
        wpd.popup.show('import-json-window');
    }

    // Resolves once the project's objects are on their files and pages
    // (the page managers of later PDFs are made asynchronously). Throws if
    // the project's data can't be read; parts saved beside it
    // (wpd.projectExtras) that fail to load are reported, the rest loads.
    async function resumeFromJSON(json_data) {
        const plotData = wpd.appData.getPlotData();
        const metadata = plotData.deserialize(json_data);
        if (metadata === false) {
            throw new Error('the project data could not be read');
        }
        // what controllers kept about the objects before
        wpd.appData.projectChanged();
        const failures = await _loadMetadata(metadata);
        wpd.tree.refresh();
        if (failures.length > 0) {
            failures.forEach(f => console.error('Loading ' + f.part.name + ':', f.error));
            wpd.messagePopup.show(wpd.gettext('import-json'), wpd.gettext('project-load-partial') + ' ' +
                failures.map(f => f.part.label ? f.part.label() : f.part.name).join(', '));
        }
        return failures;
    }

    function generateJSON() {
        const plotData = wpd.appData.getPlotData();
        const metadata = wpd.appData.getFileManager().getMetadata();
        const misc = wpd.projectExtras.saveInto(metadata.misc || null);
        if (misc != null) {
            metadata.misc = misc;
        }
        return JSON.stringify(plotData.serialize(metadata));
    }

    // the files' metadata, then every part saved beside the data (in their
    // order: image edits first, the objects just loaded are placed on the
    // edited images); resolves to the parts that failed
    async function _loadMetadata(metadata) {
        let data = {};
        if (metadata && Object.keys(metadata).length !== 0) {
            data = metadata;
        }
        await wpd.appData.getFileManager().loadMetadata(data);
        const failures = await wpd.projectExtras.loadFrom(data.misc || {});
        // undo steps of the work open before refer to objects now gone
        wpd.appData.clearUndoHistory();
        return failures;
    }

    // a project that could not be read
    function showLoadError(err) {
        console.error(err);
        wpd.busyNote.close();
        wpd.messagePopup.show(wpd.gettext('invalid-project'), wpd.gettext('project-load-failed'));
    }

    function stripIllegalCharacters(filename) {
        return filename.replace(/[^a-zA-Z\d+\.\-_\s]/g, "_");
    }

    function downloadJSON() {
        // get project name
        let projectName =
            stripIllegalCharacters(document.getElementById("project-name-input").value) + ".json";

        wpd.download.json(generateJSON(), projectName);
        wpd.popup.close('export-json-window');
    }

    // The project file of the current work: {bytes, fileName, mimeType}. It is a
    // gzip-compressed .tar.gz, or a plain .tar in older browsers without the
    // Compression Streams API (readProjectFile() accepts both).
    async function buildProjectFile(projectName) {
        const json = generateJSON();
        const imageFiles = await wpd.graphicsWidget.getImageFiles();
        const imageFileNames = imageFiles.map(file => file.name);

        // projectInfo: its version is the project file's layout (4.0); the
        // data in wpd.json has its own (wpd.projectMigrations.CURRENT)
        let projectInfo =
            JSON.stringify({
                'version': [4, 0],
                'json': 'wpd.json',
                'images': imageFileNames
            });

        // generate project file
        let tarWriter = new tarball.TarWriter();
        tarWriter.addFolder(projectName + '/');
        tarWriter.addTextFile(projectName + '/info.json', projectInfo);
        tarWriter.addTextFile(projectName + '/wpd.json', json);
        for (let i = 0; i < imageFiles.length; i++) {
            tarWriter.addFile(projectName + '/' + imageFileNames[i], imageFiles[i]);
        }
        const tarBytes = await tarWriter.write();

        if (wpd.compression.supportsGzip()) {
            return {
                bytes: await wpd.compression.gzip(tarBytes),
                fileName: projectName + '.tar.gz',
                mimeType: 'application/gzip'
            };
        }
        return {
            bytes: tarBytes,
            fileName: projectName + '.tar',
            mimeType: 'application/x-tar'
        };
    }

    function getProjectName() {
        return stripIllegalCharacters(document.getElementById('project-name-input').value.trim()) ||
            'wpd_project';
    }

    async function downloadProject() {
        const projectName = getProjectName();

        // get images, write everything to a tar(.gz), and initiate download
        wpd.busyNote.show();
        wpd.popup.close('export-json-window');
        try {
            const project = await buildProjectFile(projectName);
            wpd.download.file(project.bytes, project.fileName, project.mimeType);
        } finally {
            wpd.busyNote.close();
        }
    }

    // Load a JSON-only project onto the images already open. Resolves once it
    // is loaded; `quiet` skips the "loaded" message.
    async function readJSONFileOnly(jsonFile, quiet) {
        let failures;
        try {
            failures = await resumeFromJSON(JSON.parse(await jsonFile.text()));
        } catch (err) {
            showLoadError(err);
            return false;
        }

        wpd.graphicsWidget.resetData();
        wpd.graphicsWidget.removeTool();
        wpd.graphicsWidget.removeRepainter();
        wpd.tree.refresh();
        if (!quiet && failures.length === 0) {
            wpd.messagePopup.show(wpd.gettext('import-json'), wpd.gettext("json-data-loaded"));
        }
        afterProjectLoaded();
        return true;
    }

    function _readFileAsArrayBuffer(file) {
        return new Promise((resolve, reject) => {
            const fileReader = new FileReader();
            fileReader.onload = () => resolve(fileReader.result);
            fileReader.onerror = () => reject(fileReader.error);
            fileReader.readAsArrayBuffer(file);
        });
    }

    // Load a project file (.tar or .tar.gz). Resolves to true once the project
    // is loaded, false if the file isn't a project; `quiet` skips the "loaded"
    // message.
    async function readProjectFile(file, quiet) {
        wpd.busyNote.show();
        let fileInfo, tarReader;
        try {
            let bytes = new Uint8Array(await _readFileAsArrayBuffer(file));

            // Accept both a plain .tar (older exports, or browsers without
            // the Compression Streams API) and a gzip-compressed .tar.gz,
            // sniffed by magic number rather than trusting file.name/type.
            if (wpd.compression.isGzip(bytes)) {
                if (!wpd.compression.supportsGzip()) {
                    wpd.messagePopup.show(wpd.gettext('invalid-project'),
                        wpd.gettext('invalid-project-msg'));
                    return false;
                }
                bytes = await wpd.compression.gunzip(bytes);
            }

            tarReader = new tarball.TarReader();
            fileInfo = tarReader.readArrayBuffer(bytes.buffer);
        } catch (err) {
            console.log(err);
            wpd.messagePopup.show(wpd.gettext('invalid-project'), wpd.gettext('invalid-project-msg'));
            return false;
        } finally {
            wpd.busyNote.close();
        }

        const infoIndex = fileInfo.findIndex(info => info.name.endsWith('/info.json'));
        if (infoIndex >= 0) {
            const projectName = fileInfo[infoIndex].name.replace('/info.json', '');

            let wpdimages = [];
            fileInfo.filter((info) => {
                return info.type === 'file' && !info.name.endsWith('.json');
            }).forEach((info) => {
                let mimeType = '';
                if (info.name.endsWith('.pdf')) {
                    mimeType = 'application/pdf';
                } else {
                    mimeType = 'image/png';
                }
                const nameRegexp = new RegExp(projectName + '/', 'i');
                const wpdimage = tarReader.getFileBlob(info.name, mimeType);
                wpdimage.name = info.name.replace(nameRegexp, '');
                wpdimages.push(wpdimage);
            });

            let failures;
            try {
                const wpdjson = JSON.parse(tarReader.getTextFile(projectName + '/wpd.json'));
                wpd.imageManager.initializeFileManager(wpdimages);
                await wpd.imageManager.loadFromFile(wpdimages[0], true);
                failures = await resumeFromJSON(wpdjson);
            } catch (err) {
                showLoadError(err);
                return false;
            }
            wpd.tree.refresh();
            if (!quiet && failures.length === 0) {
                wpd.messagePopup.show(wpd.gettext('import-json'),
                    wpd.gettext('json-data-loaded'));
            }
            afterProjectLoaded();
            return true;
        }
        wpd.messagePopup.show(wpd.gettext('invalid-project'), wpd.gettext('invalid-project-msg'));
        return false;
    }

    function afterProjectLoaded() {
        const plotData = wpd.appData.getPlotData();
        // if we have a bunch of datasets, then select the dataset group
        // (a canvas stays in the drawing tools)
        if (plotData.getDatasetCount() > 0 && !wpd.canvasDocs.current()) {
            wpd.tree.selectPath(wpd.tree.paths.datasets());
        }
    }

    function isProjectFileName(name) {
        name = name.toLowerCase();
        return name.endsWith(".tar") || name.endsWith(".tar.gz") || name.endsWith(".tgz");
    }

    function read() {
        const $fileInput = document.getElementById('import-json-file');
        wpd.popup.close('import-json-window');
        if ($fileInput.files.length === 1) {
            let file = $fileInput.files[0];
            // Browsers report inconsistent (or empty) MIME types for
            // .tar/.tar.gz/.tgz uploads, so route by extension instead;
            // readProjectFile() itself sniffs the gzip magic number to
            // decide whether decompression is needed.
            const name = file.name.toLowerCase();
            if (name.endsWith(".json")) {
                readJSONFileOnly(file);
            } else if (isProjectFileName(name)) {
                readProjectFile(file);
            } else {
                wpd.messagePopup.show(wpd.gettext("invalid-project"),
                    wpd.gettext("invalid-project-msg"));
            }
        }
    }

    function loadCloudProject(projectId) {
        let cloudProject = new wpd.CloudProject(projectId);
        let fetchFailed = false;
        cloudProject.download().then(
            (projectFiles) => {
                let wpdimages = cloudProject.getAllProjectImages();
                wpd.imageManager.initializeFileManager(wpdimages);
                return wpd.imageManager.loadFromFile(wpdimages[0], true);
            },
            (err) => {
                fetchFailed = true;
                // the message holds the projectId from the URL: shown as text
                wpd.messagePopup.show(wpd.gettext("invalid-project"),
                    wpd.utils.escapeHTML(err && err.message || err));
                wpd.loadDefaultImage();
            }
        ).then(() => {
            if (fetchFailed) {
                return null;
            }
            return cloudProject.getProjectJSON().then((wpdjson) => resumeFromJSON(wpdjson)).then(() => {
                wpd.tree.refresh();
                afterProjectLoaded();
            });
        }).catch(showLoadError);
    }

    function updateCloudProject() {
        // existing project
        if (gcloudProject != null) {
            gcloudProject.upload();
        }

        // new project

    }

    return {
        save: save,
        load: load,
        downloadJSON: downloadJSON,
        downloadProject: downloadProject,
        buildProjectFile: buildProjectFile,
        getProjectName: getProjectName,
        read: read,
        readProjectFile: readProjectFile,
        readJSONFileOnly: readJSONFileOnly,
        isProjectFileName: isProjectFileName,
        loadCloudProject: loadCloudProject,
        updateCloudProject: updateCloudProject
    };
})();
