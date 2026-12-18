#!/usr/bin/env node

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

// A small web server for self-hosting WPD or running it on your own computer.
// It needs only Node.js (no packages). It serves the built app and the project
// files in a projects folder, so `index.html?project=name.tar.gz` opens
// projects/name.tar.gz. With project writes turned on, the app can also save
// projects into that folder.
//
//   node server.js [options]
//
//   --port <n>                 port to listen on (default 8080)                WPD_PORT
//   --host <name>              interface to listen on (default 127.0.0.1, this WPD_HOST
//                              computer only; 0.0.0.0 lets other computers in)
//   --projects-dir <dir>       folder with the project files (default ./projects) WPD_PROJECTS_DIR
//   --allow-project-writes     let the app save projects into that folder      WPD_ALLOW_PROJECT_WRITES=1
//   --open                     open WPD in the browser once the server is up
//   --write-index              write <projects-dir>/index.json and exit (for static hosting)
//
// Command-line options override the environment variables.
//
// Routes (relative to wherever the app is served):
//   GET  projects/index.json        the list of projects, read from the folder on every request
//   GET  projects/<file>            a project file
//   GET  api/config                 {"projectWrites": true|false}
//   PUT  api/projects/<file>        save a project (only with project writes turned on)
//
// A static web server (the one on automeris.io, nginx, GitHub Pages...) serves
// projects/ read-only: api/config doesn't exist there, so the app doesn't offer
// to save, and projects/index.json is the copy written by `npm run build`.

const http = require('node:http');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = __dirname;
const MAX_PROJECT_BYTES = 512 * 1024 * 1024;

// project files: a name with no folders, ending in .tar.gz, .tgz, .tar or .json
const PROJECT_NAME = /^[A-Za-z0-9_][A-Za-z0-9 _.+()-]{0,200}\.(tar\.gz|tgz|tar|json)$/;

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.map': 'application/json; charset=utf-8',
    '.txt': 'text/plain; charset=utf-8',
    '.md': 'text/plain; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.bmp': 'image/bmp',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
    '.pdf': 'application/pdf',
    '.wasm': 'application/wasm',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ttf': 'font/ttf',
    '.otf': 'font/otf',
    '.gz': 'application/gzip',
    '.tgz': 'application/gzip',
    '.tar': 'application/x-tar',
};

function parseOptions(argv, env) {
    const truthy = (v) => /^(1|true|yes|on)$/i.test(String(v || ''));
    const options = {
        port: Number(env.WPD_PORT || 8080),
        host: env.WPD_HOST || '127.0.0.1',
        projectsDir: env.WPD_PROJECTS_DIR || path.join(ROOT, 'projects'),
        allowProjectWrites: truthy(env.WPD_ALLOW_PROJECT_WRITES),
        open: false,
        writeIndex: false,
    };
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        const value = () => {
            if (i + 1 >= argv.length) {
                throw new Error(`${arg} needs a value`);
            }
            return argv[++i];
        };
        if (arg === '--port' || arg === '-p') {
            options.port = Number(value());
        } else if (arg === '--host') {
            options.host = value();
        } else if (arg === '--projects-dir') {
            options.projectsDir = value();
        } else if (arg === '--allow-project-writes') {
            options.allowProjectWrites = true;
        } else if (arg === '--read-only') {
            options.allowProjectWrites = false;
        } else if (arg === '--open' || arg === '-o') {
            options.open = true;
        } else if (arg === '--write-index') {
            options.writeIndex = true;
        } else if (arg === '--help' || arg === '-h') {
            options.help = true;
        } else {
            throw new Error(`unknown option ${arg} (try --help)`);
        }
    }
    if (!Number.isInteger(options.port) || options.port < 0 || options.port > 65535) {
        throw new Error('the port must be a number from 0 to 65535');
    }
    options.projectsDir = path.resolve(options.projectsDir);
    return options;
}

function isProjectName(name) {
    return typeof name === 'string' && PROJECT_NAME.test(name) && !name.includes('..');
}

async function listProjects(projectsDir) {
    let entries;
    try {
        entries = await fsp.readdir(projectsDir, {
            withFileTypes: true
        });
    } catch (err) {
        if (err.code === 'ENOENT') {
            return [];
        }
        throw err;
    }
    const projects = [];
    for (const entry of entries) {
        if (!entry.isFile() || !isProjectName(entry.name) || entry.name === 'index.json') {
            continue;
        }
        const stat = await fsp.stat(path.join(projectsDir, entry.name));
        projects.push({
            name: entry.name,
            size: stat.size,
            modified: stat.mtime.toISOString(),
        });
    }
    projects.sort((a, b) => a.name.localeCompare(b.name));
    return projects;
}

