/** @odoo-module **/

import { readView } from "./core/blueprint";

const FORMAT = 1;
const MAX_VIEWS = 80;

/**
 * Remembers what the views of each model announce (columns, cards, tabs...).
 *
 * Odoo loads the description of all the views of an action at once, before any
 * data: when a list opens, the form of its records is already known here.
 */
export class ViewDescriptions {
    constructor(storage, name) {
        this.storage = storage;
        this.name = name;
        this.specs = new Map();
        try {
            const raw = JSON.parse(storage?.getItem(name) ?? "null");
            if (raw?.v === FORMAT && Array.isArray(raw.e)) {
                this.specs = new Map(
                    raw.e.filter((e) => typeof e?.[0] === "string" && typeof e[1]?.type === "string")
                );
            }
        } catch {
            // Start over.
        }
    }

    /** @param {{ id: string, model?: string, type: string }} target */
    get({ id, model, type }) {
        return this.specs.get(id) || this.specs.get(`${model}|${type}`) || null;
    }

    /**
     * @param {Object} params of the `get_views` request
     * @param {Object} result
     * @param {{ id: string, model?: string, type: string }|null} target screen being opened
     */
    learn({ model, kwargs }, { views, models }, target) {
        const fields = {};
        for (const [name, info] of Object.entries(models || {})) {
            fields[name] = info?.fields || info; // Odoo 18+ || Odoo 17
        }
        const count = (kwargs?.views || []).filter(([, type]) => type !== "search" && type !== "form");
        for (const type of ["list", "kanban", "form"]) {
            const arch = views?.[type]?.arch;
            if (!arch) {
                continue;
            }
            const doc = new DOMParser().parseFromString(arch, "text/xml");
            const spec = readView(type, doc.documentElement, model, fields, count.length);
            if (!spec) {
                continue;
            }
            this.remember(`${model}|${type}`, spec);
            if (target?.model === model && target.type === type) {
                this.remember(target.id, spec);
            }
        }
        try {
            const e = [...this.specs];
            this.storage?.setItem(this.name, JSON.stringify({ v: FORMAT, e }));
        } catch {
            // No room: still known until the page is closed.
        }
    }

    remember(key, spec) {
        this.specs.delete(key);
        this.specs.set(key, spec);
        if (this.specs.size > MAX_VIEWS) {
            this.specs.delete(this.specs.keys().next().value);
        }
    }
}
