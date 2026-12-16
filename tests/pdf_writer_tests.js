QUnit.module("PDF writer tests");

const P_ = () => wpd.pdfWriter;

function pdfText(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i++) {
        s += String.fromCharCode(bytes[i]);
    }
    return s;
}

// objects of a PDF: {n: {dict, stream (inflated text)}}
async function pdfObjects(bytes) {
    const text = pdfText(bytes);
    const out = {};
    const re = /(\d+) 0 obj\n([\s\S]*?)\nendobj\n/g;
    let m;
    while ((m = re.exec(text)) !== null) {
        const body = m[2];
        const k = body.indexOf('\nstream\n');
        const o = {
            dict: k >= 0 ? body.slice(0, k) : body,
            offset: m.index
        };
        if (k >= 0) {
            const start = m.index + m[0].indexOf('\nstream\n') + 8;
            const len = parseInt(/\/Length (\d+)/.exec(o.dict)[1], 10);
            let data = bytes.slice(start, start + len);
            if (/\/FlateDecode/.test(o.dict)) {
                data = await wpd.compression.inflateRaw(data.slice(2, data.length - 4));
            }
            o.stream = /\/Subtype \/Image/.test(o.dict) ? data : pdfText(data);
        }
        out[m[1]] = o;
    }
    return out;
}

QUnit.test("numbers, transforms, units, colors", function(assert) {
    const P = P_();
    assert.equal(P.num(1.23456), '1.2346');
    assert.equal(P.num(-0.00001), '0');
    assert.equal(P.num(20), '20');
    const m = P.parseTransform('translate(10 20) rotate(90)');
    assert.deepEqual(m.map(v => Math.round(v * 1e9) / 1e9), [0, 1, -1, 0, 10, 20]);
    const r = P.parseTransform('rotate(180 5 5)');
    assert.deepEqual(r.map(v => Math.round(v * 1e9) / 1e9), [-1, 0, 0, -1, 10, 10], "about a point");
    assert.equal(P.toPoints('96'), 72);
    assert.equal(P.toPoints('1in'), 72);
    assert.ok(Math.abs(P.toPoints('210mm') - 595.2756) < 1e-3);
    assert.equal(P.toPoints('50%'), null);
    assert.deepEqual(P.parseColor('#f00'), {
        r: 1,
        g: 0,
        b: 0,
        a: 1
    });
    assert.deepEqual(P.parseColor('blue'), {
        r: 0,
        g: 0,
        b: 1,
        a: 1
    });
    assert.equal(P.parseColor('rgba(0, 0, 0, 0.5)').a, 0.5);
    assert.equal(P.parseColor('none'), null);
});

QUnit.test("Helvetica widths, strings, checksums, JPEG headers", function(assert) {
    const P = P_();
    assert.ok(Math.abs(P.textWidth('Hello', 10) - 22.78) < 1e-9);
    assert.ok(P.textWidth('Hello', 10, true) > P.textWidth('Hello', 10), "bold is wider");
    assert.equal(P.pdfString('(a)\\'), '(\\(a\\)\\\\)');
    assert.equal(P.pdfString('5°C – x'), '(5\\260C \\226 x)', "WinAnsi");
    assert.equal(P.adler32(new TextEncoder().encode('Wikipedia')), 0x11E60398);
    const sof = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, 0, 20, 0, 30, 3, 0, 0, 0]);
    assert.deepEqual(P.jpegInfo(sof), {
        height: 20,
        width: 30,
        components: 3
    });
});

