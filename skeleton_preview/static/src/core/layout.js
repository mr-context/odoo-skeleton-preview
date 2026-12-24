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
    /** Main colour of the host. Only used by the generic templates. */
    Accent: 7,
    /** A label of the interface, never a value. The radius holds its font size. */
    Text: 8,
};
export const X_SCALE = 10000;
export const MAX_BLOCKS = 480;
export const BOLD = 100;
export const MAX_LABEL = 60;
function parseColor(css) {
    const match = /^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/.exec(css);
    return match && [Number(match[1]), Number(match[2]), Number(match[3]), Number(match[4] ?? 1)];
}
/** The colour really seen when `css` is painted over `under`. */
export function blend(css, under) {
    const top = parseColor(css);
    const bottom = parseColor(under);
    if (!top || !bottom || top[3] >= 1) {
        return css;
    }
    const mix = (i) => Math.round(top[i] * top[3] + bottom[i] * (1 - top[3]));
    return `rgb(${mix(0)}, ${mix(1)}, ${mix(2)})`;
}
/** Too dark to be recognised once faded. */
export function isDim(css) {
    const color = parseColor(css);
    return !!color && Math.max(color[0], color[1], color[2]) < 110;
}
/** Whether a computed `box-shadow` draws anything. */
export function hasShadow(css) {
    for (const [, color, lengths] of css.matchAll(/(rgba?\([^)]*\))([^,]*)/g)) {
        if (parseColor(color)?.[3] !== 0 && /[1-9]/.test(lengths)) {
            return true;
        }
    }
    return false;
}
/** Returns a colour worth remembering, or undefined for greys and see-through ones. */
export function vividColor(css, threshold = 24) {
    const color = parseColor(css);
    if (!color || color[3] < 0.5) {
        return undefined;
    }
    const [r, g, b] = color;
    return Math.max(r, g, b) - Math.min(r, g, b) < threshold
        ? undefined
        : (r << 16) | (g << 8) | b;
}
/** Joins text fragments that sit next to each other on the same line. */
export function mergeLines(boxes, maxGap = 8) {
    const merged = [];
    for (const box of boxes) {
        const prev = merged[merged.length - 1];
        if (prev &&
            prev.kind === Kind.Line &&
            box.kind === Kind.Line &&
            Math.abs(prev.y - box.y) <= 3 &&
            box.x <= prev.x + prev.w + maxGap &&
            box.x + box.w >= prev.x - maxGap) {
            const x = Math.min(prev.x, box.x);
            prev.w = Math.max(prev.x + prev.w, box.x + box.w) - x;
            prev.h = Math.max(prev.y + prev.h, box.y + box.h) - Math.min(prev.y, box.y);
            prev.y = Math.min(prev.y, box.y);
            prev.x = x;
        }
        else {
            merged.push({ ...box });
        }
    }
    return merged;
}
export function toLayout(boxes, width) {
    const scale = X_SCALE / Math.max(1, width);
    return boxes
        .slice(0, MAX_BLOCKS)
        .map((b) => {
        const x = Math.round(b.x * scale);
        const w = Math.round(b.w * scale);
        const [y, h, r] = [Math.round(b.y), Math.round(b.h), Math.round(b.r ?? 0)];
        if (b.kind === Kind.Text) {
            const label = (b.text ?? "").slice(0, MAX_LABEL);
            return [b.kind, x, y, w, h, r + (b.bold ? BOLD : 0), label];
        }
        return b.color === undefined
            ? [b.kind, x, y, w, h, r]
            : [b.kind, x, y, w, h, r, b.color];
    });
}
/** Mirrors a layout horizontally, for right-to-left interfaces. */
export function mirror(layout) {
    return layout.map((block) => {
        const copy = [...block];
        copy[1] = X_SCALE - block[1] - block[3];
        return copy;
    });
}
