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

// Checks HTML and CSS naming conventions:
//   - element IDs and CSS classes in templates/*.html are kebab-case
//   - #id and .class selectors in styles/*.css are kebab-case
// node scripts/namingLint.js; exits 1 with any problems listed.

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const KEBAB_RE = /^[a-z][a-z0-9-]*$/;

// IDs dynamically matched to camelCase JS property keys (annotation.labelPos,
// map projection param key utmZone).
const ALLOWED_HTML_IDS = new Set([
    'annotation-row-labelPos',
    'i18n-string-map-param-utmZone'
]);

function lint() {
    const problems = [];

    const templatesDir = path.join(ROOT, 'templates');
    for (const name of fs.readdirSync(templatesDir).sort()) {
        if (!name.endsWith('.html')) {
            continue;
        }
        const file = path.join(templatesDir, name);
        const rel = path.relative(ROOT, file);
        const src = fs.readFileSync(file, 'utf8');
        for (const m of src.matchAll(/\bid="([^"]+)"/g)) {
            const id = m[1];
            if (id.includes('{{') || ALLOWED_HTML_IDS.has(id)) {
                continue;
            }
            if (!KEBAB_RE.test(id)) {
                const line = src.slice(0, m.index).split('\n').length;
                problems.push(`${rel}:${line}: id="${id}" should be kebab-case`);
            }
        }
        for (const m of src.matchAll(/\bclass="([^"]+)"/g)) {
            const line = src.slice(0, m.index).split('\n').length;
            for (const cls of m[1].split(/\s+/)) {
                if (!cls || cls.includes('{{')) {
                    continue;
                }
                if (!KEBAB_RE.test(cls)) {
                    problems.push(`${rel}:${line}: class="${cls}" should be kebab-case`);
                }
            }
        }
    }

    const stylesDir = path.join(ROOT, 'styles');
    for (const name of fs.readdirSync(stylesDir).sort()) {
        if (!name.endsWith('.css')) {
            continue;
        }
        const file = path.join(stylesDir, name);
        const rel = path.relative(ROOT, file);
        const raw = fs.readFileSync(file, 'utf8');
        // Replace comments with equal-length newlines/spaces so line numbers stay exact
        const src = raw.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '));
        for (const m of src.matchAll(/(^|[\s,>+~(])([#.])([a-zA-Z_][a-zA-Z0-9_-]*)/gm)) {
            const kind = m[2];
            const ident = m[3];
            if (kind === '#' && /^[0-9a-fA-F]{3,8}$/.test(ident)) {
                continue; // hex color literal
            }
            if (!KEBAB_RE.test(ident)) {
                const line = src.slice(0, m.index).split('\n').length;
                problems.push(`${rel}:${line}: selector "${kind}${ident}" should be kebab-case`);
            }
        }
    }

    return {
        problems
    };
}

if (require.main === module) {
    const result = lint();
    if (result.problems.length > 0) {
        console.error(result.problems.join('\n'));
        process.exit(1);
    }
    console.log('HTML/CSS naming: all IDs, classes, and selectors are kebab-case');
}

module.exports = {
    lint
};
