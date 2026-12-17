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

wpd.graphicsHelper = (function() {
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

    function drawCircle(circleInfo, strokeStyle) {
        const dpr = window.devicePixelRatio;
        let canvasPx = wpd.graphicsWidget.imageToCanvasPx(circleInfo.x0, circleInfo.y0);
        let canvasRadius = wpd.graphicsWidget.imageToCanvasLength(circleInfo.radius);
        let ctx = wpd.graphicsWidget.getAllContexts();

        ctx.dataCtx.beginPath();
        ctx.dataCtx.strokeStyle = strokeStyle;
        ctx.dataCtx.lineWidth = 2 * dpr;
        ctx.dataCtx.arc(canvasPx.x, canvasPx.y, canvasRadius, 0, 2.0 * Math.PI, false);
        ctx.dataCtx.stroke();

        ctx.oriDataCtx.beginPath();
        ctx.oriDataCtx.strokeStyle = strokeStyle;
        ctx.oriDataCtx.lineWidth = 2;
        ctx.oriDataCtx.arc(circleInfo.x0, circleInfo.y0, circleInfo.radius, 0, 2.0 * Math.PI, false);
        ctx.oriDataCtx.stroke();
    }

    function drawBox(bbox, strokeStyle) {
        const dpr = window.devicePixelRatio;
        const ctx = wpd.graphicsWidget.getAllContexts();
        const canvasPx0 = wpd.graphicsWidget.imageToCanvasPx(bbox.xmin, bbox.ymin);
        const canvasPx1 = wpd.graphicsWidget.imageToCanvasPx(bbox.xmax, bbox.ymax);

        ctx.dataCtx.strokeStyle = strokeStyle;
        ctx.dataCtx.lineWidth = dpr;
        ctx.dataCtx.strokeRect(canvasPx0.x, canvasPx0.y, canvasPx1.x - canvasPx0.x, canvasPx1.y - canvasPx0.y);

        ctx.oriDataCtx.strokeStyle = strokeStyle;
        ctx.oriDataCtx.strokeRect(bbox.xmin, bbox.ymin, bbox.xmax - bbox.xmin, bbox.ymax - bbox.ymin);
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
        if (cased) {
            const all = wpd.graphicsWidget.getAllContexts();
            const w0 = lineWidth == null ? 1.5 : lineWidth;
            all.dataCtx.lineCap = all.oriDataCtx.lineCap = 'round';
            drawPolyline(points, "rgba(0, 0, 0, 0.75)", w0 + 2, closed, dash);
            drawPolyline(points, strokeStyle, w0, closed, dash);
            all.dataCtx.lineCap = all.oriDataCtx.lineCap = 'butt';
            return;
        }
        const dpr = window.devicePixelRatio;
        const ctx = wpd.graphicsWidget.getAllContexts();
        const w = lineWidth == null ? 1.5 : lineWidth;
        ctx.dataCtx.beginPath();
        ctx.oriDataCtx.beginPath();
        points.forEach((p, i) => {
            const c = wpd.graphicsWidget.imageToCanvasPx(p.x, p.y);
            if (i === 0) {
                ctx.dataCtx.moveTo(c.x, c.y);
                ctx.oriDataCtx.moveTo(p.x, p.y);
            } else {
                ctx.dataCtx.lineTo(c.x, c.y);
                ctx.oriDataCtx.lineTo(p.x, p.y);
            }
        });
        if (closed) {
            ctx.dataCtx.closePath();
            ctx.oriDataCtx.closePath();
        }
        ctx.dataCtx.strokeStyle = strokeStyle;
        ctx.dataCtx.lineWidth = w * dpr;
        if (dash) {
            ctx.dataCtx.setLineDash(dash.map(d => d * dpr));
            ctx.oriDataCtx.setLineDash(dash);
        }
        ctx.dataCtx.stroke();
        ctx.oriDataCtx.strokeStyle = strokeStyle;
        ctx.oriDataCtx.lineWidth = w;
        ctx.oriDataCtx.stroke();
        ctx.dataCtx.lineWidth = 1;
        ctx.oriDataCtx.lineWidth = 1;
        if (dash) {
            ctx.dataCtx.setLineDash([]);
            ctx.oriDataCtx.setLineDash([]);
        }
    }

    // text centered on an image point, on a translucent white box
    function drawLabel(imagePx, text, fillStyle) {
        const dpr = window.devicePixelRatio;
        const ctx = wpd.graphicsWidget.getAllContexts();
        const c = wpd.graphicsWidget.imageToCanvasPx(imagePx.x, imagePx.y);
        ctx.dataCtx.font = (13 * dpr) + "px sans-serif";
        const w = ctx.dataCtx.measureText(text).width;
        ctx.dataCtx.fillStyle = "rgba(255, 255, 255, 0.75)";
        ctx.dataCtx.fillRect(c.x - w / 2 - 3 * dpr, c.y - 10 * dpr, w + 6 * dpr, 18 * dpr);
        ctx.dataCtx.fillStyle = fillStyle;
        ctx.dataCtx.textAlign = "center";
        ctx.dataCtx.fillText(text, c.x, c.y + 4 * dpr);
        ctx.dataCtx.textAlign = "start";
        ctx.oriDataCtx.font = "13px sans-serif";
        ctx.oriDataCtx.fillStyle = fillStyle;
        ctx.oriDataCtx.textAlign = "center";
        ctx.oriDataCtx.fillText(text, imagePx.x, imagePx.y + 4);
        ctx.oriDataCtx.textAlign = "start";
    }

    return {
        drawPolyline: drawPolyline,
        drawLabel: drawLabel,
        drawPoint: drawPoint,
        drawCircle: drawCircle,
        drawBox: drawBox,
        drawLine: drawLine
    };
})();
