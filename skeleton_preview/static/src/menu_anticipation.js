/** @odoo-module **/

/** Hovering a menu for that long means it is probably about to be clicked. */
const HOVER_DELAY = 70;
/** Once its action is loaded, a menu that opens no screen is given up. */
const ABANDON_DELAY = 600;
const LOAD_ROUTE = "/web/action/load";
const MAX_KNOWN = 200;

/**
 * Gains time on menus:
 * - prefetch: the action is loaded as soon as the menu is hovered, through the
 *   public API of the action service, which keeps it in its own cache;
 * - anticipation: when a click has to wait for the server to know its action,
 *   the screen this menu led to last time is announced meanwhile.
 */
export class MenuAnticipation {
    /**
     * @param {Object} env
     * @param {Object} options
     * @param {Storage|null} options.storage
     * @param {string} options.name
     * @param {boolean} options.prefetch
     * @param {(target: Object) => void} options.onAnticipate
     * @param {() => void} options.onAbandon
     */
    constructor(env, { storage, name, prefetch, onAnticipate, onAbandon }) {
        this.env = env;
        this.storage = storage;
        this.name = name;
        this.onAnticipate = onAnticipate;
        this.onAbandon = onAbandon;
        this.prefetched = new Set();
        this.known = this.read(); // actionID -> [view type, screen id]
        this.clicked = null; // actionID of the menu being opened
        this.requestId = null;
        this.hoverTimer = 0;
        this.abandonTimer = 0;
        if (prefetch && !navigator.connection?.saveData) {
            window.addEventListener("pointerover", (ev) => this.onHover(ev), { passive: true });
        }
        window.addEventListener("click", (ev) => this.onClick(ev), { capture: true });
    }

    read() {
        try {
            const entries = JSON.parse(this.storage?.getItem(this.name) ?? "[]");
            return new Map(
                entries.filter(([, v]) => typeof v[0] === "string" && typeof v[1] === "string")
            );
        } catch {
            return new Map();
        }
    }

    getActionId(ev) {
        const el =
            ev.target instanceof Element && ev.target.closest("[data-section],[data-menu-xmlid]");
        const menus = this.env.services.menu;
        if (!el || !menus) {
            return null;
        }
        const { section, menuXmlid } = el.dataset;
        const menu = section
            ? menus.getMenu(Number(section))
            : menus.getAll().find((m) => m.xmlid === menuXmlid);
        return menu?.actionID || null;
    }

    onHover(ev) {
        clearTimeout(this.hoverTimer);
        if (ev.pointerType === "touch") {
            return;
        }
        this.hoverTimer = setTimeout(async () => {
            const actionId = this.getActionId(ev);
            if (!actionId || this.prefetched.has(actionId)) {
                return;
            }
            this.prefetched.add(actionId);
            try {
                await this.env.services.action.loadAction(actionId);
            } catch {
                this.prefetched.delete(actionId); // the click will tell the user
            }
        }, HOVER_DELAY);
    }

    onClick(ev) {
        clearTimeout(this.abandonTimer);
        const newTab = ev.button || ev.ctrlKey || ev.metaKey || ev.shiftKey;
        this.clicked = newTab ? null : this.getActionId(ev);
        this.requestId = null;
    }

    onRequest({ url, data }) {
        if (url === LOAD_ROUTE && this.clicked && data?.params?.action_id === this.clicked) {
            const [type, id] = this.known.get(this.clicked) || [];
            if (id) {
                this.requestId = data.id;
                this.onAnticipate({ type, id, anticipated: true });
            }
        }
    }

    onResponse({ data }) {
        if (this.requestId !== null && data?.id === this.requestId) {
            this.requestId = null;
            this.abandonTimer = setTimeout(this.onAbandon, ABANDON_DELAY);
        }
    }

    /** The action manager is about to display a screen. */
    onNavigation({ type, id, blank }) {
        clearTimeout(this.abandonTimer);
        const actionId = this.clicked;
        this.clicked = null;
        if (!actionId || !blank || this.known.get(actionId)?.[1] === id) {
            return;
        }
        this.known.delete(actionId);
        this.known.set(actionId, [type, id]);
        try {
            const entries = [...this.known].slice(-MAX_KNOWN);
            this.storage?.setItem(this.name, JSON.stringify(entries));
        } catch {
            // Remembered until the page is closed.
        }
    }
}
