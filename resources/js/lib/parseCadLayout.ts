/**
 * Lightweight DXF (ASCII) parser plus CAD-to-map projection helpers.
 *
 * Reads the geometry-only entities (LWPOLYLINE / POLYLINE / LINE) that make up
 * a cemetery layout drawing and turns them into closed rectangle descriptors
 * that can be dropped onto the engineer map as draggable, resizable plots.
 */

export interface CadPoint {
    x: number;
    y: number;
}

export interface CadShape {
    points: CadPoint[];
    closed: boolean;
    layer?: string;
}

export interface CadBounds {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
}

export interface ParsedCadLayout {
    shapes: CadShape[];
    bounds: CadBounds;
}

export interface CadBox {
    corner: CadPoint;
    width: number;
    height: number;
    rotation: number;
}

export interface ProjectedPlot {
    lat: number;
    lng: number;
    width: number;
    height: number;
    rotation: number;
}

/** Split DXF text into [code, value] group pairs (ignoring empty/malformed). */
function groupPairs(text: string): Array<[number, string]> {
    const raw = text.split(/\r?\n/).map((line) => line.trim());
    const pairs: Array<[number, string]> = [];
    for (let i = 0; i + 1 < raw.length; i += 2) {
        const code = Number.parseInt(raw[i], 10);
        if (Number.isNaN(code)) {
            continue;
        }
        pairs.push([code, raw[i + 1]]);
    }
    return pairs;
}

/** DXF "closed" flags live in bit 1 of the flags group code. */
function isBitwise1Closed(flags: string): boolean {
    const n = Number.parseInt(flags, 10);
    return !Number.isNaN(n) && (n & 1) === 1;
}

/** Parse an ASCII DXF and return the closed outline shapes + overall bounds. */
export function parseDxf(text: string): ParsedCadLayout {
    const pairs = groupPairs(text);
    const shapes: CadShape[] = [];
    let bounds: CadBounds | null = null;

    const expand = (p: CadPoint) => {
        if (!bounds) {
            bounds = { minX: p.x, minY: p.y, maxX: p.x, maxY: p.y };
            return;
        }
        bounds.minX = Math.min(bounds.minX, p.x);
        bounds.minY = Math.min(bounds.minY, p.y);
        bounds.maxX = Math.max(bounds.maxX, p.x);
        bounds.maxY = Math.max(bounds.maxY, p.y);
    };

    let i = 0;
    let inEntities = false;
    let layer = '';

    while (i < pairs.length) {
        const [code, value] = pairs[i];

        if (code === 0) {
            const tag = value.trim();
            if (tag === 'SECTION') {
                const next = pairs[i + 1];
                inEntities = next[0] === 2 && next[1].trim() === 'ENTITIES';
                i += 2;
                continue;
            }
            if (tag === 'ENDSEC' || tag === 'EOF') {
                inEntities = false;
                i += 1;
                continue;
            }
            if (!inEntities) {
                i += 1;
                continue;
            }

            if (tag === 'LWPOLYLINE') {
                const pts: CadPoint[] = [];
                let closed = false;
                let j = i + 1;
                while (j < pairs.length && pairs[j][0] !== 0) {
                    const c = pairs[j][0];
                    const v = pairs[j][1];
                    if (c === 70) {
                        closed = isBitwise1Closed(v);
                    } else if (c === 10) {
                        const x = Number.parseFloat(v);
                        const y = Number.parseFloat(pairs[j + 1]?.[1] ?? '0');
                        const pt = { x, y };
                        pts.push(pt);
                        expand(pt);
                        j += 1;
                    }
                    j += 1;
                }
                if (pts.length > 1) {
                    shapes.push({ points: pts, closed, layer });
                }
                i = j;
                continue;
            }

            if (tag === 'POLYLINE') {
                let closed = false;
                let j = i + 1;
                while (j < pairs.length && pairs[j][0] !== 0) {
                    if (pairs[j][0] === 70) {
                        closed = isBitwise1Closed(pairs[j][1]);
                    }
                    j += 1;
                }
                const pts: CadPoint[] = [];
                let inVertex = false;
                while (j < pairs.length) {
                    const c = pairs[j][0];
                    if (c === 0) {
                        const t = pairs[j][1].trim();
                        if (t === 'VERTEX') {
                            inVertex = true;
                            j += 1;
                            continue;
                        }
                        break;
                    }
                    if (inVertex && (c === 10 || c === 20)) {
                        const x = Number.parseFloat(pairs[j][1]);
                        const y = Number.parseFloat(pairs[j + 1]?.[1] ?? '0');
                        const pt = { x, y };
                        pts.push(pt);
                        expand(pt);
                        j += 1;
                    }
                    j += 1;
                }
                if (pts.length > 1) {
                    shapes.push({ points: pts, closed, layer });
                }
                i = j;
                continue;
            }

            if (tag === 'LINE') {
                const seg: CadPoint[] = [];
                let j = i + 1;
                while (j < pairs.length && pairs[j][0] !== 0) {
                    const c = pairs[j][0];
                    if (c === 10 || c === 11) {
                        const x = Number.parseFloat(pairs[j][1]);
                        const y = Number.parseFloat(pairs[j + 1]?.[1] ?? '0');
                        const pt = { x, y };
                        seg.push(pt);
                        expand(pt);
                        j += 1;
                    }
                    j += 1;
                }
                if (seg.length >= 2) {
                    shapes.push({ points: seg, closed: false, layer });
                }
                i = j;
                continue;
            }

            i += 1;
            continue;
        }

        if (code === 8) {
            layer = value;
        }
        i += 1;
    }

    return {
        shapes,
        bounds: bounds ?? { minX: 0, minY: 0, maxX: 1, maxY: 1 },
    };
}

