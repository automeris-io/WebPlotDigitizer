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

// Handle popup windows
var wpd = wpd || {};
wpd.popup = (function() {
    let dragInfo = null;
    let $activeWindow = null;

    function show(popupid) {

        // Dim lights to make it obvious that these are modal dialog boxes.
        const shadowDiv = document.getElementById('shadow');
        shadowDiv.style.visibility = "visible";

        // Display the popup
        const pWindow = document.getElementById(popupid);
        const screenWidth = parseInt(window.innerWidth, 10);
        const screenHeight = parseInt(window.innerHeight, 10);
        const pWidth = parseInt(pWindow.offsetWidth, 10);
        const pHeight = parseInt(pWindow.offsetHeight, 10);
        const xPos = (screenWidth - pWidth) / 2;
        let yPos = (screenHeight - pHeight) / 2;
        yPos = yPos > 60 ? 60 : yPos;
        pWindow.style.left = xPos + 'px';
        pWindow.style.top = yPos + 'px';
        pWindow.style.visibility = "visible";

        // Attach drag events to the header
        for (let i = 0; i < pWindow.childNodes.length; i++) {
            if (pWindow.childNodes[i].className === 'popupheading') {
                pWindow.childNodes[i].addEventListener("mousedown", startDragging, false);
                break;
            }
        }

        window.addEventListener("keydown", handleKeydown, false);

        $activeWindow = pWindow;

        // set focus to first input field
        const inputs = pWindow.getElementsByTagName("input");
        if (inputs.length > 0) {
            inputs[0].focus();
        }
    }

    function close(popupid) {

        const shadowDiv = document.getElementById('shadow');
        shadowDiv.style.visibility = "hidden";

        const pWindow = document.getElementById(popupid);
        pWindow.style.visibility = "hidden";

        // a hidden button or field keeping the focus would swallow the keys
        // meant for the canvas
        if (pWindow.contains(document.activeElement)) {
            document.activeElement.blur();
        }

        removeDragMask();

        window.removeEventListener("keydown", handleKeydown, false);
        $activeWindow = null;
    }

    function startDragging(ev) {
        // Create a drag mask that will react to mouse action after this point
        const $dragMask = document.createElement('div');
        $dragMask.className = 'popup-drag-mask';
        $dragMask.style.display = 'inline-block';
        $dragMask.addEventListener('mousemove', dragMouseMove, false);
        $dragMask.addEventListener('mouseup', dragMouseUp, false);
        $dragMask.addEventListener('mouseout', dragMouseOut, false);
        document.body.appendChild($dragMask);

        dragInfo = {
            dragMaskDiv: $dragMask,
            initialMouseX: ev.pageX,
            initialMouseY: ev.pageY,
            initialWindowX: $activeWindow.offsetLeft,
            initialWindowY: $activeWindow.offsetTop
        };

        ev.preventDefault();
        ev.stopPropagation();
    }

    function dragMouseMove(ev) {
        moveWindow(ev);
        ev.stopPropagation();
        ev.preventDefault();
    }

    function dragMouseUp(ev) {
        moveWindow(ev);
        removeDragMask();
        ev.stopPropagation();
        ev.preventDefault();
    }

    function moveWindow(ev) {
        const newWindowX = (dragInfo.initialWindowX + ev.pageX - dragInfo.initialMouseX);
        const newWindowY = (dragInfo.initialWindowY + ev.pageY - dragInfo.initialMouseY);
        const appWidth = parseInt(document.body.offsetWidth, 10);
        const appHeight = parseInt(document.body.offsetHeight, 10);
        const windowWidth = parseInt($activeWindow.offsetWidth, 10);
        const windowHeight = parseInt($activeWindow.offsetHeight, 10);

        // move only up to a reasonable bound:
        if (newWindowX + 0.7 * windowWidth < appWidth && newWindowX > 0 && newWindowY > 0 &&
            newWindowY + 0.5 * windowHeight < appHeight) {
            $activeWindow.style.top = newWindowY + 'px';
            $activeWindow.style.left = newWindowX + 'px';
        }
    }

    function dragMouseOut(ev) {
        removeDragMask();
    }

    function removeDragMask() {
        if (dragInfo != null && dragInfo.dragMaskDiv != null) {
            dragInfo.dragMaskDiv.removeEventListener('mouseout', dragMouseOut, false);
            dragInfo.dragMaskDiv.removeEventListener('mouseup', dragMouseUp, false);
            dragInfo.dragMaskDiv.removeEventListener('mousemove', dragMouseMove, false);
            dragInfo.dragMaskDiv.style.display = 'none';
            document.body.removeChild(dragInfo.dragMaskDiv);
            dragInfo = null;
        }
    }

    function handleKeydown(e) {
        if (wpd.keyCodes.isEsc(e.keyCode)) {
            close($activeWindow.id);
        }
    }

    return {
        show: show,
        close: close
    };
})();

wpd.busyNote = (function() {
    let $elem = null;
    let isVisible = false;

    function getElem() {
        $elem = document.getElementById('wait');
    }

    function show() {
        if (isVisible) {
            return;
        }
        if ($elem == null) {
            getElem();
        }
        $elem.style.visibility = "visible";
        isVisible = true;
    }

    function close() {
        if (!isVisible) {
            return;
        }
        if ($elem == null) {
            getElem();
        }
        $elem.style.visibility = "hidden";
        isVisible = false;
    }

    return {
        show: show,
        close: close
    };
})();

wpd.messagePopup = (function() {
    let closeCallback;

    function show(title, msg, callback) {
        wpd.popup.show('message-popup');
        document.getElementById('message-popup-heading').innerHTML = title;
        document.getElementById('message-popup-text').innerHTML = msg;
        closeCallback = callback;
    }

    function close() {
        wpd.popup.close('message-popup');
        if (closeCallback != null) {
            closeCallback();
        }
    }

    return {
        show: show,
        close: close
    };
})();

wpd.okCancelPopup = (function() {
    let okCallback, cancelCallback;

    function show(title, msg, onOk, onCancel, okText, cancelText) {
        wpd.popup.show("ok-cancel-popup");
        document.getElementById("ok-cancel-popup-heading").innerHTML = title;
        document.getElementById("ok-cancel-popup-text").innerHTML = msg;
        document.getElementById("ok-cancel-popup-ok-button").value = okText || wpd.gettext("ok");
        document.getElementById("ok-cancel-popup-cancel-button").value = cancelText || wpd.gettext("cancel");
        okCallback = onOk;
        cancelCallback = onCancel;
    }

    function ok() {
        wpd.popup.close("ok-cancel-popup");
        if (okCallback != null) {
            okCallback();
        }
    }

    function cancel() {
        wpd.popup.close("ok-cancel-popup");
        if (cancelCallback != null) {
            cancelCallback();
        }
    }

    return {
        show: show,
        ok: ok,
        cancel: cancel
    };
})();

wpd.unsupported = function() {
    wpd.messagePopup.show(wpd.gettext('unsupported'), wpd.gettext('unsupported-text'));
};
