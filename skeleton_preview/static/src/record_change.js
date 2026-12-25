/** @odoo-module **/

/**
 * Previous / next record: the form stays the same, only its values change. The
 * labels are kept on screen, and the values become grey until the new ones are
 * there: the values of another record are never shown for the wrong one.
 */
const SHOW_DELAY = 120;
/** Unsaved changes are saved first, so the read may come long after the click. */
const GESTURE_WINDOW = 5000;
const MAX_DURATION = 15000;
/** The new values may be the same as the old ones: nothing changes on screen. */
const RENDER_TIMEOUT = 400;
const CLASS = "o_skp_record_change";

/** Inside the form, or in a dropdown: a line is opened, a value is chosen... */
const isElsewhere = ({ target, altKey }) =>
    altKey || Boolean(target?.closest?.(".o_action_manager") && !target.closest(".o_form_renderer"));

export class RecordChange {
    constructor() {
        this.lastGesture = -Infinity;
        this.shown = "";
        this.pending = null;
        const onGesture = (ev) => {
            this.lastGesture = isElsewhere(ev) ? performance.now() : -Infinity;
        };
        for (const type of ["pointerdown", "keydown"]) {
            window.addEventListener(type, onGesture, { capture: true, passive: true });
        }
    }

    /** Returns whether the request reads the record that replaces the current one. */
    onRequest({ data, settings }, model) {
        const { method, args, model: resModel } = data?.params || {};
        const ids = args?.[0];
        if (settings?.silent || method !== "web_read" || resModel !== model || ids?.length !== 1) {
            return false;
        }
        const record = `${model}/${ids[0]}`;
        const isOther = record !== this.shown;
        const form = [...document.querySelectorAll(".o_action_manager .o_form_view")].find(
            (el) => el.offsetParent && el.querySelector(".o_form_renderer")
        );
        const isAsked = performance.now() - this.lastGesture < GESTURE_WINDOW;
        if (form && !isAsked) {
            return false; // a related record of the same model
        }
        this.shown = record;
        if (!form || !isOther || document.body.classList.contains("modal-open")) {
            return false;
        }
        const wasVisible = this.pending?.form === form && form.classList.contains(CLASS);
        this.reset(!wasVisible);
        this.pending = {
            id: data.id,
            form,
            timers: [
                setTimeout(() => form.classList.add(CLASS), SHOW_DELAY),
                setTimeout(() => this.reset(), MAX_DURATION),
            ],
        };
        return true;
    }

    onResponse({ data, error }) {
        const { pending } = this;
        if (!pending || pending.id !== data?.id) {
            return;
        }
        if (error) {
            this.shown = "";
            this.reset();
            return;
        }
        // The data is there, but not on screen yet.
        pending.observer = new MutationObserver((mutations) => {
            if (mutations.some(({ target }) => !target.parentElement?.closest(".o-mail-Form-chatter"))) {
                this.reset();
            }
        });
        pending.observer.observe(pending.form, { childList: true, characterData: true, subtree: true });
        pending.timers.push(setTimeout(() => this.reset(), RENDER_TIMEOUT));
    }

    reset(uncover = true) {
        const { form, timers = [], observer } = this.pending || {};
        timers.forEach(clearTimeout);
        observer?.disconnect();
        if (uncover) {
            form?.classList.remove(CLASS);
        }
        this.pending = null;
    }
}
