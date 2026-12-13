import { PlannerDay, ScheduleItemType } from '../planner/planner.model';
import { TaskCopy } from '../tasks/task.model';

export const PRINT_TEMPLATE_TITLES = {
  daily: 'Planner diário',
  weekly: 'Planner semanal',
  monthly: 'Planner mensal',
  checklist: 'Checklist de atividades',
  studies: 'Planner de estudos',
  habits: 'Controle de hábitos',
  finance: 'Planejamento financeiro',
  nutrition: 'Planejamento alimentar',
  review: 'Revisão semanal',
  annual: 'Planejamento anual',
  projects: 'Controle de projetos',
  notes: 'Folhas de anotações',
  notebook: 'Caderno Luc',
} as const;

export type PrintTemplate = keyof typeof PRINT_TEMPLATE_TITLES;
export const isPrintTemplate = (value: unknown): value is PrintTemplate =>
  typeof value === 'string' && Object.hasOwn(PRINT_TEMPLATE_TITLES, value);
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
  projectId?: string;
  includeOverdue?: boolean;
  includeSubtasks?: boolean;
  includeNotes?: boolean;
  notebookDays?: 7 | 30 | 90 | 365;
  notebookLayout?: 'weekly' | 'daily';
  notePages?: 1 | 5 | 10;
  cover?: boolean;
  binding?: boolean;
}

export interface PrintEntry {
  id: string;
  title: string;
  time?: string;
  checked?: boolean;
  priority?: number;
  deadline?: boolean;
  kind: 'task' | 'calendar' | 'repeat' | 'finance';
  projectId?: string;
  overdue?: boolean;
  detail?: string;
  deadlineTime?: string;
  subtasks?: { title: string; checked: boolean }[];
}

export interface PrintDay {
  date: string;
  entries: PrintEntry[];
}

export interface PrintSupplement {
  projectTitle?: string;
  unscheduled?: PrintEntry[];
  habits?: { title: string; target: string; values: string[] }[];
  nutrition?: { label: string; rows: string[] }[];
  finance?: string[];
}

const dateKey = (date: Date): string => date.toISOString().slice(0, 10);

export const getPrintDates = (options: PrintOptions): string[] => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(options.date)) return [];
  const date = new Date(options.date + 'T12:00:00Z');
  if (!Number.isFinite(date.getTime()) || dateKey(date) !== options.date) return [];
  if (date.getUTCFullYear() < 1900 || date.getUTCFullYear() > 9998) return [];
  const firstDay = Number.isInteger(options.firstDayOfWeek) && options.firstDayOfWeek >= 0 && options.firstDayOfWeek <= 6 ? options.firstDayOfWeek : 1;
  let count = 1;
  if (['weekly', 'studies', 'habits', 'review', 'projects'].includes(options.template)) {
    date.setUTCDate(
      date.getUTCDate() - ((date.getUTCDay() - firstDay + 7) % 7),
    );
    count = 7;
  } else if (options.template === 'monthly' || options.template === 'finance') {
    date.setUTCDate(1);
    const next = new Date(date);
    next.setUTCMonth(next.getUTCMonth() + 1);
    count = Math.round((next.getTime() - date.getTime()) / 86400000);
  } else if (options.template === 'annual') {
    date.setUTCMonth(0, 1);
    const next = new Date(date);
    next.setUTCFullYear(next.getUTCFullYear() + 1);
    count = Math.round((next.getTime() - date.getTime()) / 86400000);
  } else if (options.template === 'notebook') {
    count = options.notebookDays === 7 || options.notebookDays === 90 || options.notebookDays === 365 ? options.notebookDays : 30;
  }
  return Array.from({ length: count }, () => {
    const day = dateKey(date);
    date.setUTCDate(date.getUTCDate() + 1);
    return day;
  });
};

const timeLabel = (ms: number): string =>
  new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

