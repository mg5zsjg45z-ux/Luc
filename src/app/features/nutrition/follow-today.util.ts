import { effect, Signal, untracked, WritableSignal } from '@angular/core';

/**
 * Quando o dia vira com a tela aberta, quem estava em "hoje" passa para o novo
 * dia; quem estava vendo outra data continua nela. Chame num construtor.
 */
export const followToday = (
  today: Signal<string>,
  date: WritableSignal<string>,
): void => {
  let previous = untracked(today);
  effect(() => {
    const now = today();
    if (now === previous) return;
    if (untracked(date) === previous) date.set(now);
    previous = now;
  });
};
