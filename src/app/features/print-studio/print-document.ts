import { PlannerDay, ScheduleItemType } from '../planner/planner.model';
import { TaskCopy } from '../tasks/task.model';

export type PrintTemplate = 'daily' | 'weekly' | 'monthly' | 'checklist';
export type PrintMode = 'blank' | 'filled' | 'hybrid';

export interface PrintOptions {
  template: PrintTemplate;
  date: string;
  mode: PrintMode;
  paper: 'A4' | 'A5' | 'Letter';
  orientation: 'portrait' | 'landscape';
  style: 'minimal' | 'editorial' | 'classic' | 'modern';
  includeCompleted: boolean;
  includeCalendar: boolean;
  firstDayOfWeek: number;
  marginMm?: 8 | 12 | 16;
}

export interface PrintEntry {
  id: string;
  title: string;
  time?: string;
  checked?: boolean;
  priority?: number;
  deadline?: boolean;
  kind: 'task' | 'calendar' | 'repeat';
}

export interface PrintDay {
  date: string;
  entries: PrintEntry[];
}

const dateKey = (date: Date): string => date.toISOString().slice(0, 10);

export const getPrintDates = (options: PrintOptions): string[] => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(options.date)) return [];
  const date = new Date(options.date + 'T12:00:00Z');
  if (!Number.isFinite(date.getTime()) || dateKey(date) !== options.date) return [];
  let count = 1;
  if (options.template === 'weekly') {
    date.setUTCDate(
      date.getUTCDate() - ((date.getUTCDay() - options.firstDayOfWeek + 7) % 7),
    );
    count = 7;
  } else if (options.template === 'monthly') {
    date.setUTCDate(1);
    const next = new Date(date);
    next.setUTCMonth(next.getUTCMonth() + 1);
    count = Math.round((next.getTime() - date.getTime()) / 86400000);
  }
  return Array.from({ length: count }, () => {
    const day = dateKey(date);
    date.setUTCDate(date.getUTCDate() + 1);
    return day;
  });
};

const timeLabel = (ms: number): string =>
  new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

const priorityNumber = (priority: TaskCopy['priority']): number =>
  priority === 'high' ? 3 : priority === 'medium' ? 2 : priority === 'low' ? 1 : priority ?? 0;

export const normalizePrintDays = (
  dates: string[],
  days: PlannerDay[],
  options: PrintOptions,
  hiddenProviders: readonly string[],
): PrintDay[] =>
  dates.map((date) => {
    const entries = new Map<string, PrintEntry>();
    const day = days.find((item) => item.dayDate === date);
    if (!day || options.mode === 'blank') return { date, entries: [] };

    const addTask = (task: TaskCopy, time?: string, deadline = false): void => {
      if (task.isDone && !options.includeCompleted) return;
      const id = 'task:' + task.id;
      const previous = entries.get(id);
      entries.set(id, {
        id,
        title: task.title,
        kind: 'task',
        time: time ?? previous?.time,
        checked: task.isDone,
        priority: priorityNumber(task.priority),
        deadline: deadline || previous?.deadline,
      });
    };
    const addCalendar = (id: string, title: string, provider: unknown, time?: string): void => {
      if (!options.includeCalendar) return;
      if (hiddenProviders.length && (typeof provider !== 'string' || hiddenProviders.includes(provider))) return;
      const key = 'calendar:' + String(provider ?? '') + ':' + id;
      entries.set(key, { id: key, title, time, kind: 'calendar' });
    };

    for (const item of day.scheduledIItems) {
      if (item.type === ScheduleItemType.Task) {
        addTask(item.task, timeLabel(item.start));
      } else if (item.type === ScheduleItemType.RepeatProjection) {
        const id = 'repeat:' + item.repeatCfg.id;
        entries.set(id, {
          id, title: item.repeatCfg.title ?? 'Atividade recorrente', kind: 'repeat',
          time: timeLabel(item.start), priority: priorityNumber(item.repeatCfg.priority),
        });
      } else {
        const event = item.calendarEvent;
        addCalendar(item.id, event.title, 'calProviderId' in event ? event.calProviderId : undefined, timeLabel(item.start));
      }
    }
    for (const task of day.tasks) addTask(task);
    for (const task of day.deadlineTasks) addTask(task, undefined, true);
    for (const item of day.noStartTimeRepeatProjections) {
      const id = 'repeat:' + item.repeatCfg.id;
      if (!entries.has(id)) entries.set(id, {
        id, title: item.repeatCfg.title ?? 'Atividade recorrente', kind: 'repeat',
        priority: priorityNumber(item.repeatCfg.priority),
      });
    }
    for (const event of day.allDayEvents) {
      addCalendar(event.id, event.title, event.calProviderId);
    }
    return { date, entries: [...entries.values()] };
  });

