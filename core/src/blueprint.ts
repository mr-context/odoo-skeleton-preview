/** @odoo-module **/

import { Kind, type Box } from "./layout";

/**
 * Reads the description of a view (its "arch"), which Odoo receives before any
 * data, and draws the screen it announces: real titles and columns, with
 * placeholders for the values only.
 */

/** The little that is needed from an XML element. */
export interface Xml {
    tagName: string;
    children: Iterable<Xml>;
    getAttribute(name: string): string | null;
}
type Fields = Record<string, { string?: string; type?: string; relation?: string } | undefined>;
/** Fields of the models used by the view, by model. */
export type Models = Record<string, Fields | undefined>;

type Shape = "text" | "number" | "date" | "badge" | "tags" | "avatar" | "check" | "icon" | "image" | "list";
/** Persisted, hence the short form: [shape, label]. */
type Item = [shape: Shape, label: string];
interface Group {
    title: string;
    items: Item[];
}
type Part =
    | { p: "title" }
    | { p: "groups"; groups: Group[] }
    | { p: "text" }
    | { p: "list"; cols: Item[] }
    | { p: "tabs"; labels: string[]; parts: Part[] };
export interface Spec {
    type: string;
    create: boolean;
    /** Number of views in the switcher. */
    views: number;
    cols?: Item[];
    /** Kanban: lines of a card. */
    rows?: Item[][];
    grouped?: boolean;
    bar?: boolean;
    small?: boolean;
    parts?: Part[];
    buttons?: number;
    status?: boolean;
    chatter?: boolean;
}

const isTrue = (v: string | null): boolean => v !== null && /^(1|true)$/i.test(v.trim());
const isFalse = (v: string | null): boolean => v !== null && /^(0|false)$/i.test(v.trim());

/**
 * Conditions depend on the record, which is not known yet. "not partner_id" is
 * a field hidden when empty: most likely there. Other conditions are not.
 */
function isShown(el: Xml): boolean {
    const condition = (el.getAttribute("invisible") ?? "").trim();
    return !condition || isFalse(condition) || /^not \w+$/.test(condition);
}

const has = (el: Xml, name: string): boolean =>
    ` ${el.getAttribute("class") ?? ""} `.includes(` ${name} `);

function find(el: Xml, test: (el: Xml) => boolean): Xml | null {
    for (const child of el.children) {
        const found = test(child) ? child : find(child, test);
        if (found) {
            return found;
        }
    }
    return null;
}

function toItem(el: Xml, fields: Fields): Item {
    const field = fields[el.getAttribute("name") ?? ""];
    const widget = el.getAttribute("widget") ?? "";
    const type = field?.type ?? "";
    const label = isTrue(el.getAttribute("nolabel"))
        ? ""
        : (el.getAttribute("string") ?? field?.string ?? "").slice(0, 60);
    let shape: Shape = "text";
    if (/avatar/.test(widget)) {
        shape = "avatar";
    } else if (/badge|label_selection/.test(widget)) {
        shape = "badge";
    } else if (/tags/.test(widget)) {
        shape = "tags";
    } else if (/image|contact_image/.test(widget) || type === "binary") {
        shape = "image";
    } else if (/activity|handle|priority|favorite|toggle|state_selection/.test(widget)) {
        shape = "icon";
    } else if (type === "boolean") {
        shape = "check";
    } else if (/^(integer|float|monetary)$/.test(type)) {
        shape = "number";
    } else if (/^date/.test(type)) {
        shape = "date";
    } else if (/^(one2many|many2many)$/.test(type)) {
        shape = "list";
    }
    return [shape, label];
}