async function writeIndex(projectsDir) {
    const projects = await listProjects(projectsDir);
    await fsp.mkdir(projectsDir, {
        recursive: true
    });
    // no modification times: they would change the file on every checkout
    const index = {
        projects: projects.map(({
            name,
            size
        }) => ({
            name,
            size
        }))
    };
    await fsp.writeFile(path.join(projectsDir, 'index.json'), JSON.stringify(index, null, 2) + '\n');
    return projects;
}

function sendJSON(res, status, obj) {
    const body = JSON.stringify(obj);
    res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': Buffer.byteLength(body),
        'Cache-Control': 'no-store',
    });
    res.end(body);
}

function sendError(res, status, message) {
    sendJSON(res, status, {
        error: message
    });
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

function hostnameOf(hostHeader) {
    if (!hostHeader) {
        return '';
    }
    try {
        return new URL('http://' + hostHeader).hostname;
    } catch (err) {
        return '';
    }
}

// Writes have to come from the app itself. Browsers send cross-site PUTs with
// a custom header only after a CORS preflight, which this server never
// approves; the Origin check covers clients that don't preflight, and the Host
// check stops a DNS rebinding site from reaching a server that only listens on
// this computer.
function isWriteAllowedFrom(req, options) {
    if (req.headers['x-wpd-request'] !== '1') {
        return false;
    }
    const origin = req.headers.origin;
    if (origin != null) {
        let originHost;
        try {
            originHost = new URL(origin).host;
        } catch (err) {
            return false;
        }
        if (originHost !== req.headers.host) {
            return false;
        }
    }
    if (LOOPBACK_HOSTS.has(options.host) && !LOOPBACK_HOSTS.has(hostnameOf(req.headers.host))) {
        return false;
    }
    return true;
}

function looksLikeProject(name, bytes) {
    if (name.endsWith('.json')) {
        try {
            JSON.parse(bytes.toString('utf8'));
            return true;
        } catch (err) {
            return false;
        }
    }
    if (bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) {
        return true; // gzip
    }
    // tar: "ustar" magic at offset 257
    return bytes.length >= 262 && bytes.toString('latin1', 257, 262) === 'ustar';
}

function readBody(req, limit) {
    return new Promise((resolve, reject) => {
        const declared = Number(req.headers['content-length']);
        if (declared > limit) {
            reject(Object.assign(new Error('project file is too large'), {
                status: 413
            }));
            req.resume();
            return;
        }
        const chunks = [];
        let size = 0;
        req.on('data', (chunk) => {
            size += chunk.length;
            if (size > limit) {
                reject(Object.assign(new Error('project file is too large'), {
                    status: 413
                }));
                req.destroy();
                return;
            }
            chunks.push(chunk);
        });
        req.on('end', () => resolve(Buffer.concat(chunks)));
        req.on('error', reject);
    });
}

async function saveProject(req, res, name, options) {
    if (!options.allowProjectWrites) {
        sendError(res, 403, 'this server does not allow saving projects');
        return;
    }
    if (!isWriteAllowedFrom(req, options)) {
        sendError(res, 403, 'request not allowed');
        return;
    }
    if (!isProjectName(name)) {
        sendError(res, 400, 'invalid project file name');
        return;
    }
    const bytes = await readBody(req, MAX_PROJECT_BYTES);
    if (!looksLikeProject(name, bytes)) {
        sendError(res, 400, 'not a WPD project file');
        return;
    }
    await fsp.mkdir(options.projectsDir, {
        recursive: true
    });
    const target = path.join(options.projectsDir, name);
    const exists = fs.existsSync(target);
    if (exists && req.headers['x-wpd-overwrite'] !== '1') {
        sendError(res, 409, 'a project with this name already exists');
        return;
    }
    // write to a temporary file first so a failed save can't leave half a project
    const tmp = path.join(options.projectsDir, `.${name}.${crypto.randomBytes(6).toString('hex')}.tmp`);
    try {
        await fsp.writeFile(tmp, bytes);
        await fsp.rename(tmp, target);
    } catch (err) {
        await fsp.rm(tmp, {
            force: true
        });
        throw err;
    }
    console.log(`saved ${target} (${bytes.length} bytes)`);
    sendJSON(res, exists ? 200 : 201, {
        name,
        size: bytes.length
    });
}

function sendFile(req, res, filePath, stat) {
    const type = MIME_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, {
        'Content-Type': type,
        'Content-Length': stat.size,
        'Last-Modified': stat.mtime.toUTCString(),
        'Cache-Control': 'no-cache',
        'X-Content-Type-Options': 'nosniff',
    });
    if (req.method === 'HEAD') {
        res.end();
        return;
    }
    fs.createReadStream(filePath).on('error', () => res.destroy()).pipe(res);
}

// Folders of the WPD folder that hold the user's own work or local files,
// not the app: never served (the server may be reachable from the network)
const PRIVATE_DIRS = new Set(['digitized', 'experiments', 'research', 'test-results', 'playwright-report']);

