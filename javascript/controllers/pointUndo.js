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

// An edit of a dataset's points, undone and redone by putting back its
// state before or after (Dataset.getState).
wpd.DatasetEditAction = class extends wpd.ReversibleAction {
    constructor(dataset, before, after) {
        super();
        this._dataset = dataset;
        this._before = before;
        this._after = after;
    }

    execute() {
        wpd.pointUndo.restore(this._dataset, this._after);
    }

    undo() {
        wpd.pointUndo.restore(this._dataset, this._before);
    }
};

// Undo for point edits. While a dataset is open in the Manual Extraction
// sidebar, its edits (points added, moved, deleted, flagged, error bars,
// boxes, algorithm runs...: whatever reports through Dataset.onChange) are
// recorded as wpd.DatasetEditAction in that dataset's own history, one per
// gesture (the edits of one turn of the event loop, or between begin and
// end). Moves of the same points within MERGE_MS of the last make one
// action (a drag, arrow-key nudges). The image editing and annotation undo
// stack is separate. When something else moves a dataset's points (an
// image edit), its history is dropped: its states no longer fit.
wpd.pointUndo = (function() {
    const MERGE_MS = 1000;
    // A dataset's history keeps at most MAX_ACTIONS actions and, as each
    // holds a copy of the points, at most MAX_POINTS points over all of
    // them (e.g. 50 steps of 20,000 points); the oldest go first.
    const MAX_ACTIONS = 100;
    const MAX_POINTS = 1000000;

    // dataset -> {actions, index}: actions[index - 1] is undone next
    let histories = new WeakMap();
    let dataset = null; // the dataset being recorded
    let before = null; // its state after the last recorded edit
    let kinds = new Set(); // the kinds of edits pending, and their points
    let indexes = new Set();
    let scheduled = false;
    let grouping = false;
    let restoring = false;
    let last = null; // the last action: {action, moves (index set), time}

    // the project's histories go with it
    function reset() {
        histories = new WeakMap();
        dataset = null;
        before = null;
        kinds = new Set();
        indexes = new Set();
        grouping = false;
        last = null;
        updateUI();
    }

    function isRecording() {
        const $sb = document.getElementById('acquire-data-sidebar');
        return $sb != null && $sb.style.display === 'inline-block';
    }

    function history(ds) {
        let h = histories.get(ds);
        if (h == null) {
            h = {
                actions: [],
                index: 0
            };
            histories.set(ds, h);
        }
        return h;
    }

    function canUndo() {
        return dataset != null && history(dataset).index > 0;
    }

    function canRedo() {
        if (dataset == null) {
            return false;
        }
        const h = history(dataset);
        return h.index < h.actions.length;
    }

    function updateUI() {
        const $undo = document.getElementById('point-undo');
        const $redo = document.getElementById('point-redo');
        if ($undo != null) {
            $undo.disabled = !canUndo();
        }
        if ($redo != null) {
            $redo.disabled = !canRedo();
        }
    }

    // record the edits of ds from now on
    function track(ds) {
        grouping = false;
        flush();
        dataset = ds;
        before = ds != null ? ds.getState() : null;
        last = null;
        updateUI();
    }

    function onChange(ds, change) {
        if (restoring) {
            return;
        }
        if (ds !== dataset || !isRecording()) {
            // changed elsewhere (e.g. by an image edit): its history no
            // longer fits
            histories.delete(ds);
            if (ds === dataset) {
                before = null;
                last = null;
            }
            return;
        }
        kinds.add(change.kind);
        indexes.add(change.index);
        if (!scheduled && !grouping) {
            scheduled = true;
            setTimeout(flush, 0);
        }
    }

    // edits until end() make one action (e.g. an algorithm run that
    // finishes later; a run that never ends is closed by the next begin)
    function begin() {
        grouping = false;
        flush();
        grouping = true;
    }

    function end() {
        grouping = false;
        flush();
    }

    // record the pending edits now
    function flush() {
        scheduled = false;
        if (kinds.size === 0 || grouping) {
            return;
        }
        // moved (and so flagged as placed by hand), nothing else
        const onlyMoves = kinds.has('move') && [...kinds].every(k => k === 'move' || k === 'update');
        const moved = indexes;
        kinds = new Set();
        indexes = new Set();
        if (dataset == null) {
            return;
        }
        const after = dataset.getState();
        if (before == null) {
            before = after;
            return;
        }
        const now = Date.now();
        const h = history(dataset);
        const isLast = last != null && h.index === h.actions.length && h.actions[h.index - 1] === last.action;
        if (onlyMoves && isLast && last.moves != null && now - last.time < MERGE_MS && sameSet(last.moves, moved)) {
            // the same points moved again: one action
            last.action._after = after;
            last.time = now;
        } else {
            const action = new wpd.DatasetEditAction(dataset, before, after);
            // drop what could be redone
            h.actions.length = h.index;
            h.actions.push(action);
            h.index++;
            trim(h);
            last = {
                action: action,
                moves: onlyMoves ? moved : null,
                time: now
            };
        }
        before = after;
        updateUI();
    }

    // drop the oldest actions over the limits (the newest is always kept)
    function trim(h) {
        const size = (a) => a._after.points.length;
        let points = h.actions.reduce((n, a) => n + size(a), 0);
        let drop = 0;
        while (h.actions.length - drop > 1 &&
            (h.actions.length - drop > MAX_ACTIONS || points > MAX_POINTS)) {
            points -= size(h.actions[drop]);
            drop++;
        }
        if (drop > 0) {
            h.actions.splice(0, drop);
            h.index -= drop;
        }
    }

    function sameSet(a, b) {
        return a.size === b.size && [...a].every(i => b.has(i));
    }

    // put back a state of ds (undo/redo)
    function restore(ds, state) {
        restoring = true;
        try {
            ds.setState(state);
        } finally {
            restoring = false;
        }
        if (ds === dataset) {
            before = ds.getState();
        }
        last = null;
        wpd.graphicsWidget.resetData();
        wpd.graphicsWidget.forceHandlerRepaint();
        wpd.dataPointCounter.setCount(ds.getCount());
    }

    function undo() {
        flush();
        if (!canUndo()) {
            return;
        }
        const h = history(dataset);
        h.index--;
        h.actions[h.index].undo();
        updateUI();
    }

    function redo() {
        flush();
        if (!canRedo()) {
            return;
        }
        const h = history(dataset);
        h.actions[h.index].execute();
        h.index++;
        updateUI();
    }

    // where Ctrl/Cmd+Z is the browser's: text fields, popups
    function isTextTarget(t) {
        if (t == null || t.closest == null) {
            return false;
        }
        if (t.closest('textarea, select, [contenteditable=""], [contenteditable="true"], .popup')) {
            return true;
        }
        const $input = t.closest('input');
        return $input != null && !['button', 'submit', 'reset', 'checkbox', 'radio', 'range', 'color']
            .includes(($input.type || '').toLowerCase());
    }

    // Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z, Ctrl/Cmd+Y in the sidebar (also after
    // clicking one of its buttons, not while typing); true if handled
    function handleKey(ev) {
        if (!(ev.ctrlKey || ev.metaKey) || ev.altKey || !isRecording() || isTextTarget(ev.target)) {
            return false;
        }
        const $shadow = document.getElementById('shadow');
        if ($shadow != null && $shadow.style.visibility === 'visible') {
            return false;
        }
        const k = (ev.key || '').toLowerCase();
        if (k === 'z' && !ev.shiftKey) {
            undo();
        } else if ((k === 'z' && ev.shiftKey) || k === 'y') {
            redo();
        } else {
            return false;
        }
        ev.preventDefault();
        ev.stopPropagation();
        return true;
    }

    document.addEventListener('keydown', handleKey, true);

    return {
        reset: reset,
        limits: {
            actions: MAX_ACTIONS,
            points: MAX_POINTS
        },
        track: track,
        onChange: onChange,
        begin: begin,
        end: end,
        flush: flush,
        restore: restore,
        undo: undo,
        redo: redo,
        handleKey: handleKey,
        canUndo: canUndo,
        canRedo: canRedo
    };
})();

wpd.appData.onProjectChange(() => wpd.pointUndo.reset());