function readColumns(list: Xml, fields: Fields): Item[] {
    const cols: Item[] = [];
    for (const el of list.children) {
        if (
            isTrue(el.getAttribute("column_invisible")) ||
            isTrue(el.getAttribute("invisible")) ||
            el.getAttribute("optional") === "hide"
        ) {
            continue;
        }
        // Odoo 20: several fields in one column. A condition hides one cell, not
        // the column: only what is always hidden is skipped.
        const field =
            el.tagName === "column"
                ? find(
                      el,
                      (c) =>
                          c.tagName === "field" &&
                          !isTrue(c.getAttribute("invisible")) &&
                          !isTrue(c.getAttribute("column_invisible"))
                  )
                : el;
        if (field?.tagName === "field") {
            const [shape, own] = toItem(field, fields);
            const label = el.getAttribute("string") ?? own;
            // Drag handles have no title; two variants of a column share theirs.
            const isHandle = el.getAttribute("widget") === "handle";
            if (isHandle || !label || !cols.some((col) => col[1] === label)) {
                cols.push([shape, isHandle ? "" : label]);
            }
        } else if (el.tagName === "button" && isShown(el)) {
            cols.push(["icon", ""]);
        }
    }
    return cols.slice(0, 20);
}

/** Lines of a card. Containers laid out in a row give one line. */
function readCard(card: Xml, fields: Fields): Item[][] {
    const rows: Item[][] = [];
    const collect = (el: Xml, into: Item[]) => {
        for (const child of el.children) {
            if (!isShown(child) || child.getAttribute("t-else") !== null) {
                continue;
            }
            if (child.tagName === "field") {
                into.push(toItem(child, fields));
            } else if (child.tagName !== "widget") {
                collect(child, into);
            }
        }
    };
    const visit = (el: Xml) => {
        for (const child of el.children) {
            if (!isShown(child) || child.getAttribute("t-else") !== null) {
                continue;
            }
            if (child.tagName === "field") {
                rows.push([toItem(child, fields)]);
                continue;
            }
            const inRow =
                child.tagName === "footer" || has(child, "d-flex") || has(child, "o_kanban_record_bottom");
            if (inRow && !has(child, "flex-column")) {
                const items: Item[] = [];
                collect(child, items);
                if (items.length) {
                    rows.push(items.slice(0, 5));
                }
            } else if (child.tagName !== "widget") {
                visit(child);
            }
        }
    };
    visit(card);
    return rows.slice(0, 9);
}

function readGroup(el: Xml, fields: Fields): Group {
    const items: Item[] = [];
    let label: string | null = null;
    for (const child of el.children) {
        if (!isShown(child)) {
            continue;
        }
        if (child.tagName === "label") {
            const field = fields[child.getAttribute("for") ?? ""];
            label = child.getAttribute("string") ?? field?.string ?? "";
        } else if (child.tagName === "field") {
            const item = toItem(child, fields);
            items.push(label === null ? item : [item[0], label]);
            label = null;
        } else if (label !== null) {
            items.push(["text", label]);
            label = null;
        }
    }
    return { title: (el.getAttribute("string") ?? "").slice(0, 60), items: items.slice(0, 14) };
}

function readParts(root: Xml, fields: Fields, models: Models, depth = 0): Part[] {
    const parts: Part[] = [];
    for (const el of root.children) {
        if (!isShown(el) || has(el, "oe_button_box") || el.getAttribute("name") === "button_box") {
            continue;
        }
        if (has(el, "oe_title")) {
            parts.push({ p: "title" });
        } else if (el.tagName === "group") {
            const inner = [...el.children].filter((c) => c.tagName === "group" && isShown(c));
            const groups = (inner.length ? inner : [el]).map((g) => {
                // Groups may be nested further: they end up below each other.
                const own = readGroup(g, fields);
                for (const sub of g.children) {
                    if (sub.tagName === "group" && isShown(sub)) {
                        own.items.push(...readGroup(sub, fields).items);
                    }
                }
                return own;
            });
            const filled = groups.filter((g) => g.items.length || g.title);
            if (filled.length) {
                parts.push({ p: "groups", groups: filled.slice(0, 6) });
            }
        } else if (el.tagName === "notebook") {
            const pages = [...el.children].filter((c) => c.tagName === "page" && isShown(c));
            if (pages.length && depth < 2) {
                parts.push({
                    p: "tabs",
                    labels: pages.slice(0, 10).map((c) => (c.getAttribute("string") ?? "").slice(0, 40)),
                    parts: readParts(pages[0]!, fields, models, depth + 1),
                });
            }
        } else if (el.tagName === "field") {
            // Direct children only: the form of a line may have lists of its own.
            const list = [...el.children].find((c) => /^(list|tree)$/.test(c.tagName));
            const item = toItem(el, fields);
            if (list) {
                const relation = fields[el.getAttribute("name") ?? ""]?.relation ?? "";
                parts.push({ p: "list", cols: readColumns(list, models[relation] ?? {}) });
            } else if (item[0] !== "image") {
                parts.push({ p: "text" });
            }
        } else if (["div", "t", "section"].includes(el.tagName)) {
            parts.push(...readParts(el, fields, models, depth));
        }
    }
    return parts.slice(0, 12);
}

