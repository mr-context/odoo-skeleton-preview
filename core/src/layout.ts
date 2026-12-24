/** @odoo-module **/

/** What a block looks like. Numbers are persisted: never renumber them. */
export const Kind = {
    /** Opaque panel using the view background (sheet, card...). */
    Surface: 0,
    Line: 1,
    Rect: 2,
    Circle: 3,
    /** Outline only. */
    Outline: 4,
    /** Slightly tinted zone (table header, coloured column...). */
    Tint: 5,
    /** Page background, when it shows again inside a panel. */
    Base: 6,
} as const;

/**
 * [kind, x, y, width, height, radius, colour?]
 * x and width are in 1/10000 of the container width, the rest in pixels. The
 * colour is 0xRRGGBB, only present for vivid elements.
 */
export type Block =
    | [number, number, number, number, number, number]
    | [number, number, number, number, number, number, number];
export type Layout = Block[];

export const X_SCALE = 10000;
export const MAX_BLOCKS = 480;

/** Pixel based block, as measured or drawn, before normalisation. */
export interface Box {
    kind: number;
    x: number;
    y: number;
    w: number;
    h: number;
    r?: number;
    /** 0xRRGGBB */
    color?: number;
}

/** Colours of the host, as computed by the browser. */
export interface Palette {
    /** Panels: sheets, cards, lists... */
    surface: string;
    /** The page itself. */
    base: string;
}

/** Returns a colour worth remembering, or undefined for greys and see-through ones. */
export function vividColor(css: string): number | undefined {
    const match = /^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/.exec(css);
    if (!match || Number(match[4] ?? 1) < 0.5) {
        return undefined;
    }
    const [r, g, b] = [Number(match[1]), Number(match[2]), Number(match[3])];
    return Math.max(r, g, b) - Math.min(r, g, b) < 24 ? undefined : (r << 16) | (g << 8) | b;
}

/** Joins text fragments that sit next to each other on the same line. */
export function mergeLines(boxes: Box[], maxGap = 8): Box[] {
    const merged: Box[] = [];
    for (const box of boxes) {
        const prev = merged[merged.length - 1];
        if (
            prev &&
            prev.kind === Kind.Line &&
            box.kind === Kind.Line &&
            Math.abs(prev.y - box.y) <= 3 &&
            box.x <= prev.x + prev.w + maxGap &&
            box.x + box.w >= prev.x - maxGap
        ) {
            const x = Math.min(prev.x, box.x);
            prev.w = Math.max(prev.x + prev.w, box.x + box.w) - x;
            prev.h = Math.max(prev.y + prev.h, box.y + box.h) - Math.min(prev.y, box.y);
            prev.y = Math.min(prev.y, box.y);
            prev.x = x;
        } else {
            merged.push({ ...box });
        }
    }
    return merged;
}

export function toLayout(boxes: Box[], width: number): Layout {
    const scale = X_SCALE / Math.max(1, width);
    return boxes
        .slice(0, MAX_BLOCKS)
        .map((b) => {
            const x = Math.round(b.x * scale);
            const w = Math.round(b.w * scale);
            const [y, h, r] = [Math.round(b.y), Math.round(b.h), Math.round(b.r ?? 0)];
            return b.color === undefined
                ? [b.kind, x, y, w, h, r]
                : [b.kind, x, y, w, h, r, b.color];
        });
}

/** Mirrors a layout horizontally, for right-to-left interfaces. */
export function mirror(layout: Layout): Layout {
    return layout.map((block) => {
        const copy: Block = [...block];
        copy[1] = X_SCALE - block[1] - block[3];
        return copy;
    });
}
