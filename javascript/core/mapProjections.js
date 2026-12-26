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

// Geographic map projections, coordinate parsing/formatting, pixel-to-projection
// fitting (similarity, affine least-squares, and thin-plate spline), and WGS84
// geodesic distance / area calculations. DOM-free.
wpd.mapProjections = (function() {
    const DEG2RAD = Math.PI / 180;
    const RAD2DEG = 180 / Math.PI;

    // WGS84 ellipsoid constants
    const WGS84_A_KM = 6378.137;
    const WGS84_F = 1 / 298.257223563;
    const WGS84_B_KM = WGS84_A_KM * (1 - WGS84_F);
    const E2 = 2 * WGS84_F - WGS84_F * WGS84_F;
    const E = Math.sqrt(E2);
    const EP2 = E2 / (1 - E2);
    const R_MEAN_KM = 6371.0088;
    const R_AUTHALIC_KM = 6371.0071809;

    // Distance unit conversion factors relative to kilometers
    const UNIT_PER_KM = {
        km: 1,
        m: 1000,
        mi: 0.621371192237334,
        nmi: 0.5399568034557236
    };

    function clamp(v, lo, hi) {
        return v < lo ? lo : (v > hi ? hi : v);
    }

    function wrapLonDeg(lon) {
        if (!Number.isFinite(lon)) {
            return NaN;
        }
        let w = ((lon + 180) % 360 + 360) % 360 - 180;
        if (w === -180 && lon > 0) {
            w = 180;
        }
        return w;
    }

    // Wrap delta longitude to [-180, 180], keeping exact +180 and -180.
    function wrapDeltaLon(dlon) {
        let d = dlon;
        while (d > 180) {
            d -= 360;
        }
        while (d < -180) {
            d += 360;
        }
        return d;
    }

    function numParam(params, key, fallback) {
        if (params != null && params[key] !== undefined && params[key] !== '' && params[key] !== null) {
            const v = parseFloat(params[key]);
            if (Number.isFinite(v)) {
                return v;
            }
        }
        return fallback;
    }

    // ------------------------------------------------------------------ linear solver

    // Solve A * x = b (n x n) with partial pivoting; returns null if singular.
    function solveLinear(A, b) {
        const n = b.length;
        const M = A.map((row, i) => row.slice().concat([b[i]]));
        for (let col = 0; col < n; col++) {
            let pivot = col;
            let best = Math.abs(M[col][col]);
            for (let row = col + 1; row < n; row++) {
                const v = Math.abs(M[row][col]);
                if (v > best) {
                    best = v;
                    pivot = row;
                }
            }
            if (best < 1e-14) {
                return null;
            }
            if (pivot !== col) {
                const tmp = M[col];
                M[col] = M[pivot];
                M[pivot] = tmp;
            }
            const diag = M[col][col];
            for (let j = col; j <= n; j++) {
                M[col][j] /= diag;
            }
            for (let row = 0; row < n; row++) {
                if (row === col) {
                    continue;
                }
                const f = M[row][col];
                if (f === 0) {
                    continue;
                }
                for (let j = col; j <= n; j++) {
                    M[row][j] -= f * M[col][j];
                }
            }
        }
        return M.map(row => row[n]);
    }

    // Natural cubic spline on uniform grid x[i] = i * step (0 <= x <= (n-1)*step).
    function makeUniformSpline(y, step) {
        const n = y.length;
        const a = y.slice();
        const b = new Array(n - 1);
        const c = new Array(n).fill(0);
        const d = new Array(n - 1);
        const alpha = new Array(n).fill(0);
        for (let i = 1; i < n - 1; i++) {
            alpha[i] = (3 / step) * ((a[i + 1] - a[i]) - (a[i] - a[i - 1]));
        }
        const l = new Array(n).fill(1);
        const mu = new Array(n).fill(0);
        const z = new Array(n).fill(0);
        for (let i = 1; i < n - 1; i++) {
            l[i] = 4 * step - step * mu[i - 1];
            mu[i] = step / l[i];
            z[i] = (alpha[i] - step * z[i - 1]) / l[i];
        }
        for (let j = n - 2; j >= 0; j--) {
            c[j] = z[j] - mu[j] * c[j + 1];
            b[j] = (a[j + 1] - a[j]) / step - step * (c[j + 1] + 2 * c[j]) / 3;
            d[j] = (c[j + 1] - c[j]) / (3 * step);
        }
        return {
            eval(x) {
                const xc = clamp(x, 0, (n - 1) * step);
                const i = Math.min(n - 2, Math.floor(xc / step));
                const t = xc - i * step;
                return a[i] + t * (b[i] + t * (c[i] + t * d[i]));
            },
            deriv(x) {
                const xc = clamp(x, 0, (n - 1) * step);
                const i = Math.min(n - 2, Math.floor(xc / step));
                const t = xc - i * step;
                return b[i] + t * (2 * c[i] + 3 * t * d[i]);
            }
        };
    }

    // ------------------------------------------------------------------ WGS84 helpers

    // Conformal factor t(phi) = tan(pi/4 - phi/2) / ((1 - e sin phi)/(1 + e sin phi))^(e/2)
    function wgs84T(phi) {
        const es = E * Math.sin(phi);
        return Math.tan(Math.PI / 4 - phi / 2) / Math.pow((1 - es) / (1 + es), E / 2);
    }

    function wgs84PhiFromT(t) {
        let phi = Math.PI / 2 - 2 * Math.atan(t);
        for (let k = 0; k < 12; k++) {
            const es = E * Math.sin(phi);
            const next = Math.PI / 2 - 2 * Math.atan(t * Math.pow((1 - es) / (1 + es), E / 2));
            if (Math.abs(next - phi) < 1e-12) {
                phi = next;
                break;
            }
            phi = next;
        }
        return phi;
    }

    function wgs84M(phi) {
        const s = Math.sin(phi);
        return Math.cos(phi) / Math.sqrt(1 - E2 * s * s);
    }

    function wgs84Q(phi) {
        const s = Math.sin(phi);
        const es = E * s;
        return (1 - E2) * (s / (1 - es * es) - (1 / (2 * E)) * Math.log((1 - es) / (1 + es)));
    }

    const WGS84_QP = wgs84Q(Math.PI / 2);

    function wgs84PhiFromQ(q) {
        if (Math.abs(q) > WGS84_QP + 1e-9) {
            return NaN;
        }
        if (Math.abs(q) >= WGS84_QP - 1e-12) {
            return q >= 0 ? Math.PI / 2 : -Math.PI / 2;
        }
        let phi = Math.asin(clamp(q / 2, -1, 1));
        for (let k = 0; k < 12; k++) {
            const s = Math.sin(phi);
            const c = Math.cos(phi);
            if (c < 1e-12) {
                break;
            }
            const o = 1 - E2 * s * s;
            const es = E * s;
            const dphi = (o * o / (2 * c)) * (q / (1 - E2) - s / o + (1 / (2 * E)) * Math.log((1 - es) / (1 + es)));
            phi += dphi;
            if (Math.abs(dphi) < 1e-12) {
                break;
            }
        }
        return phi;
    }

    // Dimensionless meridional arc M(phi) / a on WGS84
    const TM_C0 = 1 - E2 / 4 - 3 * E2 * E2 / 64 - 5 * E2 * E2 * E2 / 256;
    const TM_C2 = 3 * E2 / 8 + 3 * E2 * E2 / 32 + 45 * E2 * E2 * E2 / 1024;
    const TM_C4 = 15 * E2 * E2 / 256 + 45 * E2 * E2 * E2 / 1024;
    const TM_C6 = 35 * E2 * E2 * E2 / 3072;
    const TM_E1 = (1 - Math.sqrt(1 - E2)) / (1 + Math.sqrt(1 - E2));

    function wgs84MeridionalArc(phi) {
        return TM_C0 * phi - TM_C2 * Math.sin(2 * phi) + TM_C4 * Math.sin(4 * phi) - TM_C6 * Math.sin(6 * phi);
    }

    // Robinson lookup tables (0..90 deg every 5 deg)
    const ROB_PLEN = [
        1.0000, 0.9986, 0.9954, 0.9900, 0.9822, 0.9730, 0.9600, 0.9427, 0.9216, 0.8962,
        0.8679, 0.8350, 0.7986, 0.7597, 0.7186, 0.6732, 0.6213, 0.5722, 0.5322
    ];
    const ROB_PDFE = [
        0.0000, 0.0620, 0.1240, 0.1860, 0.2480, 0.3100, 0.3720, 0.4340, 0.4958, 0.5571,
        0.6176, 0.6769, 0.7346, 0.7903, 0.8435, 0.8936, 0.9394, 0.9761, 1.0000
    ];
    const robPlenSpline = makeUniformSpline(ROB_PLEN, 5);
    const robPdfeSpline = makeUniformSpline(ROB_PDFE, 5);
    const ROB_FXC = 0.8487;
    const ROB_FYC = 1.3523;

    // Equal Earth constants (Savric et al. 2018)
    const EE_A1 = 1.340264;
    const EE_A2 = -0.081106;
    const EE_A3 = 0.000893;
    const EE_A4 = 0.003796;
    const EE_M = Math.sqrt(3) / 2;
    const EE_TMAX = Math.PI / 3;
    const EE_YMAX = (function() {
        const t2 = EE_TMAX * EE_TMAX;
        const t6 = t2 * t2 * t2;
        return EE_TMAX * (EE_A1 + EE_A2 * t2 + t6 * (EE_A3 + EE_A4 * t2));
    })();

    // Natural Earth constants (Savric et al. 2011)
    const NE_A0 = 0.8707,
        NE_A1 = -0.131979,
        NE_A2 = -0.013791,
        NE_A3 = 0.003971,
        NE_A4 = -0.001529;
    const NE_B0 = 1.007226,
        NE_B1 = 0.015085,
        NE_B2 = -0.044475,
        NE_B3 = 0.028874,
        NE_B4 = -0.005916;
    const NE_YMAX = (function() {
        const p = Math.PI / 2,
            p2 = p * p,
            p6 = p2 * p2 * p2;
        return p * (NE_B0 + p2 * NE_B1 + p6 * (NE_B2 + p2 * (NE_B3 + p2 * NE_B4)));
    })();

    // ------------------------------------------------------------------ projection implementations

    const IMPL = {};

    // 1. Equirectangular / Plate Carree
    IMPL['equirectangular'] = {
        axisAligned2Pt: true,
        forward(lon, lat, p) {
            if (Math.abs(lat) > 90) {
                return null;
            }
            const lon0 = numParam(p, 'lon0', 0);
            const lat1 = numParam(p, 'lat1', 0);
            const c1 = Math.cos(lat1 * DEG2RAD);
            if (Math.abs(c1) < 1e-6) {
                return null;
            }
            return {
                x: wrapDeltaLon(lon - lon0) * DEG2RAD * c1,
                y: lat * DEG2RAD
            };
        },
        inverse(x, y, p) {
            const lon0 = numParam(p, 'lon0', 0);
            const lat1 = numParam(p, 'lat1', 0);
            const c1 = Math.cos(lat1 * DEG2RAD);
            if (Math.abs(c1) < 1e-6) {
                return null;
            }
            const lat = y * RAD2DEG;
            if (Math.abs(lat) > 90.001) {
                return null;
            }
            const dlon = (x / c1) * RAD2DEG;
            if (Math.abs(dlon) > 180.001) {
                return null;
            }
            return {
                lon: wrapLonDeg(lon0 + dlon),
                lat: clamp(lat, -90, 90)
            };
        }
    };

    // 2. Web Mercator (EPSG:3857, spherical)
    IMPL['web-mercator'] = {
        forward(lon, lat, p) {
            if (Math.abs(lat) >= 89.5) {
                return null;
            }
            const lon0 = numParam(p, 'lon0', 0);
            const phi = lat * DEG2RAD;
            return {
                x: wrapDeltaLon(lon - lon0) * DEG2RAD,
                y: Math.log(Math.tan(Math.PI / 4 + phi / 2))
            };
        },
        inverse(x, y, p) {
            const lon0 = numParam(p, 'lon0', 0);
            const dlon = x * RAD2DEG;
            if (Math.abs(dlon) > 180.001) {
                return null;
            }
            const phi = 2 * Math.atan(Math.exp(y)) - Math.PI / 2;
            return {
                lon: wrapLonDeg(lon0 + dlon),
                lat: phi * RAD2DEG
            };
        }
    };

    // 3. Mercator (EPSG:3395, WGS84 ellipsoidal)
    IMPL['mercator'] = {
        forward(lon, lat, p) {
            if (Math.abs(lat) >= 89.5) {
                return null;
            }
            const lon0 = numParam(p, 'lon0', 0);
            const phi = lat * DEG2RAD;
            const t = wgs84T(phi);
            if (!(t > 0)) {
                return null;
            }
            return {
                x: wrapDeltaLon(lon - lon0) * DEG2RAD,
                y: -Math.log(t)
            };
        },
        inverse(x, y, p) {
            const lon0 = numParam(p, 'lon0', 0);
            const dlon = x * RAD2DEG;
            if (Math.abs(dlon) > 180.001) {
                return null;
            }
            const phi = wgs84PhiFromT(Math.exp(-y));
            return {
                lon: wrapLonDeg(lon0 + dlon),
                lat: phi * RAD2DEG
            };
        }
    };

    // 4. Transverse Mercator / UTM (WGS84 ellipsoidal)
    function utmCentralMeridian(p) {
        if (p != null && p.lon0 !== undefined && p.lon0 !== '' && p.lon0 !== null && Number.isFinite(parseFloat(p.lon0))) {
            return parseFloat(p.lon0);
        }
        const zone = numParam(p, 'utmZone', 31);
        return (clamp(Math.round(zone), 1, 60) - 1) * 6 - 180 + 3;
    }

    IMPL['utm'] = {
        forward(lon, lat, p) {
            if (Math.abs(lat) > 89.99) {
                return null;
            }
            const lon0 = utmCentralMeridian(p);
            const lat0 = numParam(p, 'lat0', 0);
            const dlonDeg = wrapDeltaLon(lon - lon0);
            if (Math.abs(dlonDeg) > 65) {
                return null;
            }
            const dlon = dlonDeg * DEG2RAD;
            const phi = lat * DEG2RAD;
            const phi0 = lat0 * DEG2RAD;
            const sinP = Math.sin(phi),
                cosP = Math.cos(phi),
                tanP = Math.tan(phi);
            const N = 1 / Math.sqrt(1 - E2 * sinP * sinP);
            const T = tanP * tanP;
            const C = EP2 * cosP * cosP;
            const A = dlon * cosP;
            const A2 = A * A,
                A3 = A2 * A,
                A4 = A2 * A2,
                A5 = A4 * A,
                A6 = A4 * A2;
            const M = wgs84MeridionalArc(phi);
            const M0 = wgs84MeridionalArc(phi0);
            const x = N * (A + (1 - T + C) * A3 / 6 + (5 - 18 * T + T * T + 72 * C - 58 * EP2) * A5 / 120);
            const y = (M - M0) + N * tanP * (A2 / 2 + (5 - T + 9 * C + 4 * C * C) * A4 / 24 +
                (61 - 58 * T + T * T + 600 * C - 330 * EP2) * A6 / 720);
            return {
                x: x,
                y: y
            };
        },
        inverse(x, y, p) {
            const lon0 = utmCentralMeridian(p);
            const lat0 = numParam(p, 'lat0', 0);
            const M = wgs84MeridionalArc(lat0 * DEG2RAD) + y;
            const mu = M / TM_C0;
            const e1 = TM_E1,
                e12 = e1 * e1,
                e13 = e12 * e1,
                e14 = e12 * e12;
            const phi1 = mu + (3 * e1 / 2 - 27 * e13 / 32) * Math.sin(2 * mu) +
                (21 * e12 / 16 - 55 * e14 / 32) * Math.sin(4 * mu) +
                (151 * e13 / 96) * Math.sin(6 * mu) +
                (1097 * e14 / 512) * Math.sin(8 * mu);
            if (Math.abs(phi1) >= Math.PI / 2 - 1e-6) {
                return {
                    lon: lon0,
                    lat: phi1 >= 0 ? 90 : -90
                };
            }
            const sin1 = Math.sin(phi1),
                cos1 = Math.cos(phi1),
                tan1 = Math.tan(phi1);
            const C1 = EP2 * cos1 * cos1;
            const T1 = tan1 * tan1;
            const o1 = 1 - E2 * sin1 * sin1;
            const N1 = 1 / Math.sqrt(o1);
            const R1 = (1 - E2) / Math.pow(o1, 1.5);
            const D = x / N1;
            const D2 = D * D,
                D3 = D2 * D,
                D4 = D2 * D2,
                D5 = D4 * D,
                D6 = D4 * D2;
            const phi = phi1 - (N1 * tan1 / R1) * (D2 / 2 -
                (5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * EP2) * D4 / 24 +
                (61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * EP2 - 3 * C1 * C1) * D6 / 720);
            const dlon = (D - (1 + 2 * T1 + C1) * D3 / 6 +
                (5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * EP2 + 24 * T1 * T1) * D5 / 120) / cos1;
            if (!Number.isFinite(phi) || !Number.isFinite(dlon) || Math.abs(phi) > Math.PI / 2 + 1e-4) {
                return null;
            }
            return {
                lon: wrapLonDeg(lon0 + dlon * RAD2DEG),
                lat: clamp(phi * RAD2DEG, -90, 90)
            };
        }
    };

    // 5. Lambert Conformal Conic (WGS84 ellipsoidal)
    function lccConstants(p) {
        const lon0 = numParam(p, 'lon0', -96);
        const lat1 = clamp(numParam(p, 'lat1', 33), -89, 89);
        const lat2 = clamp(numParam(p, 'lat2', 45), -89, 89);
        const lat0 = clamp(numParam(p, 'lat0', (lat1 + lat2) / 2), -89, 89);
        if (Math.abs(lat1 + lat2) < 1e-5) {
            return {
                cylindrical: true,
                lon0: lon0
            };
        }
        const phi1 = lat1 * DEG2RAD,
            phi2 = lat2 * DEG2RAD,
            phi0 = lat0 * DEG2RAD;
        const m1 = wgs84M(phi1),
            m2 = wgs84M(phi2);
        const t1 = wgs84T(phi1),
            t2 = wgs84T(phi2),
            t0 = wgs84T(phi0);
        const n = Math.abs(lat1 - lat2) < 1e-5 ? Math.sin(phi1) :
            (Math.log(m1) - Math.log(m2)) / (Math.log(t1) - Math.log(t2));
        if (Math.abs(n) < 1e-8) {
            return {
                cylindrical: true,
                lon0: lon0
            };
        }
        const F = m1 / (n * Math.pow(t1, n));
        const rho0 = F * Math.pow(t0, n);
        return {
            cylindrical: false,
            lon0: lon0,
            n: n,
            F: F,
            rho0: rho0
        };
    }

    IMPL['lcc'] = {
        forward(lon, lat, p) {
            const c = lccConstants(p);
            if (c.cylindrical) {
                return IMPL['mercator'].forward(lon, lat, {
                    lon0: c.lon0
                });
            }
            if ((c.n > 0 && lat <= -89.5) || (c.n < 0 && lat >= 89.5)) {
                return null;
            }
            const phi = clamp(lat, -89.9999, 89.9999) * DEG2RAD;
            const t = wgs84T(phi);
            const rho = c.F * Math.pow(t, c.n);
            const theta = c.n * wrapDeltaLon(lon - c.lon0) * DEG2RAD;
            return {
                x: rho * Math.sin(theta),
                y: c.rho0 - rho * Math.cos(theta)
            };
        },
        inverse(x, y, p) {
            const c = lccConstants(p);
            if (c.cylindrical) {
                return IMPL['mercator'].inverse(x, y, {
                    lon0: c.lon0
                });
            }
            const s = c.n >= 0 ? 1 : -1;
            const dx = x,
                dy = c.rho0 - y;
            const rho = s * Math.hypot(dx, dy);
            if (Math.abs(rho) < 1e-12) {
                return {
                    lon: c.lon0,
                    lat: s > 0 ? 90 : -90
                };
            }
            const theta = Math.atan2(s * dx, s * dy);
            const dlon = (theta / c.n) * RAD2DEG;
            if (Math.abs(dlon) > 180.001) {
                return null;
            }
            const ratio = rho / c.F;
            if (!(ratio > 0)) {
                return null;
            }
            const t = Math.pow(ratio, 1 / c.n);
            const phi = wgs84PhiFromT(t);
            return {
                lon: wrapLonDeg(c.lon0 + dlon),
                lat: clamp(phi * RAD2DEG, -90, 90)
            };
        }
    };

    // 6. Albers Equal-Area Conic (WGS84 ellipsoidal)
    function albersConstants(p) {
        const lon0 = numParam(p, 'lon0', -96);
        const lat1 = clamp(numParam(p, 'lat1', 29.5), -89, 89);
        const lat2 = clamp(numParam(p, 'lat2', 45.5), -89, 89);
        const lat0 = clamp(numParam(p, 'lat0', (lat1 + lat2) / 2), -89, 89);
        if (Math.abs(lat1 + lat2) < 1e-5) {
            return {
                cylindrical: true,
                lon0: lon0,
                lat1: Math.abs(lat1)
            };
        }
        const phi1 = lat1 * DEG2RAD,
            phi2 = lat2 * DEG2RAD,
            phi0 = lat0 * DEG2RAD;
        const m1 = wgs84M(phi1),
            m2 = wgs84M(phi2);
        const q1 = wgs84Q(phi1),
            q2 = wgs84Q(phi2),
            q0 = wgs84Q(phi0);
        const n = Math.abs(lat1 - lat2) < 1e-5 ? Math.sin(phi1) :
            (m1 * m1 - m2 * m2) / (q2 - q1);
        if (Math.abs(n) < 1e-8) {
            return {
                cylindrical: true,
                lon0: lon0,
                lat1: Math.abs(lat1)
            };
        }
        const C = m1 * m1 + n * q1;
        const rho0 = Math.sqrt(Math.max(0, C - n * q0)) / n;
        return {
            cylindrical: false,
            lon0: lon0,
            n: n,
            C: C,
            rho0: rho0
        };
    }

    IMPL['albers'] = {
        forward(lon, lat, p) {
            const c = albersConstants(p);
            if (c.cylindrical) {
                return IMPL['cylindrical-equal-area'].forward(lon, lat, {
                    lon0: c.lon0,
                    lat1: c.lat1
                });
            }
            const phi = clamp(lat, -90, 90) * DEG2RAD;
            const arg = c.C - c.n * wgs84Q(phi);
            if (arg < -1e-12) {
                return null;
            }
            const rho = Math.sqrt(Math.max(0, arg)) / c.n;
            const theta = c.n * wrapDeltaLon(lon - c.lon0) * DEG2RAD;
            return {
                x: rho * Math.sin(theta),
                y: c.rho0 - rho * Math.cos(theta)
            };
        },
        inverse(x, y, p) {
            const c = albersConstants(p);
            if (c.cylindrical) {
                return IMPL['cylindrical-equal-area'].inverse(x, y, {
                    lon0: c.lon0,
                    lat1: c.lat1
                });
            }
            const s = c.n >= 0 ? 1 : -1;
            const dx = x,
                dy = c.rho0 - y;
            const rhoAbs = Math.hypot(dx, dy);
            const theta = Math.atan2(s * dx, s * dy);
            const dlon = (theta / c.n) * RAD2DEG;
            if (Math.abs(dlon) > 180.001) {
                return null;
            }
            const q = (c.C - (rhoAbs * c.n) * (rhoAbs * c.n)) / c.n;
            const phi = wgs84PhiFromQ(q);
            if (!Number.isFinite(phi)) {
                return null;
            }
            return {
                lon: wrapLonDeg(c.lon0 + dlon),
                lat: clamp(phi * RAD2DEG, -90, 90)
            };
        }
    };

    // 7. Robinson
    IMPL['robinson'] = {
        forward(lon, lat, p) {
            if (Math.abs(lat) > 90) {
                return null;
            }
            const lon0 = numParam(p, 'lon0', 0);
            const alat = Math.abs(lat);
            const dlon = wrapDeltaLon(lon - lon0) * DEG2RAD;
            return {
                x: ROB_FXC * robPlenSpline.eval(alat) * dlon,
                y: (lat < 0 ? -1 : 1) * ROB_FYC * robPdfeSpline.eval(alat)
            };
        },
        inverse(x, y, p) {
            const lon0 = numParam(p, 'lon0', 0);
            const ay = Math.abs(y) / ROB_FYC;
            if (ay > 1.0001) {
                return null;
            }
            const target = clamp(ay, 0, 1);
            let alat = target * 90;
            for (let k = 0; k < 15; k++) {
                const f = robPdfeSpline.eval(alat) - target;
                const df = robPdfeSpline.deriv(alat);
                if (Math.abs(df) < 1e-12) {
                    break;
                }
                const step = f / df;
                alat = clamp(alat - step, 0, 90);
                if (Math.abs(step) < 1e-10) {
                    break;
                }
            }
            const plen = robPlenSpline.eval(alat);
            const dlon = (x / (ROB_FXC * plen)) * RAD2DEG;
            if (Math.abs(dlon) > 180.001) {
                return null;
            }
            return {
                lon: wrapLonDeg(lon0 + dlon),
                lat: (y < 0 ? -1 : 1) * alat
            };
        }
    };

    // 8. Mollweide
    IMPL['mollweide'] = {
        forward(lon, lat, p) {
            if (Math.abs(lat) > 90) {
                return null;
            }
            const lon0 = numParam(p, 'lon0', 0);
            const phi = lat * DEG2RAD;
            const dlon = wrapDeltaLon(lon - lon0) * DEG2RAD;
            let theta;
            if (Math.abs(lat) >= 90 - 1e-9) {
                theta = lat >= 0 ? Math.PI / 2 : -Math.PI / 2;
            } else {
                const target = Math.PI * Math.sin(phi);
                theta = phi;
                for (let k = 0; k < 15; k++) {
                    const f = 2 * theta + Math.sin(2 * theta) - target;
                    const df = 2 + 2 * Math.cos(2 * theta);
                    if (Math.abs(df) < 1e-12) {
                        break;
                    }
                    const d = f / df;
                    theta -= d;
                    if (Math.abs(d) < 1e-12) {
                        break;
                    }
                }
            }
            return {
                x: (2 * Math.SQRT2 / Math.PI) * dlon * Math.cos(theta),
                y: Math.SQRT2 * Math.sin(theta)
            };
        },
        inverse(x, y, p) {
            const lon0 = numParam(p, 'lon0', 0);
            const st = y / Math.SQRT2;
            if (Math.abs(st) > 1.00001) {
                return null;
            }
            const theta = Math.asin(clamp(st, -1, 1));
            const ct = Math.cos(theta);
            const dlon = ct < 1e-10 ? 0 : (Math.PI * x / (2 * Math.SQRT2 * ct)) * RAD2DEG;
            if (Math.abs(dlon) > 180.001) {
                return null;
            }
            const sp = (2 * theta + Math.sin(2 * theta)) / Math.PI;
            if (Math.abs(sp) > 1.00001) {
                return null;
            }
            return {
                lon: wrapLonDeg(lon0 + dlon),
                lat: Math.asin(clamp(sp, -1, 1)) * RAD2DEG
            };
        }
    };

    // 9. Equal Earth
    IMPL['equal-earth'] = {
        forward(lon, lat, p) {
            if (Math.abs(lat) > 90) {
                return null;
            }
            const lon0 = numParam(p, 'lon0', 0);
            const dlon = wrapDeltaLon(lon - lon0) * DEG2RAD;
            const theta = Math.asin(clamp(EE_M * Math.sin(lat * DEG2RAD), -1, 1));
            const t2 = theta * theta,
                t6 = t2 * t2 * t2;
            const denom = EE_A1 + 3 * EE_A2 * t2 + t6 * (7 * EE_A3 + 9 * EE_A4 * t2);
            return {
                x: (2 * Math.sqrt(3) * dlon * Math.cos(theta)) / (3 * denom),
                y: theta * (EE_A1 + EE_A2 * t2 + t6 * (EE_A3 + EE_A4 * t2))
            };
        },
        inverse(x, y, p) {
            const lon0 = numParam(p, 'lon0', 0);
            if (Math.abs(y) > EE_YMAX + 1e-4) {
                return null;
            }
            const yc = clamp(y, -EE_YMAX, EE_YMAX);
            let theta = yc / EE_A1;
            let deriv = EE_A1;
            for (let k = 0; k < 15; k++) {
                const t2 = theta * theta,
                    t6 = t2 * t2 * t2;
                const f = theta * (EE_A1 + EE_A2 * t2 + t6 * (EE_A3 + EE_A4 * t2)) - yc;
                deriv = EE_A1 + 3 * EE_A2 * t2 + t6 * (7 * EE_A3 + 9 * EE_A4 * t2);
                const d = f / deriv;
                theta -= d;
                if (Math.abs(d) < 1e-12) {
                    break;
                }
            }
            const t2 = theta * theta,
                t6 = t2 * t2 * t2;
            deriv = EE_A1 + 3 * EE_A2 * t2 + t6 * (7 * EE_A3 + 9 * EE_A4 * t2);
            const sp = Math.sin(theta) / EE_M;
            if (Math.abs(sp) > 1.0001) {
                return null;
            }
            const dlon = ((3 * x * deriv) / (2 * Math.sqrt(3) * Math.cos(theta))) * RAD2DEG;
            if (Math.abs(dlon) > 180.001) {
                return null;
            }
            return {
                lon: wrapLonDeg(lon0 + dlon),
                lat: Math.asin(clamp(sp, -1, 1)) * RAD2DEG
            };
        }
    };

    // 10. Winkel Tripel
    function wintriForwardRad(dlon, phi, cosphi1) {
        const cosP = Math.cos(phi);
        const halfL = dlon / 2;
        const alpha = Math.acos(clamp(cosP * Math.cos(halfL), -1, 1));
        const invSinc = alpha < 1e-10 ? 1 : alpha / Math.sin(alpha);
        return {
            x: 0.5 * (dlon * cosphi1 + 2 * cosP * Math.sin(halfL) * invSinc),
            y: 0.5 * (phi + Math.sin(phi) * invSinc)
        };
    }

    IMPL['winkel-tripel'] = {
        forward(lon, lat, p) {
            if (Math.abs(lat) > 90) {
                return null;
            }
            const lon0 = numParam(p, 'lon0', 0);
            const lat1 = numParam(p, 'lat1', Math.acos(2 / Math.PI) * RAD2DEG);
            const cosphi1 = Math.cos(lat1 * DEG2RAD);
            return wintriForwardRad(wrapDeltaLon(lon - lon0) * DEG2RAD, lat * DEG2RAD, cosphi1);
        },
        inverse(x, y, p) {
            const lon0 = numParam(p, 'lon0', 0);
            const lat1 = numParam(p, 'lat1', Math.acos(2 / Math.PI) * RAD2DEG);
            const cosphi1 = Math.cos(lat1 * DEG2RAD);
            if (Math.abs(y) > Math.PI / 2 + 1e-3 || Math.abs(x) > Math.PI + 1) {
                return null;
            }
            let phi = clamp(y, -Math.PI / 2 + 1e-6, Math.PI / 2 - 1e-6);
            let l = clamp(x / Math.max(0.2, 0.5 * (cosphi1 + Math.cos(phi))), -Math.PI, Math.PI);
            const eps = 1e-7;
            for (let k = 0; k < 25; k++) {
                const f0 = wintriForwardRad(l, phi, cosphi1);
                const ex = f0.x - x,
                    ey = f0.y - y;
                if (Math.hypot(ex, ey) < 1e-11) {
                    break;
                }
                const fl = wintriForwardRad(l + eps, phi, cosphi1);
                const fp = wintriForwardRad(l, phi + eps, cosphi1);
                const j00 = (fl.x - f0.x) / eps,
                    j01 = (fp.x - f0.x) / eps;
                const j10 = (fl.y - f0.y) / eps,
                    j11 = (fp.y - f0.y) / eps;
                const det = j00 * j11 - j01 * j10;
                if (Math.abs(det) < 1e-14) {
                    break;
                }
                const dl = (j11 * ex - j01 * ey) / det;
                const dp = (-j10 * ex + j00 * ey) / det;
                l = clamp(l - dl, -Math.PI - 0.05, Math.PI + 0.05);
                phi = clamp(phi - dp, -Math.PI / 2, Math.PI / 2);
                if (Math.hypot(dl, dp) < 1e-11) {
                    break;
                }
            }
            const chk = wintriForwardRad(l, phi, cosphi1);
            if (Math.hypot(chk.x - x, chk.y - y) > 1e-4 || Math.abs(l) > Math.PI + 1e-4) {
                return null;
            }
            return {
                lon: wrapLonDeg(lon0 + l * RAD2DEG),
                lat: clamp(phi * RAD2DEG, -90, 90)
            };
        }
    };

    // 11. Natural Earth
    IMPL['natural-earth'] = {
        forward(lon, lat, p) {
            if (Math.abs(lat) > 90) {
                return null;
            }
            const lon0 = numParam(p, 'lon0', 0);
            const phi = lat * DEG2RAD;
            const dlon = wrapDeltaLon(lon - lon0) * DEG2RAD;
            const p2 = phi * phi,
                p4 = p2 * p2,
                p6 = p4 * p2,
                p10 = p6 * p4;
            const l = NE_A0 + p2 * (NE_A1 + p2 * NE_A2) + p10 * (NE_A3 + p2 * NE_A4);
            const d = NE_B0 + p2 * NE_B1 + p6 * (NE_B2 + p2 * (NE_B3 + p2 * NE_B4));
            return {
                x: l * dlon,
                y: d * phi
            };
        },
        inverse(x, y, p) {
            const lon0 = numParam(p, 'lon0', 0);
            if (Math.abs(y) > NE_YMAX + 1e-4) {
                return null;
            }
            const yc = clamp(y, -NE_YMAX, NE_YMAX);
            let phi = clamp(yc, -Math.PI / 2, Math.PI / 2);
            for (let k = 0; k < 15; k++) {
                const p2 = phi * phi,
                    p6 = p2 * p2 * p2;
                const f = phi * (NE_B0 + p2 * NE_B1 + p6 * (NE_B2 + p2 * (NE_B3 + p2 * NE_B4))) - yc;
                const df = NE_B0 + 3 * p2 * NE_B1 + p6 * (7 * NE_B2 + p2 * (9 * NE_B3 + 11 * p2 * NE_B4));
                const step = f / df;
                phi = clamp(phi - step, -Math.PI / 2, Math.PI / 2);
                if (Math.abs(step) < 1e-12) {
                    break;
                }
            }
            const p2 = phi * phi,
                p4 = p2 * p2,
                p10 = p4 * p4 * p2;
            const l = NE_A0 + p2 * (NE_A1 + p2 * NE_A2) + p10 * (NE_A3 + p2 * NE_A4);
            const dlon = (x / l) * RAD2DEG;
            if (Math.abs(dlon) > 180.001) {
                return null;
            }
            return {
                lon: wrapLonDeg(lon0 + dlon),
                lat: clamp(phi * RAD2DEG, -90, 90)
            };
        }
    };

    // 12. Sinusoidal
    IMPL['sinusoidal'] = {
        forward(lon, lat, p) {
            if (Math.abs(lat) > 90) {
                return null;
            }
            const lon0 = numParam(p, 'lon0', 0);
            const phi = lat * DEG2RAD;
            return {
                x: wrapDeltaLon(lon - lon0) * DEG2RAD * Math.cos(phi),
                y: phi
            };
        },
        inverse(x, y, p) {
            const lon0 = numParam(p, 'lon0', 0);
            if (Math.abs(y) > Math.PI / 2 + 1e-5) {
                return null;
            }
            const phi = clamp(y, -Math.PI / 2, Math.PI / 2);
            const cp = Math.cos(phi);
            const dlon = cp < 1e-10 ? 0 : (x / cp) * RAD2DEG;
            if (Math.abs(dlon) > 180.001) {
                return null;
            }
            return {
                lon: wrapLonDeg(lon0 + dlon),
                lat: phi * RAD2DEG
            };
        }
    };

    // 13. Polar Stereographic (WGS84 ellipsoidal, North / South)
    IMPL['polar-stereographic'] = {
        forward(lon, lat, p) {
            const south = p != null && p.hemisphere === 'south';
            const lon0 = numParam(p, 'lon0', 0);
            if ((!south && lat <= -85) || (south && lat >= 85)) {
                return null;
            }
            const phi = (south ? -lat : lat) * DEG2RAD;
            const dlon = wrapDeltaLon(lon - lon0) * DEG2RAD;
            const rho = 2 * wgs84T(phi);
            return {
                x: rho * Math.sin(dlon),
                y: (south ? 1 : -1) * rho * Math.cos(dlon)
            };
        },
        inverse(x, y, p) {
            const south = p != null && p.hemisphere === 'south';
            const lon0 = numParam(p, 'lon0', 0);
            const rho = Math.hypot(x, y);
            const phiAbs = wgs84PhiFromT(rho / 2);
            const dlon = Math.atan2(x, south ? y : -y) * RAD2DEG;
            return {
                lon: wrapLonDeg(lon0 + dlon),
                lat: clamp((south ? -1 : 1) * phiAbs * RAD2DEG, -90, 90)
            };
        }
    };

    // 14. Lambert Azimuthal Equal-Area (LAEA)
    IMPL['laea'] = {
        forward(lon, lat, p) {
            const lon0 = numParam(p, 'lon0', 0);
            const lat0 = clamp(numParam(p, 'lat0', 0), -90, 90);
            const phi = lat * DEG2RAD,
                phi0 = lat0 * DEG2RAD;
            const dlon = wrapDeltaLon(lon - lon0) * DEG2RAD;
            const sp = Math.sin(phi),
                cp = Math.cos(phi);
            const sp0 = Math.sin(phi0),
                cp0 = Math.cos(phi0);
            const denom = 1 + sp0 * sp + cp0 * cp * Math.cos(dlon);
            if (denom < 1e-8) {
                return null;
            }
            const k = Math.sqrt(2 / denom);
            return {
                x: k * cp * Math.sin(dlon),
                y: k * (cp0 * sp - sp0 * cp * Math.cos(dlon))
            };
        },
        inverse(x, y, p) {
            const lon0 = numParam(p, 'lon0', 0);
            const lat0 = clamp(numParam(p, 'lat0', 0), -90, 90);
            const rho = Math.hypot(x, y);
            if (rho > 2 + 1e-5) {
                return null;
            }
            if (rho < 1e-12) {
                return {
                    lon: lon0,
                    lat: lat0
                };
            }
            const phi0 = lat0 * DEG2RAD;
            const sp0 = Math.sin(phi0),
                cp0 = Math.cos(phi0);
            const c = 2 * Math.asin(clamp(rho / 2, -1, 1));
            const sc = Math.sin(c),
                cc = Math.cos(c);
            const phi = Math.asin(clamp(cc * sp0 + (y * sc * cp0) / rho, -1, 1));
            const dlon = Math.atan2(x * sc, rho * cp0 * cc - y * sp0 * sc);
            return {
                lon: wrapLonDeg(lon0 + dlon * RAD2DEG),
                lat: clamp(phi * RAD2DEG, -90, 90)
            };
        }
    };

    // 15. Orthographic (Globe View)
    IMPL['orthographic'] = {
        forward(lon, lat, p) {
            const lon0 = numParam(p, 'lon0', 0);
            const lat0 = clamp(numParam(p, 'lat0', 0), -90, 90);
            const phi = lat * DEG2RAD,
                phi0 = lat0 * DEG2RAD;
            const dlon = wrapDeltaLon(lon - lon0) * DEG2RAD;
            const sp = Math.sin(phi),
                cp = Math.cos(phi);
            const sp0 = Math.sin(phi0),
                cp0 = Math.cos(phi0);
            const cosc = sp0 * sp + cp0 * cp * Math.cos(dlon);
            if (cosc < -1e-6) {
                return null;
            }
            return {
                x: cp * Math.sin(dlon),
                y: cp0 * sp - sp0 * cp * Math.cos(dlon)
            };
        },
        inverse(x, y, p) {
            const lon0 = numParam(p, 'lon0', 0);
            const lat0 = clamp(numParam(p, 'lat0', 0), -90, 90);
            const rho = Math.hypot(x, y);
            if (rho > 1 + 1e-5) {
                return null;
            }
            if (rho < 1e-12) {
                return {
                    lon: lon0,
                    lat: lat0
                };
            }
            const phi0 = lat0 * DEG2RAD;
            const sp0 = Math.sin(phi0),
                cp0 = Math.cos(phi0);
            const c = Math.asin(clamp(rho, -1, 1));
            const sc = Math.sin(c),
                cc = Math.cos(c);
            const phi = Math.asin(clamp(cc * sp0 + (y * sc * cp0) / rho, -1, 1));
            const dlon = Math.atan2(x * sc, rho * cp0 * cc - y * sp0 * sc);
            return {
                lon: wrapLonDeg(lon0 + dlon * RAD2DEG),
                lat: clamp(phi * RAD2DEG, -90, 90)
            };
        }
    };

    // 16. Azimuthal Equidistant
    IMPL['azimuthal-equidistant'] = {
        forward(lon, lat, p) {
            const lon0 = numParam(p, 'lon0', 0);
            const lat0 = clamp(numParam(p, 'lat0', 90), -90, 90);
            const phi = lat * DEG2RAD,
                phi0 = lat0 * DEG2RAD;
            const dlon = wrapDeltaLon(lon - lon0) * DEG2RAD;
            const sp = Math.sin(phi),
                cp = Math.cos(phi);
            const sp0 = Math.sin(phi0),
                cp0 = Math.cos(phi0);
            const cosc = clamp(sp0 * sp + cp0 * cp * Math.cos(dlon), -1, 1);
            const c = Math.acos(cosc);
            if (c > Math.PI - 1e-5) {
                return null;
            }
            const k = c < 1e-10 ? 1 : c / Math.sin(c);
            return {
                x: k * cp * Math.sin(dlon),
                y: k * (cp0 * sp - sp0 * cp * Math.cos(dlon))
            };
        },
        inverse(x, y, p) {
            const lon0 = numParam(p, 'lon0', 0);
            const lat0 = clamp(numParam(p, 'lat0', 90), -90, 90);
            const rho = Math.hypot(x, y);
            if (rho > Math.PI + 1e-5) {
                return null;
            }
            if (rho < 1e-12) {
                return {
                    lon: lon0,
                    lat: lat0
                };
            }
            const phi0 = lat0 * DEG2RAD;
            const sp0 = Math.sin(phi0),
                cp0 = Math.cos(phi0);
            const c = rho;
            const sc = Math.sin(c),
                cc = Math.cos(c);
            const phi = Math.asin(clamp(cc * sp0 + (y * sc * cp0) / rho, -1, 1));
            const dlon = Math.atan2(x * sc, rho * cp0 * cc - y * sp0 * sc);
            return {
                lon: wrapLonDeg(lon0 + dlon * RAD2DEG),
                lat: clamp(phi * RAD2DEG, -90, 90)
            };
        }
    };

    // 17. Cylindrical Equal-Area (Lambert / Behrmann / Gall-Peters)
    IMPL['cylindrical-equal-area'] = {
        axisAligned2Pt: true,
        forward(lon, lat, p) {
            if (Math.abs(lat) > 90) {
                return null;
            }
            const lon0 = numParam(p, 'lon0', 0);
            const lat1 = clamp(numParam(p, 'lat1', 30), -85, 85);
            const c1 = Math.cos(lat1 * DEG2RAD);
            return {
                x: wrapDeltaLon(lon - lon0) * DEG2RAD * c1,
                y: Math.sin(lat * DEG2RAD) / c1
            };
        },
        inverse(x, y, p) {
            const lon0 = numParam(p, 'lon0', 0);
            const lat1 = clamp(numParam(p, 'lat1', 30), -85, 85);
            const c1 = Math.cos(lat1 * DEG2RAD);
            const sp = y * c1;
            if (Math.abs(sp) > 1.00001) {
                return null;
            }
            const dlon = (x / c1) * RAD2DEG;
            if (Math.abs(dlon) > 180.001) {
                return null;
            }
            return {
                lon: wrapLonDeg(lon0 + dlon),
                lat: Math.asin(clamp(sp, -1, 1)) * RAD2DEG
            };
        }
    };

    // 18. Oblique Mercator (3D rotated great-circle Mercator)
    function obliqueFrame(p) {
        const lon0 = numParam(p, 'lon0', 0) * DEG2RAD;
        const lat0 = clamp(numParam(p, 'lat0', 0), -89.9, 89.9) * DEG2RAD;
        const az = numParam(p, 'azimuth', 45) * DEG2RAD;
        const cl = Math.cos(lon0),
            sl = Math.sin(lon0);
        const cp = Math.cos(lat0),
            sp = Math.sin(lat0);
        const c = [cp * cl, cp * sl, sp];
        const e = [-sl, cl, 0];
        const n = [-sp * cl, -sp * sl, cp];
        const sa = Math.sin(az),
            ca = Math.cos(az);
        const u = [sa * e[0] + ca * n[0], sa * e[1] + ca * n[1], sa * e[2] + ca * n[2]];
        // v = c x u (right-handed cross-track north pole)
        const v = [
            c[1] * u[2] - c[2] * u[1],
            c[2] * u[0] - c[0] * u[2],
            c[0] * u[1] - c[1] * u[0]
        ];
        return {
            c: c,
            u: u,
            v: v
        };
    }

    IMPL['oblique-mercator'] = {
        forward(lon, lat, p) {
            const f = obliqueFrame(p);
            const phi = lat * DEG2RAD,
                lam = lon * DEG2RAD;
            const px = Math.cos(phi) * Math.cos(lam);
            const py = Math.cos(phi) * Math.sin(lam);
            const pz = Math.sin(phi);
            const dc = px * f.c[0] + py * f.c[1] + pz * f.c[2];
            const du = px * f.u[0] + py * f.u[1] + pz * f.u[2];
            const dv = px * f.v[0] + py * f.v[1] + pz * f.v[2];
            const ulat = Math.asin(clamp(dv, -1, 1));
            if (Math.abs(ulat) >= 85 * DEG2RAD) {
                return null;
            }
            const ulon = Math.atan2(du, dc);
            return {
                x: ulon,
                y: Math.log(Math.tan(Math.PI / 4 + ulat / 2))
            };
        },
        inverse(x, y, p) {
            const f = obliqueFrame(p);
            if (Math.abs(x) > Math.PI + 1e-4) {
                return null;
            }
            const ulon = x;
            const ulat = 2 * Math.atan(Math.exp(y)) - Math.PI / 2;
            const cu = Math.cos(ulat),
                su = Math.sin(ulat);
            const cl = Math.cos(ulon),
                sl = Math.sin(ulon);
            const px = cu * cl * f.c[0] + cu * sl * f.u[0] + su * f.v[0];
            const py = cu * cl * f.c[1] + cu * sl * f.u[1] + su * f.v[1];
            const pz = cu * cl * f.c[2] + cu * sl * f.u[2] + su * f.v[2];
            return {
                lon: wrapLonDeg(Math.atan2(py, px) * RAD2DEG),
                lat: clamp(Math.asin(clamp(pz, -1, 1)) * RAD2DEG, -90, 90)
            };
        }
    };

    // ------------------------------------------------------------------ projection catalog

    // Metadata for every supported mode (used by MapAxes, the sidebar, and the SVG diagram gallery).
    const CATALOG = [{
        id: 'scale-bar',
        tier: 0,
        minPoints: 2,
        defaultPoints: 2,
        params: []
    }, {
        id: 'equirectangular',
        tier: 1,
        minPoints: 2,
        defaultPoints: 2,
        params: [{
            key: 'lon0',
            type: 'number',
            default: 0,
            min: -180,
            max: 180
        }]
    }, {
        id: 'web-mercator',
        tier: 1,
        minPoints: 2,
        defaultPoints: 2,
        params: [{
            key: 'lon0',
            type: 'number',
            default: 0,
            min: -180,
            max: 180
        }]
    }, {
        id: 'mercator',
        tier: 1,
        minPoints: 2,
        defaultPoints: 2,
        params: [{
            key: 'lon0',
            type: 'number',
            default: 0,
            min: -180,
            max: 180
        }]
    }, {
        id: 'utm',
        tier: 1,
        minPoints: 2,
        defaultPoints: 3,
        params: [{
            key: 'utmZone',
            type: 'number',
            default: 31,
            min: 1,
            max: 60
        }, {
            key: 'lon0',
            type: 'number',
            default: 3,
            min: -180,
            max: 180
        }]
    }, {
        id: 'lcc',
        tier: 1,
        minPoints: 2,
        defaultPoints: 3,
        params: [{
            key: 'lon0',
            type: 'number',
            default: -96,
            min: -180,
            max: 180
        }, {
            key: 'lat1',
            type: 'number',
            default: 33,
            min: -89,
            max: 89
        }, {
            key: 'lat2',
            type: 'number',
            default: 45,
            min: -89,
            max: 89
        }]
    }, {
        id: 'albers',
        tier: 1,
        minPoints: 2,
        defaultPoints: 3,
        params: [{
            key: 'lon0',
            type: 'number',
            default: -96,
            min: -180,
            max: 180
        }, {
            key: 'lat1',
            type: 'number',
            default: 29.5,
            min: -89,
            max: 89
        }, {
            key: 'lat2',
            type: 'number',
            default: 45.5,
            min: -89,
            max: 89
        }]
    }, {
        id: 'robinson',
        tier: 2,
        minPoints: 2,
        defaultPoints: 3,
        params: [{
            key: 'lon0',
            type: 'number',
            default: 0,
            min: -180,
            max: 180
        }]
    }, {
        id: 'mollweide',
        tier: 2,
        minPoints: 2,
        defaultPoints: 3,
        params: [{
            key: 'lon0',
            type: 'number',
            default: 0,
            min: -180,
            max: 180
        }]
    }, {
        id: 'equal-earth',
        tier: 2,
        minPoints: 2,
        defaultPoints: 3,
        params: [{
            key: 'lon0',
            type: 'number',
            default: 0,
            min: -180,
            max: 180
        }]
    }, {
        id: 'winkel-tripel',
        tier: 2,
        minPoints: 2,
        defaultPoints: 3,
        params: [{
            key: 'lon0',
            type: 'number',
            default: 0,
            min: -180,
            max: 180
        }, {
            key: 'lat1',
            type: 'number',
            default: 50.467,
            min: 0,
            max: 89
        }]
    }, {
        id: 'natural-earth',
        tier: 2,
        minPoints: 2,
        defaultPoints: 3,
        params: [{
            key: 'lon0',
            type: 'number',
            default: 0,
            min: -180,
            max: 180
        }]
    }, {
        id: 'sinusoidal',
        tier: 2,
        minPoints: 2,
        defaultPoints: 3,
        params: [{
            key: 'lon0',
            type: 'number',
            default: 0,
            min: -180,
            max: 180
        }]
    }, {
        id: 'polar-stereographic',
        tier: 3,
        minPoints: 2,
        defaultPoints: 3,
        params: [{
            key: 'hemisphere',
            type: 'select',
            default: 'north',
            options: ['north', 'south']
        }, {
            key: 'lon0',
            type: 'number',
            default: 0,
            min: -180,
            max: 180
        }]
    }, {
        id: 'laea',
        tier: 3,
        minPoints: 2,
        defaultPoints: 3,
        params: [{
            key: 'lon0',
            type: 'number',
            default: 10,
            min: -180,
            max: 180
        }, {
            key: 'lat0',
            type: 'number',
            default: 52,
            min: -90,
            max: 90
        }]
    }, {
        id: 'orthographic',
        tier: 3,
        minPoints: 2,
        defaultPoints: 3,
        params: [{
            key: 'lon0',
            type: 'number',
            default: 0,
            min: -180,
            max: 180
        }, {
            key: 'lat0',
            type: 'number',
            default: 20,
            min: -90,
            max: 90
        }]
    }, {
        id: 'azimuthal-equidistant',
        tier: 3,
        minPoints: 2,
        defaultPoints: 3,
        params: [{
            key: 'lon0',
            type: 'number',
            default: 0,
            min: -180,
            max: 180
        }, {
            key: 'lat0',
            type: 'number',
            default: 90,
            min: -90,
            max: 90
        }]
    }, {
        id: 'cylindrical-equal-area',
        tier: 3,
        minPoints: 2,
        defaultPoints: 2,
        params: [{
            key: 'lon0',
            type: 'number',
            default: 0,
            min: -180,
            max: 180
        }, {
            key: 'lat1',
            type: 'number',
            default: 30,
            min: 0,
            max: 85
        }]
    }, {
        id: 'oblique-mercator',
        tier: 3,
        minPoints: 2,
        defaultPoints: 3,
        params: [{
            key: 'lon0',
            type: 'number',
            default: 0,
            min: -180,
            max: 180
        }, {
            key: 'lat0',
            type: 'number',
            default: 0,
            min: -89,
            max: 89
        }, {
            key: 'azimuth',
            type: 'number',
            default: 45,
            min: -180,
            max: 180
        }]
    }, {
        id: 'tps',
        tier: 4,
        minPoints: 4,
        defaultPoints: 4,
        params: []
    }];

    const BY_ID = Object.fromEntries(CATALOG.map(c => [c.id, c]));

    function getMeta(id) {
        return BY_ID[id] || null;
    }

    function list() {
        return CATALOG.slice();
    }

    function defaultParams(id) {
        const meta = getMeta(id);
        const out = {};
        if (meta != null) {
            for (const p of meta.params) {
                out[p.key] = p.default;
            }
        }
        return out;
    }

    function normalizeParams(id, params) {
        const out = defaultParams(id);
        if (params != null) {
            for (const k of Object.keys(out)) {
                if (params[k] !== undefined && params[k] !== null && params[k] !== '') {
                    out[k] = typeof out[k] === 'number' ? parseFloat(params[k]) : params[k];
                }
            }
            // allow optional lat0 on conic projections if supplied
            if ((id === 'lcc' || id === 'albers') && params.lat0 !== undefined && Number.isFinite(parseFloat(params.lat0))) {
                out.lat0 = parseFloat(params.lat0);
            }
        }
        return out;
    }

    function forward(id, lon, lat, params) {
        const impl = IMPL[id];
        if (impl == null || !Number.isFinite(lon) || !Number.isFinite(lat)) {
            return null;
        }
        return impl.forward(lon, lat, params || {});
    }

    function inverse(id, x, y, params) {
        const impl = IMPL[id];
        if (impl == null || !Number.isFinite(x) || !Number.isFinite(y)) {
            return null;
        }
        return impl.inverse(x, y, params || {});
    }

    // Suggest reasonable projection parameters from a set of {lon, lat} points.
    function estimateParams(id, lonLatPoints) {
        const out = defaultParams(id);
        const pts = (lonLatPoints || []).filter(p => Number.isFinite(p.lon) && Number.isFinite(p.lat));
        if (pts.length === 0) {
            return out;
        }
        // Circular mean for longitude so antimeridian crossings average cleanly
        let sc = 0,
            ss = 0,
            sumLat = 0,
            minLat = 90,
            maxLat = -90;
        for (const p of pts) {
            sc += Math.cos(p.lon * DEG2RAD);
            ss += Math.sin(p.lon * DEG2RAD);
            sumLat += p.lat;
            if (p.lat < minLat) minLat = p.lat;
            if (p.lat > maxLat) maxLat = p.lat;
        }
        const meanLon = +(Math.atan2(ss, sc) * RAD2DEG).toFixed(2);
        const meanLat = +(sumLat / pts.length).toFixed(2);

        if ('lon0' in out) {
            out.lon0 = meanLon;
        }
        if (id === 'utm') {
            const zone = clamp(Math.floor((meanLon + 180) / 6) + 1, 1, 60);
            out.utmZone = zone;
            out.lon0 = (zone - 1) * 6 - 180 + 3;
        }
        if ('lat0' in out) {
            out.lat0 = meanLat;
        }
        if (id === 'polar-stereographic') {
            out.hemisphere = meanLat < 0 ? 'south' : 'north';
        }
        if (id === 'lcc' || id === 'albers') {
            const span = maxLat - minLat;
            if (span > 1) {
                // Standard cartographic 1/6 rule for conic standard parallels
                out.lat1 = +(minLat + span / 6).toFixed(2);
                out.lat2 = +(maxLat - span / 6).toFixed(2);
            } else {
                out.lat1 = +clamp(meanLat - 5, -85, 85).toFixed(2);
                out.lat2 = +clamp(meanLat + 5, -85, 85).toFixed(2);
            }
        }
        return out;
    }

    // ------------------------------------------------------------------ coordinate parsing / formatting

    // Parse decimal degrees, cardinal-suffixed/prefixed values, or DMS/DM strings:
    //   -122.4194, 122.42W, 37.77° N, 37°46'30"N, 122d 25m W, S 33° 51.6'
    // axis: 'lon' or 'lat'. Returns decimal degrees or NaN.
    function parseCoordinate(input, axis) {
        if (typeof input === 'number') {
            if (!Number.isFinite(input)) {
                return NaN;
            }
            if (axis === 'lat' && Math.abs(input) > 90) {
                return NaN;
            }
            if (axis === 'lon' && Math.abs(input) > 360) {
                return NaN;
            }
            return axis === 'lon' ? wrapLonDeg(input) : input;
        }
        if (typeof input !== 'string') {
            return NaN;
        }
        let s = input.trim().replace(/\u2212/g, '-');
        if (s === '') {
            return NaN;
        }

        // Extract optional cardinal hemisphere letter
        let hemi = null;
        const mEnd = s.match(/([NSEW])\s*$/i);
        const mStart = s.match(/^\s*([NSEW])\b/i);
        if (mEnd) {
            hemi = mEnd[1].toUpperCase();
            s = s.slice(0, mEnd.index).trim();
        } else if (mStart) {
            hemi = mStart[1].toUpperCase();
            s = s.slice(mStart[0].length).trim();
        }

        if (hemi != null) {
            if (axis === 'lat' && (hemi === 'E' || hemi === 'W')) {
                return NaN;
            }
            if (axis === 'lon' && (hemi === 'N' || hemi === 'S')) {
                return NaN;
            }
        }

        // Sign
        let sign = 1;
        if (s.startsWith('-')) {
            sign = -1;
            s = s.slice(1).trim();
        } else if (s.startsWith('+')) {
            s = s.slice(1).trim();
        }
        if (hemi === 'S' || hemi === 'W') {
            sign = -1;
        } else if (hemi === 'N' || hemi === 'E') {
            sign = 1;
        }

        // Plain decimal (with optional degree symbol)
        const plain = s.replace(/[°ºd]$/i, '').trim();
        if (/^\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(plain)) {
            const val = sign * parseFloat(plain);
            if (axis === 'lat' && Math.abs(val) > 90) {
                return NaN;
            }
            if (axis === 'lon' && Math.abs(val) > 360) {
                return NaN;
            }
            return axis === 'lon' ? wrapLonDeg(val) : val;
        }

        // DMS / DM: 37° 46' 30.5" or 37d 46m 30s or 37 46 30
        const dms = s.match(/^(\d+(?:\.\d+)?)\s*(?:[°ºd]\s*|\s+)(\d+(?:\.\d+)?)\s*(?:['’′m]\s*|\s+)?(?:(\d+(?:\.\d+)?)\s*(?:["”″s])?)?$/i);
        if (!dms) {
            return NaN;
        }
        const deg = parseFloat(dms[1]);
        const min = parseFloat(dms[2]);
        const sec = dms[3] != null ? parseFloat(dms[3]) : 0;
        if (min >= 60 || sec >= 60) {
            return NaN;
        }
        const val = sign * (deg + min / 60 + sec / 3600);
        if (axis === 'lat' && Math.abs(val) > 90) {
            return NaN;
        }
        if (axis === 'lon' && Math.abs(val) > 360) {
            return NaN;
        }
        return axis === 'lon' ? wrapLonDeg(val) : val;
    }

    function formatCoordinate(deg, axis, decimals) {
        if (!Number.isFinite(deg)) {
            return '--';
        }
        const dp = decimals == null ? 4 : decimals;
        const hemi = axis === 'lon' ? (deg < 0 ? 'W' : 'E') : (deg < 0 ? 'S' : 'N');
        return Math.abs(deg).toFixed(dp) + '° ' + hemi;
    }

    // ------------------------------------------------------------------ 2D transform fitters

    // Fit oriented similarity (Y-down image): px = a*u + b*v + tx, py = b*u - a*v + ty
    function fitSimilarity(uv, px) {
        const n = uv.length;
        if (n < 2) {
            return null;
        }
        let su = 0,
            sv = 0,
            sx = 0,
            sy = 0;
        for (let i = 0; i < n; i++) {
            su += uv[i].x;
            sv += uv[i].y;
            sx += px[i].x;
            sy += px[i].y;
        }
        const mu = su / n,
            mv = sv / n,
            mx = sx / n,
            my = sy / n;
        let denom = 0,
            numA = 0,
            numB = 0;
        for (let i = 0; i < n; i++) {
            const du = uv[i].x - mu,
                dv = uv[i].y - mv;
            const dx = px[i].x - mx,
                dy = px[i].y - my;
            denom += du * du + dv * dv;
            numA += du * dx - dv * dy;
            numB += dv * dx + du * dy;
        }
        if (denom < 1e-14) {
            return null;
        }
        const a = numA / denom;
        const b = numB / denom;
        if (a * a + b * b < 1e-14) {
            return null;
        }
        const tx = mx - (a * mu + b * mv);
        const ty = my - (b * mu - a * mv);
        return [a, b, tx, b, -a, ty];
    }

    // Fit axis-aligned north-up scale + offset (2 points with distinct u and v)
    function fitAxisAligned(uv, px) {
        const du = uv[1].x - uv[0].x;
        const dv = uv[1].y - uv[0].y;
        if (Math.abs(du) < 1e-9 || Math.abs(dv) < 1e-9) {
            return null;
        }
        const sx = (px[1].x - px[0].x) / du;
        const sy = (px[1].y - px[0].y) / dv;
        if (Math.abs(sx) < 1e-9 || Math.abs(sy) < 1e-9) {
            return null;
        }
        const tx = px[0].x - sx * uv[0].x;
        const ty = px[0].y - sy * uv[0].y;
        return [sx, 0, tx, 0, sy, ty];
    }

    // Fit 6-DOF affine least-squares (3+ non-collinear points):
    //   px = m0*u + m1*v + m2,  py = m3*u + m4*v + m5
    function fitAffine(uv, px) {
        const n = uv.length;
        if (n < 3) {
            return null;
        }
        const A = [
            [0, 0, 0],
            [0, 0, 0],
            [0, 0, 0]
        ];
        const bx = [0, 0, 0];
        const by = [0, 0, 0];
        for (let i = 0; i < n; i++) {
            const r = [uv[i].x, uv[i].y, 1];
            for (let j = 0; j < 3; j++) {
                bx[j] += r[j] * px[i].x;
                by[j] += r[j] * px[i].y;
                for (let k = 0; k < 3; k++) {
                    A[j][k] += r[j] * r[k];
                }
            }
        }
        const cx = solveLinear(A, bx);
        const cy = solveLinear(A, by);
        if (cx == null || cy == null) {
            return null;
        }
        const det = cx[0] * cy[1] - cx[1] * cy[0];
        if (Math.abs(det) < 1e-14) {
            return null;
        }
        return [cx[0], cx[1], cx[2], cy[0], cy[1], cy[2]];
    }

    function invertAffine(m) {
        const det = m[0] * m[4] - m[1] * m[3];
        if (Math.abs(det) < 1e-14) {
            return null;
        }
        const i0 = m[4] / det,
            i1 = -m[1] / det;
        const i3 = -m[3] / det,
            i4 = m[0] / det;
        return [
            i0, i1, -(i0 * m[2] + i1 * m[5]),
            i3, i4, -(i3 * m[2] + i4 * m[5])
        ];
    }

    // ------------------------------------------------------------------ Thin-Plate Spline (TPS)

    function tpsU(r2) {
        return r2 <= 1e-24 ? 0 : 0.5 * r2 * Math.log(r2);
    }

    function fitTPS2D(src, dst) {
        const n = src.length;
        if (n < 3) {
            return null;
        }
        // Normalize source coordinates for numerical conditioning
        let sx = 0,
            sy = 0;
        for (let i = 0; i < n; i++) {
            sx += src[i].x;
            sy += src[i].y;
        }
        const mx = sx / n,
            my = sy / n;
        let sc = 0;
        for (let i = 0; i < n; i++) {
            sc += Math.hypot(src[i].x - mx, src[i].y - my);
        }
        sc = sc / n;
        if (sc < 1e-9) {
            return null;
        }
        const pts = src.map(p => ({
            x: (p.x - mx) / sc,
            y: (p.y - my) / sc
        }));

        const m = n + 3;
        const K = Array.from({
            length: m
        }, () => new Array(m).fill(0));
        const bx = new Array(m).fill(0);
        const by = new Array(m).fill(0);
        const reg = 1e-9;
        for (let i = 0; i < n; i++) {
            K[i][i] = reg;
            for (let j = i + 1; j < n; j++) {
                const dx = pts[i].x - pts[j].x,
                    dy = pts[i].y - pts[j].y;
                const u = tpsU(dx * dx + dy * dy);
                K[i][j] = u;
                K[j][i] = u;
            }
            K[i][n] = 1;
            K[i][n + 1] = pts[i].x;
            K[i][n + 2] = pts[i].y;
            K[n][i] = 1;
            K[n + 1][i] = pts[i].x;
            K[n + 2][i] = pts[i].y;
            bx[i] = dst[i].x;
            by[i] = dst[i].y;
        }
        const wx = solveLinear(K, bx);
        const wy = solveLinear(K, by);
        if (wx == null || wy == null) {
            return null;
        }
        return {
            eval(x, y) {
                const nx = (x - mx) / sc,
                    ny = (y - my) / sc;
                let rx = wx[n] + wx[n + 1] * nx + wx[n + 2] * ny;
                let ry = wy[n] + wy[n + 1] * nx + wy[n + 2] * ny;
                for (let i = 0; i < n; i++) {
                    const dx = nx - pts[i].x,
                        dy = ny - pts[i].y;
                    const u = tpsU(dx * dx + dy * dy);
                    rx += wx[i] * u;
                    ry += wy[i] * u;
                }
                return {
                    x: rx,
                    y: ry
                };
            }
        };
    }

    // ------------------------------------------------------------------ unified fitter

    // Fit a geographic projection model from control points:
    //   gcps: [{px, py, lon, lat}]
    // Returns { pixelToLonLat(px, py), lonLatToPixel(lon, lat), rmsErrorPx, pointErrorsPx, params }
    // or null if calibration failed.
    function fit(id, gcps, rawParams) {
        const meta = getMeta(id);
        if (meta == null || id === 'scale-bar' || !Array.isArray(gcps) || gcps.length < meta.minPoints) {
            return null;
        }
        for (const p of gcps) {
            if (!Number.isFinite(p.px) || !Number.isFinite(p.py) ||
                !Number.isFinite(p.lon) || !Number.isFinite(p.lat) ||
                Math.abs(p.lat) > 90) {
                return null;
            }
        }
        const params = normalizeParams(id, rawParams);

        if (id === 'tps') {
            // Unwrap longitudes relative to the first GCP so Pacific/antimeridian maps stay continuous
            const refLon = gcps[0].lon;
            const pxPts = gcps.map(p => ({
                x: p.px,
                y: p.py
            }));
            const geoPts = gcps.map(p => ({
                x: refLon + wrapDeltaLon(p.lon - refLon),
                y: p.lat
            }));
            const fwd = fitTPS2D(pxPts, geoPts);
            const rev = fitTPS2D(geoPts, pxPts);
            if (fwd == null || rev == null) {
                return null;
            }
            const pixelToLonLat = (px, py) => {
                const g = fwd.eval(px, py);
                return {
                    lon: wrapLonDeg(g.x),
                    lat: clamp(g.y, -90, 90)
                };
            };
            const lonLatToPixel = (lon, lat) => {
                const uLon = refLon + wrapDeltaLon(lon - refLon);
                let q = rev.eval(uLon, lat);
                // Refine via 2D Newton on fwd so inverse matches forward closely
                const eps = 1e-3;
                for (let k = 0; k < 6; k++) {
                    const g0 = fwd.eval(q.x, q.y);
                    const ex = g0.x - uLon,
                        ey = g0.y - lat;
                    if (Math.hypot(ex, ey) < 1e-8) {
                        break;
                    }
                    const gx = fwd.eval(q.x + eps, q.y);
                    const gy = fwd.eval(q.x, q.y + eps);
                    const j00 = (gx.x - g0.x) / eps,
                        j01 = (gy.x - g0.x) / eps;
                    const j10 = (gx.y - g0.y) / eps,
                        j11 = (gy.y - g0.y) / eps;
                    const det = j00 * j11 - j01 * j10;
                    if (Math.abs(det) < 1e-14) {
                        break;
                    }
                    const dx = (j11 * ex - j01 * ey) / det;
                    const dy = (-j10 * ex + j00 * ey) / det;
                    q = {
                        x: q.x - dx,
                        y: q.y - dy
                    };
                    if (Math.hypot(dx, dy) < 1e-5) {
                        break;
                    }
                }
                return q;
            };
            const errs = gcps.map(p => {
                const q = lonLatToPixel(p.lon, p.lat);
                return Math.hypot(q.x - p.px, q.y - p.py);
            });
            const rms = Math.sqrt(errs.reduce((s, e) => s + e * e, 0) / errs.length);
            return {
                pixelToLonLat: pixelToLonLat,
                lonLatToPixel: lonLatToPixel,
                rmsErrorPx: rms,
                pointErrorsPx: errs,
                params: params
            };
        }

        // Parametric projection: project GCPs to (u, v), then fit 2D transform (u, v) <-> (px, py)
        const impl = IMPL[id];
        if (impl == null) {
            return null;
        }
        const uv = [];
        const px = [];
        for (const p of gcps) {
            const q = impl.forward(p.lon, p.lat, params);
            if (q == null || !Number.isFinite(q.x) || !Number.isFinite(q.y)) {
                return null;
            }
            uv.push(q);
            px.push({
                x: p.px,
                y: p.py
            });
        }

        let m = null;
        if (uv.length === 2) {
            if (impl.axisAligned2Pt) {
                m = fitAxisAligned(uv, px);
            }
            if (m == null) {
                m = fitSimilarity(uv, px);
            }
        } else {
            m = fitAffine(uv, px);
            if (m == null) {
                m = fitSimilarity(uv, px);
            }
        }
        if (m == null) {
            return null;
        }
        const inv = invertAffine(m);
        if (inv == null) {
            return null;
        }

        const pixelToLonLat = (pxi, pyi) => {
            const u = inv[0] * pxi + inv[1] * pyi + inv[2];
            const v = inv[3] * pxi + inv[4] * pyi + inv[5];
            return impl.inverse(u, v, params);
        };
        const lonLatToPixel = (lon, lat) => {
            const q = impl.forward(lon, lat, params);
            if (q == null) {
                return null;
            }
            return {
                x: m[0] * q.x + m[1] * q.y + m[2],
                y: m[3] * q.x + m[4] * q.y + m[5]
            };
        };

        const errs = gcps.map((p, i) => {
            const qx = m[0] * uv[i].x + m[1] * uv[i].y + m[2];
            const qy = m[3] * uv[i].x + m[4] * uv[i].y + m[5];
            return Math.hypot(qx - p.px, qy - p.py);
        });
        const rms = Math.sqrt(errs.reduce((s, e) => s + e * e, 0) / errs.length);
        return {
            pixelToLonLat: pixelToLonLat,
            lonLatToPixel: lonLatToPixel,
            rmsErrorPx: rms,
            pointErrorsPx: errs,
            params: params
        };
    }

    // ------------------------------------------------------------------ WGS84 geodesics

    function haversineKm(lon1, lat1, lon2, lat2) {
        const p1 = lat1 * DEG2RAD,
            p2 = lat2 * DEG2RAD;
        const dp = (lat2 - lat1) * DEG2RAD;
        const dl = wrapDeltaLon(lon2 - lon1) * DEG2RAD;
        const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
        return 2 * R_MEAN_KM * Math.asin(Math.min(1, Math.sqrt(a)));
    }

    // WGS84 Vincenty inverse distance in km (Haversine fallback for antipodal pairs).
    function geodesicDistanceKm(lon1, lat1, lon2, lat2) {
        if (!Number.isFinite(lon1) || !Number.isFinite(lat1) ||
            !Number.isFinite(lon2) || !Number.isFinite(lat2)) {
            return NaN;
        }
        const L = wrapDeltaLon(lon2 - lon1) * DEG2RAD;
        const U1 = Math.atan((1 - WGS84_F) * Math.tan(lat1 * DEG2RAD));
        const U2 = Math.atan((1 - WGS84_F) * Math.tan(lat2 * DEG2RAD));
        const sinU1 = Math.sin(U1),
            cosU1 = Math.cos(U1);
        const sinU2 = Math.sin(U2),
            cosU2 = Math.cos(U2);
        let lam = L;
        let sinSigma = 0,
            cosSigma = 0,
            sigma = 0,
            cosSqAlpha = 0,
            cos2SigmaM = 0;
        let converged = false;
        for (let iter = 0; iter < 50; iter++) {
            const sinLam = Math.sin(lam),
                cosLam = Math.cos(lam);
            sinSigma = Math.hypot(cosU2 * sinLam, cosU1 * sinU2 - sinU1 * cosU2 * cosLam);
            if (sinSigma === 0) {
                return 0;
            }
            cosSigma = sinU1 * sinU2 + cosU1 * cosU2 * cosLam;
            sigma = Math.atan2(sinSigma, cosSigma);
            const sinAlpha = cosU1 * cosU2 * sinLam / sinSigma;
            cosSqAlpha = 1 - sinAlpha * sinAlpha;
            cos2SigmaM = cosSqAlpha !== 0 ? cosSigma - 2 * sinU1 * sinU2 / cosSqAlpha : 0;
            const C = (WGS84_F / 16) * cosSqAlpha * (4 + WGS84_F * (4 - 3 * cosSqAlpha));
            const lamPrev = lam;
            lam = L + (1 - C) * WGS84_F * sinAlpha *
                (sigma + C * sinSigma * (cos2SigmaM + C * cosSigma * (-1 + 2 * cos2SigmaM * cos2SigmaM)));
            if (Math.abs(lam - lamPrev) < 1e-12) {
                converged = true;
                break;
            }
        }
        if (!converged) {
            return haversineKm(lon1, lat1, lon2, lat2);
        }
        const uSq = cosSqAlpha * (WGS84_A_KM * WGS84_A_KM - WGS84_B_KM * WGS84_B_KM) / (WGS84_B_KM * WGS84_B_KM);
        const A = 1 + (uSq / 16384) * (4096 + uSq * (-768 + uSq * (320 - 175 * uSq)));
        const B = (uSq / 1024) * (256 + uSq * (-128 + uSq * (74 - 47 * uSq)));
        const dSigma = B * sinSigma * (cos2SigmaM + (B / 4) *
            (cosSigma * (-1 + 2 * cos2SigmaM * cos2SigmaM) -
                (B / 6) * cos2SigmaM * (-3 + 4 * sinSigma * sinSigma) * (-3 + 4 * cos2SigmaM * cos2SigmaM)));
        return WGS84_B_KM * A * (sigma - dSigma);
    }

    // Spherical/authalic polygon area in km^2 (Chamberlain-Duquette formula on WGS84 authalic sphere).
    function geodesicPolygonAreaKm2(lonLatPts) {
        const n = lonLatPts.length;
        if (n < 3) {
            return 0;
        }
        let sum = 0;
        for (let i = 0; i < n; i++) {
            const p0 = lonLatPts[i];
            const p1 = lonLatPts[(i + 1) % n];
            const p2 = lonLatPts[(i + 2) % n];
            const dLon = wrapDeltaLon(p2.lon - p0.lon) * DEG2RAD;
            sum += dLon * Math.sin(p1.lat * DEG2RAD);
        }
        return Math.abs(sum) * R_AUTHALIC_KM * R_AUTHALIC_KM / 2;
    }

    function unitFactorFromKm(unit) {
        return UNIT_PER_KM[unit] || 1;
    }

    return {
        list: list,
        getMeta: getMeta,
        defaultParams: defaultParams,
        normalizeParams: normalizeParams,
        estimateParams: estimateParams,
        forward: forward,
        inverse: inverse,
        fit: fit,
        parseCoordinate: parseCoordinate,
        formatCoordinate: formatCoordinate,
        wrapLonDeg: wrapLonDeg,
        wrapDeltaLon: wrapDeltaLon,
        geodesicDistanceKm: geodesicDistanceKm,
        geodesicPolygonAreaKm2: geodesicPolygonAreaKm2,
        unitFactorFromKm: unitFactorFromKm,
        UNITS: ['km', 'mi', 'm', 'nmi']
    };
})();
