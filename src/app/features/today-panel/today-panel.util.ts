/* eslint-disable no-mixed-operators -- fórmulas numéricas; o Prettier remove parênteses redundantes */
import { Task } from '../tasks/task.model';

export const TIMELINE_START_H = 6;
export const TIMELINE_END_H = 24;

export interface TimelineItem {
  id: string;
  title: string;
  /** 0..100 (% da linha do tempo). */
  left: number;
  width: number;
}

const toHours = (ms: number): number => {
  const d = new Date(ms);
  return d.getHours() + d.getMinutes() / 60;
};

/** Tarefas com horário marcado viram blocos entre 06h e 24h (mínimo de 30 min). */
export const buildTimeline = (
  tasks: readonly Pick<Task, 'id' | 'title' | 'dueWithTime' | 'timeEstimate'>[],
): TimelineItem[] => {
  const span = TIMELINE_END_H - TIMELINE_START_H;
  return tasks
    .filter((t) => !!t.dueWithTime)
    .map((t) => {
      const start = Math.min(
        TIMELINE_END_H - 0.5,
        Math.max(TIMELINE_START_H, toHours(t.dueWithTime as number)),
      );
      const lenH = Math.max(0.5, (t.timeEstimate || 0) / 3600000);
      const end = Math.min(TIMELINE_END_H, start + lenH);
      return {
        id: t.id,
        title: t.title,
        left: ((start - TIMELINE_START_H) / span) * 100,
        width: Math.max(4, ((end - start) / span) * 100),
      };
    })
    .sort((a, b) => a.left - b.left);
};

/** Posição (%) do marcador de "agora"; null fora do intervalo. */
export const nowPercent = (nowMs: number): number | null => {
  const h = toHours(nowMs);
  if (h < TIMELINE_START_H || h > TIMELINE_END_H) return null;
  return ((h - TIMELINE_START_H) / (TIMELINE_END_H - TIMELINE_START_H)) * 100;
};

/** Em andamento > próxima com horário (ainda não passou) > primeira pendente. */
export const pickNowTask = <T extends Pick<Task, 'id' | 'isDone' | 'dueWithTime'>>(
  todayTasks: readonly T[],
  currentId: string | null,
  nowMs: number,
): T | null => {
  const undone = todayTasks.filter((t) => !t.isDone);
  const current = currentId ? undone.find((t) => t.id === currentId) : undefined;
  if (current) return current;
  const timed = undone
    .filter((t) => !!t.dueWithTime)
    .sort((a, b) => (a.dueWithTime as number) - (b.dueWithTime as number));
  return (
    timed.find((t) => (t.dueWithTime as number) >= nowMs - 30 * 60000) ??
    timed[0] ??
    undone[0] ??
    null
  );
};

export const greetingKey = (hour: number): 'MORNING' | 'AFTERNOON' | 'EVENING' =>
  hour < 12 ? 'MORNING' : hour < 18 ? 'AFTERNOON' : 'EVENING';
