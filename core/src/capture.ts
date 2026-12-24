/** @odoo-module **/

import {
    Kind,
    blend,
    hasShadow,
    isDim,
    mergeLines,
    toLayout,
    vividColor,
    MAX_BLOCKS,
    MAX_LABEL,
    type Box,
    type Layout,
    type Palette,
} from "./layout";

/** Only what fits on a screen matters, even on huge pages. */
const MAX_ELEMENTS = 4000;

const MEDIA = "img,svg,canvas,video,iframe,picture";
const ICONS = "i.fa,i.oi,span.fa,span.oi";
const CHIPS = "button,.btn,.badge,.o_tag";
/** Parts of the interface, as opposed to the data of the user. */
const LABELS =
    ".o_list_table thead th,.o_form_label,.o_notebook .nav-link,.o_horizontal_separator," +
    ".o_control_panel_main_buttons button";
/** Name of the screen; on a form, this would be the name of the record. */
const TITLE = ".o_control_panel .o_breadcrumb .active,.o_control_panel .o_last_breadcrumb_item";
const IGNORED = "script,style,template,noscript,.o_skp_layer";

interface Clip {
    left: number;
    top: number;
    right: number;
    bottom: number;
}

function intersect(a: Clip, b: Clip): Clip {
    return {
        left: Math.max(a.left, b.left),
        top: Math.max(a.top, b.top),
        right: Math.min(a.right, b.right),
        bottom: Math.min(a.bottom, b.bottom),
    };
}

function isTransparent(color: string): boolean {
    return color === "transparent" || /^rgba\(.*,\s*0(\.0+)?\)$/.test(color);
}

/** Above this area (px²), a picture or a chart is drawn as a light zone. */
const LARGE_MEDIA = 60000;
/** Zones (cards, calendar events...) are often pastel, yet clearly visible. */
const ZONE_THRESHOLD = 9;

interface Step {
    node: Node;
    clip: Clip;
    /** Background colour the node is painted on. */
    background: string;
}

/**
 * Measures what is on screen in `root` and produces its silhouette.
 *
 * It only looks at what is painted (text, media, controls, panels) and knows
 * nothing about views, so it works for any screen. Only geometry is kept: no
 * text, value or image ever leaves this class.
 *
 * The work is resumable, so that it can be spread over idle periods.
 */
export class Capture {
    private origin: DOMRect;
    private boxes: Box[] = [];
    private range = document.createRange();
    private stack: Step[] = [];
    private visited = 0;

    constructor(
        root: HTMLElement,
        private palette: Palette,
        private hasTitle = false
    ) {
        this.origin = root.getBoundingClientRect();
        if (this.origin.width >= 1 && this.origin.height >= 1) {
            this.stack.push({ node: root, clip: this.origin, background: palette.base });
        }
    }

    /** Works while `hasTime()`; returns true once the silhouette is complete. */
    run(hasTime: () => boolean): boolean {
        for (let i = 1; this.stack.length; i++) {
            if (this.visited > MAX_ELEMENTS || this.boxes.length >= MAX_BLOCKS * 2) {
                this.stack = [];
                break;
            }
            this.visit(this.stack.pop()!);
            if (i % 20 === 0 && !hasTime()) {
                return !this.stack.length;
            }
        }
        return true;
    }

    getLayout(): Layout {
        return toLayout(mergeLines(this.boxes), this.origin.width);
    }

    private push(kind: number, rect: Clip, clip: Clip, radius = 0, color?: number): void {
        const r = intersect(rect, clip);
        const w = r.right - r.left;
        const h = r.bottom - r.top;
        if (w >= 3 && h >= 3) {
            const x = r.left - this.origin.left;
            this.boxes.push({ kind, x, y: r.top - this.origin.top, w, h, r: radius, color });
        }
    }

    private visitText(node: Node, clip: Clip): void {
        this.range.selectNodeContents(node);
        const rects = this.range.getClientRects();
        if (rects.length === 1 && this.visitLabel(node, rects[0]!, clip)) {
            return;
        }
        for (let i = 0; i < Math.min(rects.length, 12); i++) {
            this.push(Kind.Line, rects[i]!, clip);
        }
    }

    /** Keeps the words of the interface itself: they do not depend on the data. */
    private visitLabel(node: Node, rect: DOMRect, clip: Clip): boolean {
        const el = node.parentElement;
        const isVisible =
            rect.left >= clip.left - 1 &&
            rect.right <= clip.right + 1 &&
            rect.top >= clip.top &&
            rect.bottom <= clip.bottom;
        if (!el || !isVisible || !(el.closest(LABELS) || (this.hasTitle && el.closest(TITLE)))) {
            return false;
        }
        const style = getComputedStyle(el);
        let text = (node.nodeValue ?? "").trim().replace(/\s+/g, " ");
        if (text.length > MAX_LABEL) {
            return false;
        }
        if (style.textTransform === "uppercase") {
            text = text.toUpperCase();
        }
        this.boxes.push({
            kind: Kind.Text,
            x: rect.left - this.origin.left,
            y: rect.top - this.origin.top,
            w: rect.width,
            h: rect.height,
            r: parseFloat(style.fontSize) || 14,
            bold: Number(style.fontWeight) >= 500,
            text,
        });
        return true;
    }

