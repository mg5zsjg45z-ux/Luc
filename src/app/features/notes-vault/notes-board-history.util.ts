import { Board } from './notes-board.util';

const MAX_STEPS = 100;

/** Undo/redo for a board: boards are replaced, never mutated, so snapshots are cheap. */
export class BoardHistory {
  private _past: Board[] = [];
  private _future: Board[] = [];

  get canUndo(): boolean {
    return this._past.length > 0;
  }

  get canRedo(): boolean {
    return this._future.length > 0;
  }

  /** Call with the board as it was before a change. */
  record(before: Board): void {
    this._past.push(before);
    if (this._past.length > MAX_STEPS) this._past.shift();
    this._future = [];
  }

  /** The board to go back to, or null; `current` becomes redo-able. */
  undo(current: Board): Board | null {
    const prev = this._past.pop();
    if (!prev) return null;
    this._future.push(current);
    return prev;
  }

  redo(current: Board): Board | null {
    const next = this._future.pop();
    if (!next) return null;
    this._past.push(current);
    return next;
  }

  clear(): void {
    this._past = [];
    this._future = [];
  }
}