/** Shoelace area of a shape (0 for lines/collinear points). */
export function shapeArea(shape: CadShape): number {
    const { points } = shape;
    if (points.length < 3) {
        return 0;
    }
    let area = 0;
    for (let idx = 0; idx < points.length; idx++) {
        const a = points[idx];
        const b = points[(idx + 1) % points.length];
        area += a.x * b.y - b.x * a.y;
    }
    return Math.abs(area) / 2;
}

/**
 * Minimal oriented bounding rectangle in CAD unit space.
 * The u-axis aligns with the first segment; v is perpendicular.
 */
export function orientedBox(shape: CadShape): CadBox {
    const pts = shape.points;
    const p0 = pts[0];
    const p1 = pts.find((p) => p.x !== p0.x || p.y !== p0.y);
    if (!p1) {
        return { corner: p0, width: 0, height: 0, rotation: 0 };
    }

    const dx = p1.x - p0.x;
    const dy = p1.y - p0.y;
    const len = Math.hypot(dx, dy) || 1;
    const rot = Math.atan2(dy, dx);
    const cos = Math.cos(rot);
    const sin = Math.sin(rot);

    let minU = Infinity;
    let maxU = -Infinity;
    let minV = Infinity;
    let maxV = -Infinity;

    for (const p of pts) {
        const du = p.x - p0.x;
        const dv = p.y - p0.y;
        const u = du * cos + dv * sin;
        const v = du * -sin + dv * cos;
        if (u < minU) minU = u;
        if (u > maxU) maxU = u;
        if (v < minV) minV = v;
        if (v > maxV) maxV = v;
    }

    const width = maxU - minU;
    const height = maxV - minV;

    const cornerX = p0.x + minU * cos - minV * sin;
    const cornerY = p0.y + minU * sin + minV * cos;

    return {
        corner: { x: cornerX, y: cornerY },
        width,
        height,
        rotation: rot * (180 / Math.PI),
    };
}

/** Convert a closed CAD shape into a plot box (skips degenerate/open lines). */
export function shapeToPlot(shape: CadShape): CadBox | null {
    if (shape.points.length < 3 || shapeArea(shape) < 1) {
        return null;
    }
    const box = orientedBox(shape);
    if (box.width < 1 || box.height < 1) {
        return null;
    }
    return box;
}

export interface CadProjectContext {
    anchorLat: number;
    anchorLng: number;
    metersPerCadUnit: number;
    meterToLat: number;
    meterToLng: number;
    /** Virtual plot units rendered per meter (matches the workspace plot model). */
    plotUnitsPerMeter: number;
}

/**
 * Default projection context.
 * One CAD unit is treated as one metre; plot width/height are converted into
 * the workspace's virtual plot units so imported rectangles draw at a sane size.
 */
export function defaultProjectContext(
    anchorLat: number,
    anchorLng: number,
    metersPerCadUnit: number = 1,
): CadProjectContext {
    const meterToLat = 1 / 111320;
    const meterToLng = 1 / (111320 * Math.cos((anchorLat * Math.PI) / 180));
    return {
        anchorLat,
        anchorLng,
        metersPerCadUnit,
        meterToLat,
        meterToLng,
        plotUnitsPerMeter: 1 / 0.0000035 / 111320,
    };
}

/**
 * Project an array of CAD boxes onto the map, centring the whole layout on the
 * anchor point. Each box's centroid becomes lat/lng; width/height are converted
 * into the workspace's plot-unit convention so the boxes can be resized/dragged
 * exactly like hand-placed plots.
 */
export function projectCadLayout(
    boxes: CadBox[],
    ctx: CadProjectContext,
): ProjectedPlot[] {
    if (boxes.length === 0) {
        return [];
    }

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const b of boxes) {
        if (b.corner.x < minX) minX = b.corner.x;
        if (b.corner.y < minY) minY = b.corner.y;
        const right = b.corner.x + b.width;
        const top = b.corner.y + b.height;
        if (right > maxX) maxX = right;
        if (top > maxY) maxY = top;
    }
    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;

    const m = ctx.metersPerCadUnit;
    return boxes.map((b) => {
        const bCenterX = b.corner.x + b.width / 2;
        const bCenterY = b.corner.y + b.height / 2;
        const east = (bCenterX - centerX) * m;
        const north = (bCenterY - centerY) * m;
        return {
            lat: ctx.anchorLat + north * ctx.meterToLat,
            lng: ctx.anchorLng + east * ctx.meterToLng,
            width: b.width * m * ctx.plotUnitsPerMeter,
            height: b.height * m * ctx.plotUnitsPerMeter,
            rotation: b.rotation,
        };
    });
}