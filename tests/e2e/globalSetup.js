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

// The e2e tests exercise the built app (index.html + wpd.min.js). Fail early
// with a clear message if it hasn't been built, or is older than the sources.

const fs = require('node:fs');
const path = require('node:path');

function newestMtime(dir) {
    let newest = 0;
    for (const entry of fs.readdirSync(dir, {
            withFileTypes: true
        })) {
        const p = path.join(dir, entry.name);
        const t = entry.isDirectory() ? newestMtime(p) : fs.statSync(p).mtimeMs;
        newest = Math.max(newest, t);
    }
    return newest;
}

module.exports = async () => {
    const root = path.join(__dirname, '..', '..');
    const built = ['index.html', 'wpd.min.js'].map((f) => path.join(root, f));
    const missing = built.filter((f) => !fs.existsSync(f));
    if (missing.length) {
        throw new Error(`WPD is not built (${missing.map((f) => path.basename(f)).join(', ')} missing): run 'npm run build' first`);
    }
    const builtAt = Math.min(...built.map((f) => fs.statSync(f).mtimeMs));
    const sourcesAt = Math.max(newestMtime(path.join(root, 'javascript')), newestMtime(path.join(root, 'templates')));
    if (sourcesAt > builtAt) {
        console.warn('\n  warning: javascript/ or templates/ changed since the last build; run \'npm run build\' to test the latest code\n');
    }
};
