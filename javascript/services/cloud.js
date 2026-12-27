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

wpd.isOffline = function() {
    return wpd.browserInfo.isElectronBrowser();
};

wpd.isLocalhost = function() {
    return (
        window.location.hostname === "localhost" ||
        window.location.hostname === "127.0.0.1" ||
        window.location.hostname === "[::1]"
    );
};

wpd.CloudProject = class {
    constructor(projectId) {
        this.projectId = projectId;
        this.projectFileList = [];
    }

    setProjectName(projectName) {}

    setSerializedProject(projectData) {}

    addFile(fileName, fileData) {}

    upload() {
        // if there's no projectId, then upload everything
        // if there's a projectId, but no file id for some file, then upload new fileId else update existing file on the cloud
    }

    async _fetchProjectFileList() {
        const response = await fetch("/api/files?projectId=" + encodeURIComponent(this.projectId), {
            method: "get",
            credentials: "include"
        });
        if (!response.ok) {
            throw new Error("Can not fetch project with ID " + this.projectId);
        }
        return response.json();
    }

    async _downloadFileByPath(filePath) {
        const res = await fetch("/download/" + filePath, {
            credentials: "include"
        });
        return res.blob();
    }

    async _processFileList(fileList) {
        if (fileList == null) {
            throw new Error("This project is empty!");
        }
        await Promise.all(fileList.map(async (fileItem) => {
            const blob = await this._downloadFileByPath(fileItem.filePath);
            blob.name = fileItem.fileName;
            this.projectFileList.push({
                fileName: fileItem.fileName,
                fileId: fileItem.fileId,
                filePath: fileItem.filePath,
                fileData: blob
            });
        }));
        return fileList;
    }

    async download() {
        const fileList = await this._fetchProjectFileList(this.projectId);
        return this._processFileList(fileList);
    }

    getAllProjectImages() {
        return this.projectFileList
            .filter((item) => !item.fileName.includes("json"))
            .map((item) => item.fileData);
    }

    async getProjectJSON() {
        const item = this.projectFileList.find((entry) => entry.fileName.includes("wpd.json"));
        if (!item) {
            throw new Error("project json not found");
        }
        const data = await item.fileData.text();
        return JSON.parse(data);
    }
};

wpd.CloudPreferences = class {};
