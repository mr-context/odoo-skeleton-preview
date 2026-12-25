/** @odoo-module **/

/**
 * Filters, groups, pager... keep the current data on screen: replacing readable
 * content by grey blocks would be a step back. When the reload is slow, the
 * content is dimmed and a thin progress bar is displayed.
 */
const READ_METHODS = new Set([
    "web_search_read",
    "search_read",
    "web_read",
    "web_read_group",
    "read_group",
    "formatted_read_group",
    "formatted_read_grouping_sets",
]);
const SHOW_DELAY = 300;
/** Only react to the user: background polling must stay invisible. */
const GESTURE_WINDOW = 1000;

export class RefreshIndicator {
    constructor() {
        this.pending = new Set();
        this.timer = 0;
        this.bar = null;
        this.lastGesture = -Infinity;
        const onGesture = () => (this.lastGesture = performance.now());
        for (const type of ["pointerdown", "keydown"]) {
            window.addEventListener(type, onGesture, { capture: true, passive: true });
        }
    }

    onRequest({ data, settings }) {
        if (
            settings?.silent ||
            !READ_METHODS.has(data?.params?.method) ||
            performance.now() - this.lastGesture > GESTURE_WINDOW ||
            document.body.classList.contains("modal-open")
        ) {
            return;
        }
        this.pending.add(data.id);
        if (this.pending.size === 1) {
            this.timer = setTimeout(() => this.show(), SHOW_DELAY);
        }
    }

    onResponse({ data }) {
        if (this.pending.delete(data?.id) && !this.pending.size) {
            this.reset();
        }
    }

    show() {
        const contents = document.querySelectorAll(".o_action_manager .o_content");
        const content = [...contents].find((el) => el.offsetParent);
        if (!content || document.body.classList.contains("modal-open")) {
            return;
        }
        const { left, top, width } = content.getBoundingClientRect();
        this.bar = document.createElement("div");
        this.bar.className = "o_skp_refresh";
        this.bar.setAttribute("aria-hidden", "true");
        this.bar.style.cssText = `left:${left}px;top:${top}px;width:${width}px`;
        document.body.appendChild(this.bar);
        document.body.classList.add("o_skp_refreshing");
    }

    reset() {
        clearTimeout(this.timer);
        this.pending.clear();
        this.bar?.remove();
        this.bar = null;
        document.body.classList.remove("o_skp_refreshing");
    }
}