export const priorityNumber = (priority: TaskCopy['priority']): number =>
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
      if (options.projectId && task.projectId !== options.projectId) return;
      if (options.includeSubtasks === false && task.parentId) return;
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
        deadlineTime: deadline && task.deadlineWithTime ? timeLabel(task.deadlineWithTime) : previous?.deadlineTime,
        projectId: task.projectId,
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
        if (options.projectId && item.repeatCfg.projectId !== options.projectId) continue;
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
      if (options.projectId && item.repeatCfg.projectId !== options.projectId) continue;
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

export const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (char) => HTML_ENTITIES[char] ?? char);

const dayLabel = (date: string): string =>
  new Date(date + 'T12:00:00Z').toLocaleDateString('pt-BR', {
    weekday: 'long', day: '2-digit', month: 'short', timeZone: 'UTC',
  });

const lines = (count: number): string =>
  '<div class="writing-line"></div>'.repeat(count);

const entryHtml = (entry: PrintEntry): string => {
  const label = entry.kind === 'calendar' ? 'Evento' :
    entry.kind === 'repeat' ? 'Recorrência prevista' : entry.checked ? 'Concluída' : '';
  const metadata = [entry.time, label,
    entry.priority === 3 ? 'Alta prioridade' : entry.priority === 2 ? 'Média prioridade' : entry.priority === 1 ? 'Baixa prioridade' : '',
    entry.deadline ? 'Prazo' + (entry.deadlineTime ? ' ' + entry.deadlineTime : '') : '',
    entry.overdue ? 'Atrasada' : '', entry.detail].filter(Boolean).join(' · ');
  const children = (entry.subtasks ?? []).map((child) =>
    '<li><span class="box">' + (child.checked ? '&#10003;' : '') + '</span><div>' +
    escapeHtml(child.title) + '</div></li>',
  ).join('');
  return '<li class="entry"><span class="box">' + (entry.checked ? '&#10003;' : '') +
    '</span><div>' + escapeHtml(entry.title) +
    (metadata ? '<small>' + escapeHtml(metadata) + '</small>' : '') +
    (children ? '<ul class="subtasks">' + children + '</ul>' : '') + '</div></li>';
};

const section = (title: string, content: string): string =>
  '<section><h2>' + escapeHtml(title) + '</h2>' + content + '</section>';

const entryList = (entries: PrintEntry[]): string =>
  '<ul>' + entries.map(entryHtml).join('') + '</ul>';

const noteSection = (count: number): string => section('Anotações', lines(count));

const monthLabel = (date: string): string =>
  new Date(date + 'T12:00:00Z').toLocaleDateString('pt-BR', {
    month: 'long', year: 'numeric', timeZone: 'UTC',
  });

const overviewCell = (day: PrintDay, label: string, manual: boolean, count: number): string => {
  // A concise cell summary; the complete untruncated entries appear in the appendix.
  const first = day.entries[0];
  const characters = first ? Array.from(first.title) : [];
  const preview = characters.slice(0, 28).join('') + (characters.length > 28 ? '…' : '');
  return '<div class="cell"><strong>' + escapeHtml(label) + '</strong>' +
    (first ? '<small>' + day.entries.length + ' atividades</small><span class="cell-preview">' +
      escapeHtml(preview) + '</span>' : '') +
    (manual ? lines(count) : '') + '</div>';
};

const monthGrid = (days: PrintDay[], options: PrintOptions, manual: boolean): string => {
  if (!days.length) return '';
  const first = new Date(days[0].date + 'T12:00:00Z').getUTCDay();
  const weekStart = Number.isInteger(options.firstDayOfWeek) && options.firstDayOfWeek >= 0 && options.firstDayOfWeek <= 6 ? options.firstDayOfWeek : 1;
  const padding = (first - weekStart + 7) % 7;
  const headers = Array.from({ length: 7 }, (_, index) =>
    '<div class="weekday">' +
    ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'][(weekStart + index) % 7] +
    '</div>',
  ).join('');
  return '<div class="month-grid">' + headers + '<div class="cell empty"></div>'.repeat(padding) +
    days.map((day) => overviewCell(day, String(Number(day.date.slice(-2))), manual, 2)).join('') +
    '</div>';
};