const HTML_ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (char) => HTML_ENTITIES[char] ?? char);

const dayLabel = (date: string): string =>
  new Date(date + 'T12:00:00Z').toLocaleDateString('pt-BR', {
    weekday: 'long', day: '2-digit', month: 'short', timeZone: 'UTC',
  });

const titles: Record<PrintTemplate, string> = {
  daily: 'Planner diário',
  weekly: 'Planner semanal',
  monthly: 'Planner mensal',
  checklist: 'Checklist de atividades',
};

const lines = (count: number): string =>
  '<div class="writing-line"></div>'.repeat(count);

const entryHtml = (entry: PrintEntry): string => {
  const label = entry.kind === 'calendar' ? 'Evento' :
    entry.kind === 'repeat' ? 'Recorrência prevista' : entry.checked ? 'Concluída' : '';
  const metadata = [entry.time, label, entry.priority === 3 ? 'Alta prioridade' : entry.priority === 2 ? 'Média prioridade' : entry.priority === 1 ? 'Baixa prioridade' : '',
    entry.deadline ? 'Prazo' : ''].filter(Boolean).join(' · ');
  return '<li><span class="box">' + (entry.checked ? '&#10003;' : '') +
    '</span><div>' + escapeHtml(entry.title) +
    (metadata ? '<small>' + escapeHtml(metadata) + '</small>' : '') + '</div></li>';
};

