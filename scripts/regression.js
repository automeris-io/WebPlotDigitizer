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


// The synthetic regression suite (tests/regression/cases.js) in headless
// Chromium, with WPD's source files as the unit tests load them:
//
//   node scripts/regression.js            metrics per case, and what got
//                                         worse than the baseline
//   node scripts/regression.js --update   write them as the new baseline
//                                         (tests/files/regression_baseline.json)
//   node scripts/regression.js --json     the metrics as JSON
//   node scripts/regression.js --only bars   only the cases named so
//
// Run it before and after an algorithm change and put the table in the PR.

const fs = require('node:fs');
const path = require('node:path');
const {
    ROOT,
    launchBrowser,
    wpdScripts
} = require('./digitize/cli.js');

const BASELINE = path.join(ROOT, 'tests', 'files', 'regression_baseline.json');

async function main() {
    const args = process.argv.slice(2);
    const {
        createServer
    } = require(path.join(ROOT, 'server.js'));
    const server = createServer({
        host: '127.0.0.1',
        projectsDir: path.join(ROOT, 'projects'),
        allowProjectWrites: false
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const browser = await launchBrowser();
    let results;
    try {
        const page = await browser.newPage();
        const errors = [];
        page.on('pageerror', (err) => errors.push(err.message));
        await page.goto(`http://127.0.0.1:${server.address().port}/scripts/digitize/page.html`);
        const scripts = wpdScripts().filter((s) => !s.startsWith('scripts/'));
        scripts.push('tests/regression/cases.js');
        for (const src of scripts) {
            await page.addScriptTag({
                url: '/' + src
            });
        }
        if (errors.length) {
            throw new Error('loading WPD failed: ' + errors.join('; '));
        }
        // --only <text>: the cases whose name contains it
        const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
        results = await page.evaluate((only) => only == null ? wpdRegression.runAll() :
            wpdRegression.CASES.filter(c => c.name.includes(only)).map(wpdRegression.runCase), only);
    } finally {
        await browser.close();
        server.close();
    }
    if (args.includes('--json')) {
        console.log(JSON.stringify(results, null, 1));
        return;
    }
    const baseline = fs.existsSync(BASELINE) ? JSON.parse(fs.readFileSync(BASELINE, 'utf8')) : {};
    const cols = ['points', 'median', 'p95', 'coverage', 'outliers', 'f1', 'error', 'found', 'missed', 'extra',
        'slots', 'left', 'damage'
    ];
    const fmt = (v) => v == null ? '' : typeof v === 'number' && !Number.isInteger(v) ? v.toFixed(3) : String(v);
    const width = Math.max(...results.map((r) => r.name.length));
    console.log('case'.padEnd(width) + '  ' + cols.map((c) => c.padStart(9)).join(''));
    for (const r of results) {
        const b = baseline[r.name] || {};
        console.log(r.name.padEnd(width) + '  ' + cols.map((c) => {
            const changed = b[c] != null && r[c] != null && fmt(b[c]) !== fmt(r[c]);
            return ((changed ? '*' : '') + fmt(r[c])).padStart(9);
        }).join(''));
    }
    console.log('(* = differs from the baseline)');
    if (args.includes('--update')) {
        // (with --only, the other cases' baselines are kept)
        const out = args.includes('--only') ? Object.assign({}, baseline) : {};
        for (const r of results) {
            const o = Object.assign({}, r);
            delete o.name;
            out[r.name] = o;
        }
        fs.writeFileSync(BASELINE, JSON.stringify(out, null, 1) + '\n');
        console.log('baseline written: ' + path.relative(process.cwd(), BASELINE));
        return;
    }
    // the same comparison the unit test makes
    const vm = require('node:vm');
    const ctx = {
        wpd: {}
    };
    vm.createContext(ctx);
    const src = fs.readFileSync(path.join(ROOT, 'tests', 'regression', 'cases.js'), 'utf8');
    vm.runInContext(src + '\nthis.R = wpdRegression;', ctx);
    const worse = ctx.R.compare(baseline, results);
    if (worse.length) {
        console.log('worse than the baseline:');
        worse.forEach((w) => console.log(`  ${w.name}: ${w.metric} ${w.baseline} -> ${w.now}`));
        process.exitCode = 1;
    } else {
        console.log('nothing worse than the baseline');
    }
}

main().catch((err) => {
    console.error(err.stack || err.message);
    process.exit(1);
});