const weekGrid = (days: PrintDay[], manual: boolean): string =>
  '<div class="week-grid">' +
  days.map((day) => overviewCell(day, dayLabel(day.date), manual, 4)).join('') + '</div>';

const dayDetail = (day: PrintDay, manual: boolean, count: number): string =>
  section(dayLabel(day.date), entryList(day.entries) + (manual ? lines(count) : ''));

const dailyBody = (day: PrintDay, options: PrintOptions, manual: boolean): string => {
  const priorities = day.entries.filter((entry) => entry.priority === 3 && !entry.checked).slice(0, 3);
  const scheduled = day.entries.filter((entry) => entry.time && !entry.overdue);
  const overdue = day.entries.filter((entry) => entry.overdue);
  const untimed = day.entries.filter((entry) => !entry.time && !entry.overdue);
  return (priorities.length || manual ? section('Três prioridades',
    '<ol>' + priorities.map((entry) => '<li>' + escapeHtml(entry.title) + '</li>').join('') + '</ol>' +
    (manual ? lines(Math.max(0, 3 - priorities.length)) : '')) : '') +
    section('Compromissos e horários', entryList(scheduled) + (manual ? '<ul>' + '<li><small>__:__</small><div class="writing-line"></div></li>'.repeat(4) + '</ul>' : '')) +
    section('Atividades e prazos', entryList(untimed) + (manual ? lines(5) : '')) +
    (overdue.length ? section('Pendências atrasadas', entryList(overdue)) : '') +
    (manual && options.includeNotes !== false ? noteSection(4) : '');
};

const manualFields = (labels: string[]): string =>
  labels.map((label) => section(label, lines(3))).join('');

const renderHabits = (days: PrintDay[], data: PrintSupplement, manual: boolean): string => {
  const rows = (data.habits ?? []).map((habit) =>
    '<tr><th scope="row">' + escapeHtml(habit.title) + '<small>' + escapeHtml(habit.target) +
    '</small></th>' + days.map((_, i) => '<td>' + escapeHtml(habit.values[i] ?? '') + '</td>').join('') + '</tr>',
  );
  if (manual) {
    for (let i = 0; i < 5; i++) rows.push('<tr><th scope="row"></th>' + '<td></td>'.repeat(days.length) + '</tr>');
  }
  return '<table class="habits"><thead><tr><th>Hábito / meta</th>' +
    days.map((day) => '<th>' + escapeHtml(dayLabel(day.date)) + '</th>').join('') +
    '</tr></thead><tbody>' + rows.join('') + '</tbody></table>';
};

const renderAnnual = (days: PrintDay[], options: PrintOptions, manual: boolean): string => {
  const groups = new Map<string, PrintDay[]>();
  for (const day of days) {
    const key = day.date.slice(0, 7);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(day);
  }
  const months = [...groups.values()];
  return months.map((month, index) =>
    '<div class="year-month' + (index ? ' new-page' : '') + '"><h2>' +
    escapeHtml(monthLabel(month[0].date)) + '</h2>' + monthGrid(month, options, false) +
    (manual ? manualFields(['Metas e datas importantes']) : '') + '</div>',
  ).join('') +
    (days.some((day) => day.entries.length) ? '<div class="details"><h2>Atividades do ano</h2>' +
      days.filter((day) => day.entries.length).map((day) => dayDetail(day, false, 0)).join('') + '</div>' : '');
};

const renderNotebook = (days: PrintDay[], options: PrintOptions, manual: boolean): string => {
  const groups: PrintDay[][] = [];
  const step = options.notebookLayout === 'daily' ? 1 : 7;
  for (let index = 0; index < days.length; index += step) groups.push(days.slice(index, index + step));
  return (options.cover !== false ? '<section class="cover"><h2>CADERNO LUC</h2>' +
    '<p>Nome</p>' + lines(1) + '<p>Objetivos do período</p>' + lines(3) + '</section>' : '') +
    groups.map((group, index) => '<div class="' + (index || options.cover !== false ? 'new-page' : '') + '">' +
      (step === 1 ? '<h2>' + escapeHtml(dayLabel(group[0].date)) + '</h2>' + dailyBody(group[0], options, manual) :
      section('Semana de ' + dayLabel(group[0].date), weekGrid(group, manual)) +
      group.filter((day) => day.entries.length).map((day) => dayDetail(day, false, 0)).join('') +
      (manual ? manualFields(['Prioridades da semana']) : '') +
      (manual && options.includeNotes !== false ? noteSection(4) : '')) + '</div>').join('');
};

