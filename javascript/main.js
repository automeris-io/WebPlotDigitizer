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

wpd.initApp = function() { // This is run when the page loads.
    wpd.browserInfo.checkBrowser();
    wpd.layoutManager.initialLayout();
    wpd.handleLaunchArgs();
    wpd.log();
    document.getElementById('loading-curtain').style.display = 'none';
};

// showLoadPopup: false keeps the "Load Image" popup closed (e.g. so it doesn't
// cover an error message)
wpd.loadDefaultImage = function(showLoadPopup = true) {
    // Need to initialize file manager alongside loading image.
    // TODO: clean up file manager initialization!
    const loadImage = async function() {
        const response = await fetch("start.png");
        const data = await response.blob();
        const metadata = {
            type: "image/png"
        };
        const file = new File([data], "start.png", metadata);
        // a new canvas replaces the start image (see canvasDocs)
        file.wpdStartImage = true;
        wpd.imageManager.initializeFileManager([file]);
        await wpd.imageManager.loadFromFile(file);
        wpd.busyNote.close();
        if (showLoadPopup && !wpd.browserInfo.isElectronBrowser()) {
            wpd.popup.show('load-new-image');
        }
    };
    loadImage();
};

wpd.handleLaunchArgs = function() {
    const params = new URLSearchParams(window.location.search);
    // ?project=name.tar.gz opens projects/name.tar.gz (see serverProjects.js)
    const projectName = params.get("project");
    // fetch a project with specific ID from the backend if a projectid argument is provided:
    const projectId = params.get("projectId");
    if (projectName != null && projectName !== "" && wpd.serverProjects.isAvailable()) {
        wpd.serverProjects.load(projectName, true).then((loaded) => {
            if (!loaded) {
                // load() has shown why
                wpd.loadDefaultImage(false);
            }
        });
    } else if (projectId != null) {
        wpd.saveResume.loadCloudProject(projectId);
    } else {
        wpd.loadDefaultImage();
    }
};

document.addEventListener("DOMContentLoaded", wpd.initApp, true);

// Get user confirmation before navigating away (the desktop app shows its own
// prompt for this, see desktop/index.js)
window.onbeforeunload = function() {
    return true;
};

wpd.exit = function() {
    // provided by the desktop app's preload script
    if (window.wpdDesktop) {
        window.wpdDesktop.exit();
    }
};
