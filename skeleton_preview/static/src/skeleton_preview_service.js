/** @odoo-module **/

import { _t } from "@web/core/l10n/translation";
import { registry } from "@web/core/registry";
import { session } from "@web/session";
import { drawView } from "./core/blueprint";
import { Capture } from "./core/capture";
import { mirror, toLayout } from "./core/layout";
import { Stage } from "./core/render";
import { PreviewSession } from "./core/session";
import { LayoutStore } from "./core/store";
import { drawFrame } from "./core/templates";
import { MenuAnticipation } from "./menu_anticipation";
import { RecordChange } from "./record_change";
import { RefreshIndicator } from "./refresh_indicator";
import { StartupIndex } from "./startup_index";
import { ViewDescriptions } from "./view_descriptions";

/** The previous view is still displayed: leave fast navigations alone. */
const SHOW_DELAY = 180;
const MAX_DURATION = 15000;
/** Without any request during that time, the screen is considered stable. */
const CAPTURE_DELAYS = [120, 700];
const MAX_CAPTURE_ATTEMPTS = 20;
const CAPTURE_SLICE = 6;
const LEAVING_BUDGET = 40;
/** Startup preview: how long to wait for a first action once Odoo is ready. */
const BOOT_GRACE = 4000;
/** Enterprise: opens at once and has a wallpaper, a preview would only flash. */
const HOME_MENU = "client/menu";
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

/** The part of a view's content where nothing is displayed, null if it is filled. */
function getEmptyZone(content) {
    let { left, top, right, bottom } = content.getBoundingClientRect();
    for (const child of content.children) {
        const rect = child.getBoundingClientRect();
        if (!rect.width || !rect.height) {
            continue;
        }
        if (!child.matches(".o_search_panel, .o_search_panel_sidebar")) {
            return null;
        }
        if (rect.width >= right - left) {
            top = rect.bottom;
        } else if (rect.left <= left) {
            left = rect.right;
        } else {
            right = rect.left;
        }
    }
    const zone = { left, top, width: right - left, height: bottom - top };
    return zone.width > 0 && zone.height > 0 ? zone : null;
}

