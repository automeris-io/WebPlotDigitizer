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

// Generates crisp inline SVG graticule diagrams directly from wpd.mapProjections
// for the Map Calibration sidebar preview and the Projection Gallery popup.
wpd.mapProjectionDiagrams = (function() {

    // Visual preview sampling domain + recommended control point locations for each projection
    function previewSpec(id, params) {
        const p = wpd.mapProjections.normalizeParams(id, params);
        const lon0 = p.lon0 != null ? p.lon0 : 0;

        if (id === 'web-mercator' || id === 'mercator') {
            return {
                lonMin: lon0 - 180,
                lonMax: lon0 + 180,
                latMin: -75,
                latMax: 75,
                lonStep: 60,
                latStep: 30,
                gcps: [
                    [lon0 - 90, -30],
                    [lon0 + 90, 45]
                ],
                highlightLats: [0],
                highlightLons: [lon0]
            };
        }
        if (id === 'utm') {
            return {
                lonMin: lon0 - 18,
                lonMax: lon0 + 18,
                latMin: 15,
                latMax: 65,
                lonStep: 6,
                latStep: 10,
                gcps: [
                    [lon0 - 12, 25],
                    [lon0 + 12, 25],
                    [lon0, 55]
                ],
                highlightLats: [],
                highlightLons: [lon0]
            };
        }
        if (id === 'lcc' || id === 'albers') {
            const l1 = p.lat1 != null ? p.lat1 : 30;
            const l2 = p.lat2 != null ? p.lat2 : 45;
            const lo = Math.max(-80, Math.min(l1, l2) - 12);
            const hi = Math.min(80, Math.max(l1, l2) + 15);
            const mid = (lo + hi) / 2;
            return {
                lonMin: lon0 - 45,
                lonMax: lon0 + 45,
                latMin: lo,
                latMax: hi,
                lonStep: 15,
                latStep: Math.max(10, Math.round((hi - lo) / 4 / 5) * 5 || 10),
                gcps: [
                    [lon0 - 30, lo + (hi - lo) * 0.25],
                    [lon0 + 30, lo + (hi - lo) * 0.25],
                    [lon0, hi - (hi - lo) * 0.2]
                ],
                highlightLats: [l1, l2],
                highlightLons: [lon0],
                conicSpan: true,
                midLat: mid
            };
        }
        if (id === 'polar-stereographic') {
            const south = p.hemisphere === 'south';
            return {
                lonMin: -180,
                lonMax: 180,
                latMin: south ? -90 : 45,
                latMax: south ? -45 : 90,
                lonStep: 45,
                latStep: 15,
                gcps: [
                    [lon0 - 90, south ? -60 : 60],
                    [lon0 + 90, south ? -60 : 60],
                    [lon0, south ? -75 : 75]
                ],
                highlightLats: [],
                highlightLons: [lon0],
                circularBorder: south ? -45 : 45
            };
        }
        if (id === 'laea' || id === 'azimuthal-equidistant') {
            const lat0 = p.lat0 != null ? p.lat0 : 0;
            const span = id === 'laea' ? 85 : 85;
            return {
                lonMin: -180,
                lonMax: 180,
                latMin: -90,
                latMax: 90,
                lonStep: 30,
                latStep: 30,
                clipAngularDeg: span,
                centerLon: lon0,
                centerLat: lat0,
                gcps: [
                    [lon0 - 35, Math.max(-75, Math.min(75, lat0 - 20))],
                    [lon0 + 35, Math.max(-75, Math.min(75, lat0 - 20))],
                    [lon0, Math.max(-75, Math.min(75, lat0 + 25))]
                ],
                highlightLats: [0],
                highlightLons: [lon0]
            };
        }
        if (id === 'orthographic') {
            const lat0 = p.lat0 != null ? p.lat0 : 20;
            return {
                lonMin: -180,
                lonMax: 180,
                latMin: -90,
                latMax: 90,
                lonStep: 30,
                latStep: 30,
                clipAngularDeg: 89.5,
                centerLon: lon0,
                centerLat: lat0,
                gcps: [
                    [lon0 - 35, Math.max(-60, Math.min(60, lat0 - 15))],
                    [lon0 + 35, Math.max(-60, Math.min(60, lat0 - 15))],
                    [lon0, Math.max(-60, Math.min(60, lat0 + 25))]
                ],
                highlightLats: [0],
                highlightLons: [lon0],
                circleRadius: 1
            };
        }
        if (id === 'oblique-mercator') {
            const lat0 = p.lat0 != null ? p.lat0 : 0;
            return {
                lonMin: lon0 - 50,
                lonMax: lon0 + 50,
                latMin: Math.max(-75, lat0 - 40),
                latMax: Math.min(75, lat0 + 40),
                lonStep: 20,
                latStep: 20,
                gcps: [
                    [lon0 - 25, Math.max(-65, Math.min(65, lat0 - 15))],
                    [lon0 + 25, Math.max(-65, Math.min(65, lat0 + 15))],
                    [lon0 - 15, Math.max(-65, Math.min(65, lat0 + 20))]
                ],
                highlightLats: [lat0],
                highlightLons: [lon0]
            };
        }
        if (id === 'equirectangular' || id === 'cylindrical-equal-area') {
            return {
                lonMin: lon0 - 180,
                lonMax: lon0 + 180,
                latMin: -90,
                latMax: 90,
                lonStep: 60,
                latStep: 30,
                gcps: [
                    [lon0 - 90, -30],
                    [lon0 + 90, 45]
                ],
                highlightLats: id === 'cylindrical-equal-area' ? [0, p.lat1 || 30, -(p.lat1 || 30)] : [0],
                highlightLons: [lon0]
            };
        }
        // Global pseudocylindrical / compromise projections (Tier 2)
        return {
            lonMin: lon0 - 180,
            lonMax: lon0 + 180,
            latMin: -90,
            latMax: 90,
            lonStep: 60,
            latStep: 30,
            gcps: [
                [lon0 - 90, -30],
                [lon0 + 90, -30],
                [lon0, 45]
            ],
            highlightLats: [0],
            highlightLons: [lon0]
        };
    }

    function angularDistDeg(lon1, lat1, lon2, lat2) {
        const d2r = Math.PI / 180;
        const c = Math.sin(lat1 * d2r) * Math.sin(lat2 * d2r) +
            Math.cos(lat1 * d2r) * Math.cos(lat2 * d2r) * Math.cos((lon2 - lon1) * d2r);
        return Math.acos(Math.max(-1, Math.min(1, c))) * 180 / Math.PI;
    }

    function renderScaleBarSvg(w, h, showPoints) {
        const y = Math.round(h * 0.58);
        const x1 = Math.round(w * 0.16);
        const x2 = Math.round(w * 0.84);
        const xm = Math.round((x1 + x2) / 2);
        const pts = showPoints ?
            `<circle cx="${x1}" cy="${y}" r="4.2" fill="#e11d48" stroke="#fff" stroke-width="1.4"/>` +
            `<text x="${x1}" y="${y - 10}" text-anchor="middle" font-family="sans-serif" font-size="10" font-weight="700" fill="#e11d48">P1</text>` +
            `<circle cx="${x2}" cy="${y}" r="4.2" fill="#e11d48" stroke="#fff" stroke-width="1.4"/>` +
            `<text x="${x2}" y="${y - 10}" text-anchor="middle" font-family="sans-serif" font-size="10" font-weight="700" fill="#e11d48">P2</text>` :
            '';
        return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
            `<rect width="${w}" height="${h}" rx="4" fill="#f8fafc"/>` +
            `<line x1="${x1}" y1="${y}" x2="${x2}" y2="${y}" stroke="#334155" stroke-width="2.4"/>` +
            `<line x1="${x1}" y1="${y - 6}" x2="${x1}" y2="${y + 6}" stroke="#334155" stroke-width="1.8"/>` +
            `<line x1="${xm}" y1="${y - 4}" x2="${xm}" y2="${y + 4}" stroke="#64748b" stroke-width="1.3"/>` +
            `<line x1="${x2}" y1="${y - 6}" x2="${x2}" y2="${y + 6}" stroke="#334155" stroke-width="1.8"/>` +
            `<text x="${x1}" y="${y + 18}" text-anchor="middle" font-family="sans-serif" font-size="10" fill="#475569">0</text>` +
            `<text x="${x2}" y="${y + 18}" text-anchor="middle" font-family="sans-serif" font-size="10" fill="#475569">100</text>` +
            pts + `</svg>`;
    }

    function renderTpsSvg(w, h, showPoints) {
        const padX = w * 0.14,
            padY = h * 0.16;
        const gw = w - 2 * padX,
            gh = h - 2 * padY;
        const warp = (u, v) => {
            const x = padX + u * gw + Math.sin(v * Math.PI) * gw * 0.06 * (u - 0.5);
            const y = padY + v * gh - Math.sin(u * Math.PI) * gh * 0.11 * (0.5 - Math.abs(v - 0.5) + 0.5);
            return [x, y];
        };
        let lines = '';
        for (let r = 0; r <= 4; r++) {
            const v = r / 4;
            const pts = [];
            for (let s = 0; s <= 16; s++) {
                const p = warp(s / 16, v);
                pts.push(p[0].toFixed(1) + ',' + p[1].toFixed(1));
            }
            lines += `<polyline points="${pts.join(' ')}" fill="none" stroke="${r === 0 || r === 4 ? '#64748b' : '#93c5fd'}" stroke-width="${r === 0 || r === 4 ? '1.3' : '1'}"/>`;
        }
        for (let c = 0; c <= 4; c++) {
            const u = c / 4;
            const pts = [];
            for (let s = 0; s <= 16; s++) {
                const p = warp(u, s / 16);
                pts.push(p[0].toFixed(1) + ',' + p[1].toFixed(1));
            }
            lines += `<polyline points="${pts.join(' ')}" fill="none" stroke="${c === 0 || c === 4 ? '#64748b' : '#93c5fd'}" stroke-width="${c === 0 || c === 4 ? '1.3' : '1'}"/>`;
        }
        let markers = '';
        if (showPoints) {
            const gcpUV = [
                [0.2, 0.25, 'P1'],
                [0.8, 0.25, 'P2'],
                [0.8, 0.78, 'P3'],
                [0.2, 0.78, 'P4']
            ];
            for (const [u, v, lbl] of gcpUV) {
                const p = warp(u, v);
                markers += `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="3.8" fill="#e11d48" stroke="#fff" stroke-width="1.3"/>`;
                if (w >= 160) {
                    markers += `<text x="${(p[0] + 6).toFixed(1)}" y="${(p[1] - 4).toFixed(1)}" font-family="sans-serif" font-size="9.5" font-weight="700" fill="#e11d48">${lbl}</text>`;
                }
            }
        }
        return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
            `<rect width="${w}" height="${h}" rx="4" fill="#f8fafc"/>` + lines + markers + `</svg>`;
    }

    function renderSvg(projId, params, options) {
        const opts = options || {};
        const w = opts.width || 224;
        const h = opts.height || 118;
        const showPoints = opts.showPoints !== false;

        if (projId === 'scale-bar') {
            return renderScaleBarSvg(w, h, showPoints);
        }
        if (projId === 'tps') {
            return renderTpsSvg(w, h, showPoints);
        }

        const mp = wpd.mapProjections;
        const p = mp.normalizeParams(projId, params);
        const spec = previewSpec(projId, p);

        // Project a curve of (lon, lat) pairs, splitting on null or large jumps
        const projectPolyline = (coords) => {
            const segs = [];
            let cur = [];
            for (const [lon, lat] of coords) {
                if (spec.clipAngularDeg != null &&
                    angularDistDeg(spec.centerLon, spec.centerLat, lon, lat) > spec.clipAngularDeg) {
                    if (cur.length >= 2) segs.push(cur);
                    cur = [];
                    continue;
                }
                const xy = mp.forward(projId, lon, lat, p);
                if (xy == null || !Number.isFinite(xy.x) || !Number.isFinite(xy.y)) {
                    if (cur.length >= 2) segs.push(cur);
                    cur = [];
                    continue;
                }
                if (cur.length > 0) {
                    const prev = cur[cur.length - 1];
                    if (Math.hypot(xy.x - prev.x, xy.y - prev.y) > 1.2) {
                        if (cur.length >= 2) segs.push(cur);
                        cur = [];
                    }
                }
                cur.push(xy);
            }
            if (cur.length >= 2) segs.push(cur);
            return segs;
        };

        const normalSegs = [];
        const highlightSegs = [];
        const borderSegs = [];

        // Parallels
        const latValues = [];
        for (let lat = spec.latMin; lat <= spec.latMax + 1e-6; lat += spec.latStep) {
            latValues.push(Math.min(spec.latMax, lat));
        }
        if (Math.abs(latValues[latValues.length - 1] - spec.latMax) > 1e-3) {
            latValues.push(spec.latMax);
        }
        for (const hl of spec.highlightLats || []) {
            if (hl >= spec.latMin && hl <= spec.latMax && !latValues.some(v => Math.abs(v - hl) < 0.5)) {
                latValues.push(hl);
            }
        }
        for (const lat of latValues) {
            const coords = [];
            const steps = 64;
            for (let i = 0; i <= steps; i++) {
                coords.push([spec.lonMin + (spec.lonMax - spec.lonMin) * (i / steps), lat]);
            }
            const segs = projectPolyline(coords);
            const isBorder = Math.abs(lat - spec.latMin) < 1e-3 || Math.abs(lat - spec.latMax) < 1e-3;
            const isHL = (spec.highlightLats || []).some(v => Math.abs(v - lat) < 0.5);
            const target = isBorder && !spec.clipAngularDeg ? borderSegs : (isHL ? highlightSegs : normalSegs);
            for (const s of segs) target.push(s);
        }

        // Meridians
        const lonValues = [];
        for (let lon = spec.lonMin; lon <= spec.lonMax + 1e-6; lon += spec.lonStep) {
            lonValues.push(Math.min(spec.lonMax, lon));
        }
        if (Math.abs(lonValues[lonValues.length - 1] - spec.lonMax) > 1e-3) {
            lonValues.push(spec.lonMax);
        }
        for (const lon of lonValues) {
            const coords = [];
            const steps = 48;
            for (let i = 0; i <= steps; i++) {
                coords.push([lon, spec.latMin + (spec.latMax - spec.latMin) * (i / steps)]);
            }
            const segs = projectPolyline(coords);
            const isBorder = Math.abs(lon - spec.lonMin) < 1e-3 || Math.abs(lon - spec.lonMax) < 1e-3;
            const isHL = (spec.highlightLons || []).some(v => Math.abs(mp.wrapDeltaLon(v - lon)) < 0.5);
            const target = isBorder && !spec.clipAngularDeg && !spec.circularBorder ? borderSegs :
                (isHL ? highlightSegs : normalSegs);
            for (const s of segs) target.push(s);
        }

        // Circular outer limb for orthographic / azimuthal / polar
        if (spec.circleRadius != null || spec.clipAngularDeg != null) {
            const r = spec.circleRadius != null ? spec.circleRadius :
                (projId === 'laea' ? 2 * Math.sin(spec.clipAngularDeg * Math.PI / 360) :
                    spec.clipAngularDeg * Math.PI / 180);
            const ring = [];
            for (let k = 0; k <= 72; k++) {
                const a = (k / 72) * 2 * Math.PI;
                ring.push({
                    x: r * Math.cos(a),
                    y: r * Math.sin(a)
                });
            }
            borderSegs.push(ring);
        }

        // Compute bounding box
        let xmin = Infinity,
            xmax = -Infinity,
            ymin = Infinity,
            ymax = -Infinity;
        const allSegs = normalSegs.concat(highlightSegs, borderSegs);
        for (const seg of allSegs) {
            for (const pt of seg) {
                if (pt.x < xmin) xmin = pt.x;
                if (pt.x > xmax) xmax = pt.x;
                if (pt.y < ymin) ymin = pt.y;
                if (pt.y > ymax) ymax = pt.y;
            }
        }
        if (!Number.isFinite(xmin) || xmax <= xmin || ymax <= ymin) {
            return renderTpsSvg(w, h, showPoints);
        }

        const pad = w >= 160 ? 14 : 8;
        const sx = (w - 2 * pad) / (xmax - xmin);
        const sy = (h - 2 * pad) / (ymax - ymin);
        const sc = Math.min(sx, sy);
        const ox = (w - sc * (xmax - xmin)) / 2 - sc * xmin;
        const oy = (h + sc * (ymax - ymin)) / 2 + sc * ymin;
        const mapPt = (pt) => [ox + sc * pt.x, oy - sc * pt.y];

        const segSvg = (segs, stroke, width, dash) => {
            let out = '';
            const da = dash ? ` stroke-dasharray="${dash}"` : '';
            for (const seg of segs) {
                const d = seg.map(pt => {
                    const q = mapPt(pt);
                    return q[0].toFixed(1) + ',' + q[1].toFixed(1);
                }).join(' ');
                out += `<polyline points="${d}" fill="none" stroke="${stroke}" stroke-width="${width}"${da}/>`;
            }
            return out;
        };

        // Soft backdrop circle/shape for circular projections
        let bg = `<rect width="${w}" height="${h}" rx="4" fill="#f8fafc"/>`;
        if (spec.circleRadius != null || spec.clipAngularDeg != null) {
            const c = mapPt({
                x: 0,
                y: 0
            });
            const r = spec.circleRadius != null ? spec.circleRadius :
                (projId === 'laea' ? 2 * Math.sin(spec.clipAngularDeg * Math.PI / 360) :
                    spec.clipAngularDeg * Math.PI / 180);
            bg += `<circle cx="${c[0].toFixed(1)}" cy="${c[1].toFixed(1)}" r="${(sc * r).toFixed(1)}" fill="#eff6ff"/>`;
        }

        let pointsSvg = '';
        if (showPoints && Array.isArray(spec.gcps)) {
            spec.gcps.forEach(([lon, lat], idx) => {
                const xy = mp.forward(projId, lon, lat, p);
                if (xy == null) {
                    return;
                }
                const q = mapPt(xy);
                const r = w >= 160 ? 3.8 : 2.8;
                pointsSvg += `<circle cx="${q[0].toFixed(1)}" cy="${q[1].toFixed(1)}" r="${r}" fill="#e11d48" stroke="#fff" stroke-width="1.2"/>`;
                if (w >= 160) {
                    pointsSvg += `<text x="${(q[0] + 6).toFixed(1)}" y="${(q[1] - 4).toFixed(1)}" font-family="sans-serif" font-size="9.5" font-weight="700" fill="#e11d48">P${idx + 1}</text>`;
                }
            });
        }

        return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
            bg +
            segSvg(normalSegs, '#93c5fd', w >= 160 ? 1 : 0.85) +
            segSvg(highlightSegs, '#3b82f6', w >= 160 ? 1.3 : 1.0, spec.conicSpan ? '3,2' : null) +
            segSvg(borderSegs, '#475569', w >= 160 ? 1.4 : 1.1) +
            pointsSvg +
            `</svg>`;
    }

    // Populate and open the visual Projection Gallery popup
    let _onSelectCallback = null;

    function decodeText(html) {
        const $t = document.createElement('textarea');
        $t.innerHTML = html;
        return $t.value;
    }

    function openGallery(currentProjId, onSelect) {
        _onSelectCallback = onSelect || null;
        const $body = document.getElementById('map-projection-gallery-body');
        if ($body == null) {
            return;
        }
        const tiers = [{
            tier: 0,
            titleKey: 'map-tier-0'
        }, {
            tier: 1,
            titleKey: 'map-tier-1'
        }, {
            tier: 2,
            titleKey: 'map-tier-2'
        }, {
            tier: 3,
            titleKey: 'map-tier-3'
        }, {
            tier: 4,
            titleKey: 'map-tier-4'
        }];

        $body.innerHTML = '';
        const all = wpd.mapProjections.list();

        for (const t of tiers) {
            const items = all.filter(item => item.tier === t.tier);
            if (items.length === 0) {
                continue;
            }
            const $heading = document.createElement('div');
            $heading.className = 'map-gallery-tier-heading';
            $heading.textContent = decodeText(wpd.gettext(t.titleKey));
            $body.appendChild($heading);

            const $grid = document.createElement('div');
            $grid.className = 'map-gallery-grid';
            for (const item of items) {
                const $card = document.createElement('button');
                $card.type = 'button';
                $card.className = 'map-gallery-card' + (item.id === currentProjId ? ' map-gallery-card-selected' : '');
                $card.dataset.projection = item.id;

                const $thumb = document.createElement('div');
                $thumb.className = 'map-gallery-thumb';
                $thumb.innerHTML = renderSvg(item.id, null, {
                    width: 132,
                    height: 74,
                    showPoints: true
                });

                const $name = document.createElement('div');
                $name.className = 'map-gallery-name';
                $name.textContent = decodeText(wpd.gettext('map-proj-' + item.id));

                const $desc = document.createElement('div');
                $desc.className = 'map-gallery-desc';
                $desc.textContent = decodeText(wpd.gettext('map-proj-hint-' + item.id));

                $card.appendChild($thumb);
                $card.appendChild($name);
                $card.appendChild($desc);
                $card.onclick = () => {
                    wpd.popup.close('map-projection-gallery-popup');
                    if (_onSelectCallback != null) {
                        _onSelectCallback(item.id);
                    }
                };
                $grid.appendChild($card);
            }
            $body.appendChild($grid);
        }
        wpd.popup.show('map-projection-gallery-popup');
    }

    function closeGallery() {
        wpd.popup.close('map-projection-gallery-popup');
    }

    return {
        renderSvg: renderSvg,
        openGallery: openGallery,
        closeGallery: closeGallery
    };
})();
