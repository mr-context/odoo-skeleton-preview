/** @odoo-module **/

import { Kind, toLayout, type Box, type Layout } from "./layout";

/**
 * Generic previews, used only until a view has been visited once. Any unknown
 * view type falls back on `neutral`, so new views never need a template.
 */
type Template = (w: number, h: number) => Box[];

const HEADER = 60;
const PAD = 16;

const line = (x: number, y: number, w: number, h = 18): Box => ({ kind: Kind.Line, x, y, w, h });
const rect = (x: number, y: number, w: number, h: number, r = 4): Box => ({
    kind: Kind.Rect, x, y, w, h, r,
});
const accent = (x: number, y: number, w: number, h: number, r = 4): Box => ({
    kind: Kind.Accent, x, y, w, h, r,
});
const surface = (x: number, y: number, w: number, h: number, r = 0): Box => ({
    kind: Kind.Surface, x, y, w, h, r,
});
/** Stable pseudo-random width factor: the same view always looks the same. */
const vary = (i: number, min = 0.45, max = 0.9): number =>
    min + (((i * 7919 + 13) % 97) / 97) * (max - min);

function header(w: number): Box[] {
    const boxes = [
        surface(0, 0, w, HEADER),
        accent(PAD, 14, 64, 32),
        line(PAD + 80, 21, Math.min(140, w * 0.3)),
    ];
    if (w > 760) {
        boxes.push(rect(w / 2 - w * 0.15, 14, w * 0.3, 32), rect(w - PAD - 110, 14, 110, 32));
    }
    return boxes;
}

const list: Template = (w, h) => {
    const cols = w > 760 ? 6 : 3;
    const colW = (w - 56 - PAD) / cols;
    const boxes = [surface(0, HEADER, w, h - HEADER)];
    boxes.push({ kind: Kind.Tint, x: 0, y: HEADER, w, h: 38 });
    for (let y = HEADER, row = 0; y < h - 38; y += 38, row++) {
        boxes.push(rect(PAD, y + 12, 14, 14, 3));
        for (let c = 0; c < cols; c++) {
            const factor = row === 0 ? 0.45 : vary(row * cols + c, 0.35, 0.8);
            boxes.push(line(56 + c * colW, y + 10, colW * factor));
        }
    }
    return boxes;
};

function card(x: number, y: number, w: number, i: number): Box[] {
    return [
        surface(x, y, w, 108, 4),
        { kind: Kind.Outline, x, y, w, h: 108, r: 4 },
        line(x + 12, y + 12, (w - 24) * vary(i, 0.5, 0.85)),
        line(x + 12, y + 38, (w - 24) * vary(i + 5, 0.35, 0.65), 16),
        accent(x + 12, y + 76, 52, 18, 9),
        { kind: Kind.Circle, x: x + w - 34, y: y + 74, w: 22, h: 22 },
    ];
}

const kanban: Template = (w, h) => {
    const cols = Math.max(1, Math.floor((w - PAD) / 320));
    const colW = (w - PAD) / cols;
    const boxes: Box[] = [];
    for (let y = HEADER + PAD, row = 0; y < h; y += 120, row++) {
        for (let c = 0; c < cols; c++) {
            boxes.push(...card(PAD + c * colW, y, colW - PAD, row * cols + c));
        }
    }
    return boxes;
};

const form: Template = (w, h) => {
    const sheetW = Math.min(w - 2 * PAD, 1100);
    const x = w > 1400 ? PAD : (w - sheetW) / 2;
    const inner = x + 28;
    const cols = sheetW > 700 ? 2 : 1;
    const colW = (sheetW - 56) / cols;
    const top = HEADER + PAD;
    const boxes = [
        surface(x, top, sheetW, h - top, 4),
        { kind: Kind.Outline, x, y: top, w: sheetW, h: h - top, r: 4 },
        line(inner, top + 28, sheetW * 0.35, 40),
    ];
    for (let r = 0; r < 5; r++) {
        for (let c = 0; c < cols; c++) {
            const fx = inner + c * colW;
            boxes.push(line(fx, top + 96 + r * 34, colW * 0.22));
            boxes.push(line(fx + colW * 0.32, top + 96 + r * 34, colW * 0.6 * vary(r * 2 + c)));
        }
    }
    const tabs = top + 290;
    for (let t = 0; t < 3; t++) {
        boxes.push(line(inner + t * 120, tabs, 84));
    }
    for (let y = tabs + 44, i = 0; y < h - 30; y += 32, i++) {
        boxes.push(line(inner, y, (sheetW - 56) * vary(i, 0.5, 0.95)));
    }
    return boxes;
};