const whenIdle = (fn) =>
    window.requestIdleCallback ? window.requestIdleCallback(fn, { timeout: 300 }) : setTimeout(fn, 50);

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
        return {
            type: props.type,
            id: parts.join("/"),
            model: props.resModel,
            grouped: Boolean(props.groupBy?.length),
        };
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
    const descriptions = new ViewDescriptions(storage, `${storageName}.views`);
    const host = document.createElement("div");
    host.className = "o_skp_host";
    document.body.appendChild(host);
    const stage = new Stage(host);
    const refresh = new RefreshIndicator();
    const recordChange = new RecordChange();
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

    const context = document.createElement("canvas").getContext("2d");
    const measure = (text, size, bold) => {
        context.font = `${bold ? 500 : 400} ${size}px ${getComputedStyle(document.body).fontFamily}`;
        return context.measureText(text).width;
    };

    /**
     * Name of the action being opened. Its description precedes its views, and
     * is remembered as Odoo does not ask for it twice.
     */
    const titles = new Map();
    let lastAction = null;

    /** The screen as announced by the description of its view. */
    function draw(target, root, { width, height }) {
        const spec = descriptions.get(target);
        const screen = {
            width,
            height,
            measure,
            title: titles.get(target.id),
            create: _t("New").toString(),
            grouped: target.grouped,
        };
        target.source = spec ? "description" : "frame";
        const boxes = spec ? drawView(spec, screen) : drawFrame(target.type, screen);
        const layout = toLayout(boxes, width);
        return getComputedStyle(root).direction === "rtl" ? mirror(layout) : layout;
    }

    const isFading = ({ source, type }) =>
        source === "description" && (type === "list" || type === "kanban");

    /** The description of the view has just arrived: no need to guess anymore. */
    function onViews(params, result) {
        const target = preview.target;
        descriptions.learn(params, result, target);
        if (target?.source === "frame" && target.model === params.model) {
            const root = getRoot();
            const layout = draw(target, root, root.getBoundingClientRect());
            stage.redraw(layout, isFading(target));
        }
    }

    function show(target) {
        if (target.id === HOME_MENU) {
            return () => {};
        }
        const root = getRoot();
        const area = root?.getBoundingClientRect();
        if (!area?.width || !area.height) {
            return () => {};
        }
        const t0 = performance.now();
        const known = store.get(getKey(target.id, area));
        const layout = known || draw(target, root, area);
        if (known) {
            target.source = "silhouette";
        }
        // Takes over from the startup preview without any transition.
        const hide = stage.show(layout, area, Boolean(boot?.isConnected), isFading(target));
        if (waiting) {
            stage.confine(waiting.zone);
        }
        target.renderTime = performance.now() - t0;
        removeBoot();
        return hide;
    }

    /**
     * The view is on screen, but Odoo has not received its data yet: only the
     * header is there. The preview stays over the empty part until it is filled.
     */
    let waiting = null;

    function stopWaiting() {
        waiting?.observer.disconnect();
        waiting = null;
    }

    function waitForContent(target) {
        const root = getRoot();
        const getZone = () => {
            const content = root?.querySelector(".o_content");
            return content ? getEmptyZone(content) : null;
        };
        const zone = target && pendingRpcs.size ? getZone() : null;
        if (!zone) {
            return false;
        }
        const observer = new MutationObserver(
            guarded(() => {
                if (preview.target !== target) {
                    stopWaiting();
                } else if (!getZone()) {
                    onDisplayed();
                }
            })
        );
        waiting = { target, zone, observer };
        observer.observe(root, { childList: true, subtree: true });
        stage.confine(zone);
        return true;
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
        startup.remember(key, {
            width,
            navHeight: height,
            nav: job.getLayout(),
            home: document.body.classList.contains("o_home_menu_background"),
        });
    }

    const hasTitle = ({ model, type }) => Boolean(model) && type !== "form";

    /** Set while a screen that has never been measured is displayed. */
    let learnBeforeLeaving = null;

    function save(target, key, job) {
        const layout = job.getLayout();
        if (layout.length) {
            store.set(key, layout);
            rememberStartup(key);
            learnBeforeLeaving = null;
            target.captured = true;
        }
    }

    /**
     * Remembers the shape of the current screen, a few milliseconds at a time:
     * a first time as soon as possible, because the user may leave quickly, then
     * again once everything has settled (images, async widgets).
     */
    function scheduleCapture(target) {
        const delays = [...CAPTURE_DELAYS];
        let delay = delays.shift();
        let job = null;
        let key = "";
        let attempts = 0;
        const later = () => {
            captureTimer = setTimeout(() => whenIdle(step), delay);
        };
        const step = guarded(() => {
            const root = getRoot();
            if (
                !root ||
                target !== current ||
                preview.active ||
                document.hidden ||
                document.body.classList.contains("modal-open")
            ) {
                return; // interrupted: a partial shape is worse than none
            }
            const t0 = performance.now();
            if (!job) {
                if (pendingRpcs.size || t0 - lastResponse < delay) {
                    // Still filling up (kanban columns, charts...).
                    if (++attempts < MAX_CAPTURE_ATTEMPTS) {
                        later();
                    }
                    return;
                }
                key = getKey(target.id, root.getBoundingClientRect());
                job = new Capture(root, getPalette(), hasTitle(target));
            }
            const done = job.run(() => performance.now() - t0 < CAPTURE_SLICE);
            target.captureSlices = target.captureSlices || [];
            target.captureSlices.push(performance.now() - t0);
            if (!done) {
                whenIdle(step);
                return;
            }
            save(target, key, job);
            job = null;
            if (delays.length) {
                delay = delays.shift();
                later();
            }
        });
        clearTimeout(captureTimer);
        const root = getRoot();
        const known = root && store.get(getKey(target.id, root.getBoundingClientRect()));
        learnBeforeLeaving = known ? null : target;
        later();
    }

    /**
     * Last chance to measure a new screen: its elements are still there when the
     * next navigation is announced. Done in one go, but once per screen at most.
     */
    const learnNow = guarded(() => {
        const target = learnBeforeLeaving;
        learnBeforeLeaving = null;
        const root = getRoot();
        if (!target || !root || pendingRpcs.size) {
            return;
        }
        const t0 = performance.now();
        const job = new Capture(root, getPalette(), hasTitle(target));
        if (job.run(() => performance.now() - t0 < LEAVING_BUDGET)) {
            save(target, getKey(target.id, root.getBoundingClientRect()), job);
        }
        target.leavingTime = performance.now() - t0;
    });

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
        stopWaiting();
        refresh.reset();
        recordChange.reset();
        learnNow();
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
        if (lastAction && lastAction.res_model === target.model && hasTitle(target)) {
            titles.set(target.id, lastAction.name);
        }
        lastAction = null;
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
        if (!waitForContent(preview.target)) {
            onDisplayed();
        }
    });

    const onDisplayed = guarded(() => {
        stopWaiting();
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
        if (!recordChange.onRequest(detail, current?.model) && !preview.active) {
            refresh.onRequest(detail);
        }
    });

    const onResponse = guarded(({ detail }) => {
        refresh.onResponse(detail);
        recordChange.onResponse(detail);
        anticipation.onResponse(detail);
        if (pendingRpcs.delete(detail.data?.id)) {
            lastResponse = performance.now();
            if (waiting && !pendingRpcs.size) {
                // Everything has arrived: the screen may really be empty.
                const { target } = waiting;
                setTimeout(() => {
                    if (waiting?.target === target && !pendingRpcs.size) {
                        onDisplayed();
                    }
                }, 200);
            }
        }
        const { error, settings, data, result } = detail;
        if (result && data?.params?.method === "get_views") {
            onViews(data.params, result);
        } else if (result?.res_model && result.type === "ir.actions.act_window") {
            lastAction = { res_model: result.res_model, name: result.display_name || result.name };
        }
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