const renderBody = (days: PrintDay[], options: PrintOptions, data: PrintSupplement): string => {
  const manual = options.mode !== 'filled';
  const details = days.filter((day) => day.entries.length).map((day) => dayDetail(day, false, 0)).join('');
  const notes = manual && options.includeNotes !== false ? noteSection(5) : '';
  switch (options.template) {
    case 'daily':
      return days[0] ? dailyBody(days[0], options, manual) : '';
    case 'checklist':
      return section('Atividades', days.map((day) => entryList(day.entries)).join('') +
        (manual ? '<ul>' + '<li><span class="box"></span><div class="writing-line"></div></li>'.repeat(12) + '</ul>' : '')) + notes;
    case 'weekly':
      return (manual ? manualFields(['Metas da semana']) : '') + weekGrid(days, manual) +
        (details ? '<div class="details"><h2>Atividades da semana</h2>' + details + '</div>' : '') + notes;
    case 'monthly':
      return monthGrid(days, options, manual) +
        (manual ? manualFields(['Metas do mês']) : '') +
        (details ? '<div class="details"><h2>Atividades do mês</h2>' + details + '</div>' : '') + notes;
    case 'studies':
    case 'projects':
      return (data.projectTitle ? '<p class="subtitle">' + escapeHtml(data.projectTitle) + '</p>' : '') +
        (manual ? manualFields(options.template === 'studies' ?
          ['Objetivos de aprendizagem', 'Questões e revisões'] : ['Objetivo', 'Entregas e próximos passos']) : '') +
        weekGrid(days, manual) +
        (details ? section('Atividades planejadas', details) : '') +
        (data.unscheduled?.length ? section('Atividades ainda sem data', entryList(data.unscheduled)) : '') + notes;
    case 'habits':
      return renderHabits(days, data, manual) + notes;
    case 'nutrition': {
      const sections = data.nutrition ?? ['Café da manhã', 'Almoço', 'Lanche', 'Jantar', 'Ceia', 'Água e totais'].map((label) => ({ label, rows: [] }));
      return sections.map((item) => section(item.label,
        '<ul>' + item.rows.map((row) => '<li>' + escapeHtml(row) + '</li>').join('') + '</ul>' +
        (manual ? lines(3) : ''))).join('') + notes;
    }
    case 'finance':
      return (data.finance?.length ? section('Resumo do mês', '<ul>' +
        data.finance.map((row) => '<li>' + escapeHtml(row) + '</li>').join('') + '</ul>') : '') +
        (manual ? manualFields(['Receitas previstas', 'Despesas e vencimentos', 'Meta de economia']) : '') +
        (details ? section('Lançamentos e vencimentos', details) : '') + notes;
    case 'review': {
      const entries = days.flatMap((day) => day.entries).filter((entry) => entry.kind === 'task');
      const unique = new Map(entries.map((entry) => [entry.id, entry]));
      const done = [...unique.values()].filter((entry) => entry.checked);
      const pending = [...unique.values()].filter((entry) => !entry.checked);
      return section('Concluídas (' + done.length + ')', entryList(done)) +
        section('Pendentes (' + pending.length + ')', entryList(pending)) +
        (manual ? manualFields(['O que funcionou', 'O que melhorar', 'Próxima semana']) : '') + notes;
    }
    case 'annual':
      return renderAnnual(days, options, manual) + notes;
    case 'notes': {
      const count = options.notePages === 5 || options.notePages === 10 ? options.notePages : 1;
      return Array.from({ length: count }, (_, index) =>
        '<section class="' + (index ? 'new-page' : '') + '"><h2>Folha ' + (index + 1) + '</h2>' +
        lines(options.orientation === 'landscape' || options.paper === 'A5' ? 12 : 22) + '</section>',
      ).join('');
    }
    case 'notebook':
      return renderNotebook(days, options, manual);
  }
};