const calendar: Template = (w, h) => {
    const top = HEADER + PAD;
    const days = 7;
    const gutter = 56;
    const colW = (w - gutter - PAD) / days;
    const boxes = [surface(0, HEADER, w, h - HEADER)];
    for (let d = 0; d < days; d++) {
        const x = gutter + d * colW;
        boxes.push(line(x + colW * 0.3, top, colW * 0.4));
        boxes.push({ kind: Kind.Outline, x, y: top + 32, w: colW, h: h - top });
        boxes.push(accent(x + 4, top + 60 + vary(d, 0, 1) * (h * 0.45), colW - 8, 54 + (d % 3) * 26));
    }
    for (let y = top + 52; y < h; y += 52) {
        boxes.push(line(10, y, 34, 16));
    }
    return boxes;
};

const graph: Template = (w, h) => {
    const bottom = h - 56;
    const top = HEADER + 70;
    const bars = w > 760 ? 12 : 6;
    const step = (w - 110) / bars;
    const boxes = [surface(0, HEADER, w, h - HEADER)];
    for (let i = 0; i < 3; i++) {
        boxes.push(rect(w / 2 - 150 + i * 105, HEADER + 24, 14, 14, 3));
        boxes.push(line(w / 2 - 130 + i * 105, HEADER + 22, 64));
    }
    for (let i = 0; i <= 5; i++) {
        boxes.push(line(20, top + ((bottom - top) * i) / 5 - 8, 34, 16));
    }
    for (let i = 0; i < bars; i++) {
        const barH = (bottom - top) * vary(i, 0.2, 0.95);
        boxes.push(accent(80 + i * step, bottom - barH, step * 0.62, barH));
        boxes.push(line(80 + i * step, bottom + 14, step * 0.6, 16));
    }
    return boxes;
};

const pivot: Template = (w, h) => {
    const cols = w > 760 ? 6 : 3;
    const colW = (w - 2 * PAD) / (cols + 1);
    const top = HEADER + PAD;
    const boxes = [surface(0, HEADER, w, h - HEADER)];
    boxes.push({ kind: Kind.Tint, x: PAD, y: top, w: w - 2 * PAD, h: 68 });
    for (let y = top, row = 0; y < h - 34; y += 34, row++) {
        boxes.push(line(PAD + 10 + (row % 4 ? 20 : 0), y + 8, colW * vary(row, 0.4, 0.7)));
        for (let c = 1; c <= cols; c++) {
            const cw = colW * vary(row * cols + c, 0.25, 0.5);
            boxes.push(line(PAD + (c + 1) * colW - cw - 10, y + 8, cw));
        }
    }
    return boxes;
};

const neutral: Template = (w, h) => {
    const boxes = [surface(0, HEADER, w, h - HEADER)];
    boxes.push(line(PAD, HEADER + 28, w * 0.25, 34));
    for (let y = HEADER + 88, i = 0; y < h - 30; y += 34, i++) {
        boxes.push(line(PAD, y, (w - 2 * PAD) * vary(i, 0.4, 0.92)));
    }
    return boxes;
};

const TEMPLATES = new Map<string, Template>(
    Object.entries({ list, kanban, form, calendar, graph, pivot })
);

export function genericLayout(viewType: string, width: number, height: number): Layout {
    const template = TEMPLATES.get(viewType) ?? neutral;
    return toLayout([...template(width, height), ...header(width)], width);
}
