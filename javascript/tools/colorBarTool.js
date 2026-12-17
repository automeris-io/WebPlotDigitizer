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

// Two clicks on labeled ticks of a heatmap's color bar (on the bar or on the
// tick marks beside it): sets the Heatmap algorithm's color bar (its values
// are typed in the sidebar). onClick(n) after each click.
wpd.ColorBarTool = class extends wpd.Tool {
    constructor(algo, onClick) {
        super();
        this._algo = algo;
        this._onClick = onClick;
        this._first = null;
    }

    // the ticks are clicked: snap to them
    get snapsClicks() {
        return true;
    }

    onAttach() {
        document.getElementById('heatmap-colorbar-btn').classList.add('pressed-button');
    }

    onRemove() {
        document.getElementById('heatmap-colorbar-btn').classList.remove('pressed-button');
        wpd.graphicsWidget.resetHover();
    }

    onMouseClick(ev, pos, imagePos) {
        if (this._first == null) {
            this._first = {
                x: imagePos.x,
                y: imagePos.y
            };
            wpd.graphicsHelper.drawPoint(this._first, 'rgb(200,0,200)', '1');
            this._onClick(1);
            return;
        }
        const old = this._algo.getColorBar();
        this._algo.setColorBar({
            p1: this._first,
            p2: {
                x: imagePos.x,
                y: imagePos.y
            },
            v1: old ? old.v1 : null,
            v2: old ? old.v2 : null,
            log: old ? old.log : false
        });
        wpd.graphicsWidget.removeTool();
        this._onClick(2);
    }

    onKeyDown(ev) {
        if (wpd.keyCodes.isEsc(ev.keyCode)) {
            wpd.graphicsWidget.removeTool();
        }
    }
};
