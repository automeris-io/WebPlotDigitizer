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

// Drawing of digitized data over the image. Everything is drawn twice: on
// the data layer (canvas px of the view: image px through
// graphicsWidget.imageToCanvasPx, sizes in screen px times the device pixel
// ratio) and on the original-size data layer the zoom window shows (image
// px, scale 1). onLayers runs a drawing for both; the shapes below draw on
// one context at canvas coordinates with sizes in screen px times `s`, so
// tools draw the same shapes on the hover layer.
wpd.graphicsHelper = (function() {
    // draw(ctx, at, s) on the data layer and the original-size data layer:
    // at(x, y) maps an image point to the layer, s scales screen px
    function onLayers(draw) {
        const all = wpd.graphicsWidget.getAllContexts();
        const dpr = window.devicePixelRatio || 1;
        const layers = [{
            ctx: all.dataCtx,
            at: (x, y) => wpd.graphicsWidget.imageToCanvasPx(x, y),
            s: dpr
        }, {
            ctx: all.oriDataCtx,
            at: (x, y) => ({
                x: x,
                y: y
            }),
            s: 1
        }];
        for (const layer of layers) {
            layer.ctx.save();
            draw(layer.ctx, layer.at, layer.s);
            layer.ctx.restore();
        }
    }

    // shapes on one context, at canvas coordinates; sizes in screen px × s
    const shapes = {
        // a line from a to b; halo: a wider white line under it, so it shows
        // on dark ink too
        line(ctx, a, b, s, color, width, halo) {
            ctx.setLineDash([]);
            if (halo) {
                ctx.beginPath();
                ctx.strokeStyle = "rgba(255, 255, 255, 0.8)";
                ctx.lineWidth = (width + 2) * s;
                ctx.moveTo(a.x, a.y);
                ctx.lineTo(b.x, b.y);
                ctx.stroke();
            }
            ctx.beginPath();
            ctx.strokeStyle = color;
            ctx.lineWidth = width * s;
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
        },

        // a filled dot of radius r; halo: a white ring 1.5 px wide around it
        dot(ctx, p, s, color, r, halo) {
            if (halo) {
                ctx.beginPath();
                ctx.fillStyle = "rgba(255, 255, 255, 0.9)";
                ctx.arc(p.x, p.y, (r + 1.5) * s, 0, 2.0 * Math.PI);
                ctx.fill();
            }
            ctx.beginPath();
            ctx.fillStyle = color;
            ctx.arc(p.x, p.y, r * s, 0, 2.0 * Math.PI);
            ctx.fill();
        },

        // an arc of radius r around c, from angle t1 back to t2 (canvas
        // angles: y down)
        arc(ctx, c, s, color, r, t1, t2) {
            ctx.setLineDash([]);
            ctx.beginPath();
            ctx.strokeStyle = color;
            ctx.lineWidth = s;
            ctx.arc(c.x, c.y, r * s, t1, t2, true);
            ctx.stroke();
        },

        // text with its baseline starting at p, on a translucent white box
        tag(ctx, p, s, text, color) {
            ctx.font = (14 * s) + "px sans-serif";
            const w = ctx.measureText(text).width;
            ctx.fillStyle = "rgba(255, 255, 255, 0.8)";
            ctx.fillRect(p.x - 5 * s, p.y - 15 * s, w + 10 * s, 20 * s);
            ctx.fillStyle = color;
            ctx.fillText(text, p.x, p.y);
        }
    };

    // imagePx - relative to original image
    // fillStyle - e.g. "rgb(200,0,0)"
    // label - e.g. "Bar 0"
    // position - "N", "E", "S" (default), or "W"
    function drawPoint(imagePx, fillStyle, label, position) {
        const canvasPx = wpd.graphicsWidget.imageToCanvasPx(imagePx.x, imagePx.y);
        const ctx = wpd.graphicsWidget.getAllContexts();
        const dpr = window.devicePixelRatio;
        let labelWidth = 1;
        let imageHeight = wpd.graphicsWidget.getImageSize().height;

        if (label != null) {
            // Display Data Canvas Layer
            ctx.dataCtx.font = (dpr === 1) ? "15px sans-serif" : "32px sans-serif";
            labelWidth = ctx.dataCtx.measureText(label).width;
            ctx.dataCtx.fillStyle = "rgba(255, 255, 255, 0.5)";

            // Original Image Data Canvas Layer
            // No translucent background for text here.
            ctx.oriDataCtx.font = "15px sans-serif";
            ctx.oriDataCtx.fillStyle = fillStyle;

            // Switch for both canvases
            switch (position) {
                case "N":
                case "n":
                    ctx.dataCtx.fillRect(canvasPx.x - 13 * dpr, canvasPx.y - 24 * dpr, labelWidth + 5 * dpr, 35 * dpr);
                    ctx.dataCtx.fillStyle = fillStyle;
                    ctx.dataCtx.fillText(label, canvasPx.x - 10 * dpr, canvasPx.y - 7 * dpr);
                    ctx.oriDataCtx.fillText(label, imagePx.x - 10, imagePx.y - 7);
                    break;
                case "E":
                case "e":
                    ctx.dataCtx.fillRect(canvasPx.x - 7 * dpr, canvasPx.y - 16 * dpr, labelWidth + 17 * dpr, 26 * dpr);
                    ctx.dataCtx.fillStyle = fillStyle;
                    ctx.dataCtx.fillText(label, canvasPx.x + 7 * dpr, canvasPx.y + 5 * dpr);
                    ctx.oriDataCtx.fillText(label, imagePx.x + 7, imagePx.y + 5);
                    break;
                case "W":
                case "w":
                    ctx.dataCtx.fillRect(canvasPx.x - labelWidth - 10 * dpr, canvasPx.y - 16 * dpr, labelWidth + 17 * dpr,
                        26 * dpr);
                    ctx.dataCtx.fillStyle = fillStyle;
                    ctx.dataCtx.fillText(label, canvasPx.x - labelWidth - 7 * dpr, canvasPx.y + 5 * dpr);
                    ctx.oriDataCtx.fillText(label, imagePx.x - labelWidth - 7, imagePx.y + 5);
                    break;
                default:
                    ctx.dataCtx.fillRect(canvasPx.x - 13 * dpr, canvasPx.y - 8 * dpr, labelWidth + 5 * dpr, 35 * dpr);
                    ctx.dataCtx.fillStyle = fillStyle;
                    ctx.dataCtx.fillText(label, canvasPx.x - 10 * dpr, canvasPx.y + 18 * dpr);
                    ctx.oriDataCtx.fillText(label, imagePx.x - 10, imagePx.y + 18);
            }
        }

        // the marker: a white halo and a dark ring around the dataset's color,
        // so it stands out on a curve of the same color and on any paper; an
        // interpolated point (estimated, not seen on the ink) is hollow
        const hollow = imagePx.interpolated === true;
        drawMarker(ctx.dataCtx, canvasPx.x, canvasPx.y, fillStyle, hollow, dpr, 4.5);
        drawMarker(ctx.oriDataCtx, imagePx.x, imagePx.y, fillStyle, hollow, 1, 3);
    }

    // a point marker of radius r (in units of `scale`) at (x, y)
    function drawMarker(c, x, y, fillStyle, hollow, scale, r) {
        c.save();
        c.setLineDash([]);
        c.beginPath();
        c.arc(x, y, (r + 1.5) * scale, 0, 2.0 * Math.PI);
        c.fillStyle = "rgba(255, 255, 255, 0.9)";
        c.fill();
        c.beginPath();
        c.arc(x, y, r * scale, 0, 2.0 * Math.PI);
        c.fillStyle = hollow ? "rgb(255, 255, 255)" : fillStyle;
        c.fill();
        if (hollow) {
            c.beginPath();
            c.arc(x, y, (r - 1) * scale, 0, 2.0 * Math.PI);
            c.strokeStyle = fillStyle;
            c.lineWidth = 2 * scale;
            c.stroke();
        }
        c.beginPath();
        c.arc(x, y, r * scale, 0, 2.0 * Math.PI);
        c.strokeStyle = "rgba(0, 0, 0, 0.8)";
        c.lineWidth = 1.25 * scale;
        c.stroke();
        c.restore();
    }

    // a circle (x0, y0, radius in image px)
    function drawCircle(circleInfo, strokeStyle) {
        onLayers((ctx, at, s) => {
            const c = at(circleInfo.x0, circleInfo.y0);
            const r = s === 1 ? circleInfo.radius : wpd.graphicsWidget.imageToCanvasLength(circleInfo.radius);
            ctx.beginPath();
            ctx.strokeStyle = strokeStyle;
            ctx.lineWidth = 2 * s;
            ctx.arc(c.x, c.y, r, 0, 2.0 * Math.PI, false);
            ctx.stroke();
        });
    }

    function drawBox(bbox, strokeStyle) {
        onLayers((ctx, at, s) => {
            const p0 = at(bbox.xmin, bbox.ymin);
            const p1 = at(bbox.xmax, bbox.ymax);
            ctx.strokeStyle = strokeStyle;
            ctx.lineWidth = s;
            ctx.strokeRect(p0.x, p0.y, p1.x - p0.x, p1.y - p0.y);
        });
    }

    function drawLine(p1, p2, strokeStyle) {
        const dpr = window.devicePixelRatio;
        const ctx = wpd.graphicsWidget.getAllContexts();
        const canvasP1 = wpd.graphicsWidget.imageToCanvasPx(p1.x, p1.y);
        const canvasP2 = wpd.graphicsWidget.imageToCanvasPx(p2.x, p2.y);

        ctx.dataCtx.beginPath();
        ctx.dataCtx.strokeStyle = strokeStyle;
        ctx.dataCtx.lineWidth = 3 * dpr;
        ctx.dataCtx.moveTo(canvasP1.x, canvasP1.y);
        ctx.dataCtx.lineTo(canvasP2.x, canvasP2.y);
        ctx.dataCtx.stroke();

        ctx.oriDataCtx.beginPath();
        ctx.oriDataCtx.strokeStyle = strokeStyle;
        ctx.oriDataCtx.lineWidth = 2;
        ctx.oriDataCtx.moveTo(p1.x, p1.y);
        ctx.oriDataCtx.lineTo(p2.x, p2.y);
        ctx.oriDataCtx.stroke();
    }

    // a polyline through image points (closed: back to the first)
    // dash: optional dash pattern in screen pixels (e.g. [4, 3])
    // cased: first a dark line 2 px wider under it, so it stands out from
    // ink of the same color (digitized error bars and boxes over the chart's)
    function drawPolyline(points, strokeStyle, lineWidth, closed, dash, cased) {
        if (points.length < 2) {
            return;
        }
        const w = lineWidth == null ? 1.5 : lineWidth;
        onLayers((ctx, at, s) => {
            ctx.beginPath();
            points.forEach((p, i) => {
                const c = at(p.x, p.y);
                if (i === 0) {
                    ctx.moveTo(c.x, c.y);
                } else {
                    ctx.lineTo(c.x, c.y);
                }
            });
            if (closed) {
                ctx.closePath();
            }
            ctx.setLineDash(dash ? dash.map(d => d * s) : []);
            if (cased) {
                ctx.lineCap = 'round';
                ctx.strokeStyle = "rgba(0, 0, 0, 0.75)";
                ctx.lineWidth = (w + 2) * s;
                ctx.stroke();
            }
            ctx.strokeStyle = strokeStyle;
            ctx.lineWidth = w * s;
            ctx.stroke();
        });
    }

    // text centered on an image point, on a translucent white box
    function drawLabel(imagePx, text, fillStyle) {
        onLayers((ctx, at, s) => {
            const c = at(imagePx.x, imagePx.y);
            ctx.font = (13 * s) + "px sans-serif";
            const w = ctx.measureText(text).width;
            ctx.fillStyle = "rgba(255, 255, 255, 0.75)";
            ctx.fillRect(c.x - w / 2 - 3 * s, c.y - 10 * s, w + 6 * s, 18 * s);
            ctx.fillStyle = fillStyle;
            ctx.textAlign = "center";
            ctx.fillText(text, c.x, c.y + 4 * s);
        });
    }

    return {
        onLayers: onLayers,
        shapes: shapes,
        drawMarker: drawMarker,
        drawPolyline: drawPolyline,
        drawLabel: drawLabel,
        drawPoint: drawPoint,
        drawCircle: drawCircle,
        drawBox: drawBox,
        drawLine: drawLine
    };
})();