    private visit({ node, clip, background }: Step): void {
        if (!(node instanceof Element)) {
            this.visitText(node, clip);
            return;
        }
        const el = node;
        this.visited++;
        if (el.matches(IGNORED)) {
            return;
        }
        const rect = el.getBoundingClientRect();
        const hasBox = rect.width > 0 && rect.height > 0;
        if (
            hasBox &&
            (rect.bottom <= clip.top ||
                rect.top >= clip.bottom ||
                rect.right <= clip.left ||
                rect.left >= clip.right)
        ) {
            return;
        }
        const style = getComputedStyle(el);
        if (style.display === "none" || style.opacity === "0") {
            return;
        }
        const visible = style.visibility === "visible";
        const radius = Math.min(parseFloat(style.borderTopLeftRadius) || 0, 40);
        if (hasBox && visible) {
            if (el.matches(MEDIA)) {
                const round =
                    Math.abs(rect.width - rect.height) < 2 &&
                    (style.borderTopLeftRadius.endsWith("%") || radius >= rect.width / 2);
                const kind = round
                    ? Kind.Circle
                    : rect.width * rect.height > LARGE_MEDIA
                      ? Kind.Tint
                      : Kind.Rect;
                this.push(kind, rect, clip, radius);
                return;
            }
            if (el.matches(ICONS)) {
                this.push(Kind.Rect, rect, clip, 4, vividColor(style.color));
                return;
            }
            if (el instanceof HTMLInputElement && /^(checkbox|radio)$/.test(el.type)) {
                this.push(Kind.Rect, rect, clip, el.type === "radio" ? rect.width : 3);
                return;
            }
            if (
                el instanceof HTMLInputElement ||
                el instanceof HTMLTextAreaElement ||
                el instanceof HTMLSelectElement
            ) {
                const text = el.value || el.getAttribute("placeholder") || "";
                if (text) {
                    const w = Math.min(rect.width, 24 + text.length * 7);
                    const h = Math.min(rect.height, 22);
                    const left = style.direction === "rtl" ? rect.right - w : rect.left;
                    const top = rect.top + Math.min(8, (rect.height - h) / 2);
                    this.push(Kind.Line, { left, top, right: left + w, bottom: top + h }, clip);
                }
                return;
            }
            const color = blend(style.backgroundColor, background);
            const painted = !isTransparent(color) && color !== background;
            if (painted && el.matches(CHIPS)) {
                // Dark themes use very dim chips: their text tells the colour better.
                const own = vividColor(color);
                const text = vividColor(style.color);
                const chip = isDim(color) ? (text ?? own) : own;
                this.push(Kind.Rect, rect, clip, radius, chip);
                for (const child of el.matches(LABELS) ? el.childNodes : []) {
                    if (child.nodeType === Node.TEXT_NODE && child.nodeValue?.trim()) {
                        this.range.selectNodeContents(child);
                        this.visitLabel(child, this.range.getBoundingClientRect(), clip);
                    }
                }
                return;
            }
            if (rect.width >= 3 && rect.height >= 4 && rect.height < 16) {
                // Progress bar, gauge... and the coloured parts it is made of.
                const part = vividColor(color);
                if (painted && (rect.width >= 24 || part !== undefined)) {
                    this.push(Kind.Rect, rect, clip, radius, part);
                    background = color;
                }
            }
            const big = rect.width >= 24 && rect.height >= 16;
            if (big && painted) {
                background = color;
                const { surface, base } = this.palette;
                const kind =
                    background === surface
                        ? Kind.Surface
                        : background === base
                          ? Kind.Base
                          : Kind.Tint;
                const tint =
                    kind === Kind.Tint ? vividColor(background, ZONE_THRESHOLD) : undefined;
                this.push(kind, rect, clip, radius, tint);
            }
            if (
                big &&
                !el.matches("td,th") &&
                (hasShadow(style.boxShadow) ||
                    (parseFloat(style.borderTopWidth) > 0 &&
                        parseFloat(style.borderBottomWidth) > 0 &&
                        parseFloat(style.borderLeftWidth) + parseFloat(style.borderRightWidth) >
                            0 &&
                        !isTransparent(style.borderTopColor)))
            ) {
                this.push(Kind.Outline, rect, clip, radius);
            }
        }
        const inner =
            hasBox && (style.overflowX !== "visible" || style.overflowY !== "visible")
                ? intersect(clip, rect)
                : clip;
        // Last in, first out: pushed backwards to be visited in painting order.
        for (let child = el.lastChild; child; child = child.previousSibling) {
            if (
                child instanceof Element ||
                (child.nodeType === Node.TEXT_NODE && visible && child.nodeValue?.trim())
            ) {
                this.stack.push({ node: child, clip: inner, background });
            }
        }
    }
}
