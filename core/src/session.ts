/** @odoo-module **/

export interface Clock {
    now(): number;
    setTimeout(fn: () => void, ms: number): number;
    clearTimeout(id: number): void;
}

export interface SessionOptions<T> {
    /** Shows the preview; returns the function that removes it. */
    show(target: T): (animate: boolean) => void;
    /** Safety net: a preview never outlives this. */
    maxDuration: number;
    clock: Clock;
}

export interface Outcome<T> {
    target: T;
    duration: number;
    shown: boolean;
}

/**
 * Decides when a preview appears and disappears. At most one navigation is
 * tracked at a time: a newer one always replaces the previous one.
 */
export class PreviewSession<T> {
    target: T | null = null;
    private startedAt = 0;
    private showTimer = 0;
    private maxTimer = 0;
    private hide: ((animate: boolean) => void) | null = null;

    constructor(private options: SessionOptions<T>) {}

    get active(): boolean {
        return this.target !== null;
    }

    start(target: T, delay: number): void {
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
        } else {
            this.showTimer = clock.setTimeout(() => this.reveal(), delay);
        }
    }

    /** The real interface is on screen. */
    finish(): Outcome<T> | null {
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
    cancel(): void {
        this.stop(false);
    }

    private reveal(): void {
        if (this.target !== null) {
            this.hide = this.options.show(this.target);
        }
    }

    private stop(animate: boolean): void {
        const hide = this.hide;
        this.hide = null;
        this.target = null;
        this.clearTimers();
        hide?.(animate);
    }

    private clearTimers(): void {
        this.options.clock.clearTimeout(this.showTimer);
        this.options.clock.clearTimeout(this.maxTimer);
    }
}
