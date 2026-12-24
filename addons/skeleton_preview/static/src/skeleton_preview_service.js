/** @odoo-module **/

import { registry } from "@web/core/registry";
import { session } from "@web/session";
import { Capture } from "./core/capture";
import { mirror } from "./core/layout";
import { Stage } from "./core/render";
import { PreviewSession } from "./core/session";
import { LayoutStore } from "./core/store";
import { genericLayout } from "./core/templates";
import { MenuAnticipation } from "./menu_anticipation";
import { RefreshIndicator } from "./refresh_indicator";
import { StartupIndex } from "./startup_index";

/** The previous view is still displayed: leave fast navigations alone. */
const SHOW_DELAY = 180;
const MAX_DURATION = 15000;
/** Let the view settle (images, async widgets) before measuring it. */
const CAPTURE_DELAY = 500;
const MAX_CAPTURE_ATTEMPTS = 20;
const CAPTURE_SLICE = 6;
/** Startup preview: how long to wait for a first action once Odoo is ready. */
const BOOT_GRACE = 4000;
const DISABLED_KEY = "skeleton_preview.disabled";

function getStorage() {
    try {
        return window.localStorage;
    } catch {
        return null;
    }
}

/**
 * This module is purely cosmetic. Whatever happens in here must never reach
 * the web client: errors are logged as debug messages and dropped.
 */
function guarded(fn) {
    return (...args) => {
        try {
            return fn(...args);
        } catch (error) {
            console.debug("skeleton_preview:", error);
        }
    };
}

const whenIdle = (fn) =>
    window.requestIdleCallback ? window.requestIdleCallback(fn) : setTimeout(fn, 50);

/**
 * Identifies a screen, from what the action manager is about to display. The
 * action id is not part of it, but the names of the context keys are enough to
 * tell apart two actions on the same model (quotations and orders, ...).
 */
function describe({ Component, componentProps: props = {} }) {
    if (props.resModel && props.type) {
        const parts = [props.resModel, props.type];
        if (props.type === "form") {
            parts.push(props.resId ? "record" : "new");
        } else {
            parts.push(Object.keys(props.context || {}).sort().join());
        }
        return { type: props.type, id: parts.join("/") };
    }
    const tag = props.action?.tag || props.actionId || Component.Component?.name || "";
    return { type: "client", id: `client/${tag}` };
}