// Resolve a URL path inside a folder; null if it escapes the folder or names a
// hidden file (.git, .env, ...).
function resolveInside(dir, relPath) {
    const parts = relPath.split('/').filter((p) => p !== '');
    if (parts.some((p) => p.startsWith('.') || p.includes('\\') || p.includes('\0'))) {
        return null;
    }
    if (dir === ROOT && parts.length > 0 && PRIVATE_DIRS.has(parts[0])) {
        return null;
    }
    const resolved = path.resolve(dir, ...parts);
    if (resolved !== dir && !resolved.startsWith(dir + path.sep)) {
        return null;
    }
    return resolved;
}

async function serveStatic(req, res, urlPath, options) {
    let filePath;
    if (urlPath.startsWith('/projects/')) {
        const name = urlPath.slice('/projects/'.length);
        if (name === 'index.json') {
            sendJSON(res, 200, {
                projects: await listProjects(options.projectsDir)
            });
            return;
        }
        filePath = isProjectName(name) ? path.join(options.projectsDir, name) : null;
    } else {
        filePath = resolveInside(ROOT, urlPath);
    }
    if (filePath == null) {
        sendError(res, 404, 'not found');
        return;
    }
    let stat;
    try {
        stat = await fsp.stat(filePath);
        if (stat.isDirectory()) {
            if (!urlPath.endsWith('/')) {
                res.writeHead(301, {
                    Location: urlPath + '/'
                });
                res.end();
                return;
            }
            filePath = path.join(filePath, 'index.html');
            stat = await fsp.stat(filePath);
        }
    } catch (err) {
        sendError(res, 404, 'not found');
        return;
    }
    sendFile(req, res, filePath, stat);
}

function createServer(options) {
    return http.createServer(async (req, res) => {
        try {
            const url = new URL(req.url, 'http://localhost');
            let urlPath;
            try {
                urlPath = decodeURIComponent(url.pathname);
            } catch (err) {
                sendError(res, 400, 'bad URL');
                return;
            }

            if (urlPath === '/api/config') {
                sendJSON(res, 200, {
                    projectWrites: options.allowProjectWrites
                });
            } else if (urlPath.startsWith('/api/projects/')) {
                if (req.method !== 'PUT') {
                    res.setHeader('Allow', 'PUT');
                    sendError(res, 405, 'method not allowed');
                    return;
                }
                await saveProject(req, res, urlPath.slice('/api/projects/'.length), options);
            } else if (req.method === 'GET' || req.method === 'HEAD') {
                await serveStatic(req, res, urlPath, options);
            } else {
                res.setHeader('Allow', 'GET, HEAD');
                sendError(res, 405, 'method not allowed');
            }
        } catch (err) {
            if (!res.headersSent) {
                sendError(res, err.status || 500, err.status ? err.message : 'server error');
            } else {
                res.destroy();
            }
            if (!err.status) {
                console.error(err);
            }
        }
    });
}

function openBrowser(url) {
    const {
        spawn
    } = require('node:child_process');
    const [cmd, args] = process.platform === 'darwin' ? ['open', [url]] :
        process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : ['xdg-open', [url]];
    spawn(cmd, args, {
        stdio: 'ignore',
        detached: true
    }).on('error', () => {}).unref();
}

async function main() {
    let options;
    try {
        options = parseOptions(process.argv.slice(2), process.env);
    } catch (err) {
        console.error(`error: ${err.message}`);
        process.exit(2);
    }
    if (options.help) {
        const usage = fs.readFileSync(__filename, 'utf8').match(/\/\/   node server\.js[\s\S]*?\n\n/)[0];
        console.log(usage.replace(/^\/\/ ?/gm, '').trimEnd());
        return;
    }
    if (options.writeIndex) {
        const projects = await writeIndex(options.projectsDir);
        console.log(`wrote ${path.join(options.projectsDir, 'index.json')} (${projects.length} projects)`);
        return;
    }

    const server = createServer(options);
    server.listen(options.port, options.host, () => {
        const port = server.address().port;
        const shownHost = options.host === '0.0.0.0' || options.host === '::' || options.host === '127.0.0.1' ?
            'localhost' : options.host;
        const url = `http://${shownHost.includes(':') ? `[${shownHost}]` : shownHost}:${port}/`;
        console.log(`WebPlotDigitizer: ${url}`);
        console.log(`projects folder: ${options.projectsDir} (${options.allowProjectWrites ? 'read and write' : 'read-only'})`);
        console.log(`open a project with ${url}?project=<file name>`);
        if (options.allowProjectWrites && !LOOPBACK_HOSTS.has(options.host)) {
            console.log('note: anyone who can reach this server can save and overwrite projects');
        }
        if (options.open) {
            openBrowser(url);
        }
    });
}

if (require.main === module) {
    main();
}

module.exports = {
    createServer,
    parseOptions,
    listProjects,
    writeIndex,
    isProjectName,
};
