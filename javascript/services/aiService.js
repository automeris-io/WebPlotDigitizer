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

// AI Chart Digitization Service integration (preview / placeholder until the
// automeris.io Chart Digitization Service launches).
//
// Manages local browser storage of the user's API key, displays credit/token
// usage, and provides "AI Assist" entry points on the toolbar and the post-load
// axes dialog. Once SERVICE_ENABLED is turned on, runAssist() will submit the
// currently open image or PDF to the service and load the returned WPD project.
wpd.aiService = (function() {

    const STORAGE_KEY = 'wpd.aiService.apiKey';
    const SERVICE_ENABLED = false;
    const SERVICE_BASE_URL = 'https://api.automeris.io';

    let isKeyVisible = false;
    let usagePercent = 0;

    function getApiKey() {
        try {
            const stored = window.localStorage.getItem(STORAGE_KEY);
            return stored != null ? stored.trim() : '';
        } catch (e) {
            return '';
        }
    }

    function hasApiKey() {
        return getApiKey().length > 0;
    }

    function isServiceEnabled() {
        return SERVICE_ENABLED;
    }

    function _setFeedback(text, kind) {
        const $el = document.getElementById('ai-key-feedback');
        if ($el == null) {
            return;
        }
        $el.textContent = text || '';
        $el.className = 'ai-key-feedback' + (kind ? ' ai-key-feedback-' + kind : '');
        $el.hidden = !text;
    }

    function _setKeyVisibility(visible) {
        isKeyVisible = !!visible;
        const $input = document.getElementById('ai-api-key-input');
        const $icon = document.getElementById('ai-api-key-toggle-icon');
        if ($input != null) {
            $input.type = isKeyVisible ? 'text' : 'password';
        }
        if ($icon != null) {
            $icon.className = isKeyVisible ? 'bi bi-eye-slash' : 'bi bi-eye';
        }
    }

    function toggleKeyVisibility() {
        _setKeyVisibility(!isKeyVisible);
    }

    function updateUsageDisplay(percent) {
        const numeric = Number(percent);
        usagePercent = Number.isFinite(numeric) ? Math.max(0, Math.min(100, Math.round(numeric))) : 0;

        const $card = document.getElementById('ai-usage-card');
        const $pct = document.getElementById('ai-usage-percent');
        const $bar = document.getElementById('ai-usage-bar-fill');

        const active = SERVICE_ENABLED && hasApiKey();
        const displayPct = active ? usagePercent : 0;

        if ($card != null) {
            $card.classList.toggle('ai-usage-disabled', !active);
        }
        if ($pct != null) {
            $pct.textContent = displayPct + '%';
        }
        if ($bar != null) {
            $bar.style.width = displayPct + '%';
        }
    }

    function syncUI() {
        const hasKey = hasApiKey();

        // Top toolbar controls
        const $keyDot = document.getElementById('ai-toolbar-key-dot');
        if ($keyDot != null) {
            $keyDot.hidden = !hasKey;
        }
        const $toolbarAssist = document.getElementById('ai-assist-toolbar-btn');
        if ($toolbarAssist != null) {
            $toolbarAssist.hidden = !hasKey;
        }

        // Popup controls
        const $statusPill = document.getElementById('ai-key-status-pill');
        if ($statusPill != null) {
            $statusPill.textContent = hasKey ?
                wpd.gettext('ai-key-status-saved') :
                wpd.gettext('ai-key-status-unset');
            $statusPill.classList.toggle('ai-pill-saved', hasKey);
            $statusPill.classList.toggle('ai-pill-unset', !hasKey);
        }
        const $forgetBtn = document.getElementById('ai-api-key-forget-btn');
        if ($forgetBtn != null) {
            $forgetBtn.disabled = !hasKey;
        }
        const $popupAssistBtn = document.getElementById('ai-popup-assist-btn');
        if ($popupAssistBtn != null) {
            $popupAssistBtn.hidden = !hasKey;
        }

        // Post-load Select Axes Type dialog AI Assist strip
        const $calReady = document.getElementById('calibrate-ai-ready');
        const $calSetup = document.getElementById('calibrate-ai-setup');
        if ($calReady != null && $calSetup != null) {
            $calReady.hidden = !hasKey;
            $calSetup.hidden = hasKey;
        }

        updateUsageDisplay(usagePercent);
    }

    function openPopup(initialFeedback, feedbackKind) {
        const $input = document.getElementById('ai-api-key-input');
        if ($input != null) {
            $input.value = getApiKey();
        }
        _setKeyVisibility(false);
        _setFeedback(initialFeedback || '', feedbackKind || '');
        syncUI();
        wpd.popup.show('ai-service-popup');
    }

    function closePopup() {
        wpd.popup.close('ai-service-popup');
    }

    function openFromCalibrateDialog() {
        wpd.popup.close('calibrate-axes-options');
        openPopup();
    }

    function saveApiKey() {
        const $input = document.getElementById('ai-api-key-input');
        if ($input == null) {
            return;
        }
        const key = $input.value.trim();
        if (key.length === 0) {
            _setFeedback(wpd.gettext('ai-key-empty'), 'warn');
            $input.focus();
            return;
        }
        try {
            window.localStorage.setItem(STORAGE_KEY, key);
        } catch (e) {
            _setFeedback(wpd.gettext('ai-key-storage-error'), 'error');
            return;
        }
        $input.value = key;
        _setKeyVisibility(false);
        _setFeedback(wpd.gettext('ai-key-saved'), 'ok');
        syncUI();
    }

    function forgetApiKey() {
        try {
            window.localStorage.removeItem(STORAGE_KEY);
        } catch (e) {}
        const $input = document.getElementById('ai-api-key-input');
        if ($input != null) {
            $input.value = '';
        }
        _setKeyVisibility(false);
        _setFeedback(wpd.gettext('ai-key-forgotten'), 'info');
        syncUI();
    }

    function handleKeyInputKeydown(ev) {
        if (ev.key === 'Enter') {
            ev.preventDefault();
            saveApiKey();
        }
    }

    // Grab the currently open file (image or PDF) to submit to the digitization
    // service once live. Falls back to encoding the current canvas if needed.
    async function _getCurrentDocumentBlob() {
        const fileManager = wpd.appData.getFileManager();
        if (fileManager != null) {
            const files = fileManager.getFiles();
            const idx = fileManager.currentFileIndex();
            if (files && files[idx] != null) {
                return {
                    blob: files[idx],
                    name: files[idx].name || 'chart.png'
                };
            }
        }
        const imageFiles = await wpd.graphicsWidget.getImageFiles();
        if (imageFiles && imageFiles.length > 0) {
            return {
                blob: imageFiles[0],
                name: imageFiles[0].name || 'chart.png'
            };
        }
        return null;
    }

    // Future live call against the automeris.io Chart Digitization Service
    // (POST /v1/jobs -> digitized WPD project .tar.gz or wpd.json).
    async function _digitizeCurrentDocument() {
        const doc = await _getCurrentDocumentBlob();
        if (doc == null) {
            wpd.messagePopup.show(
                wpd.gettext('ai-assist-title'),
                wpd.gettext('ai-assist-no-document')
            );
            return;
        }
        const formData = new FormData();
        formData.append('file', doc.blob, doc.name);
        formData.append('format', 'wpd');

        wpd.busyNote.show();
        try {
            const response = await fetch(SERVICE_BASE_URL + '/v1/jobs', {
                method: 'POST',
                headers: {
                    'Authorization': 'Bearer ' + getApiKey()
                },
                body: formData
            });
            if (!response.ok) {
                throw new Error('HTTP ' + response.status);
            }
            const contentType = response.headers.get('content-type') || '';
            if (contentType.includes('application/json')) {
                const payload = await response.json();
                if (payload.usage && typeof payload.usage.percentUsed === 'number') {
                    updateUsageDisplay(payload.usage.percentUsed);
                }
                if (payload.wpd != null) {
                    const jsonFile = new Blob([JSON.stringify(payload.wpd)], {
                        type: 'application/json'
                    });
                    await wpd.saveResume.readJSONFileOnly(jsonFile, true);
                }
            } else {
                const projectBlob = await response.blob();
                await wpd.saveResume.readProjectFile(projectBlob, true);
            }
        } catch (err) {
            console.error('AI Assist failed:', err);
            wpd.messagePopup.show(
                wpd.gettext('ai-assist-title'),
                wpd.gettext('ai-assist-error')
            );
        } finally {
            wpd.busyNote.close();
        }
    }

    function runAssist() {
        if (!hasApiKey()) {
            openPopup(wpd.gettext('ai-assist-need-key'), 'warn');
            return;
        }
        if (!SERVICE_ENABLED) {
            wpd.popup.close('ai-service-popup');
            wpd.messagePopup.show(
                wpd.gettext('ai-assist-coming-soon-title'),
                wpd.gettext('ai-assist-coming-soon-text')
            );
            return;
        }
        _digitizeCurrentDocument();
    }

    function runAssistFromDialog() {
        wpd.popup.close('calibrate-axes-options');
        runAssist();
    }

    function init() {
        syncUI();
    }

    return {
        init: init,
        openPopup: openPopup,
        closePopup: closePopup,
        openFromCalibrateDialog: openFromCalibrateDialog,
        getApiKey: getApiKey,
        hasApiKey: hasApiKey,
        isServiceEnabled: isServiceEnabled,
        saveApiKey: saveApiKey,
        forgetApiKey: forgetApiKey,
        toggleKeyVisibility: toggleKeyVisibility,
        handleKeyInputKeydown: handleKeyInputKeydown,
        updateUsageDisplay: updateUsageDisplay,
        syncUI: syncUI,
        runAssist: runAssist,
        runAssistFromDialog: runAssistFromDialog
    };
})();
