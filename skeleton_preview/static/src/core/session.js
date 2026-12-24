/** @odoo-module **/
/**
 * Decides when a preview appears and disappears. At most one navigation is
 * tracked at a time: a newer one always replaces the previous one.
 */
export class PreviewSession {
    options;
    target = null;
    startedAt = 0;
    showTimer = 0;
    maxTimer = 0;
    hide = null;
    constructor(options) {
        this.options = options;
    }
    get active() {
        return this.target !== null;
    }
    start(target, delay) {
        const { clock, maxDuration } = this.options;
        const previousHide = this.hide;
        this.hide = null;
        this.clearTimers();
        this.target = target;
        this.startedAt = clock.now();
        this.maxTimer = clock.setTimeout(() => this.cancel(), maxDuration);
        if (previousHide || delay <= 0) {
            // A preview is already visible: swap it at once, going back to the
            // page underneath would flicker.
            this.reveal();
            previousHide?.(false);
        }
        else {
            this.showTimer = clock.setTimeout(() => this.reveal(), delay);
        }
    }
    /** The real interface is on screen. */
    finish() {
        if (this.target === null) {
            return null;
        }
        const outcome = {
            target: this.target,
            duration: this.options.clock.now() - this.startedAt,
            shown: this.hide !== null,
        };
        this.stop(true);
        return outcome;
    }
    /** The navigation failed or was abandoned. */
    cancel() {
        this.stop(false);
    }
    reveal() {
        if (this.target !== null) {
            this.hide = this.options.show(this.target);
        }
    }
    stop(animate) {
        const hide = this.hide;
        this.hide = null;
        this.target = null;
        this.clearTimers();
        hide?.(animate);
    }
    clearTimers() {
        this.options.clock.clearTimeout(this.showTimer);
        this.options.clock.clearTimeout(this.maxTimer);
    }
}
