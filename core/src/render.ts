/** @odoo-module **/

import { BOLD, Kind, X_SCALE, type Layout, type Palette } from "./layout";

/** Share of a text line box that is actually painted. */
const LINE_FILL = 0.55;

/**
 * Colours come from the host page, through the custom properties
 * --skp-surface, --skp-base, --skp-text and --skp-accent.
 */
const STYLE = `
.o_skp_layer {
    position: absolute;
    overflow: hidden;
    contain: strict;
    pointer-events: auto;
    cursor: progress;
    background: var(--skp-base);
    animation: appear .12s ease-out;
    transition: opacity .16s ease-out;
}
.o_skp_layer.instant { animation: none; }
.o_skp_layer.leaving { opacity: 0; pointer-events: none; }
.o_skp_layer::after {
    content: "";
    position: absolute;
    inset: 0;
    background: linear-gradient(100deg, transparent 30%, var(--skp-surface) 50%, transparent 70%);
    opacity: .55;
    animation: shimmer 1.6s ease-in-out infinite;
    will-change: transform;
}
svg { display: block; fill: var(--skp-text); }
.k${Kind.Surface} { fill: var(--skp-surface); }
.k${Kind.Base} { fill: var(--skp-base); }
.k${Kind.Line}, .k${Kind.Rect}, .k${Kind.Circle} { fill-opacity: .11; }
.k${Kind.Tint} { fill-opacity: .035; }
.k${Kind.Outline} { fill: none; stroke: var(--skp-text); stroke-opacity: .1; }
.vivid { fill-opacity: .45; }
.zone { fill-opacity: .75; }
.k${Kind.Accent} { fill: var(--skp-accent); fill-opacity: .4; }
/* How many records there are is not known yet. */
.fading svg { mask-image: linear-gradient(#000 30%, transparent 92%); }
text { fill-opacity: .7; text-anchor: middle; }
@keyframes appear { from { opacity: 0; } }
@keyframes shimmer { from { transform: translateX(-100%); } to { transform: translateX(100%); } }
@media (prefers-reduced-motion: reduce) {
    .o_skp_layer { animation: none; transition: none; }
    .o_skp_layer::after { display: none; }
}
`;

