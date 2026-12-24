/** @odoo-module **/

import { FORMAT } from "./core/store";

const MAX_PATHS = 40;

/** Two records of the same kind share their preview. */
const normalize = (path) => path.replace(/\/\d+(?=\/|$)/g, "/#");

/**
 * Tells which silhouette to paint when the page is (re)loaded on a given URL.
 * Read by the inline script of the startup template, before Odoo itself is
 * there: any change of structure must be applied in both places.
 */
export class StartupIndex {
    constructor(storage, name) {
        this.storage = storage;
        this.name = name;
        /** URL the page was opened on; Odoo rewrites it once started. */
        this.entryPath = normalize(location.pathname);
        this.paths = [];
        try {
            const raw = JSON.parse(storage?.getItem(name) ?? "null");
            if (raw?.v === FORMAT && Array.isArray(raw.e)) {
                this.paths = raw.e.filter((e) => Array.isArray(e) && typeof e[0] === "string");
            }
        } catch {
            // Start over.
        }
    }

    /**
     * @param {string} key silhouette of the screen, in the layout store
     * @param {{ width: number, navHeight: number, nav: import("./core/layout").Layout, home: boolean }} info
     */
    remember(key, info) {
        const paths = new Set([normalize(location.pathname)]);
        if (this.entryPath) {
            paths.add(this.entryPath); // "/odoo" leads to this screen
            this.entryPath = null;
        }
        this.paths = this.paths.filter((e) => !paths.has(e[0]));
        for (const path of paths) {
            this.paths.push([path, { key, ...info }]);
        }
        this.paths = this.paths.slice(-MAX_PATHS);
        try {
            this.storage?.setItem(this.name, JSON.stringify({ v: FORMAT, e: this.paths }));
        } catch {
            // No room: the generic startup preview is used.
        }
    }

    leaveEntryPage() {
        this.entryPath = null;
    }
}
