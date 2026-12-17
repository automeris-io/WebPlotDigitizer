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

// Projects in the "projects" folder next to the app, e.g. index.html?project=name.tar.gz
// opens projects/name.tar.gz.
//
// Any web server can serve that folder read-only; projects/index.json lists
// the projects (`npm run build` writes it). WPD's own server (server.js) also
// answers api/config, and when it is started with project writes turned on
// the app can save projects back into the folder (PUT api/projects/<name>).
// URLs are relative, so this also works when WPD is served from a sub-path
// such as /wpd/.
wpd.serverProjects = (function() {

    const PROJECT_NAME = /^[A-Za-z0-9_][A-Za-z0-9 _.+()-]{0,200}\.(tar\.gz|tgz|tar|json)$/;

    let configPromise = null;
    let currentProject = null; // file name of the project loaded from (or saved to) the server

    function isValidName(name) {
        return typeof name === 'string' && PROJECT_NAME.test(name) && !name.includes('..');
    }

    function projectURL(name) {
        return 'projects/' + encodeURIComponent(name);
    }

    function isAvailable() {
        // the desktop app loads WPD from file://, with no server to ask
        return window.location.protocol === 'http:' || window.location.protocol === 'https:';
    }

    // {projectWrites: bool}; a server without api/config (any static host) is read-only
    function getConfig() {
        if (configPromise == null) {
            if (!isAvailable()) {
                configPromise = Promise.resolve({
                    projectWrites: false
                });
            } else {
                configPromise = fetch('api/config', {
                        cache: 'no-store'
                    })
                    .then((res) => res.ok ? res.json() : {})
                    .catch(() => ({}))
                    .then((config) => ({
                        projectWrites: config != null && config.projectWrites === true
                    }));
            }
        }
        return configPromise;
    }

    async function canSave() {
        return (await getConfig()).projectWrites;
    }

    // [{name, size}] from projects/index.json; [] if there is none
    async function list() {
        if (!isAvailable()) {
            return [];
        }
        try {
            const res = await fetch('projects/index.json', {
                cache: 'no-cache'
            });
            if (!res.ok) {
                return [];
            }
            const index = await res.json();
            const projects = Array.isArray(index.projects) ? index.projects : [];
            return projects.filter((p) => p != null && isValidName(p.name));
        } catch (err) {
            return [];
        }
    }

    function _baseName(name) {
        return name.replace(/\.(tar\.gz|tgz|tar|json)$/i, '');
    }

    function _setCurrentProject(name) {
        currentProject = name;
        document.getElementById('project-name-input').value = _baseName(name);
        // so that reloading the page opens the same project
        const url = new URL(window.location.href);
        url.searchParams.set('project', name);
        window.history.replaceState(window.history.state, '', url.toString());
    }

    function getCurrentProject() {
        return currentProject;
    }

    function _showLoadError(name, detail) {
        wpd.messagePopup.show(wpd.gettext('invalid-project'),
            wpd.gettext('server-project-load-failed') + '<br/><br/>' +
            wpd.utils.escapeHTML(name) + (detail ? ' (' + wpd.utils.escapeHTML(detail) + ')' : ''));
    }

    // Load projects/<name>. Resolves to true if the project was loaded.
    // `quiet` skips the "loaded" message (used when WPD opens with ?project=).
    async function load(name, quiet) {
        if (!isValidName(name)) {
            _showLoadError(name);
            return false;
        }
        wpd.busyNote.show();
        let blob;
        try {
            const res = await fetch(projectURL(name), {
                cache: 'no-cache'
            });
            if (!res.ok) {
                throw new Error(res.status === 404 ? wpd.gettext('server-project-not-found') :
                    'HTTP ' + res.status);
            }
            blob = await res.blob();
        } catch (err) {
            _showLoadError(name, err.message);
            return false;
        } finally {
            wpd.busyNote.close();
        }

        const file = new File([blob], name);
        let loaded;
        if (name.toLowerCase().endsWith('.json')) {
            // a JSON-only project has no images: it goes on the image already open
            try {
                // false: not readable (and reported)
                loaded = await wpd.saveResume.readJSONFileOnly(file, quiet);
            } catch (err) {
                console.log(err);
                _showLoadError(name, err.message);
                loaded = false;
            }
        } else {
            loaded = await wpd.saveResume.readProjectFile(file, quiet);
        }
        if (loaded) {
            _setCurrentProject(name);
        }
        return loaded;
    }

    // Save the current project to projects/<project name>.tar.gz.
    async function save(overwrite) {
        const projectName = wpd.saveResume.getProjectName();
        wpd.popup.close('export-json-window');
        wpd.busyNote.show();
        let res, fileName;
        try {
            const project = await wpd.saveResume.buildProjectFile(projectName);
            fileName = project.fileName;
            const headers = {
                'Content-Type': 'application/octet-stream',
                'X-WPD-Request': '1'
            };
            // saving over the project that is open needs no confirmation
            if (overwrite || fileName === currentProject) {
                headers['X-WPD-Overwrite'] = '1';
            }
            res = await fetch('api/projects/' + encodeURIComponent(fileName), {
                method: 'PUT',
                headers: headers,
                body: project.bytes
            });
        } catch (err) {
            res = null;
        } finally {
            wpd.busyNote.close();
        }

        if (res != null && res.status === 409) {
            wpd.okCancelPopup.show(wpd.gettext('server-project-exists'),
                wpd.utils.escapeHTML(fileName) + '<br/><br/>' + wpd.gettext('server-project-overwrite'),
                () => save(true), () => {}, wpd.gettext('server-project-overwrite-button'));
            return false;
        }
        if (res == null || !res.ok) {
            let detail = '';
            if (res != null) {
                try {
                    detail = (await res.json()).error || '';
                } catch (err) {
                    detail = 'HTTP ' + res.status;
                }
            }
            wpd.messagePopup.show(wpd.gettext('server-project-save-failed'),
                wpd.gettext('server-project-save-failed-msg') +
                (detail ? '<br/><br/>(' + wpd.utils.escapeHTML(detail) + ')' : ''));
            return false;
        }
        _setCurrentProject(fileName);
        wpd.messagePopup.show(wpd.gettext('server-project-saved'),
            wpd.gettext('server-project-saved-msg') + '<br/><br/>projects/' + wpd.utils.escapeHTML(fileName));
        return true;
    }

    // "Save" popup: offer "Save to Server" only when the server allows it
    async function updateSaveOptions() {
        const writable = await canSave();
        document.getElementById('save-to-server-button').style.display = writable ? '' : 'none';
        document.getElementById('save-to-server-note').style.display = writable ? '' : 'none';
    }

    function _formatSize(bytes) {
        if (!(bytes >= 0)) {
            return '';
        }
        if (bytes < 1024 * 1024) {
            return Math.max(1, Math.round(bytes / 1024)) + ' KB';
        }
        return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
    }

    // "Load Project From Server" popup
    async function showList() {
        const $list = document.getElementById('server-projects-list');
        const $empty = document.getElementById('server-projects-empty');
        $list.innerHTML = '';
        $empty.style.display = 'none';
        wpd.popup.show('server-projects-window');

        const projects = await list();
        if (projects.length === 0) {
            $empty.style.display = '';
            return;
        }
        for (const project of projects) {
            const $item = document.createElement('li');
            const $link = document.createElement('a');
            $link.href = '?project=' + encodeURIComponent(project.name);
            $link.textContent = project.name;
            $link.onclick = (ev) => {
                ev.preventDefault();
                wpd.popup.close('server-projects-window');
                load(project.name);
            };
            $item.appendChild($link);
            const size = _formatSize(project.size);
            if (size) {
                const $size = document.createElement('span');
                $size.className = 'server-project-size';
                $size.textContent = size;
                $item.appendChild($size);
            }
            $list.appendChild($item);
        }
    }

    return {
        isValidName: isValidName,
        isAvailable: isAvailable,
        getConfig: getConfig,
        canSave: canSave,
        list: list,
        load: load,
        save: save,
        getCurrentProject: getCurrentProject,
        updateSaveOptions: updateSaveOptions,
        showList: showList
    };
})();