export const renderPrintDocument = (days: PrintDay[], options: PrintOptions): string => {
  const title = titles[options.template];
  const manual = options.mode !== 'filled';
  const month = options.template === 'monthly';
  const week = options.template === 'weekly';
  const period = days.length ? dayLabel(days[0].date) +
    (days.length > 1 ? ' — ' + dayLabel(days[days.length - 1].date) : '') +
    ' · ' + days[0].date.slice(0, 4) : '';
  const details = days.filter((day) => !month || day.entries.length).map((day) =>
    '<section><h2>' + escapeHtml(dayLabel(day.date)) + '</h2><ul>' +
    day.entries.map(entryHtml).join('') + '</ul>' +
    (manual && !month ? lines(week ? 3 : 8) : '') + '</section>',
  ).join('');
  const weekOverview = week ? '<div class="week-grid">' + days.map((day) =>
    '<div class="cell"><strong>' + escapeHtml(dayLabel(day.date)) + '</strong>' +
    (day.entries.length ? '<small>' + day.entries.length + ' atividades</small>' : '') +
    (manual ? lines(4) : '') + '</div>',
  ).join('') + '</div>' : '';
  const calendar = month && days.length ? (() => {
    const start = new Date(days[0].date + 'T12:00:00Z').getUTCDay();
    const padding = (start - options.firstDayOfWeek + 7) % 7;
    const headers = Array.from({ length: 7 }, (_, index) =>
      '<div class="weekday">' +
      ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'][(options.firstDayOfWeek + index) % 7] +
      '</div>',
    ).join('');
    return '<div class="month-grid">' + headers + '<div class="cell empty"></div>'.repeat(padding) +
      days.map((day) => '<div class="cell"><strong>' + Number(day.date.slice(-2)) + '</strong>' +
        (day.entries.length ? '<small>' + day.entries.length + ' atividades</small>' : '') +
        (manual ? lines(2) : '') + '</div>').join('') + '</div>';
  })() : '';
  // All variable content is text-escaped above. Page size/style come only from
  // this allowlist, never from task content or user-controlled CSS.
  const paper = options.paper === 'A5' ? 'A5' : options.paper === 'Letter' ? 'letter' : 'A4';
  const orientation = options.orientation === 'landscape' ? 'landscape' : 'portrait';
  const font = options.style === 'editorial' ? 'Georgia, serif' : 'Arial, sans-serif';
  const accent = options.style === 'modern' ? '#345a66' : '#222';
  const rule = options.style === 'classic' ? '2px' : '1px';
  const margin = options.marginMm === 8 ? 8 : options.marginMm === 16 ? 16 : 12;
  const compact = paper === 'A5' && orientation === 'landscape';
  const width = paper === 'A5' ? (orientation === 'landscape' ? 210 : 148) :
    paper === 'letter' ? (orientation === 'landscape' ? 279 : 216) :
    orientation === 'landscape' ? 297 : 210;
  return '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">' +
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'">' +
    '<title>' + title + '</title><style>' +
    '@page{size:' + paper + ' ' + orientation + ';margin:' + margin + 'mm}' +
    '*{box-sizing:border-box}body{margin:0 auto;max-width:' + width + 'mm;padding:10mm;background:white;color:#222;font:10pt ' + font + ';overflow-wrap:anywhere}' +
    'header{border-bottom:' + rule + ' solid ' + accent + ';padding-bottom:3mm;margin-bottom:5mm}' +
    'header small{letter-spacing:3px;color:' + accent + '}h1{font-size:24pt;margin:2mm 0}h2{font-size:13pt;margin:4mm 0 2mm;break-after:avoid}' +
    'section{margin-bottom:4mm}ul{list-style:none;padding:0;margin:0}li{display:flex;gap:2mm;padding:2mm 0;border-bottom:1px solid #ddd;break-inside:avoid;align-items:flex-start}' +
    '.box{border:1px solid #555;width:4mm;height:4mm;flex:0 0 4mm;text-align:center;line-height:4mm}small{display:block;font-size:8pt;color:#555;margin-top:1mm}' +
    '.writing-line{height:7mm;border-bottom:1px solid #bbb;break-inside:avoid}.month-grid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:1px;background:#aaa;border:1px solid #aaa;break-inside:avoid}' +
    '.cell,.weekday{background:white;padding:1.5mm}.cell{min-height:' + (compact ? '12mm' : '17mm') + '}.cell .writing-line{height:' + (compact ? '3mm' : '5mm') + '}.weekday{text-align:center;font-weight:bold}.empty{background:#eee}' +
    '.week-grid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:1px;background:#aaa;border:1px solid #aaa;break-inside:avoid}.week-grid .cell{min-height:34mm}.details{break-before:page}.priority{margin-bottom:5mm}@media print{body{padding:0;max-width:none}header{break-after:avoid}}' +
    '</style></head><body><header><small>L U C  /  PRINT STUDIO</small><h1>' + title +
    '</h1><div>' + escapeHtml(period) + '</div></header>' +
    (manual && !month ? '<section class="priority"><h2>' + (week ? 'Metas da semana' : 'Três prioridades') + '</h2>' + lines(3) + '</section>' : '') +
    calendar + weekOverview + ((month || week) && details ? '<div class="details"><h2>' + (month ? 'Atividades do mês' : 'Atividades da semana') + '</h2>' + details + '</div>' : details) +
    (manual ? '<section><h2>Anotações</h2>' + lines(5) + '</section>' : '') +
    '</body></html>';
};