QUnit.test("SVG to a valid vector PDF", async function(assert) {
    const P = P_();
    const c = document.createElement('canvas');
    c.width = 4;
    c.height = 2;
    const ctx = c.getContext('2d');
    ctx.fillStyle = 'rgba(0, 128, 0, 0.5)';
    ctx.fillRect(0, 0, 2, 2);
    const png = c.toDataURL('image/png');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 200 100">
        <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#000"/>
        <stop offset="0.5" stop-color="#f00"/><stop offset="1" stop-color="#fff"/></linearGradient>
        <clipPath id="c"><rect x="0" y="0" width="50" height="50"/></clipPath></defs>
        <rect x="10" y="10" width="30" height="20" fill="#ff0000" stroke="#0000ff" stroke-width="2" stroke-dasharray="4 3"/>
        <rect x="60" y="10" width="40" height="10" fill="url(#g)"/>
        <g clip-path="url(#c)" opacity="0.5"><circle cx="50" cy="50" r="20" fill="#00ff00"/></g>
        <text x="100" y="80" font-size="10" text-anchor="middle" fill="#000">Hi (1)</text>
        <text x="10" y="95" font-size="10">α ≤ 2 中</text>
        <image x="150" y="10" width="40" height="20" href="${png}" preserveAspectRatio="none"/>
        <metadata>{"ignored": true}</metadata></svg>`;
    const bytes = await P.fromSVG(svg, {
        title: 'Test'
    });
    const text = pdfText(bytes);
    assert.ok(text.startsWith('%PDF-1.4'), "header");
    assert.ok(text.endsWith('%%EOF\n'), "trailer");
    // every xref entry points at its object
    const startxref = parseInt(/startxref\n(\d+)/.exec(text)[1], 10);
    assert.equal(text.slice(startxref, startxref + 4), 'xref');
    const entries = text.slice(startxref).split('\n').slice(3).filter(l => / n $/.test(l));
    entries.forEach((l, k) => {
        const off = parseInt(l.slice(0, 10), 10);
        assert.equal(text.slice(off, off + String(k + 1).length + 6), (k + 1) + ' 0 obj', "xref " + (k + 1));
    });
    const objs = await pdfObjects(bytes);
    const dicts = Object.values(objs).map(o => o.dict).join('\n');
    assert.ok(/\/MediaBox \[0 0 150 75\]/.test(dicts), "96 px per inch");
    assert.ok(/\/BaseFont \/Helvetica /.test(dicts), "standard font");
    assert.ok(/\/ShadingType 2/.test(dicts) && /\/FunctionType 3/.test(dicts), "gradient with 3 stops");
    assert.ok(/\/SMask \d+ 0 R/.test(dicts), "alpha of the image");
    assert.ok(/\/Title \(Test\)/.test(dicts));
    const content = Object.values(objs).find(o => o.stream != null && /BT/.test(o.stream)).stream;
    assert.ok(/1 0 0 rg/.test(content) && /0 0 1 RG/.test(content), "fill and stroke colors");
    assert.ok(/\[4 3\] 0 d/.test(content), "dashes");
    assert.ok(/\nB\n/.test(content), "filled and stroked");
    assert.ok(/W n\n/.test(content), "clip");
    assert.ok(/\/Sh1 sh/.test(content), "gradient fill");
    assert.ok(/\/GS\d+ gs/.test(content), "group opacity");
    assert.ok(content.indexOf('(Hi \\(1\\)) Tj') > 0, "text");
    const x = 100 - P.textWidth('Hi (1)', 10) / 2;
    assert.ok(content.indexOf('1 0 0 -1 ' + P.num(x) + ' 80 Tm') > 0, "centered on x");
    assert.ok(/\/BaseFont \/Symbol/.test(dicts), "Symbol font");
    assert.ok(/\/F3 10 Tf\n1 0 0 -1 10 95 Tm\n\(a \\243 \) Tj/.test(content), "Greek and math signs in Symbol");
    // (a space stays in the run it follows)
    const after = 10 + (631 + 250 + 549 + 250) / 100;
    assert.ok(content.indexOf('1 0 0 -1 ' + P.num(after) + ' 95 Tm\n(2 ) Tj') > 0, "then Helvetica, after it");
    assert.equal((content.match(/\/Im\d+ Do/g) || []).length, 2, "the image, and the CJK character as an image");
    const img = Object.values(objs).find(o => /\/Width 4 \/Height 2/.test(o.dict) && /DeviceRGB/.test(o.dict));
    assert.equal(img.stream.length, 4 * 2 * 3, "RGB samples");
    assert.deepEqual(Array.from(img.stream.slice(0, 3)), [0, 128, 0]);
});

QUnit.test("pages at physical sizes; nested viewports and use", async function(assert) {
    const P = P_();
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="210mm" height="297mm" viewBox="0 0 794 1123">
        <defs><rect id="r" width="10" height="10" fill="#123456"/></defs>
        <g transform="translate(100 100)"><svg x="0" y="0" width="1" height="1" viewBox="0 0 10 10" preserveAspectRatio="none">
        <use href="#r" x="2"/></svg></g></svg>`;
    const bytes = await P.fromSVG([svg, svg]);
    const objs = await pdfObjects(bytes);
    const dicts = Object.values(objs).map(o => o.dict).join('\n');
    assert.ok(/\/MediaBox \[0 0 595.2756 841.8898\]/.test(dicts), "A4");
    assert.ok(/\/Count 2/.test(dicts), "two pages");
    const content = Object.values(objs).find(o => o.stream != null && /rg/.test(o.stream)).stream;
    assert.ok(/0.0706 0.2039 0.3373 rg/.test(content), "the used rect");
    // drawn at 100.2..101.2 units (a 1 unit viewport for 10): x scale 0.1 unit
    const k = 595.2756 / 794;
    const cm = /([-\d. ]+) cm\n[^]*?0.0706/.exec(content)[1].trim().split(' ').map(Number);
    assert.ok(Math.abs(cm[0] - 0.1 * k) < 1e-4 && Math.abs(cm[4] - 100.2 * k) < 1e-3, cm.join(' '));
});
