/**
 * Remembers keys that were already down when a screen appeared. Without this, letting go of the
 * handbrake after the finish would press whichever button the results screen has just focused.
 */
export class HeldKeys {
  private readonly pressed = new Set<string>();
  private readonly stale = new Set<string>();

  /** Returns true when the event is left over from the previous screen and must be ignored. */
  down(code: string): boolean {
    this.pressed.add(code);
    return this.stale.has(code);
  }

  up(code: string): boolean {
    this.pressed.delete(code);
    return this.stale.delete(code);
  }

  screenChanged(): void { for (const code of this.pressed) this.stale.add(code); }

  clear(): void {
    this.pressed.clear();
    this.stale.clear();
  }
}