/** Returns null for the views that do not describe their content. */
export function readView(
    type: string, root: Xml, model: string, models: Models, views: number
): Spec | null {
    const fields = models[model] ?? {};
    const spec: Spec = { type, views, create: !isFalse(root.getAttribute("create")) };
    if (type === "list") {
        spec.cols = readColumns(root, fields);
        return spec.cols.length ? spec : null;
    }
    if (type === "kanban") {
        const card = find(root, (el) => /^(card|kanban-box)$/.test(el.getAttribute("t-name") ?? ""));
        spec.rows = card ? readCard(card, fields) : [];
        spec.grouped = Boolean(root.getAttribute("default_group_by"));
        spec.bar = Boolean(find(root, (el) => el.tagName === "progressbar"));
        spec.small = has(root, "o_kanban_small_column");
        return spec.rows.length ? spec : null;
    }
    if (type === "form") {
        const header = find(root, (el) => el.tagName === "header");
        const sheet = find(root, (el) => el.tagName === "sheet") ?? root;
        const actions = header ? [...header.children] : [];
        spec.buttons = actions.filter((el) => el.tagName === "button" && isShown(el)).length;
        spec.status = actions.some((el) => /statusbar/.test(el.getAttribute("widget") ?? ""));
        spec.chatter = Boolean(find(root, (el) => el.tagName === "chatter" || has(el, "oe_chatter")));
        spec.parts = readParts(sheet, fields, models);
        return spec.parts.length ? spec : null;
    }
    return null;
}

// -------------------------------------------------------------------- Drawing

/** Width of a text on this page, in pixels. */
export type Measure = (text: string, size: number, bold: boolean) => number;

export interface Screen {
    width: number;
    height: number;
    measure: Measure;
    /** Name of the screen, when it is known. */
    title?: string;
    /** Label of the button that creates a record. */
    create?: string;
    grouped?: boolean;
}

const HEADER = 60;
const PAD = 16;
const FONT = 14;

const box = (kind: number, x: number, y: number, w: number, h: number, r = 0): Box => ({
    kind, x, y, w, h, r,
});
const line = (x: number, y: number, w: number): Box => box(Kind.Line, x, y, w, 18);
/** The same place always gets the same width: nothing moves between two draws. */
const vary = (i: number, min: number, max: number): number =>
    min + (((i * 7919 + 13) % 97) / 97) * (max - min);

function text(screen: Screen, label: string, x: number, y: number, size = FONT, bold = false): Box {
    const w = screen.measure(label, size, bold);
    return { ...box(Kind.Text, x, y, w, size * 1.5, size), text: label, bold };
}

