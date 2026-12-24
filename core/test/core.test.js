import assert from "node:assert/strict";
import { test } from "node:test";
import { registerHooks } from "node:module";

// tsc keeps extensionless imports, which is what Odoo's bundler expects.
registerHooks({
    resolve: (spec, ctx, next) =>
        next(spec.startsWith("./") && !spec.endsWith(".js") ? `${spec}.js` : spec, ctx),
});
const { mergeLines, mirror, toLayout, blend, hasShadow, isDim, vividColor, Kind, MAX_BLOCKS, X_SCALE } = await import("../.test-build/layout.js");
const { drawFrame } = await import("../.test-build/templates.js");
const { readView, drawView } = await import("../.test-build/blueprint.js");
const { toSvg } = await import("../.test-build/render.js");
const { LayoutStore } = await import("../.test-build/store.js");
const { PreviewSession } = await import("../.test-build/session.js");

const measure = (text, size) => text.length * size * 0.5;

/** Just enough XML for the views below. */
function xml(source) {
    const root = { children: [] };
    const stack = [root];
    for (const [, close, tagName, attrs, empty] of source.matchAll(/<(\/?)([\w-]+)((?:\s+[\w-]+="[^"]*")*)\s*(\/?)>/g)) {
        if (close) {
            stack.pop();
            continue;
        }
        const map = new Map([...attrs.matchAll(/([\w-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
        const el = { tagName, children: [], getAttribute: (n) => map.get(n) ?? null };
        stack.at(-1).children.push(el);
        if (!empty) stack.push(el);
    }
    return root.children[0];
}
const MODELS = {
    order: {
        name: { string: "Number", type: "char" }, total: { string: "Total", type: "monetary" },
        state: { string: "Status", type: "selection" }, secret: { string: "Secret", type: "char" },
        lines: { string: "Lines", type: "one2many", relation: "line" },
    },
    line: { qty: { string: "Quantity", type: "float" } },
};
const labels = (boxes) => boxes.filter((b) => b.kind === Kind.Text).map((b) => b.text);

function fakeClock() {
    let now = 0;
    let id = 0;
    const timers = new Map();
    return {
        now: () => now,
        setTimeout: (fn, ms) => (timers.set(++id, { fn, at: now + ms }), id),
        clearTimeout: (i) => timers.delete(i),
        advance(ms) {
            const end = now + ms;
            for (;;) {
                const next = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
                if (!next) break;
                timers.delete(next[0]);
                now = next[1].at;
                next[1].fn();
            }
            now = end;
        },
        pending: () => timers.size,
    };
}
function setup() {
    const clock = fakeClock();
    const visible = new Set();
    const session = new PreviewSession({
        clock,
        maxDuration: 15000,
        show: (t) => (visible.add(t), () => visible.delete(t)),
    });
    return { clock, visible, session };
}

test("a fast navigation never shows a preview", () => {
    const { clock, visible, session } = setup();
    session.start("a", 180);
    clock.advance(179);
    assert.equal(session.finish().shown, false);
    clock.advance(1000);
    assert.equal(visible.size, 0);
    assert.equal(clock.pending(), 0);
});

test("a slow navigation shows one, removed as soon as the view is ready", () => {
    const { clock, visible, session } = setup();
    session.start("a", 180);
    clock.advance(500);
    assert.deepEqual([...visible], ["a"]);
    assert.deepEqual(session.finish(), { target: "a", duration: 500, shown: true });
    assert.equal(visible.size, 0);
});

test("a newer navigation replaces the previous one", () => {
    const { clock, visible, session } = setup();
    session.start("a", 180);
    clock.advance(100);
    session.start("b", 180);
    clock.advance(100);
    assert.equal(visible.size, 0);
    clock.advance(100);
    assert.deepEqual([...visible], ["b"]);
    session.start("c", 180);
    assert.deepEqual([...visible], ["c"]);
});

test("a preview never outlives a failure or the maximum duration", () => {
    const { clock, visible, session } = setup();
    session.start("a", 0);
    session.cancel();
    assert.equal(visible.size, 0);
    session.start("b", 0);
    clock.advance(15000);
    assert.equal(visible.size, 0);
    assert.equal(session.active, false);
    assert.equal(session.finish(), null);
});

test("text fragments of a line are merged, other lines are not", () => {
    const L = (x, y, w) => ({ kind: Kind.Line, x, y, w, h: 18 });
    const out = mergeLines([L(0, 0, 50), L(54, 1, 50), L(200, 0, 50), L(0, 30, 50)]);
    assert.equal(out.length, 3);
    assert.equal(out[0].w, 104);
});

test("every frame, known or not, is valid at any size", () => {
    for (const type of ["list", "kanban", "form", "calendar", "graph", "pivot", "gantt", "constructor"]) {
        for (const [w, h] of [[360, 640], [1280, 720], [2560, 1400], [0, 0]]) {
            const layout = toLayout(drawFrame(type, { width: w, height: h, measure }), w);
            assert.ok(layout.length > 0 && layout.length <= MAX_BLOCKS);
            assert.ok(layout.flat().every(Number.isFinite), `${type} ${w}x${h}`);
        }
    }
});

test("mirroring keeps blocks inside the container", () => {
    assert.deepEqual(mirror([[1, 0, 5, 1000, 10, 0]]), [[1, X_SCALE - 1000, 5, 1000, 10, 0]]);
});

test("only vivid colours are kept", () => {
    assert.equal(vividColor("rgb(40, 167, 69)"), 0x28a745);
    assert.equal(vividColor("rgba(255, 0, 0, 0.8)"), 0xff0000);
    for (const css of ["rgb(230, 230, 235)", "rgba(255, 0, 0, 0.1)", "transparent", "color(srgb 1 0 0)"]) {
        assert.equal(vividColor(css), undefined);
    }
    const box = { kind: Kind.Rect, x: 0, y: 0, w: 5, h: 5 };
    assert.equal(toLayout([box], 10)[0].length, 6);
    assert.equal(toLayout([{ ...box, color: 1 }], 10)[0][6], 1);
    assert.equal(mirror([[2, 0, 0, 10, 5, 0, 7]])[0][6], 7);
});

test("colours are measured as they are seen", () => {
    assert.equal(blend("rgba(255, 201, 201, 0.3)", "rgb(255, 255, 255)"), "rgb(255, 239, 239)");
    assert.equal(blend("rgba(0, 0, 0, 0)", "rgb(1, 2, 3)"), "rgb(1, 2, 3)");
    assert.equal(blend("rgb(9, 9, 9)", "rgb(1, 2, 3)"), "rgb(9, 9, 9)");
    assert.equal(isDim("rgb(38, 57, 72)"), true);
    assert.equal(isDim("rgb(113, 75, 103)"), false);
    assert.equal(hasShadow("none"), false);
    assert.equal(hasShadow("rgb(0, 0, 0) 0px 0px 0px 0px"), false);
    assert.equal(hasShadow("rgba(0, 0, 0, 0) 0px 0px 0px 9999px inset"), false);
    assert.equal(hasShadow("rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgba(0, 0, 0, 0.2) 0px 1px 3px 0px"), true);
});

test("identical neighbours share one path, painting order is kept", () => {
    const svg = toSvg([[0, 0, 0, 10000, 90, 0], [1, 0, 0, 100, 18, 0], [1, 0, 30, 100, 18, 0],
        [2, 0, 60, 100, 18, 9, 0x28a745], [1, 0, 5000, 100, 18, 0]], 1000, 100);
    assert.deepEqual([...svg.matchAll(/class="(\w+)"/g)].map((m) => m[1]), ["k0", "k1", "vivid"]);
    assert.match(svg, /fill="#28a745"/);
    assert.ok(!/NaN|undefined/.test(svg));
});

test("the store persists, evicts the least recently used and survives garbage", () => {
    const data = new Map();
    const storage = {
        getItem: (k) => data.get(k) ?? null,
        setItem: (k, v) => data.set(k, v),
        removeItem: (k) => data.delete(k),
    };
    let t = 0;
    const layout = [[1, 0, 0, 10, 10, 0], [2, 0, 0, 10, 10, 0, 255]];
    const store = new LayoutStore(storage, "s", 2, () => ++t);
    store.set("a", layout);
    store.set("b", layout);
    store.get("a");
    store.set("c", layout);
    const reloaded = new LayoutStore(storage, "s", 2, () => ++t);
    assert.deepEqual(reloaded.get("a"), layout);
    assert.equal(reloaded.get("b"), null);
    for (const bad of ["{", '{"v":3,"e":[["a",{"t":1,"l":[["x"]]}]]}', '{"v":3,"e":[1]}', "3"]) {
        data.set("s", bad);
        assert.equal(new LayoutStore(storage, "s").get("a"), null);
    }
    const full = { ...storage, setItem() { throw new Error("quota"); } };
    const memory = new LayoutStore(full, "s");
    memory.set("a", layout);
    assert.deepEqual(memory.get("a"), layout);
});

test("a list announces its visible columns, with their labels", () => {
    const arch = xml(`<list create="0"><header><button name="x"/></header><field name="secret" column_invisible="True"/>
        <field name="name"/><field name="state" widget="badge" string="Etat"/><field name="secret" optional="hide"/><field name="total" column_invisible="parent.x"/><field name="total" column_invisible="not parent.x"/></list>`);
    const spec = readView("list", arch, "order", MODELS, 3);
    assert.deepEqual(spec.cols, [["text", "Number"], ["badge", "Etat"], ["number", "Total"]]);
    const boxes = drawView(spec, { width: 1200, height: 700, measure, title: "Orders", create: "New" });
    assert.deepEqual(labels(boxes), ["Orders", "Number", "Etat", "Total"]);
    assert.ok(boxes.every((b) => b.x >= 0 && b.x + b.w <= 1201));
});

test("a form announces its groups, tabs and lines", () => {
    const arch = xml(`<form><header><button name="a"/><button name="b" invisible="state != 'x'"/><field name="state" widget="statusbar"/></header>
        <sheet><div class="oe_title"><h1><field name="name"/></h1></div>
        <group><group string="Main"><field name="total"/><field name="secret" invisible="1"/></group><group><field name="state"/></group></group>
        <notebook><page string="Order Lines"><field name="lines"><form><field name="x"><list><field name="y" string="Wrong"/></list></field></form><list><field name="qty"/></list></field></page><page string="Other"/></notebook></sheet><chatter/></form>`);
    const spec = readView("form", arch, "order", MODELS, 2);
    assert.equal(spec.buttons, 1);
    assert.ok(spec.status && spec.chatter);
    for (const [width, height] of [[360, 640], [1280, 720], [2560, 1400]]) {
        const boxes = drawView(spec, { width, height, measure, create: "New" });
        assert.deepEqual(labels(boxes), ["New", "MAIN", "Total", "Status", "Order Lines", "Other", "Quantity"]);
        assert.ok(boxes.every((b) => [b.x, b.y, b.w, b.h].every(Number.isFinite)));
    }
});

test("a kanban card announces its lines", () => {
    const arch = xml(`<kanban default_group_by="state"><progressbar field="state"/><templates><t t-name="menu"><field name="secret"/></t>
        <t t-name="card"><field name="name"/><div class="d-flex"><field name="state" widget="badge"/><field name="total"/></div></t></templates></kanban>`);
    const spec = readView("kanban", arch, "order", MODELS, 2);
    assert.deepEqual(spec.rows, [[["text", "Number"]], [["badge", "Status"], ["number", "Total"]]]);
    assert.ok(spec.grouped && spec.bar);
    assert.ok(toLayout(drawView(spec, { width: 1300, height: 700, measure }), 1300).length <= MAX_BLOCKS);
});

test("labels are escaped and survive storage", () => {
    const layout = toLayout([{ kind: Kind.Text, x: 0, y: 0, w: 50, h: 20, r: 14, bold: true, text: '<img src="x">&' }], 100);
    assert.deepEqual(layout, [[8, 0, 0, 5000, 20, 114, '<img src="x">&']]);
    const svg = toSvg(layout, 100, 100);
    assert.match(svg, /font-size="14" font-weight="500">&lt;img src=&quot;x&quot;&gt;&amp;<\/text>/);
    const data = new Map();
    const storage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) };
    new LayoutStore(storage, "s").set("a", layout);
    assert.deepEqual(new LayoutStore(storage, "s").get("a"), layout);
});

test("columns made of several fields (Odoo 20)", () => {
    const arch = xml(`<list><column string="Product"><field name="secret" invisible="1"/><field name="name"/></column>
        <column column_invisible="1"><field name="state"/></column><column><field name="total" invisible="state"/></column><widget name="w"/></list>`);
    assert.deepEqual(readView("list", arch, "order", MODELS, 1).cols, [["text", "Product"], ["number", "Total"]]);
});
