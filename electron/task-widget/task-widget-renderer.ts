// Get elements
const showMainBtn = document.getElementById('show-main') as HTMLButtonElement;
const togglePlayBtn = document.getElementById('toggle-play') as HTMLButtonElement;
const container = document.getElementById('task-widget-container') as HTMLDivElement;
const taskTitle = document.getElementById('task-title') as HTMLDivElement;
const timeDisplay = document.getElementById('time-display') as HTMLDivElement;
const assistantMsg = document.getElementById('assistant-msg') as HTMLSpanElement;
const nextTitle = document.getElementById('next-title') as HTMLSpanElement;
const nextTime = document.getElementById('next-time') as HTMLSpanElement;

// ── Right-click prevention ──
const blockRightClick = (e: MouseEvent): false | void => {
  if (e.type === 'contextmenu' || e.button === 2) {
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
    return false;
  }
};
document.addEventListener('contextmenu', blockRightClick, true);
document.addEventListener('mousedown', blockRightClick, true);
document.addEventListener('mouseup', blockRightClick, true);

const collapseBtn = document.getElementById('collapse') as HTMLButtonElement;
const hideBtn = document.getElementById('hide-widget') as HTMLButtonElement;
const settingsBtn = document.getElementById('open-settings') as HTMLButtonElement;

collapseBtn.addEventListener('click', () => window.taskWidgetAPI.toggleCollapse());
const expandBtn = document.getElementById('expand') as HTMLButtonElement;
expandBtn.addEventListener('click', () => window.taskWidgetAPI.toggleCollapse());
hideBtn.addEventListener('click', () => window.taskWidgetAPI.hide());
settingsBtn.addEventListener('click', () => window.taskWidgetAPI.openSettings());

window.taskWidgetAPI.onUpdateDisplay((d) => {
  document.body.classList.toggle('is-collapsed', d.collapsed);
  document.body.classList.toggle('hide-assistant', !d.showAssistant);
  document.body.classList.toggle('hide-next', !d.showNext);
  collapseBtn.textContent = d.collapsed ? '+' : '–';
  collapseBtn.title = d.collapsed ? 'Expandir' : 'Minimizar';
});

window.taskWidgetAPI.onUpdateTheme((c) => {
  const s = document.body.style;
  s.setProperty('--theme-primary', c.primary);
  s.setProperty('--luc-cream', c.contrast);
  s.setProperty('--luc-mint', c.accent);
  s.setProperty('--luc-on-accent', c.accentContrast);
  s.setProperty('--luc-muted', `color-mix(in srgb, ${c.contrast} 68%, transparent)`);
});

// ── Buttons ──
showMainBtn.addEventListener('click', () => {
  window.taskWidgetAPI.showMainWindow();
});
togglePlayBtn.addEventListener('click', () => {
  window.taskWidgetAPI.togglePlay();
});

// ── Mini assistant state ──
const SOON_MS = 15 * 60 * 1000;
const JUST_STARTED_MS = 5 * 60 * 1000;
const SHOW_NEXT_WITHIN_MS = 24 * 60 * 60 * 1000;

let lastContent: TaskWidgetContentData = {
  title: '',
  time: '',
  mode: 'idle',
  isRunning: false,
};
let upcoming: TaskWidgetUpcomingItem[] = [];

const greeting = (now: Date): string => {
  const h = now.getHours();
  if (h >= 5 && h < 12) return 'Bom dia';
  if (h >= 12 && h < 18) return 'Boa tarde';
  return 'Boa noite';
};

const pad2 = (n: number): string => n.toString().padStart(2, '0');
const clock = (d: Date): string => `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
const isSameDay = (a: Date, b: Date): boolean =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

const renderAssistant = (): void => {
  const now = new Date();
  const nowMs = now.getTime();

  const dueNow = upcoming.find(
    (it) => it.dueWithTime <= nowMs && nowMs - it.dueWithTime < JUST_STARTED_MS,
  );
  const next = upcoming.find((it) => it.dueWithTime > nowMs);
  const isSoon = !!next && next.dueWithTime - nowMs <= SOON_MS;

  let msg: string;
  if (dueNow && dueNow.title !== lastContent.title) {
    msg = `Está na hora: ${dueNow.title}`;
  } else if (isSoon && next) {
    const mins = Math.max(1, Math.round((next.dueWithTime - nowMs) / 60000));
    msg = `Daqui a ${mins} min: ${next.title}`;
  } else if (lastContent.isRunning) {
    msg = `${greeting(now)}! Foco nisso, eu cuido do tempo.`;
  } else if (lastContent.title) {
    msg = 'Pausado. Quando quiser voltar, é só dar play.';
  } else {
    msg = `${greeting(now)}! Escolha uma tarefa e dê play.`;
  }
  assistantMsg.textContent = msg;
  container.classList.toggle(
    'is-soon',
    isSoon || (!!dueNow && dueNow.title !== lastContent.title),
  );

  if (next && next.dueWithTime - nowMs <= SHOW_NEXT_WITHIN_MS) {
    const at = new Date(next.dueWithTime);
    nextTitle.textContent = next.title;
    nextTime.textContent = isSameDay(at, now) ? `às ${clock(at)}` : `amanhã ${clock(at)}`;
    container.classList.remove('no-next');
  } else {
    nextTitle.textContent = '';
    nextTime.textContent = '';
    container.classList.add('no-next');
  }
};

// ── Content updates ──
window.taskWidgetAPI.onUpdateContent((data) => {
  lastContent = data;
  container.classList.remove('mode-pomodoro', 'mode-focus', 'mode-task', 'mode-idle');
  if (data.mode) {
    container.classList.add(`mode-${data.mode}`);
  }
  container.classList.toggle('is-paused', !data.isRunning);
  taskTitle.textContent = data.title || 'Nenhuma tarefa ativa';
  timeDisplay.textContent = data.time || '--:--';
  togglePlayBtn.textContent = data.isRunning ? '❚❚' : '▶';
  togglePlayBtn.title = data.isRunning ? 'Pausar' : 'Dar play';
  renderAssistant();
});

window.taskWidgetAPI.onUpdateUpcoming((items) => {
  upcoming = [...items].sort((a, b) => a.dueWithTime - b.dueWithTime);
  renderAssistant();
});

// The next commitment depends on the clock, so refresh it on its own.
setInterval(renderAssistant, 20 * 1000);
renderAssistant();

// ── Opacity updates ──
window.taskWidgetAPI.onUpdateOpacity((opacity) => {
  document.body.style.setProperty('--opacity', opacity.toString());
});

// ── Responsive class + scale updates ──
// Full layout (assistant line + task + next commitment) at the default size;
// shrinking the window falls back to the single-line widget.
const REFERENCE_HEIGHT = 118;
const H_FULL = 96;
const W_COMPACT = 140;

const updateResponsiveState = (): void => {
  const w = document.documentElement.clientWidth;
  const h = document.documentElement.clientHeight;

  document.body.classList.remove('size-full', 'size-compact', 'size-tiny');
  let scale: number;
  if (w < W_COMPACT) {
    document.body.classList.add('size-tiny');
    scale = h / 48;
  } else if (h < H_FULL) {
    document.body.classList.add('size-compact');
    scale = h / 56;
  } else {
    document.body.classList.add('size-full');
    scale = h / REFERENCE_HEIGHT;
  }
  scale = Math.max(0.7, Math.min(2, scale));
  document.body.style.setProperty('--scale', scale.toString());
};

const resizeObserver = new ResizeObserver(updateResponsiveState);
resizeObserver.observe(document.documentElement);
updateResponsiveState();