/** What is known of the control panel. */
export function drawHeader(screen: Screen, spec: Spec | null, isForm = false): Box[] {
    const { width: w } = screen;
    const boxes = [box(Kind.Surface, 0, 0, w, HEADER)];
    let x = PAD;
    if (screen.create && spec?.create) {
        const bw = screen.measure(screen.create, FONT, true) + 24;
        boxes.push(box(isForm ? Kind.Outline : Kind.Accent, x, 9, bw, 33, 4));
        boxes.push(text(screen, screen.create, x + 12, 15, FONT, true));
        x += bw + 6;
    }
    if (isForm) {
        boxes.push(line(x, 6, 66), line(x, 25, 70));
    } else if (screen.title) {
        boxes.push(text(screen, screen.title, x, 14, 16));
    }
    if (w > 760) {
        if (!isForm) {
            boxes.push(box(Kind.Outline, w / 2 - w * 0.16, 9, w * 0.32, 34, 4));
        }
        const views = isForm ? 2 : (spec?.views ?? 0) > 1 ? spec!.views : 0;
        for (let i = 0; i < views; i++) {
            boxes.push(box(Kind.Rect, w - PAD - (views - i) * 41, 9, 40, 33, 3));
        }
    }
    return boxes;
}

const TYPICAL: Record<Shape, number> = {
    text: 130, number: 84, date: 116, badge: 76, tags: 110, avatar: 130, check: 30, icon: 28,
    image: 40, list: 80,
};
const FIXED = new Set<Shape>(["number", "date", "check", "icon", "image"]);

/** The value of an item, at the start or the end of the room it has. */
function value(shape: Shape, x: number, y: number, room: number, seed: number, end = false): Box[] {
    const at = (w: number) => (end ? x + room - w : x);
    switch (shape) {
        case "check":
            return [box(Kind.Rect, x, y + 2, 14, 14, 3)];
        case "icon":
            return [box(Kind.Rect, x, y + 1, 16, 16, 4)];
        case "image":
            return [box(Kind.Rect, x, y - 3, 24, 24, 4)];
        case "badge":
        case "tags":
            return [box(Kind.Rect, x, y, Math.min(room, vary(seed, 52, 76)), 18, 9)];
        case "avatar":
            return [
                box(Kind.Rect, x, y - 2, 22, 22, 4),
                line(x + 28, y, Math.max(10, Math.min(room - 28, vary(seed, 70, 110)))),
            ];
        case "number": {
            const w = Math.min(room, vary(seed, 36, 66));
            return [line(at(w), y, w)];
        }
        case "date":
            return [line(x, y, Math.min(room, 96))];
        default:
            return [line(x, y, Math.min(room, vary(seed, 70, 170)))];
    }
}

function drawTable(
    screen: Screen, cols: Item[], x: number, top: number, w: number, bottom: number,
    rows: number, selector: boolean
): Box[] {
    const ROW = 40;
    const left = x + (selector ? 44 : 10);
    const ideal = cols.map(([shape, label]) =>
        Math.max(label ? screen.measure(label, FONT, true) : 0, TYPICAL[shape]) + 12
    );
    const free = x + w - 34 - left - ideal.reduce((a, b) => a + b, 0);
    const flexible = cols.reduce((sum, [s], i) => sum + (FIXED.has(s) ? 0 : ideal[i]!), 0);
    const widths = ideal.map((width, i) =>
        free > 0 && (!flexible || !FIXED.has(cols[i]![0]))
            ? width + (free * width) / (flexible || ideal.reduce((a, b) => a + b, 0))
            : width
    );
    const boxes = [
        box(Kind.Surface, x, top, w, Math.min(bottom - top, ROW * (rows + 1))),
        box(Kind.Tint, x, top, w, ROW),
    ];
    for (let row = 0; row <= rows; row++) {
        const y = top + row * ROW + 11;
        if (y > bottom) {
            break;
        }
        if (selector) {
            boxes.push(box(Kind.Rect, x + PAD, y + 2, 14, 14, 3));
        }
        let cx = left;
        cols.forEach(([shape, label], c) => {
            const room = widths[c]! - 12;
            // Not enough space: Odoo scrolls, the rest is out of sight.
            if (cx + room <= x + w) {
                if (row) {
                    boxes.push(...value(shape, cx, y, room, row * cols.length + c, shape === "number"));
                } else if (label) {
                    const head = text(screen, label, cx, y - 2, FONT, true);
                    if (shape === "number") {
                        head.x = cx + room - head.w;
                    }
                    boxes.push(head);
                }
            }
            cx += widths[c]!;
        });
    }
    return boxes;
}