export const renderPrintDocument = (
  days: PrintDay[],
  options: PrintOptions,
  data: PrintSupplement = {},
): string => {
  const title = PRINT_TEMPLATE_TITLES[options.template];
  const period = days.length ? dayLabel(days[0].date) +
    (days.length > 1 ? ' — ' + dayLabel(days[days.length - 1].date) : '') +
    ' · ' + days[0].date.slice(0, 4) +
    (days[0].date.slice(0, 4) !== days[days.length - 1].date.slice(0, 4) ?
      '–' + days[days.length - 1].date.slice(0, 4) : '') : '';
  // Only static allowlisted options can enter CSS. All personal text is escaped.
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
  const binding = options.binding ? '@page:left{margin-right:' + (margin + 5) +
    'mm}@page:right{margin-left:' + (margin + 5) + 'mm}' : '';
  return '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">' +
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'">' +
    '<title>' + title + '</title><style>' +
    '@page{size:' + paper + ' ' + orientation + ';margin:' + margin + 'mm}' + binding +
    '*{box-sizing:border-box}body{margin:0 auto;max-width:' + width + 'mm;padding:10mm;background:white;color:#222;font:10pt ' + font + ';overflow-wrap:anywhere}' +
    'header{border-bottom:' + rule + ' solid ' + accent + ';padding-bottom:3mm;margin-bottom:5mm}header small{letter-spacing:3px;color:' + accent + '}' +
    'h1{font-size:' + (compact ? '18pt' : '24pt') + ';margin:2mm 0}h2{font-size:13pt;margin:4mm 0 2mm;break-after:avoid}' +
    'section{margin-bottom:4mm}ul{list-style:none;padding:0;margin:0}ol{margin:0;padding-left:7mm}li{display:flex;gap:2mm;padding:2mm 0;border-bottom:1px solid #ddd;break-inside:avoid;align-items:flex-start}' +
    'ol li{display:list-item}.entry>div{flex:1;min-width:0}.subtasks{margin-left:3mm;margin-top:1mm}.subtasks li{border:0;padding:1mm 0}' +
    '.box{border:1px solid #555;width:4mm;height:4mm;flex:0 0 4mm;text-align:center;line-height:4mm}small{display:block;font-size:8pt;color:#555;margin-top:1mm}' +
    '.writing-line{height:7mm;border-bottom:1px solid #bbb;break-inside:avoid;flex:1}.month-grid,.week-grid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:1px;background:#aaa;border:1px solid #aaa;break-inside:avoid}' +
    '.cell,.weekday{background:white;padding:1.5mm}.cell{min-height:' + (compact ? '12mm' : '17mm') + '}.cell .writing-line{height:' + (compact ? '3mm' : '5mm') + '}.cell-preview{display:block;font-size:7pt;line-height:1.2;max-height:2.4em;overflow:hidden}.weekday{text-align:center;font-weight:bold}.empty{background:#eee}.week-grid .cell{min-height:34mm}' +
    '.details,.new-page{break-before:page}.cover{padding-top:15mm}.cover h2{font-size:28pt;letter-spacing:2px}.subtitle{font-size:12pt}.habits{width:100%;border-collapse:collapse;table-layout:fixed}.habits th,.habits td{border:1px solid #aaa;padding:2mm;height:10mm;text-align:center;overflow-wrap:anywhere}.habits th:first-child{width:26%;text-align:left}.habits tr{break-inside:avoid}' +
    '@media print{body{padding:0;max-width:none}header{break-after:avoid}}' +
    '</style></head><body><header><small>L U C  /  PRINT STUDIO</small><h1>' + title +
    '</h1><div>' + escapeHtml(period) + '</div></header>' + renderBody(days, options, data) +
    '</body></html>';
};
