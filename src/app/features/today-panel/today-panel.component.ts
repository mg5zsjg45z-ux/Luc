import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { Store } from '@ngrx/store';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { MatIcon } from '@angular/material/icon';
import { T } from '../../t.const';
import { selectAllTasks } from '../tasks/store/task.selectors';
import { selectAllProjects } from '../project/store/project.selectors';
import { selectAllSimpleCounters } from '../simple-counter/store/simple-counter.reducer';
import { selectTodayStr } from '../../root-store/app-state/app-state.selectors';
import { TaskService } from '../tasks/task.service';
import { NoteService } from '../note/note.service';
import { IS_ELECTRON } from '../../app.constants';
import { NutritionService } from '../nutrition/nutrition.service';
import { addDays } from '../nutrition/nutrition-calc.util';
import { habitStats } from '../stats/stats-habits.util';
import { dateRange } from '../stats/stats-nutrition.util';
import { MsToStringPipe } from '../../ui/duration/ms-to-string.pipe';
import { buildTimeline, greetingKey, nowPercent, pickNowTask } from './today-panel.util';

const VERSES: readonly string[] = [
  'Tudo posso naquele que me fortalece. (Filipenses 4:13)',
  'O Senhor é o meu pastor; nada me faltará. (Salmo 23:1)',
  'Entrega o teu caminho ao Senhor; confia nele, e ele o fará. (Salmo 37:5)',
  'Sede fortes e corajosos; não temais. (Deuteronômio 31:6)',
  'Os que esperam no Senhor renovam as suas forças. (Isaías 40:31)',
  'Tudo o que fizerem, façam de todo o coração. (Colossenses 3:23)',
  'Pedi, e dar-se-vos-á. (Mateus 7:7)',
];
const BLOCK_COLORS = [
  'var(--luc-gold)',
  'var(--luc-mint)',
  'var(--luc-rose)',
  'var(--luc-indigo)',
];

/** Painel no topo da aba Hoje: agora, tempo, estudo, linha do dia, hábitos e alimentação. */
@Component({
  selector: 'today-panel',
  templateUrl: './today-panel.component.html',
  styleUrl: './today-panel.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslatePipe, MsToStringPipe, RouterLink, MatIcon],
})
export class TodayPanelComponent {
  private _store = inject(Store);
  private _taskService = inject(TaskService);
  private _nutrition = inject(NutritionService);
  private _notes = inject(NoteService);

  /** Relógio do painel: sem isto "Agora", a linha do dia e a saudação ficavam parados. */
  private _now = signal(Date.now());
  constructor() {
    const id = setInterval(() => this._now.set(Date.now()), 30_000);
    inject(DestroyRef).onDestroy(() => clearInterval(id));
    this._loadNews();
  }

  readonly T = T;
  private _tasks = toSignal(this._store.select(selectAllTasks), { initialValue: [] });
  private _projects = toSignal(this._store.select(selectAllProjects), {
    initialValue: [],
  });
  private _counters = toSignal(this._store.select(selectAllSimpleCounters), {
    initialValue: [],
  });
  readonly today = toSignal(this._store.select(selectTodayStr), { initialValue: '' });
  private _currentId = this._taskService.currentTaskId;

  readonly greeting = computed(
    () => `GREET_${greetingKey(new Date(this._now()).getHours())}`,
  );
  readonly verse = computed(() => {
    const day = Number(this.today().replace(/-/g, '')) || 0;
    return VERSES[day % VERSES.length];
  });

  readonly todayTasks = computed(() =>
    this._tasks().filter(
      (t) =>
        !t.parentId &&
        (t.dueDay === this.today() ||
          (!!t.dueWithTime &&
            new Date(t.dueWithTime).toDateString() ===
              new Date(`${this.today()}T12:00:00`).toDateString())),
    ),
  );
  readonly undoneCount = computed(
    () => this.todayTasks().filter((t) => !t.isDone).length,
  );
  readonly nowTask = computed(() =>
    pickNowTask(this.todayTasks(), this._currentId(), this._now()),
  );
  readonly isRunning = computed(
    () => !!this.nowTask() && this.nowTask()?.id === this._currentId(),
  );
  readonly nextTask = computed(() => {
    const now = this.nowTask();
    return this.todayTasks()
      .filter((t) => !t.isDone && t.id !== now?.id && !!t.dueWithTime)
      .sort((a, b) => (a.dueWithTime as number) - (b.dueWithTime as number))[0];
  });

  readonly workedMs = computed(() =>
    this._tasks().reduce((s, t) => s + (t.timeSpentOnDay?.[this.today()] ?? 0), 0),
  );
  readonly remainingMs = computed(() =>
    this.todayTasks()
      .filter((t) => !t.isDone)
      .reduce((s, t) => s + Math.max(0, (t.timeEstimate || 0) - (t.timeSpent || 0)), 0),
  );

  /** Estudo: tarefas de hoje do projeto "Estratégia MED" (ou parecido). */
  readonly study = computed(() => {
    const ids = new Set(
      this._projects()
        .filter((p) => /estrat/i.test(p.title))
        .map((p) => p.id),
    );
    if (!ids.size) return null;
    const list = this.todayTasks().filter((t) => !!t.projectId && ids.has(t.projectId));
    if (!list.length) return null;
    const worked = list.reduce((s, t) => s + (t.timeSpentOnDay?.[this.today()] ?? 0), 0);
    const goal = list.reduce((s, t) => s + (t.timeEstimate || 0), 0) || 2 * 3600000;
    return { worked, goal, pct: Math.min(100, Math.round((worked / goal) * 100)) };
  });