function drawKanban(screen: Screen, spec: Spec): Box[] {
    const { width: w, height: h } = screen;
    const rows = spec.rows!;
    const cardH = rows.length * 21 + 18;
    const grouped = spec.grouped || Boolean(screen.grouped);
    const boxes: Box[] = [];
    const card = (x: number, y: number, cw: number, seed: number) => {
        boxes.push(box(Kind.Surface, x, y, cw, cardH, 4), box(Kind.Outline, x, y, cw, cardH, 4));
        rows.forEach((items, r) => {
            let cx = x + 9;
            const cy = y + 10 + r * 21;
            for (const [i, [shape]] of items.entries()) {
                const last = items.length > 1 && i === items.length - 1;
                const room = Math.min(TYPICAL[shape], x + cw - 9 - cx);
                if (room < 14) {
                    break;
                }
                if (last && shape === "avatar") {
                    boxes.push(box(Kind.Rect, x + cw - 31, cy - 2, 22, 22, 4));
                } else if (shape === "avatar" && items.length > 1) {
                    boxes.push(box(Kind.Rect, cx, cy - 2, 20, 20, 4));
                    cx += 28;
                } else {
                    const wide = r === 0 && i === 0 && shape === "text";
                    boxes.push(...value(shape, cx, cy, wide ? cw * 0.75 : room, seed * 11 + r * 3 + i));
                    cx += (shape === "icon" ? 24 : room) + 8;
                }
            }
        });
    };
    if (grouped) {
        const pitch = Math.min(w, spec.small ? 330 : 350);
        for (let c = 0; c * pitch < w; c++) {
            const x = PAD + c * pitch;
            boxes.push(line(x, HEADER + 14, vary(c, 60, 110)));
            if (spec.bar) {
                boxes.push(box(Kind.Rect, x, HEADER + 40, 150, 12), line(x + pitch - 95, HEADER + 37, 60));
            }
            const count = 3 - (c % 2);
            for (let i = 0; i < count; i++) {
                card(x, HEADER + (spec.bar ? 62 : 44) + i * (cardH - 1), pitch - 34, c * 5 + i);
            }
        }
    } else {
        const cols = Math.max(1, Math.floor((w - PAD) / 330));
        const pitch = (w - PAD) / cols;
        for (let y = HEADER + PAD, row = 0; y < h; y += cardH + 8, row++) {
            for (let c = 0; c < cols; c++) {
                card(PAD + c * pitch, y, pitch - 8 - (c === cols - 1 ? 8 : 0), row * cols + c);
            }
        }
    }
    return boxes;
}

