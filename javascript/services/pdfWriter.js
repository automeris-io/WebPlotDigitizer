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

// A small, dependency-free PDF writer that draws SVG documents (as WPD
// exports them) as vector PDF pages: paths, shapes, strokes with dashes,
// opacity, linear gradients, clip paths, nested viewports, <use>, images
// (JPEG passed through, others DEFLATE-compressed with an alpha mask) and
// text in the standard 14 fonts: Helvetica (WinAnsi) and Symbol for Greek
// letters and math signs. Other characters (e.g. CJK) are drawn as small
// high-resolution images.
var wpd = wpd || {};

wpd.pdfWriter = (function() {
    // ------------------------------------------------------------ numbers

    function num(v) {
        if (!isFinite(v)) {
            return '0';
        }
        let s = (Math.round(v * 10000) / 10000).toFixed(4).replace(/\.?0+$/, '');
        return s === '-0' ? '0' : s;
    }

    // affine matrices [a, b, c, d, e, f]: x' = a x + c y + e, y' = b x + d y + f
    const IDENTITY = [1, 0, 0, 1, 0, 0];

    // m then n applied first: mul(m, n)(p) = m(n(p))
    function mul(m, n) {
        return [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
            m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
            m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]
        ];
    }

    function apply(m, p) {
        return [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]];
    }

    function numbers(s) {
        return (String(s || '').match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) || []).map(Number);
    }

    // an SVG transform attribute -> matrix
    function parseTransform(s) {
        let m = IDENTITY;
        const re = /(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/g;
        let t;
        while ((t = re.exec(String(s || ''))) !== null) {
            const v = numbers(t[2]);
            let n = IDENTITY;
            switch (t[1]) {
                case 'matrix':
                    if (v.length === 6) {
                        n = v;
                    }
                    break;
                case 'translate':
                    n = [1, 0, 0, 1, v[0] || 0, v[1] || 0];
                    break;
                case 'scale':
                    n = [v[0], 0, 0, v.length > 1 ? v[1] : v[0], 0, 0];
                    break;
                case 'rotate': {
                    const a = (v[0] || 0) * Math.PI / 180,
                        c = Math.cos(a),
                        s2 = Math.sin(a);
                    n = [c, s2, -s2, c, 0, 0];
                    if (v.length === 3) {
                        n = mul(mul([1, 0, 0, 1, v[1], v[2]], n), [1, 0, 0, 1, -v[1], -v[2]]);
                    }
                    break;
                }
                case 'skewX':
                    n = [1, 0, Math.tan((v[0] || 0) * Math.PI / 180), 1, 0, 0];
                    break;
                case 'skewY':
                    n = [1, Math.tan((v[0] || 0) * Math.PI / 180), 0, 1, 0, 0];
                    break;
            }
            m = mul(m, n);
        }
        return m;
    }

    // a length with units -> points
    function toPoints(s) {
        const m = /^\s*([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)\s*([a-z%]*)\s*$/i.exec(String(s || ''));
        if (!m || m[2] === '%') {
            return null;
        }
        const k = {
            '': 0.75,
            px: 0.75,
            pt: 1,
            pc: 12,
            in: 72,
            cm: 72 / 2.54,
            mm: 72 / 25.4
        } [m[2].toLowerCase()];
        return k == null ? null : parseFloat(m[1]) * k;
    }

    // ------------------------------------------------------------ colors

    let _colorCtx = null;

    // CSS color -> {r, g, b, a} (0-1), or null for none
    function parseColor(c) {
        if (c == null) {
            return null;
        }
        c = String(c).trim();
        if (c === '' || c === 'none' || c === 'transparent') {
            return null;
        }
        let m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c);
        if (!m) {
            if (_colorCtx == null) {
                _colorCtx = document.createElement('canvas').getContext('2d');
            }
            _colorCtx.fillStyle = '#000000';
            _colorCtx.fillStyle = c;
            c = String(_colorCtx.fillStyle);
            m = /^#([0-9a-f]{6})$/i.exec(c);
        }
        if (m) {
            let h = m[1];
            if (h.length === 3) {
                h = h.split('').map(x => x + x).join('');
            }
            return {
                r: parseInt(h.slice(0, 2), 16) / 255,
                g: parseInt(h.slice(2, 4), 16) / 255,
                b: parseInt(h.slice(4, 6), 16) / 255,
                a: 1
            };
        }
        const v = numbers(c);
        if (/^rgba?\(/.test(c) && v.length >= 3) {
            return {
                r: v[0] / 255,
                g: v[1] / 255,
                b: v[2] / 255,
                a: v.length > 3 ? v[3] : 1
            };
        }
        return null;
    }

    function rgb(c) {
        return num(c.r) + ' ' + num(c.g) + ' ' + num(c.b);
    }

    // ------------------------------------------------------------ fonts

    // Helvetica and Helvetica-Bold advance widths (1/1000 em) of ASCII 32-126
    const WIDTHS = {
        regular: '278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 ' +
            '278 278 584 584 584 556 1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 ' +
            '611 722 667 944 667 667 611 278 278 278 469 556 333 556 556 500 556 556 278 556 556 222 222 500 222 833 ' +
            '556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584',
        bold: '278 333 474 556 556 889 722 238 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 ' +
            '333 333 584 584 584 611 975 722 722 722 722 667 611 778 722 278 556 722 611 833 722 778 667 778 722 667 ' +
            '611 722 667 944 667 667 611 333 278 333 584 556 333 556 611 556 611 556 333 611 611 278 278 556 278 889 ' +
            '611 611 611 611 389 556 333 611 556 778 556 556 500 389 280 389 584'
    };
    const ASCII_WIDTHS = {
        regular: WIDTHS.regular.split(' ').map(Number),
        bold: WIDTHS.bold.split(' ').map(Number)
    };

    // WinAnsi codes 128-159 by Unicode character
    const WIN_ANSI = {
        '€': 128,
        '‚': 130,
        'ƒ': 131,
        '„': 132,
        '…': 133,
        '†': 134,
        '‡': 135,
        'ˆ': 136,
        '‰': 137,
        'Š': 138,
        '‹': 139,
        'Œ': 140,
        'Ž': 142,
        '‘': 145,
        '’': 146,
        '“': 147,
        '”': 148,
        '•': 149,
        '–': 150,
        '—': 151,
        '˜': 152,
        '™': 153,
        'š': 154,
        '›': 155,
        'œ': 156,
        'ž': 158,
        'Ÿ': 159
    };

    // Symbol font: [code, width] of Greek letters and math signs
    const SYMBOL = (() => {
        const out = {};
        const greek = 'αa631 βb549 γg411 δd494 εe439 ζz494 ηh603 θq521 ιi329 κk549 λl549 μm576 νn521 ξx493 οo549 πp549 ρr549 ςV439 σs603 τt439 υu576 φf521 χc549 ψy686 ωw686 ϑJ631 ϕj603 ϖv713 ΑA722 ΒB667 ΓG603 ΔD612 ΕE611 ΖZ611 ΗH722 ΘQ741 ΙI333 ΚK722 ΛL686 ΜM889 ΝN722 ΞX645 ΟO722 ΠP768 ΡR556 ΣS592 ΤT611 ΥU690 ΦF763 ΧC722 ΨY795 ΩW768 ∆D612 ΩW768';
        for (const t of greek.split(' ')) {
            out[t[0]] = [t.charCodeAt(1), parseInt(t.slice(2), 10)];
        }
        const math = [
            ['−', 0x2d, 549],
            ['≤', 0xa3, 549],
            ['≥', 0xb3, 549],
            ['≈', 0xbb, 549],
            ['≠', 0xb9, 549],
            ['≡', 0xba, 549],
            ['∞', 0xa5, 713],
            ['→', 0xae, 987],
            ['←', 0xac, 987],
            ['↑', 0xad, 603],
            ['↓', 0xaf, 603],
            ['↔', 0xab, 1042],
            ['√', 0xd6, 549],
            ['∑', 0xe5, 713],
            ['∏', 0xd5, 823],
            ['∂', 0xb6, 494],
            ['∫', 0xf2, 274],
            ['′', 0xa2, 247],
            ['″', 0xb2, 411],
            ['⋅', 0xd7, 250],
            ['∝', 0xb5, 713],
            ['∇', 0xd1, 713],
            ['∈', 0xce, 713],
            ['∀', 0x22, 713],
            ['∃', 0x24, 549],
            ['∅', 0xc6, 823],
            ['∧', 0xd9, 603],
            ['∨', 0xda, 603],
            ['∩', 0xc7, 768],
            ['∪', 0xc8, 768],
            ['⊂', 0xcc, 713],
            ['⊃', 0xc9, 713],
            ['⇒', 0xde, 987],
            ['⇔', 0xdb, 1042],
            ['≅', 0x40, 549],
            ['∼', 0x7e, 549]
        ];
        for (const [ch, code, w] of math) {
            out[ch] = [code, w];
        }
        // (spaces inside a Symbol run)
        out[' '] = [32, 250];
        return out;
    })();
    // widths of the other WinAnsi characters that are not accented letters
    const OTHER_WIDTHS = {
        128: 556,
        130: 222,
        131: 556,
        132: 333,
        133: 1000,
        134: 556,
        135: 556,
        136: 333,
        137: 1000,
        139: 333,
        140: 1000,
        145: 222,
        146: 222,
        147: 333,
        148: 333,
        149: 350,
        150: 556,
        151: 1000,
        152: 333,
        153: 1000,
        155: 333,
        156: 944,
        160: 278,
        161: 333,
        162: 556,
        163: 556,
        164: 556,
        165: 556,
        166: 260,
        167: 556,
        168: 333,
        169: 737,
        170: 370,
        171: 556,
        172: 584,
        173: 333,
        174: 737,
        175: 333,
        176: 400,
        177: 584,
        178: 333,
        179: 333,
        180: 333,
        181: 556,
        182: 537,
        183: 278,
        184: 333,
        185: 333,
        186: 365,
        187: 556,
        188: 834,
        189: 834,
        190: 834,
        191: 611,
        198: 1000,
        208: 722,
        215: 584,
        216: 778,
        222: 667,
        223: 611,
        230: 889,
        240: 556,
        247: 584,
        248: 611,
        254: 556
    };

    // WinAnsi code of a character, or -1
    function winAnsi(ch) {
        const c = ch.charCodeAt(0);
        if (ch.length === 1 && ((c >= 32 && c <= 126) || (c >= 160 && c <= 255))) {
            return c;
        }
        return WIN_ANSI[ch] != null ? WIN_ANSI[ch] : -1;
    }

    // width in 1/1000 em of WinAnsi code `code`
    function charWidth(code, bold) {
        const table = bold ? ASCII_WIDTHS.bold : ASCII_WIDTHS.regular;
        if (code >= 32 && code <= 126) {
            return table[code - 32];
        }
        if (OTHER_WIDTHS[code] != null) {
            return OTHER_WIDTHS[code];
        }
        // an accented letter: its base letter
        const base = String.fromCharCode(code).normalize('NFD').charCodeAt(0);
        return base >= 32 && base <= 126 ? table[base - 32] : 556;
    }

    // the font a character is shown in: 'h' (Helvetica), 's' (Symbol) or
    // null (none of the standard fonts)
    function fontOf(ch) {
        if (winAnsi(ch) >= 0) {
            return 'h';
        }
        return SYMBOL[ch] ? 's' : null;
    }

    // width of `text` at font size `size` (Helvetica, or Symbol when
    // `symbol`)
    function textWidth(text, size, bold, symbol) {
        let w = 0;
        for (const ch of text) {
            w += symbol ? SYMBOL[ch][1] : charWidth(winAnsi(ch), bold);
        }
        return w * size / 1000;
    }

    // a PDF string literal of text in Helvetica (WinAnsi) or Symbol
    function pdfString(text, symbol) {
        let s = '(';
        for (const ch of text) {
            const c = symbol ? SYMBOL[ch][0] : winAnsi(ch);
            if (c === 40 || c === 41 || c === 92) {
                s += '\\' + String.fromCharCode(c);
            } else if (c >= 32 && c <= 126) {
                s += String.fromCharCode(c);
            } else {
                s += '\\' + c.toString(8).padStart(3, '0');
            }
        }
        return s + ')';
    }

    // ------------------------------------------------------------ bytes

    function latin1(s) {
        const out = new Uint8Array(s.length);
        for (let i = 0; i < s.length; i++) {
            out[i] = s.charCodeAt(i) & 0xff;
        }
        return out;
    }

    function adler32(bytes) {
        let a = 1,
            b = 0;
        for (let i = 0; i < bytes.length; i += 5552) {
            const end = Math.min(bytes.length, i + 5552);
            for (let j = i; j < end; j++) {
                a += bytes[j];
                b += a;
            }
            a %= 65521;
            b %= 65521;
        }
        return ((b << 16) | a) >>> 0;
    }

    // zlib (FlateDecode) data of `bytes`, or null without DEFLATE support
    async function flate(bytes) {
        if (!wpd.compression || !wpd.compression.supportsDeflateRaw()) {
            return null;
        }
        const raw = await wpd.compression.deflateRaw(bytes);
        const out = new Uint8Array(raw.length + 6);
        out[0] = 0x78;
        out[1] = 0x9c;
        out.set(raw, 2);
        const ad = adler32(bytes);
        out[raw.length + 2] = ad >>> 24;
        out[raw.length + 3] = (ad >>> 16) & 0xff;
        out[raw.length + 4] = (ad >>> 8) & 0xff;
        out[raw.length + 5] = ad & 0xff;
        return out;
    }

    function base64ToBytes(b64) {
        const bin = atob(b64);
        const out = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) {
            out[i] = bin.charCodeAt(i);
        }
        return out;
    }

    // size and color components of JPEG data, or null
    function jpegInfo(bytes) {
        let i = 2;
        while (i + 9 < bytes.length) {
            if (bytes[i] !== 0xff) {
                return null;
            }
            const marker = bytes[i + 1];
            const len = (bytes[i + 2] << 8) | bytes[i + 3];
            if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
                return {
                    height: (bytes[i + 5] << 8) | bytes[i + 6],
                    width: (bytes[i + 7] << 8) | bytes[i + 8],
                    components: bytes[i + 9]
                };
            }
            i += 2 + len;
        }
        return null;
    }

    function loadImage(href) {
        return new Promise((resolve, reject) => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = () => reject(new Error('image'));
            img.src = href;
        });
    }

    // ------------------------------------------------------------ document

    // The objects of one PDF file; `add` returns the object number.
    class PDFDocument {
        constructor() {
            this.objects = [];
        }

        reserve() {
            this.objects.push(null);
            return this.objects.length;
        }

        set(id, dict, stream) {
            this.objects[id - 1] = {
                dict: dict,
                stream: stream || null
            };
        }

        add(dict, stream) {
            const id = this.reserve();
            this.set(id, dict, stream);
            return id;
        }

        // a stream object, compressed when the data is not already
        async addStream(dict, bytes, compress) {
            if (typeof bytes === 'string') {
                bytes = latin1(bytes);
            }
            if (compress !== false) {
                const z = await flate(bytes);
                if (z != null && z.length < bytes.length) {
                    dict = dict.replace(/^<</, '<< /Filter /FlateDecode');
                    bytes = z;
                }
            }
            return this.add(dict, bytes);
        }

        bytes() {
            const chunks = [latin1('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n')];
            let offset = chunks[0].length;
            const offsets = [];
            this.objects.forEach((o, k) => {
                offsets.push(offset);
                let head = (k + 1) + ' 0 obj\n';
                let dict = o.dict;
                if (o.stream) {
                    dict = dict.replace(/>>$/, ' /Length ' + o.stream.length + ' >>');
                    head += dict + '\nstream\n';
                    const parts = [latin1(head), o.stream, latin1('\nendstream\nendobj\n')];
                    for (const p of parts) {
                        chunks.push(p);
                        offset += p.length;
                    }
                } else {
                    const p = latin1(head + dict + '\nendobj\n');
                    chunks.push(p);
                    offset += p.length;
                }
            });
            let xref = 'xref\n0 ' + (this.objects.length + 1) + '\n0000000000 65535 f \n';
            for (const o of offsets) {
                xref += String(o).padStart(10, '0') + ' 00000 n \n';
            }
            const info = this.objects.findIndex(o => /^<< \/Producer/.test(o.dict)) + 1;
            xref += 'trailer\n<< /Size ' + (this.objects.length + 1) + ' /Root 1 0 R' +
                (info > 0 ? ' /Info ' + info + ' 0 R' : '') + ' >>\nstartxref\n' + offset + '\n%%EOF\n';
            chunks.push(latin1(xref));
            const total = chunks.reduce((s, c) => s + c.length, 0);
            const out = new Uint8Array(total);
            let p = 0;
            for (const c of chunks) {
                out.set(c, p);
                p += c.length;
            }
            return out;
        }
    }

    // ------------------------------------------------------------ SVG pages

    const INHERITED = ['fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-width', 'stroke-opacity',
        'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-miterlimit',
        'font-size', 'font-weight', 'text-anchor', 'visibility'
    ];
    const DEFAULT_STYLE = {
        fill: '#000000',
        stroke: 'none',
        'stroke-width': '1',
        'font-size': '16',
        'font-weight': 'normal',
        'text-anchor': 'start',
        visibility: 'visible'
    };
    const SKIP = ['defs', 'clipPath', 'linearGradient', 'radialGradient', 'metadata', 'title', 'desc', 'style',
        'mask', 'pattern', 'marker', 'symbol', 'script', 'filter'
    ];
    const K = 0.5522847498; // circle as four cubics

    // inline style declarations of an element
    function inlineStyle(el) {
        const out = {};
        for (const decl of String(el.getAttribute('style') || '').split(';')) {
            const k = decl.indexOf(':');
            if (k > 0) {
                out[decl.slice(0, k).trim()] = decl.slice(k + 1).trim();
            }
        }
        return out;
    }

    function prop(el, name) {
        const st = inlineStyle(el);
        if (st[name] != null) {
            return st[name];
        }
        const v = el.getAttribute(name);
        return v == null || v === 'inherit' ? null : v;
    }

    function attrNum(el, name, def) {
        const v = parseFloat(el.getAttribute(name));
        return isFinite(v) ? v : def;
    }

    function urlRef(v) {
        const m = /^url\(\s*['"]?#([^'")]+)['"]?\s*\)/.exec(String(v || '').trim());
        return m ? m[1] : null;
    }

    function hrefOf(el) {
        return el.getAttribute('href') || el.getAttributeNS('http://www.w3.org/1999/xlink', 'href') ||
            el.getAttribute('xlink:href');
    }

    // the outline of a shape element as subpaths of segments in its own
    // coordinates: [{start, segs: [[c1, c2, end] or [end]], closed}]
    function outline(el) {
        const tag = el.localName;
        const poly = (pts, closed) => pts.length ? [{
            start: pts[0],
            segs: pts.slice(1).map(p => [p]),
            closed: closed
        }] : [];
        const ellipse = (cx, cy, rx, ry) => {
            if (!(rx > 0 && ry > 0)) {
                return [];
            }
            const kx = rx * K,
                ky = ry * K;
            return [{
                start: [cx + rx, cy],
                segs: [
                    [
                        [cx + rx, cy + ky],
                        [cx + kx, cy + ry],
                        [cx, cy + ry]
                    ],
                    [
                        [cx - kx, cy + ry],
                        [cx - rx, cy + ky],
                        [cx - rx, cy]
                    ],
                    [
                        [cx - rx, cy - ky],
                        [cx - kx, cy - ry],
                        [cx, cy - ry]
                    ],
                    [
                        [cx + kx, cy - ry],
                        [cx + rx, cy - ky],
                        [cx + rx, cy]
                    ]
                ],
                closed: true
            }];
        };
        switch (tag) {
            case 'rect': {
                const x = attrNum(el, 'x', 0),
                    y = attrNum(el, 'y', 0),
                    w = attrNum(el, 'width', 0),
                    h = attrNum(el, 'height', 0);
                if (!(w > 0 && h > 0)) {
                    return [];
                }
                let rx = attrNum(el, 'rx', NaN),
                    ry = attrNum(el, 'ry', NaN);
                rx = isFinite(rx) ? rx : (isFinite(ry) ? ry : 0);
                ry = isFinite(ry) ? ry : rx;
                rx = Math.min(rx, w / 2);
                ry = Math.min(ry, h / 2);
                if (!(rx > 0 && ry > 0)) {
                    return poly([
                        [x, y],
                        [x + w, y],
                        [x + w, y + h],
                        [x, y + h]
                    ], true);
                }
                const kx = rx * (1 - K),
                    ky = ry * (1 - K);
                return [{
                    start: [x + rx, y],
                    segs: [
                        [
                            [x + w - rx, y]
                        ],
                        [
                            [x + w - kx, y],
                            [x + w, y + ky],
                            [x + w, y + ry]
                        ],
                        [
                            [x + w, y + h - ry]
                        ],
                        [
                            [x + w, y + h - ky],
                            [x + w - kx, y + h],
                            [x + w - rx, y + h]
                        ],
                        [
                            [x + rx, y + h]
                        ],
                        [
                            [x + kx, y + h],
                            [x, y + h - ky],
                            [x, y + h - ry]
                        ],
                        [
                            [x, y + ry]
                        ],
                        [
                            [x, y + ky],
                            [x + kx, y],
                            [x + rx, y]
                        ]
                    ],
                    closed: true
                }];
            }
            case 'circle': {
                const r = attrNum(el, 'r', 0);
                return ellipse(attrNum(el, 'cx', 0), attrNum(el, 'cy', 0), r, r);
            }
            case 'ellipse':
                return ellipse(attrNum(el, 'cx', 0), attrNum(el, 'cy', 0), attrNum(el, 'rx', 0), attrNum(el, 'ry', 0));
            case 'line':
                return poly([
                    [attrNum(el, 'x1', 0), attrNum(el, 'y1', 0)],
                    [attrNum(el, 'x2', 0), attrNum(el, 'y2', 0)]
                ], false);
            case 'polyline':
            case 'polygon': {
                const v = numbers(el.getAttribute('points'));
                const pts = [];
                for (let i = 0; i + 1 < v.length; i += 2) {
                    pts.push([v[i], v[i + 1]]);
                }
                return poly(pts, tag === 'polygon');
            }
            case 'path': {
                const out = [];
                for (const sp of wpd.svgImport.parsePathData(el.getAttribute('d') || '')) {
                    const n = sp.n;
                    const seg = (a, b) => (a.o || b.i) ? [(a.o || a.p).slice(), (b.i || b.p).slice(), b.p.slice()] : [b.p
                        .slice()
                    ];
                    const segs = [];
                    for (let k = 1; k < n.length; k++) {
                        segs.push(seg(n[k - 1], n[k]));
                    }
                    if (sp.closed && n.length > 1 && (n[n.length - 1].o || n[0].i)) {
                        segs.push(seg(n[n.length - 1], n[0]));
                    }
                    out.push({
                        start: n[0].p.slice(),
                        segs: segs,
                        closed: sp.closed
                    });
                }
                return out;
            }
        }
        return [];
    }

    // PDF path operators of an outline, its points mapped by `m`
    function pathOps(subpaths, m) {
        const P = p => {
            const q = apply(m, p);
            return num(q[0]) + ' ' + num(q[1]);
        };
        let s = '';
        for (const sp of subpaths) {
            s += P(sp.start) + ' m\n';
            for (const seg of sp.segs) {
                s += seg.length === 3 ? P(seg[0]) + ' ' + P(seg[1]) + ' ' + P(seg[2]) + ' c\n' : P(seg[0]) + ' l\n';
            }
            if (sp.closed) {
                s += 'h\n';
            }
        }
        return s;
    }

    function outlineBox(subpaths) {
        let x0 = Infinity,
            y0 = Infinity,
            x1 = -Infinity,
            y1 = -Infinity;
        for (const sp of subpaths) {
            for (const p of [sp.start].concat(...sp.segs)) {
                x0 = Math.min(x0, p[0]);
                y0 = Math.min(y0, p[1]);
                x1 = Math.max(x1, p[0]);
                y1 = Math.max(y1, p[1]);
            }
        }
        return {
            x: x0,
            y: y0,
            width: x1 - x0,
            height: y1 - y0
        };
    }

    // One page being drawn: its content operators and resources.
    class Page {
        constructor(doc, writer) {
            this.doc = doc;
            this.writer = writer;
            this.ops = [];
            this.fonts = {};
            this.images = {};
            this.states = {};
            this.shadings = {};
        }

        font(bold, symbol) {
            const name = symbol ? 'F3' : bold ? 'F2' : 'F1';
            this.fonts[name] = this.writer.font(bold, symbol);
            return name;
        }

        // graphics state with fill/stroke alpha
        alpha(fill, stroke) {
            if (fill >= 1 && stroke >= 1) {
                return '';
            }
            const key = num(fill) + '/' + num(stroke);
            let name = Object.keys(this.states).find(k => this.states[k].key === key);
            if (!name) {
                name = 'GS' + (Object.keys(this.states).length + 1);
                this.states[name] = {
                    key: key,
                    id: this.doc.add(`<< /Type /ExtGState /ca ${num(fill)} /CA ${num(stroke)} >>`)
                };
            }
            return '/' + name + ' gs\n';
        }

        shading(stops, coords) {
            const name = 'Sh' + (Object.keys(this.shadings).length + 1);
            const fn = (a, b) => `<< /FunctionType 2 /Domain [0 1] /C0 [${rgb(a)}] /C1 [${rgb(b)}] /N 1 >>`;
            let func;
            if (stops.length === 2) {
                func = fn(stops[0].color, stops[1].color);
            } else {
                const fns = [],
                    bounds = [],
                    encode = [];
                for (let k = 0; k + 1 < stops.length; k++) {
                    fns.push(fn(stops[k].color, stops[k + 1].color));
                    encode.push('0 1');
                    if (k > 0) {
                        bounds.push(num(stops[k].offset));
                    }
                }
                func = `<< /FunctionType 3 /Domain [0 1] /Functions [${fns.join(' ')}] /Bounds [${bounds.join(' ')}] ` +
                    `/Encode [${encode.join(' ')}] >>`;
            }
            this.shadings[name] = this.doc.add(`<< /ShadingType 2 /ColorSpace /DeviceRGB /Coords [${coords.map(num)
                .join(' ')}] /Function ${func} /Extend [true true] >>`);
            return name;
        }

        async image(href) {
            const id = await this.writer.image(href);
            if (id == null) {
                return null;
            }
            let name = Object.keys(this.images).find(k => this.images[k] === id);
            if (!name) {
                name = 'Im' + (Object.keys(this.images).length + 1);
                this.images[name] = id;
            }
            return name;
        }

        // a raster of text the standard fonts can't show
        async textImage(text, size, bold, color, scale) {
            const s = Math.min(16, Math.max(4, scale * 12));
            const font = (bold ? 'bold ' : '') + size * s + 'px Arial, Helvetica, sans-serif';
            const c = document.createElement('canvas');
            let ctx = c.getContext('2d');
            ctx.font = font;
            const w = ctx.measureText(text).width / s;
            c.width = Math.max(1, Math.ceil(w * s) + 2);
            c.height = Math.max(1, Math.ceil(size * 1.3 * s));
            ctx = c.getContext('2d');
            ctx.font = font;
            ctx.fillStyle = `rgb(${Math.round(color.r * 255)}, ${Math.round(color.g * 255)}, ${Math.round(color.b * 255)})`;
            ctx.textBaseline = 'alphabetic';
            ctx.fillText(text, 1, size * s);
            const name = await this.image(c.toDataURL('image/png'));
            return {
                name: name,
                width: w,
                pad: 1 / s,
                boxWidth: c.width / s,
                boxHeight: c.height / s,
                ascent: size
            };
        }

        resources() {
            const part = (key, map, f) => {
                const names = Object.keys(map);
                return names.length ? ` /${key} << ${names.map(n => '/' + n + ' ' + f(map[n]) + ' 0 R').join(' ')} >>` : '';
            };
            return '<< /ProcSet [/PDF /Text /ImageB /ImageC]' + part('Font', this.fonts, v => v) +
                part('XObject', this.images, v => v) + part('ExtGState', this.states, v => v.id) +
                part('Shading', this.shadings, v => v) + ' >>';
        }
    }

    // Draws SVG documents into one PDF.
    class Writer {
        constructor() {
            this.doc = new PDFDocument();
            this.catalog = this.doc.reserve();
            this.pagesId = this.doc.reserve();
            this.pageIds = [];
            this.fontIds = {};
            this.imageIds = {};
        }

        font(bold, symbol) {
            const key = symbol ? 'symbol' : bold ? 'bold' : 'regular';
            if (this.fontIds[key] == null) {
                this.fontIds[key] = this.doc.add(symbol ? '<< /Type /Font /Subtype /Type1 /BaseFont /Symbol >>' :
                    '<< /Type /Font /Subtype /Type1 /BaseFont /' + (bold ? 'Helvetica-Bold' : 'Helvetica') +
                    ' /Encoding /WinAnsiEncoding >>');
            }
            return this.fontIds[key];
        }

        // an image XObject (shared by all uses of the same data)
        async image(href) {
            if (!href) {
                return null;
            }
            if (this.imageIds[href] !== undefined) {
                return this.imageIds[href];
            }
            let id = null;
            try {
                id = await this.makeImage(href);
            } catch (e) {
                id = null;
            }
            this.imageIds[href] = id;
            return id;
        }

        async makeImage(href) {
            const jpeg = /^data:image\/jpe?g;base64,/i.exec(href);
            if (jpeg) {
                const bytes = base64ToBytes(href.slice(jpeg[0].length));
                const info = jpegInfo(bytes);
                if (info && (info.components === 1 || info.components === 3)) {
                    return this.doc.add(`<< /Type /XObject /Subtype /Image /Width ${info.width} /Height ${info.height} ` +
                        `/ColorSpace /${info.components === 1 ? 'DeviceGray' : 'DeviceRGB'} /BitsPerComponent 8 ` +
                        '/Filter /DCTDecode >>', bytes);
                }
            }
            const img = await loadImage(href);
            const w = img.naturalWidth || img.width,
                h = img.naturalHeight || img.height;
            if (!(w > 0 && h > 0)) {
                return null;
            }
            const c = document.createElement('canvas');
            c.width = w;
            c.height = h;
            const ctx = c.getContext('2d');
            ctx.drawImage(img, 0, 0);
            const data = ctx.getImageData(0, 0, w, h).data;
            const colors = new Uint8Array(w * h * 3),
                alpha = new Uint8Array(w * h);
            let opaque = true;
            for (let i = 0, j = 0, k = 0; i < data.length; i += 4, j += 3, k++) {
                colors[j] = data[i];
                colors[j + 1] = data[i + 1];
                colors[j + 2] = data[i + 2];
                alpha[k] = data[i + 3];
                if (data[i + 3] !== 255) {
                    opaque = false;
                }
            }
            let smask = '';
            if (!opaque) {
                const m = await this.doc.addStream(`<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} ` +
                    '/ColorSpace /DeviceGray /BitsPerComponent 8 >>', alpha);
                smask = ` /SMask ${m} 0 R`;
            }
            return this.doc.addStream(`<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} ` +
                `/ColorSpace /DeviceRGB /BitsPerComponent 8${smask} >>`, colors);
        }

        async addSVG(svgText) {
            const xml = new DOMParser().parseFromString(svgText, 'image/svg+xml');
            const root = xml.documentElement;
            if (!root || root.localName !== 'svg') {
                throw new Error('not an SVG document');
            }
            const ids = {};
            for (const el of xml.querySelectorAll('[id]')) {
                ids[el.getAttribute('id')] = el;
            }
            let vb = numbers(root.getAttribute('viewBox'));
            const wAttr = toPoints(root.getAttribute('width')),
                hAttr = toPoints(root.getAttribute('height'));
            if (vb.length !== 4 || !(vb[2] > 0 && vb[3] > 0)) {
                vb = [0, 0, wAttr != null ? wAttr / 0.75 : 300, hAttr != null ? hAttr / 0.75 : 150];
            }
            const W = wAttr != null ? wAttr : vb[2] * 0.75,
                H = hAttr != null ? hAttr : vb[3] * 0.75;
            const sx = W / vb[2],
                sy = H / vb[3];
            const page = new Page(this.doc, this);
            page.ids = ids;
            const base = [sx, 0, 0, -sy, -vb[0] * sx, H + vb[1] * sy];
            await this.children(page, root, {
                m: base,
                style: Object.assign({}, DEFAULT_STYLE),
                opacity: 1,
                depth: 0
            });
            const content = await this.doc.addStream('<< >>', page.ops.join(''));
            const res = this.doc.add(page.resources());
            this.pageIds.push(this.doc.add(`<< /Type /Page /Parent ${this.pagesId} 0 R /MediaBox [0 0 ${num(W)} ${num(H)}] ` +
                `/Resources ${res} 0 R /Contents ${content} 0 R >>`));
        }

        async children(page, el, ctx) {
            for (const c of Array.from(el.childNodes)) {
                if (c.nodeType === 1) {
                    await this.element(page, c, ctx);
                }
            }
        }

        // the context of element `el` inside `ctx`
        enter(el, ctx) {
            const style = Object.assign({}, ctx.style);
            for (const k of INHERITED) {
                const v = prop(el, k);
                if (v != null) {
                    style[k] = v;
                }
            }
            const op = parseFloat(prop(el, 'opacity'));
            return {
                m: mul(ctx.m, parseTransform(el.getAttribute('transform'))),
                style: style,
                opacity: ctx.opacity * (isFinite(op) ? Math.max(0, Math.min(1, op)) : 1),
                depth: ctx.depth + 1
            };
        }

        // clip to the clip-path of `el` (in its coordinates); returns
        // whether a graphics state was saved
        clip(page, el, ctx) {
            const id = urlRef(prop(el, 'clip-path'));
            const cp = id ? page.ids[id] : null;
            if (!cp || cp.localName !== 'clipPath') {
                return false;
            }
            let ops = '';
            for (const c of Array.from(cp.children)) {
                const m = mul(ctx.m, parseTransform(c.getAttribute('transform')));
                ops += pathOps(outline(c), m);
            }
            page.ops.push('q\n' + (ops || '0 0 m h\n') + 'W n\n');
            return true;
        }

        async element(page, el, outer) {
            const tag = el.localName;
            if (SKIP.indexOf(tag) >= 0 || outer.depth > 64 || prop(el, 'display') === 'none') {
                return;
            }
            const ctx = this.enter(el, outer);
            const clipped = this.clip(page, el, ctx);
            switch (tag) {
                case 'g':
                case 'a':
                case 'switch':
                    await this.children(page, el, ctx);
                    break;
                case 'svg':
                    await this.nested(page, el, ctx);
                    break;
                case 'use': {
                    const ref = page.ids[(hrefOf(el) || '').replace(/^#/, '')];
                    if (ref && ref !== el) {
                        await this.element(page, ref, Object.assign({}, ctx, {
                            m: mul(ctx.m, [1, 0, 0, 1, attrNum(el, 'x', 0), attrNum(el, 'y', 0)])
                        }));
                    }
                    break;
                }
                case 'image':
                    await this.drawImage(page, el, ctx);
                    break;
                case 'text':
                    await this.drawText(page, el, ctx);
                    break;
                default:
                    this.drawShape(page, el, ctx);
            }
            if (clipped) {
                page.ops.push('Q\n');
            }
        }

        async nested(page, el, ctx) {
            const x = attrNum(el, 'x', 0),
                y = attrNum(el, 'y', 0);
            const w = attrNum(el, 'width', NaN),
                h = attrNum(el, 'height', NaN);
            let m = mul(ctx.m, [1, 0, 0, 1, x, y]);
            const vb = numbers(el.getAttribute('viewBox'));
            if (vb.length === 4 && vb[2] > 0 && vb[3] > 0 && w > 0 && h > 0) {
                let sx = w / vb[2],
                    sy = h / vb[3];
                let tx = 0,
                    ty = 0;
                if (!/none/.test(el.getAttribute('preserveAspectRatio') || '')) {
                    const s = Math.min(sx, sy);
                    tx = (w - vb[2] * s) / 2;
                    ty = (h - vb[3] * s) / 2;
                    sx = sy = s;
                }
                m = mul(m, [sx, 0, 0, sy, tx - vb[0] * sx, ty - vb[1] * sy]);
            }
            const clip = (prop(el, 'overflow') || 'hidden') !== 'visible' && w > 0 && h > 0;
            if (clip) {
                page.ops.push('q\n' + pathOps([{
                    start: [x, y],
                    segs: [
                        [
                            [x + w, y]
                        ],
                        [
                            [x + w, y + h]
                        ],
                        [
                            [x, y + h]
                        ]
                    ],
                    closed: true
                }], ctx.m) + 'W n\n');
            }
            await this.children(page, el, Object.assign({}, ctx, {
                m: m
            }));
            if (clip) {
                page.ops.push('Q\n');
            }
        }

        // the paint of `value`: {color} or {gradient: stops and vector}
        paint(page, value) {
            const id = urlRef(value);
            if (id) {
                const g = page.ids[id];
                if (!g) {
                    return null;
                }
                const stops = [];
                let src = g;
                for (let hop = 0; hop < 4 && src && src.querySelectorAll('stop').length === 0; hop++) {
                    src = page.ids[(hrefOf(src) || '').replace(/^#/, '')];
                }
                for (const st of src ? Array.from(src.querySelectorAll('stop')) : []) {
                    let off = String(st.getAttribute('offset') || '0');
                    off = /%$/.test(off) ? parseFloat(off) / 100 : parseFloat(off);
                    const color = parseColor(prop(st, 'stop-color') || '#000000');
                    if (color) {
                        stops.push({
                            offset: Math.max(0, Math.min(1, isFinite(off) ? off : 0)),
                            color: color
                        });
                    }
                }
                if (stops.length === 0) {
                    return null;
                }
                if (stops.length === 1 || g.localName !== 'linearGradient') {
                    return {
                        color: stops[0].color
                    };
                }
                // offsets increasing, and covering 0..1
                for (let k = 1; k < stops.length; k++) {
                    stops[k].offset = Math.max(stops[k].offset, stops[k - 1].offset + 1e-4);
                }
                if (stops[0].offset > 0) {
                    stops.unshift({
                        offset: 0,
                        color: stops[0].color
                    });
                }
                if (stops[stops.length - 1].offset < 1) {
                    stops.push({
                        offset: 1,
                        color: stops[stops.length - 1].color
                    });
                }
                const f = stops[stops.length - 1].offset;
                stops.forEach(s => {
                    s.offset /= f;
                });
                const v = (name, def) => {
                    const a = g.getAttribute(name);
                    if (a == null) {
                        return def;
                    }
                    return /%$/.test(a) ? parseFloat(a) / 100 : parseFloat(a);
                };
                return {
                    gradient: {
                        stops: stops,
                        units: g.getAttribute('gradientUnits') || 'objectBoundingBox',
                        vector: [v('x1', 0), v('y1', 0), v('x2', 1), v('y2', 0)]
                    }
                };
            }
            const c = parseColor(value);
            return c ? {
                color: c
            } : null;
        }

        strokeOps(style) {
            const w = parseFloat(style['stroke-width']);
            let s = num(isFinite(w) ? w : 1) + ' w\n';
            const cap = {
                round: 1,
                square: 2
            } [style['stroke-linecap']] || 0;
            const join = {
                round: 1,
                bevel: 2
            } [style['stroke-linejoin']] || 0;
            s += cap + ' J ' + join + ' j\n';
            const ml = parseFloat(style['stroke-miterlimit']);
            if (isFinite(ml) && ml >= 1) {
                s += num(ml) + ' M\n';
            }
            const dash = numbers(style['stroke-dasharray'] === 'none' ? '' : style['stroke-dasharray']);
            if (dash.length && dash.some(d => d > 0)) {
                const arr = dash.length % 2 ? dash.concat(dash) : dash;
                s += '[' + arr.map(num).join(' ') + '] ' + num(parseFloat(style['stroke-dashoffset']) || 0) + ' d\n';
            }
            return s;
        }

        drawShape(page, el, ctx) {
            if (ctx.style.visibility === 'hidden') {
                return;
            }
            const sub = outline(el);
            if (sub.length === 0) {
                return;
            }
            const st = ctx.style;
            // a line has no inside
            const fill = el.localName === 'line' ? null : this.paint(page, st.fill);
            const stroke = this.paint(page, st.stroke);
            const sw = parseFloat(st['stroke-width']);
            const hasStroke = stroke && stroke.color && !(sw <= 0);
            const fop = num1(st['fill-opacity']) * ctx.opacity * (fill && fill.color ? fill.color.a : 1);
            const sop = num1(st['stroke-opacity']) * ctx.opacity * (hasStroke ? stroke.color.a : 1);
            const evenodd = st['fill-rule'] === 'evenodd';
            const path = pathOps(sub, IDENTITY);
            const cm = ctx.m.map(num).join(' ') + ' cm\n';
            const hasFill = fill && fop > 0;
            if (hasFill && fill.gradient) {
                const g = fill.gradient;
                let coords = g.vector;
                if (g.units !== 'userSpaceOnUse') {
                    const b = outlineBox(sub);
                    coords = [b.x + coords[0] * b.width, b.y + coords[1] * b.height,
                        b.x + coords[2] * b.width, b.y + coords[3] * b.height
                    ];
                }
                const sh = page.shading(g.stops, coords);
                page.ops.push('q\n' + cm + page.alpha(fop, 1) + path + (evenodd ? 'W* n\n' : 'W n\n') + '/' + sh +
                    ' sh\nQ\n');
            }
            const solidFill = hasFill && fill.color;
            const doStroke = hasStroke && sop > 0;
            if (!solidFill && !doStroke) {
                return;
            }
            let s = 'q\n' + cm + page.alpha(solidFill ? fop : 1, doStroke ? sop : 1);
            if (solidFill) {
                s += rgb(fill.color) + ' rg\n';
            }
            if (doStroke) {
                s += rgb(stroke.color) + ' RG\n' + this.strokeOps(st);
            }
            const op = solidFill && doStroke ? (evenodd ? 'B*' : 'B') : solidFill ? (evenodd ? 'f*' : 'f') : 'S';
            page.ops.push(s + path + op + '\nQ\n');
        }

        async drawImage(page, el, ctx) {
            if (ctx.style.visibility === 'hidden' || ctx.opacity <= 0) {
                return;
            }
            const x = attrNum(el, 'x', 0),
                y = attrNum(el, 'y', 0);
            let w = attrNum(el, 'width', 0),
                h = attrNum(el, 'height', 0);
            if (!(w > 0 && h > 0)) {
                return;
            }
            const href = hrefOf(el);
            const name = await page.image(href);
            if (name == null) {
                return;
            }
            let ix = x,
                iy = y;
            if (!/none/.test(el.getAttribute('preserveAspectRatio') || '')) {
                // xMidYMid meet
                try {
                    const img = await loadImage(href);
                    const s = Math.min(w / img.naturalWidth, h / img.naturalHeight);
                    ix = x + (w - img.naturalWidth * s) / 2;
                    iy = y + (h - img.naturalHeight * s) / 2;
                    w = img.naturalWidth * s;
                    h = img.naturalHeight * s;
                } catch (e) {
                    // keep the box
                }
            }
            const m = mul(ctx.m, [w, 0, 0, -h, ix, iy + h]);
            page.ops.push('q\n' + page.alpha(ctx.opacity, 1) + m.map(num).join(' ') + ' cm\n/' + name + ' Do\nQ\n');
        }

        // text runs of a <text>: chunks start at absolute x positions
        textChunks(el, ctx) {
            const chunks = [];
            const state = {
                x: numbers(el.getAttribute('x'))[0] || 0,
                y: numbers(el.getAttribute('y'))[0] || 0
            };
            let chunk = null;
            const visit = (node, style) => {
                for (const c of Array.from(node.childNodes)) {
                    if (c.nodeType === 3) {
                        let s = c.nodeValue.replace(/[\n\r\t]/g, ' ').replace(/ {2,}/g, ' ');
                        if (s.trim() === '' && node.children.length > 0) {
                            continue;
                        }
                        if (chunk == null) {
                            chunk = {
                                x: state.x,
                                anchor: style['text-anchor'],
                                pieces: []
                            };
                            chunks.push(chunk);
                        }
                        chunk.pieces.push({
                            text: s,
                            y: state.y,
                            style: style
                        });
                    } else if (c.nodeType === 1 && c.localName === 'tspan') {
                        const st = Object.assign({}, style);
                        for (const k of INHERITED) {
                            const v = prop(c, k);
                            if (v != null) {
                                st[k] = v;
                            }
                        }
                        const xs = numbers(c.getAttribute('x')),
                            ys = numbers(c.getAttribute('y'));
                        const dx = numbers(c.getAttribute('dx'))[0] || 0,
                            dy = numbers(c.getAttribute('dy'))[0] || 0;
                        if (xs.length) {
                            state.x = xs[0];
                            chunk = null;
                        }
                        if (ys.length) {
                            state.y = ys[0];
                        }
                        state.y += dy;
                        if (dx && chunk) {
                            chunk.pieces.push({
                                gap: dx
                            });
                        } else {
                            state.x += dx;
                        }
                        visit(c, st);
                    }
                }
            };
            visit(el, ctx.style);
            return chunks;
        }

        async drawText(page, el, ctx) {
            if (ctx.style.visibility === 'hidden') {
                return;
            }
            const scale = Math.sqrt(Math.abs(ctx.m[0] * ctx.m[3] - ctx.m[1] * ctx.m[2]));
            let out = 'q\n' + ctx.m.map(num).join(' ') + ' cm\n';
            for (const chunk of this.textChunks(el, ctx)) {
                // split into runs the font can show and runs it can't
                const runs = [];
                for (const pc of chunk.pieces) {
                    if (pc.gap != null) {
                        runs.push({
                            gap: pc.gap
                        });
                        continue;
                    }
                    const size = parseFloat(pc.style['font-size']) || 16;
                    const fw = String(pc.style['font-weight']);
                    const bold = fw === 'bold' || fw === 'bolder' || parseInt(fw, 10) >= 600;
                    const color = parseColor(pc.style.fill);
                    const fop = num1(pc.style['fill-opacity']) * ctx.opacity * (color ? color.a : 1);
                    let cur = null;
                    for (const ch of pc.text) {
                        // spaces stay in the current run
                        const f = ch === ' ' && cur ? cur.font : fontOf(ch);
                        if (cur == null || cur.font !== f) {
                            cur = {
                                font: f,
                                text: '',
                                size: size,
                                bold: bold,
                                color: color,
                                alpha: fop,
                                y: pc.y
                            };
                            runs.push(cur);
                        }
                        cur.text += ch;
                    }
                }
                for (const r of runs) {
                    if (r.gap != null) {
                        r.width = r.gap;
                    } else if (r.font) {
                        r.width = textWidth(r.text, r.size, r.bold, r.font === 's');
                    } else if (r.color && r.alpha > 0) {
                        r.raster = await page.textImage(r.text, r.size, r.bold, r.color, scale);
                        r.width = r.raster.width;
                    } else {
                        r.width = 0;
                    }
                }
                const total = runs.reduce((s, r) => s + r.width, 0);
                let x = chunk.x - (chunk.anchor === 'middle' ? total / 2 : chunk.anchor === 'end' ? total : 0);
                for (const r of runs) {
                    if (r.gap == null && r.color && r.alpha > 0 && r.text.trim() !== '') {
                        if (r.font) {
                            const sym = r.font === 's';
                            out += page.alpha(r.alpha, 1) + rgb(r.color) + ' rg\nBT\n/' + page.font(r.bold, sym) + ' ' +
                                num(r.size) + ' Tf\n1 0 0 -1 ' + num(x) + ' ' + num(r.y) + ' Tm\n' +
                                pdfString(r.text, sym) + ' Tj\nET\n';
                        } else if (r.raster && r.raster.name) {
                            const top = r.y - r.raster.ascent;
                            out += 'q\n' + page.alpha(r.alpha, 1) + [r.raster.boxWidth, 0, 0, -r.raster.boxHeight,
                                x - r.raster.pad, top + r.raster.boxHeight
                            ].map(num).join(' ') + ' cm\n/' + r.raster.name + ' Do\nQ\n';
                        }
                    }
                    x += r.width;
                }
            }
            page.ops.push(out + 'Q\n');
        }

        async bytes(title) {
            this.doc.set(this.catalog, `<< /Type /Catalog /Pages ${this.pagesId} 0 R >>`);
            this.doc.set(this.pagesId, `<< /Type /Pages /Kids [${this.pageIds.map(id => id + ' 0 R').join(' ')}] ` +
                `/Count ${this.pageIds.length} >>`);
            this.doc.add('<< /Producer (WebPlotDigitizer) /Creator (WebPlotDigitizer)' +
                (title ? ' /Title ' + pdfString(title) : '') + ' >>');
            return this.doc.bytes();
        }
    }

    function num1(v) {
        const x = parseFloat(v);
        return isFinite(x) ? Math.max(0, Math.min(1, x)) : 1;
    }

    // SVG document(s) -> PDF bytes, one page each
    async function fromSVG(svgs, options) {
        const w = new Writer();
        for (const s of Array.isArray(svgs) ? svgs : [svgs]) {
            await w.addSVG(s);
        }
        return w.bytes((options || {}).title);
    }

    return {
        fromSVG: fromSVG,
        parseTransform: parseTransform,
        parseColor: parseColor,
        textWidth: textWidth,
        pdfString: pdfString,
        toPoints: toPoints,
        adler32: adler32,
        jpegInfo: jpegInfo,
        num: num
    };
})();