export interface Area {
    left: number;
    top: number;
    width: number;
    height: number;
}

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
const escape = (s: string): string => s.replace(/[&<>"]/g, (c) => ESCAPES[c]!);

const f = (n: number): number => Math.round(n * 10) / 10;

function rectPath(x: number, y: number, w: number, h: number, radius: number): string {
    const r = f(Math.min(radius, w / 2, h / 2));
    if (r <= 0) {
        return `M${f(x)} ${f(y)}h${f(w)}v${f(h)}h${f(-w)}z`;
    }
    const arc = (dx: number, dy: number) => `a${r} ${r} 0 0 1 ${dx} ${dy}`;
    const [iw, ih] = [f(w - 2 * r), f(h - 2 * r)];
    return (
        `M${f(x + r)} ${f(y)}h${iw}${arc(r, r)}v${ih}${arc(-r, r)}` +
        `h${-iw}${arc(-r, -r)}v${-ih}${arc(r, -r)}z`
    );
}

/** Neighbours that look the same share one path: a page is a few dozen nodes. */
export function toSvg(layout: Layout, width: number, height: number): string {
    const scale = width / X_SCALE;
    let svg = "";
    let path = "";
    let current = "";
    const flush = () => {
        if (path) {
            svg += `<path ${current} d="${path}"/>`;
            path = "";
        }
    };
    for (const [kind, bx, by, bw, bh, radius, color] of layout) {
        if (by > height) {
            continue;
        }
        if (typeof color === "string") {
            flush();
            current = "";
            const bold = radius >= BOLD;
            const size = bold ? radius - BOLD : radius;
            // Centred on its box: right in both writing directions.
            svg +=
                `<text x="${f((bx + bw / 2) * scale)}" y="${f(by + bh / 2 + size * 0.35)}" ` +
                `font-size="${size}"${bold ? ' font-weight="500"' : ""}>${escape(color)}</text>`;
            continue;
        }
        const attributes =
            color === undefined
                ? `class="k${kind}"`
                : `class="${kind === Kind.Tint ? "zone" : "vivid"}" fill="#${color.toString(16).padStart(6, "0")}"`;
        // Zones may be nested: in one path, the inner one would disappear.
        if (attributes !== current || kind === Kind.Tint) {
            flush();
            current = attributes;
        }
        const [x, w] = [bx * scale, bw * scale];
        if (kind === Kind.Line) {
            const h = Math.max(6, bh * LINE_FILL);
            path += rectPath(x, by + (bh - h) / 2, w, h, 4);
        } else if (kind === Kind.Outline) {
            path += rectPath(x + 0.5, by + 0.5, Math.max(0, w - 1), Math.max(0, bh - 1), radius);
        } else {
            path += rectPath(x, by, w, bh, kind === Kind.Circle ? bh : radius);
        }
    }
    flush();
    return `<svg width="${f(width)}" height="${f(height)}" aria-hidden="true">${svg}</svg>`;
}

/**
 * Where previews are displayed.
 *
 * A shadow root, for speed first: adding anything to the document makes the
 * browser match it against every rule of the page, which costs far more than
 * drawing the preview. It also protects both sides from each other's styles.
 */
export class Stage {
    private root: ShadowRoot;
    private current: { layer: HTMLElement; area: Area } | null = null;

    constructor(host: HTMLElement) {
        this.root = host.attachShadow({ mode: "open" });
        const style = document.createElement("style");
        style.textContent = STYLE;
        this.root.appendChild(style);
    }

    /** Displays a preview and returns the function that removes it. */
    show(layout: Layout, area: Area, instant = false, fading = false): (animate: boolean) => void {
        const layer = document.createElement("div");
        layer.className = instant ? "o_skp_layer instant" : "o_skp_layer";
        layer.classList.toggle("fading", fading);
        layer.style.cssText =
            `left:${area.left}px;top:${area.top}px;` +
            `width:${area.width}px;height:${area.height}px`;
        layer.innerHTML = toSvg(layout, area.width, area.height);
        this.root.appendChild(layer);
        this.current = { layer, area };
        return (animate) => {
            if (this.current?.layer === layer) {
                this.current = null;
            }
            if (animate) {
                layer.classList.add("leaving");
                setTimeout(() => layer.remove(), 200);
            } else {
                layer.remove();
            }
        };
    }

    /** Draws something more accurate in the preview being displayed. */
    redraw(layout: Layout, fading = false): void {
        const svg = this.current?.layer.querySelector("svg");
        if (this.current && svg) {
            this.current.layer.classList.toggle("fading", fading);
            svg.outerHTML = toSvg(layout, this.current.area.width, this.current.area.height);
        }
    }

    /** Keeps the preview over `zone` only; the rest of the page can be used. */
    confine(zone: Area): void {
        if (!this.current) {
            return;
        }
        const { layer, area } = this.current;
        const top = zone.top - area.top;
        const left = zone.left - area.left;
        const right = area.width - left - zone.width;
        const bottom = area.height - top - zone.height;
        layer.style.clipPath = `inset(${f(top)}px ${f(right)}px ${f(bottom)}px ${f(left)}px)`;
    }

    /** Colours of the page, in the format used by computed styles. */
    readPalette(): Palette {
        const probe = document.createElement("div");
        this.root.appendChild(probe);
        const read = (name: string) => {
            probe.style.backgroundColor = `var(--skp-${name})`;
            return getComputedStyle(probe).backgroundColor;
        };
        const palette = { surface: read("surface"), base: read("base") };
        probe.remove();
        return palette;
    }
}