function start(env) {
    const storage = getStorage();
    const boot = document.getElementById("o_skp_boot");
    const removeBoot = () => boot?.remove();
    if (storage?.getItem(DISABLED_KEY)) {
        removeBoot();
        return;
    }

    const storageName = `skeleton_preview.${session.db || ""}`;
    const store = new LayoutStore(storage, storageName);
    const startup = new StartupIndex(storage, `${storageName}.startup`);
    const host = document.createElement("div");
    host.className = "o_skp_host";
    document.body.appendChild(host);
    const stage = new Stage(host);
    const refresh = new RefreshIndicator();
    const history = [];
    const pendingRpcs = new Set();
    let lastResponse = 0;
    let blank = false;
    let captureTimer = 0;

    const getRoot = () => document.querySelector(".o_action_manager");
    const getKey = (id, { width }) => {
        // Same steps as Bootstrap: the layout changes with these widths.
        const step = [576, 768, 992, 1200, 1400, 1800].filter((bp) => width >= bp).length;
        return `${id}@${step}`;
    };

    function show(target) {
        const root = getRoot();
        const area = root?.getBoundingClientRect();
        if (!area?.width || !area.height) {
            return () => {};
        }
        const known = store.get(getKey(target.id, area));
        let layout = known;
        if (!layout) {
            layout = genericLayout(target.type, area.width, area.height);
            if (getComputedStyle(root).direction === "rtl") {
                layout = mirror(layout);
            }
        }
        target.source = known ? "silhouette" : "generic";
        const t0 = performance.now();
        // Takes over from the startup preview without any transition.
        const hide = stage.show(layout, area, Boolean(boot?.isConnected));
        target.renderTime = performance.now() - t0;
        removeBoot();
        return hide;
    }

    const preview = new PreviewSession({
        show: (target) => guarded(show)(target) || (() => {}),
        maxDuration: MAX_DURATION,
        clock: {
            now: () => performance.now(),
            setTimeout: (fn, ms) => window.setTimeout(fn, ms),
            clearTimeout: (id) => window.clearTimeout(id),
        },
    });

    let palette = null;
    const getPalette = () => (palette ||= stage.readPalette());

    /** Next time the page is loaded on this URL, start with this silhouette. */
    function rememberStartup(key) {
        const navbar = document.querySelector(".o_main_navbar");
        if (!navbar) {
            return;
        }
        const { width, height } = navbar.getBoundingClientRect();
        const job = new Capture(navbar, getPalette());
        job.run(() => true);
        startup.remember(key, { width, navHeight: height, nav: job.getLayout() });
    }

    /** Remembers the shape of the current screen, a few milliseconds at a time. */
    function scheduleCapture(target) {
        let job = null;
        let key = "";
        let attempts = 0;
        const step = guarded(() => {
            const root = getRoot();
            if (
                !root ||
                target !== current ||
                document.hidden ||
                document.body.classList.contains("modal-open")
            ) {
                return; // interrupted: a partial shape is worse than none
            }
            const t0 = performance.now();
            if (!job && (pendingRpcs.size || t0 - lastResponse < CAPTURE_DELAY)) {
                // Still filling up (kanban columns, charts...).
                if (++attempts < MAX_CAPTURE_ATTEMPTS) {
                    captureTimer = setTimeout(() => whenIdle(step), CAPTURE_DELAY);
                }
                return;
            }
            if (!job) {
                key = getKey(target.id, root.getBoundingClientRect());
                job = new Capture(root, getPalette());
            }
            const done = job.run(() => performance.now() - t0 < CAPTURE_SLICE);
            target.captureSlices = target.captureSlices || [];
            target.captureSlices.push(performance.now() - t0);
            if (!done) {
                whenIdle(step);
                return;
            }
            const layout = job.getLayout();
            if (layout.length) {
                store.set(key, layout);
                rememberStartup(key);
            }
        });
        clearTimeout(captureTimer);
        captureTimer = setTimeout(() => whenIdle(step), CAPTURE_DELAY);
    }

    let current = null;

    const anticipation = new MenuAnticipation(env, {
        storage,
        name: `${storageName}.menus`,
        // Only where Odoo shares these requests with the actual navigation and
        // forgets the failed ones: Odoo 19+, over HTTPS (or localhost).
        prefetch: Boolean(
            window.isSecureContext &&
                session.browser_cache_secret &&
                odoo.loader?.modules?.has("@web/core/network/rpc_cache")
        ),
        onAnticipate: guarded((target) => {
            clearTimeout(captureTimer);
            refresh.reset();
            preview.start(target, SHOW_DELAY);
        }),
        onAbandon: () => {
            if (preview.target?.anticipated) {
                preview.cancel();
            }
        },
    });

    const onUpdate = guarded(({ detail: info }) => {
        clearTimeout(captureTimer);
        refresh.reset();
        if (!info?.Component) {
            preview.cancel();
            removeBoot();
            return;
        }
        if ("withControlPanel" in (info.componentProps || {})) {
            // Transition between two menus: the screen is now blank, the real
            // update follows immediately.
            blank = true;
            return;
        }
        const target = { ...describe(info), blank };
        // Nothing is left on screen: waiting would only show a white page.
        const delay = blank || boot?.isConnected ? 0 : SHOW_DELAY;
        blank = false;
        if (current) {
            startup.leaveEntryPage();
        }
        current = target;
        anticipation.onNavigation(target);
        preview.start(target, delay);
    });

    const onReady = guarded(({ detail: mode }) => {
        if (mode === "new") {
            // A dialog: the page underneath has not changed.
            if (preview.target?.anticipated) {
                preview.cancel();
            }
            return;
        }
        removeBoot();
        const outcome = preview.finish();
        if (outcome) {
            const { target, duration, shown } = outcome;
            target.duration = duration;
            target.shown = shown;
            history.push(target);
            if (history.length > 200) {
                history.shift();
            }
            scheduleCapture(target);
        }
    });

    const onRequest = guarded(({ detail }) => {
        if (!detail.settings?.silent) {
            pendingRpcs.add(detail.data?.id);
        }
        anticipation.onRequest(detail);
        if (!preview.active) {
            refresh.onRequest(detail);
        }
    });

    const onResponse = guarded(({ detail }) => {
        refresh.onResponse(detail);
        anticipation.onResponse(detail);
        if (pendingRpcs.delete(detail.data?.id)) {
            lastResponse = performance.now();
        }
        const { error, settings } = detail;
        if (error && !settings?.silent && error.name !== "ConnectionAbortedError") {
            preview.cancel();
        }
    });

    env.bus.addEventListener("ACTION_MANAGER:UPDATE", onUpdate);
    env.bus.addEventListener("ACTION_MANAGER:UI-UPDATED", onReady);
    env.bus.addEventListener("WEB_CLIENT_READY", () => setTimeout(removeBoot, BOOT_GRACE));
    // A client side crash while rendering the next view emits no action event.
    window.addEventListener("unhandledrejection", () => preview.cancel());
    window.addEventListener("error", () => preview.cancel());
    window.addEventListener("resize", () => preview.cancel(), { passive: true });

    // Odoo 18+ has a dedicated bus for RPCs, Odoo 17 uses the main one. Looked
    // up at runtime so that a missing module cannot prevent this one to load.
    const rpcBus = odoo.loader?.modules?.get("@web/core/network/rpc")?.rpcBus || env.bus;
    rpcBus.addEventListener("RPC:REQUEST", onRequest);
    rpcBus.addEventListener("RPC:RESPONSE", onResponse);

    // Measures, from the browser console: odoo.skeletonPreview.history
    odoo.skeletonPreview = { history };
}

registry.category("services").add("skeleton_preview", { start: guarded(start) });
