/** @odoo-module **/
import { drawHeader } from "./blueprint";
import { Kind } from "./layout";
const HEADER = 60;
const PAD = 16;
const box = (kind, x, y, w, h, r = 0) => ({
    kind, x, y, w, h, r,
});
const FRAMES = new Map(Object.entries({
    kanban: () => [],
    form: (w, h) => [
        box(Kind.Surface, PAD, HEADER + PAD, w - 2 * PAD, h - HEADER, 4),
        box(Kind.Outline, PAD, HEADER + PAD, w - 2 * PAD, h - HEADER, 4),
    ],
    calendar: (w, h) => {
        const gutter = 60;
        const colW = (w - gutter) / 7;
        const boxes = [box(Kind.Surface, 0, HEADER, w, h - HEADER)];
        for (let d = 0; d < 7; d++) {
            const x = gutter + d * colW;
            boxes.push(box(Kind.Line, x + colW * 0.35, HEADER + PAD, colW * 0.3, 18));
            boxes.push(box(Kind.Outline, x, HEADER + 48, colW + 1, h - HEADER));
        }
        return boxes;
    },
    graph: (w, h) => [
        box(Kind.Surface, 0, HEADER, w, h - HEADER),
        box(Kind.Tint, 60, HEADER + 70, w - 60 - PAD, h - HEADER - 130),
    ],
}));
export function drawFrame(viewType, screen) {
    const { width: w, height: h } = screen;
    const frame = FRAMES.get(viewType);
    return [
        ...drawHeader(screen, null, viewType === "form"),
        ...(frame ? frame(w, h) : [box(Kind.Surface, 0, HEADER, w, h - HEADER)]),
    ];
}
