/** @odoo-module **/

import { Kind, MAX_LABEL, type Block, type Layout } from "./layout";

interface Entry {
    /** Last use, for eviction. */
    t: number;
    l: Layout;
}

type KeyValue = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** To increase whenever stored silhouettes must be measured again. */
export const FORMAT = 3;

function isBlock(value: unknown): value is Block {
    return (
        Array.isArray(value) &&
        (value.length === 6 || value.length === 7) &&
        value.slice(0, 6).every((n) => Number.isFinite(n)) &&
        (value[0] === Kind.Text
            ? typeof value[6] === "string" && value[6].length <= MAX_LABEL
            : value[0] >= Kind.Surface &&
              value[0] <= Kind.Base &&
              (value.length === 6 || Number.isFinite(value[6])))
    );
}

/**
 * Remembers silhouettes across page loads.
 *
 * localStorage rather than IndexedDB: the layout is needed synchronously, at
 * the very moment a navigation starts. Everything is read once, then served
 * from memory. Any storage failure simply means "no silhouette".
 */
export class LayoutStore {
    private entries = new Map<string, Entry>();

    constructor(
        private storage: KeyValue | null,
        private name: string,
        private maxEntries = 40,
        private now: () => number = Date.now
    ) {
        try {
            const raw = JSON.parse(storage?.getItem(name) ?? "null");
            if (raw?.v === FORMAT && Array.isArray(raw.e)) {
                for (const [key, entry] of raw.e) {
                    if (
                        typeof key === "string" &&
                        Number.isFinite(entry?.t) &&
                        Array.isArray(entry.l) &&
                        entry.l.every(isBlock)
                    ) {
                        this.entries.set(key, entry);
                    }
                }
            }
        } catch {
            this.entries.clear();
        }
    }

    get(key: string): Layout | null {
        const entry = this.entries.get(key);
        if (!entry) {
            return null;
        }
        entry.t = this.now();
        return entry.l;
    }

    set(key: string, layout: Layout): void {
        this.entries.set(key, { t: this.now(), l: layout });
        if (this.entries.size > this.maxEntries) {
            const oldest = [...this.entries].sort((a, b) => a[1].t - b[1].t)[0]!;
            this.entries.delete(oldest[0]);
        }
        try {
            this.storage?.setItem(
                this.name,
                JSON.stringify({ v: FORMAT, e: [...this.entries] })
            );
        } catch {
            // Quota reached: free our own space rather than starve the host app.
            try {
                this.storage?.removeItem(this.name);
            } catch {
                // Storage is unavailable, memory still works.
            }
        }
    }
}