  readonly timeline = computed(() =>
    buildTimeline(this.todayTasks()).map((i, idx) => ({
      ...i,
      color: BLOCK_COLORS[idx % BLOCK_COLORS.length],
    })),
  );
  readonly nowPct = computed(() => nowPercent(this._now()));

  private _dates = computed(() => {
    const t = this.today();
    return t ? dateRange(addDays(t, -55), t) : [];
  });
  readonly habits = computed(() =>
    this._counters()
      .filter((c) => c.isEnabled && c.isTrackStreaks)
      .map((c) => habitStats(c, this._dates())),
  );
  /** Destaque: hábito de leitura bíblica, senão o de maior sequência atual. */
  readonly topStreak = computed(() => {
    const h = this.habits();
    return (
      h.find((x) => /b[ií]blia|leitura/i.test(x.title)) ??
      [...h].sort((a, b) => b.current - a.current)[0] ??
      null
    );
  });
  /** 0..3 por dia (8 semanas), média de todos os hábitos. */
  readonly heat = computed(() => {
    const h = this.habits();
    if (!h.length) return [];
    return this._dates().map((_, i) => {
      const vals = h.map((x) => x.cells[i]).filter((v): v is number => v !== null);
      const avg = vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : 0;
      return avg >= 1 ? 3 : avg >= 0.6 ? 2 : avg > 0 ? 1 : 0;
    });
  });

  readonly food = computed(() => {
    const d = this.today();
    const targets = this._nutrition.targetsFor(d);
    if (!d || !targets) return null;
    const totals = this._nutrition.totalsFor(d);
    const water = this._nutrition.getDay(d)?.waterMl ?? 0;
    const pct = (v: number, goal: number): number =>
      goal > 0 ? Math.min(100, Math.round((v / goal) * 100)) : 0;
    return {
      kcal: { v: Math.round(totals.kcal), goal: Math.round(targets.kcal) },
      protein: { v: Math.round(totals.protein), goal: Math.round(targets.protein) },
      water: { v: water / 1000, goal: targets.waterMl / 1000 },
      kcalPct: pct(totals.kcal, targets.kcal),
      proteinPct: pct(totals.protein, targets.protein),
      waterPct: pct(water, targets.waterMl),
    };
  });

  toggleNow(): void {
    const n = this.nowTask();
    if (!n) return;
    if (this.isRunning()) this._taskService.pauseCurrent();
    else this._taskService.setCurrentId(n.id);
  }

  // --- Passar pendentes para amanhã (sem culpa: dá para desfazer) ---
  private _pushed = signal<string[]>([]);
  readonly pushedCount = computed(() => this._pushed().length);
  /** Tarefas de hoje, sem horário e ainda abertas: as que dá para empurrar. */
  readonly pushable = computed(() =>
    this.todayTasks().filter((t) => !t.isDone && !t.dueWithTime && t.dueDay),
  );

  pushToTomorrow(): void {
    const tomorrow = addDays(this.today(), 1);
    const ids = this.pushable().map((t) => t.id);
    ids.forEach((id) => this._taskService.update(id, { dueDay: tomorrow }));
    this._pushed.set(ids);
  }

  undoPush(): void {
    const today = this.today();
    this._pushed().forEach((id) => this._taskService.update(id, { dueDay: today }));
    this._pushed.set([]);
  }

  // --- Notas rápidas ---
  readonly noteText = signal('');
  readonly noteSaved = signal(false);

  onNoteInput(ev: Event): void {
    this.noteText.set((ev.target as HTMLTextAreaElement).value);
    this.noteSaved.set(false);
  }

  saveNote(): void {
    const content = this.noteText().trim();
    if (!content) return;
    this._notes.add({ content, projectId: null, isPinnedToToday: true }, true);
    this.noteText.set('');
    this.noteSaved.set(true);
  }

  // --- Notícias (só no app do Windows: o navegador não pode ler esses sites) ---
  readonly isDesktop = IS_ELECTRON;
  readonly newsTab = signal<'politica' | 'medicina'>('politica');
  readonly news = signal<Record<string, NewsItem[] | 'loading' | 'error'>>({});
  readonly newsList = computed(() => this.news()[this.newsTab()] ?? 'loading');

  setNewsTab(tab: 'politica' | 'medicina'): void {
    this.newsTab.set(tab);
    this._loadNews();
  }

  private _loadNews(): void {
    if (!IS_ELECTRON) return;
    const kind = this.newsTab();
    const cur = this.news()[kind];
    if (Array.isArray(cur)) return;
    this.news.update((n) => ({ ...n, [kind]: 'loading' }));
    window.ea
      .lucFetchNews(kind)
      .then((items) =>
        this.news.update((n) => ({ ...n, [kind]: items.length ? items : 'error' })),
      )
      .catch(() => this.news.update((n) => ({ ...n, [kind]: 'error' })));
  }
}

interface NewsItem {
  title: string;
  link: string;
  source: string;
  time: number;
}