function drawForm(screen: Screen, spec: Spec): Box[] {
    const { width: w, height: h } = screen;
    const boxes: Box[] = [];
    let top = HEADER;
    // Next to the form on wide screens, below it otherwise.
    const aside = spec.chatter && w >= 1534 ? Math.max(400, w * 0.33) : 0;
    const formW = w - aside;
    if (spec.buttons || spec.status) {
        for (let i = 0; i < Math.min(spec.buttons ?? 0, 5); i++) {
            boxes.push(box(i ? Kind.Rect : Kind.Accent, PAD + i * 98, top + 8, 92, 33, 4));
        }
        if (spec.status) {
            boxes.push(box(Kind.Rect, formW - PAD - 330, top + 8, 330, 33, 4));
        }
        top += 49;
    } else {
        top += PAD;
    }
    const sheetW = formW - 2 * PAD;
    const x = PAD + 25;
    const inner = sheetW - 50;
    boxes.push(box(Kind.Surface, PAD, top, sheetW, h - top, 4));
    boxes.push(box(Kind.Outline, PAD, top, sheetW, h - top + 8, 4));

    const draw = (parts: Part[], start: number): number => {
        let y = start;
        for (const part of parts) {
            if (y > h) {
                break;
            }
            if (part.p === "title") {
                boxes.push(box(Kind.Line, x, y, inner * 0.3, 42));
                y += 58;
            } else if (part.p === "groups") {
                const cols = inner > 700 && part.groups.length > 1 ? 2 : 1;
                const colW = inner / cols;
                for (let g = 0; g < part.groups.length; g += cols) {
                    let bottom = y;
                    part.groups.slice(g, g + cols).forEach((group, c) => {
                        const gx = x + c * colW;
                        let gy = y;
                        if (group.title) {
                            boxes.push(text(screen, group.title.toUpperCase(), gx, gy + 4, 13, true));
                            gy += 32;
                        }
                        const labels = group.items.map(([, l]) => (l ? screen.measure(l, FONT, true) : 0));
                        const offset = Math.min(colW * 0.45, Math.max(...labels, 90) + 24);
                        group.items.forEach(([shape, label], i) => {
                            if (label) {
                                boxes.push(text(screen, label, gx, gy, FONT, true));
                            }
                            const vx = gx + (label ? offset : 0);
                            const kind = shape === "list" ? "tags" : shape;
                            boxes.push(...value(kind, vx, gy + 1, colW - (vx - gx) - 32, g * 17 + c * 7 + i));
                            gy += 32;
                        });
                        bottom = Math.max(bottom, gy);
                    });
                    y = bottom + 14;
                }
            } else if (part.p === "tabs") {
                let tx = x;
                part.labels.forEach((label, i) => {
                    const tw = screen.measure(label, FONT, false) + 32;
                    if (tx + tw < x + inner) {
                        if (!i) {
                            boxes.push(box(Kind.Outline, tx, y, tw, 39, 4));
                        }
                        boxes.push(text(screen, label, tx + 16, y + 9));
                    }
                    tx += tw;
                });
                y = draw(part.parts, y + 39 + (part.parts[0]?.p === "list" ? 0 : 16));
            } else if (part.p === "list") {
                if (part.cols.length) {
                    boxes.push(...drawTable(screen, part.cols, PAD + 1, y, sheetW - 2, h, 4, false));
                }
                y += 5 * 40 + 16;
            } else {
                boxes.push(line(x, y, inner * vary(Math.round(y), 0.3, 0.6)));
                y += 32;
            }
        }
        return y;
    };
    draw(spec.parts!, top + 25);
    if (aside) {
        for (let i = 0; i < 3; i++) {
            boxes.push(box(Kind.Rect, formW + PAD + i * 112, HEADER + 12, 104, 32, 4));
        }
    }
    return boxes;
}

export function drawView(spec: Spec, screen: Screen): Box[] {
    const { width: w, height: h } = screen;
    let content: Box[] = [];
    if (spec.type === "list") {
        content = [
            box(Kind.Surface, 0, HEADER, w, h - HEADER),
            ...(screen.grouped
                ? drawTable(screen, spec.cols!, 0, HEADER, w, h, 0, true)
                : drawTable(screen, spec.cols!, 0, HEADER, w, h, Math.ceil((h - HEADER) / 40), true)),
        ];
        if (screen.grouped) {
            for (let i = 0; i < 6; i++) {
                content.push(line(PAD + 20, HEADER + 51 + i * 40, vary(i, 90, 170)));
            }
        }
    } else if (spec.type === "kanban") {
        content = drawKanban(screen, spec);
    } else if (spec.type === "form") {
        content = drawForm(screen, spec);
    }
    // The header first: it must survive the limit on the number of blocks.
    return [...drawHeader(screen, spec, spec.type === "form"), ...content];
}
