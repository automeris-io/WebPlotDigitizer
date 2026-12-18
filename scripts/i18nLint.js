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

// Checks the keys of wpd.gettext(key) against templates/_strings.html
// (<div class="i18n-string" id="i18n-string-KEY">):
//   - every key used as a literal, wpd.gettext('key'), is defined
//   - every prefix used as wpd.gettext('prefix-' + ...) has keys
//   - every defined key is used: by a literal call, under a prefix, or as a
//     string literal anywhere in the JavaScript (tables of keys, ternaries;
//     KEY_SUFFIXES are added to literals, for keys built like key + '-1')
//   - every string of the templates is translated in locale/*/messages.po:
//     none empty, none marked fuzzy (the build leaves fuzzy ones out, so
//     the page shows them in English)
// node scripts/i18nLint.js; exits 1 with the problems listed.

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const STRINGS = path.join(ROOT, 'templates', '_strings.html');
// plural(key, n): key + '-1' or key + '-n' (autoDetection.js)
const KEY_SUFFIXES = ['-1', '-n'];

function jsFiles(dir) {
    let out = [];
    for (const name of fs.readdirSync(dir)) {
        const p = path.join(dir, name);
        if (fs.statSync(p).isDirectory()) {
            out = out.concat(jsFiles(p));
        } else if (name.endsWith('.js')) {
            out.push(p);
        }
    }
    return out;
}

function lint() {
    const html = fs.readFileSync(STRINGS, 'utf8');
    const keys = new Set([...html.matchAll(/id="i18n-string-([^"]+)"/g)].map(m => m[1]));
    const used = new Map(); // literal key -> first place
    const prefixes = new Map();
    const literals = new Set();
    for (const file of jsFiles(path.join(ROOT, 'javascript'))) {
        const src = fs.readFileSync(file, 'utf8');
        const rel = path.relative(ROOT, file);
        for (const m of src.matchAll(/gettext\(\s*(['"])([^'"]*)\1\s*([+)])/g)) {
            const line = src.slice(0, m.index).split('\n').length;
            const map = m[3] === ')' ? used : prefixes;
            if (!map.has(m[2])) {
                map.set(m[2], rel + ':' + line);
            }
        }
        for (const m of src.matchAll(/(['"])([a-z0-9][a-z0-9-]*)\1/g)) {
            literals.add(m[2]);
        }
    }
    const problems = [];
    for (const [key, where] of used) {
        if (!keys.has(key)) {
            problems.push(`${where}: wpd.gettext('${key}') has no i18n-string-${key} in templates/_strings.html`);
        }
    }
    for (const [prefix, where] of prefixes) {
        if (![...keys].some(k => k.startsWith(prefix))) {
            problems.push(`${where}: no i18n string starts with '${prefix}'`);
        }
    }
    const isUsed = (key) => used.has(key) || literals.has(key) || [...prefixes.keys()].some(p => key.startsWith(p)) ||
        KEY_SUFFIXES.some(s => key.endsWith(s) && literals.has(key.slice(0, -s.length)));
    for (const key of keys) {
        if (!isUsed(key)) {
            problems.push(`templates/_strings.html: i18n-string-${key} is not used`);
        }
    }
    problems.push(...poProblems());
    return {
        keys: keys.size,
        problems: problems
    };
}

// Untranslated (empty) and fuzzy entries of the translations.
function poProblems() {
    const problems = [];
    const localeDir = path.join(ROOT, 'locale');
    for (const lang of fs.readdirSync(localeDir)) {
        if (lang === 'en_US') {
            continue; // the language of the templates
        }
        const file = path.join(localeDir, lang, 'LC_MESSAGES', 'messages.po');
        if (!fs.existsSync(file)) {
            continue;
        }
        const rel = path.relative(ROOT, file);
        // entries are separated by blank lines; obsolete ones (#~) are not used
        for (const entry of fs.readFileSync(file, 'utf8').split(/\n\s*\n/)) {
            const lines = entry.split('\n').filter(l => !l.startsWith('#~'));
            const id = joined(lines, 'msgid');
            if (id == null || id === '') {
                continue; // the header
            }
            const str = joined(lines, 'msgstr');
            const short = JSON.stringify(id.length > 60 ? id.slice(0, 57) + '...' : id);
            if (lines.some(l => l.startsWith('#,') && l.includes('fuzzy'))) {
                problems.push(`${rel}: ${short} is marked fuzzy (check the translation, then remove the flag)`);
            } else if (str === '') {
                problems.push(`${rel}: ${short} is not translated`);
            }
        }
    }
    return problems;
}

// The text of a msgid/msgstr field, its quoted lines joined; null if absent.
function joined(lines, field) {
    const start = lines.findIndex(l => l.startsWith(field + ' '));
    if (start < 0) {
        return null;
    }
    let text = '';
    for (let i = start; i < lines.length; i++) {
        const m = (i === start ? lines[i].slice(field.length + 1) : lines[i]).match(/^"(.*)"$/);
        if (!m) {
            break;
        }
        text += m[1];
    }
    return text;
}

if (require.main === module) {
    const result = lint();
    if (result.problems.length > 0) {
        console.error(result.problems.join('\n'));
        process.exit(1);
    }
    console.log(`i18n keys: ${result.keys} defined, all used and present; translations complete`);
}

module.exports = {
    lint,
    poProblems
};
