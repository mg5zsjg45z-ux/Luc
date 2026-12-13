import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { MatTabsModule } from '@angular/material/tabs';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { T } from '../../t.const';
import { LocaleDatePipe } from '../../ui/pipes/locale-date.pipe';
import { DateService } from '../../core/date/date.service';
import { NutritionService } from '../nutrition/nutrition.service';
import { NutritionNumberPipe } from '../nutrition/nutrition-number.pipe';
import { addDays, calcWeeklyWeightChange } from '../nutrition/nutrition-calc.util';
import { ChartSeries, StatsChartComponent } from './chart/stats-chart.component';
import {
  buildDailyTotals,
  buildEmaSeries,
  dateRange,
  emaAt,
  estimateRealTdee,
  macroSplit,
  projectGoalDate,
} from './stats-nutrition.util';
import {
  estimateAccuracy,
  hoursPerDay,
  hoursPerWeekBy,
  KeyedSeries,
  scheduleProgress,
  weekdayAverages,
} from './stats-time.util';
import { StatsDataService, StatsGroupInfo } from './stats-data.service';
import { habitStats, weeklyHabitRate } from './stats-habits.util';
import { weekStart } from './stats-time.util';

type Range = 7 | 30 | 90 | 365;

interface TodayRow {
  key: string;
  v: number;
  goal: number | null;
  unit: string;
  pct: number;
}

const FALLBACK_COLORS = [
  'var(--c-primary)',
  'var(--c-accent)',
  'var(--color-success)',
  'var(--color-warning)',
  'var(--palette-primary-300)',
  'var(--palette-accent-300)',
  'var(--text-color-muted)',
];

const WEEKDAY_KEYS = [
  T.STATS.WEEKDAYS.MON,
  T.STATS.WEEKDAYS.TUE,
  T.STATS.WEEKDAYS.WED,
  T.STATS.WEEKDAYS.THU,
  T.STATS.WEEKDAYS.FRI,
  T.STATS.WEEKDAYS.SAT,
  T.STATS.WEEKDAYS.SUN,
];

const shortDate = (d: string): string => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const avg = (xs: readonly number[]): number =>
  xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;

@Component({
  selector: 'stats-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    MatTabsModule,
    MatIconModule,
    MatTooltipModule,
    TranslateModule,
    LocaleDatePipe,
    NutritionNumberPipe,
    StatsChartComponent,
  ],
  templateUrl: './stats-page.component.html',
  styleUrl: './stats-page.component.scss',
})
export class StatsPageComponent implements OnInit {
  private _nutrition = inject(NutritionService);
  private _data = inject(StatsDataService);
  private _dateService = inject(DateService);
  private _translate = inject(TranslateService);

  readonly T = T;
  readonly ranges: Range[] = [7, 30, 90, 365];
  private _route = inject(ActivatedRoute);
  readonly initialTab = this._route.snapshot.queryParamMap.get('tab') === 'nutrition' ? 1 : 0;
  readonly rangeLabels: Readonly<Record<Range, string>> = Object.fromEntries([
    [7, T.STATS.RANGE_7],
    [30, T.STATS.RANGE_30],
    [90, T.STATS.RANGE_90],
    [365, T.STATS.RANGE_365],
  ]) as Record<Range, string>;
  readonly range = signal<Range>(this.initialTab === 1 ? 7 : 30);
  private _destroyRef = inject(DestroyRef);
  private _todaySig = signal(this._dateService.todayStr());
  /** Reactive: follows the day change (and the "day starts at" setting) while the page is open. */
  get today(): string {
    return this._todaySig();
  }
  readonly from = computed(() => addDays(this.today, -(this.range() - 1)));
  readonly dates = computed(() => dateRange(this.from(), this.today));
  readonly labels = computed(() => this.dates().map(shortDate));

  ngOnInit(): void {
    const refreshToday = (): void => this._todaySig.set(this._dateService.todayStr());
    const intervalId = setInterval(refreshToday, 60_000);
    const sub = this._dateService.startOfNextDayDiffChange$.subscribe(refreshToday);
    this._destroyRef.onDestroy(() => {
      clearInterval(intervalId);
      sub.unsubscribe();
    });
    void this._data.loadArchive();
  }

  // =================== ALIMENTAÇÃO ===================
  private _logs = this._nutrition.logs;
  readonly profile = this._nutrition.profile;

  readonly daily = computed(() => buildDailyTotals(this._logs(), this.dates()));
  readonly loggedDays = computed(() => this.daily().filter((d) => d.isLogged));
  readonly targets = computed(() =>
    this.dates().map((d) => this._nutrition.targetsFor(d)),
  );

  readonly avgIntake = computed(() =>
    Math.round(avg(this.loggedDays().map((d) => d.totals.kcal))),
  );
  readonly avgBalance = computed(() => {
    const t = this.targets();
    const diffs = this.daily()
      .map((d, i) => (d.isLogged && t[i] ? d.totals.kcal - (t[i]?.kcal ?? 0) : null))
      .filter((v): v is number => v !== null);
    return diffs.length ? Math.round(avg(diffs)) : null;
  });
  readonly proteinStats = computed(() => {
    const t = this.targets();
    const rows = this.daily()
      .map((d, i) => ({ d, t: t[i], w: this._nutrition.weightOnOrBefore(d.date) }))
      .filter((r) => r.d.isLogged);
    if (!rows.length) return null;
    const perKg = rows
      .filter((r) => r.w)
      .map((r) => r.d.totals.protein / (r.w as number));
    const hit = rows.filter(
      (r) => r.t && r.d.totals.protein >= r.t.protein * 0.95,
    ).length;
    return {
      gPerKg: perKg.length ? Math.round(avg(perKg) * 10) / 10 : null,
      hit,
      of: rows.length,
    };
  });

  readonly energySeries = computed<{ bars: ChartSeries[]; lines: ChartSeries[] }>(() => ({
    bars: [
      {
        name: this._tr(T.STATS.INTAKE),
        color: 'var(--c-primary)',
        values: this.daily().map((d) => (d.isLogged ? d.totals.kcal : null)),
      },
    ],
    lines: [
      {
        name: this._tr(T.STATS.GOAL),
        color: 'var(--color-warning)',
        dashed: true,
        values: this.targets().map((t) => t?.kcal ?? null),
      },
    ],
  }));

  readonly macroSeries = computed<ChartSeries[]>(() => [
    {
      name: this._tr(T.NUTRITION.PROTEIN),
      color: 'var(--color-success)',
      values: this.daily().map((d) => Math.round(d.totals.protein * 4)),
    },
    {
      name: this._tr(T.NUTRITION.CARBS),
      color: 'var(--color-warning)',
      values: this.daily().map((d) => Math.round(d.totals.carbs * 4)),
    },
    {
      name: this._tr(T.NUTRITION.FAT),
      color: 'var(--c-accent)',
      values: this.daily().map((d) => Math.round(d.totals.fat * 9)),
    },
  ]);

  readonly avgSplit = computed(() => {
    const days = this.loggedDays();
    if (!days.length) return null;
    return macroSplit({
      kcal: 0,
      fiber: 0,
      protein: avg(days.map((d) => d.totals.protein)),
      carbs: avg(days.map((d) => d.totals.carbs)),
      fat: avg(days.map((d) => d.totals.fat)),
    });
  });

  private _weights = computed(() =>
    Object.values(this._logs())
      .filter((d) => !!d.weightKg)
      .map((d) => ({ date: d.date, weight: d.weightKg as number })),
  );
  readonly ema = computed(() => buildEmaSeries(this._weights()));

  readonly weightLines = computed<ChartSeries[]>(() => {
    const byDate = new Map(this._weights().map((w) => [w.date, w.weight]));
    const ema = this.ema();
    return [
      {
        name: this._tr(T.STATS.WEIGHT),
        color: 'var(--text-color-muted)',
        dots: true,
        values: this.dates().map((d) => byDate.get(d) ?? null),
      },
      {
        name: this._tr(T.STATS.TREND),
        color: 'var(--c-primary)',
        values: this.dates().map((d) =>
          d >= (ema[0]?.date ?? '9') ? emaAt(ema, d) : null,
        ),
      },
    ];
  });
  readonly hasWeights = computed(() =>
    this.weightLines()[0].values.some((v) => v !== null),
  );
  readonly weightRefs = computed(() => {
    const g = this.profile()?.goalWeightKg;
    return g
      ? [
          {
            value: g,
            label: this._tr(T.STATS.GOAL_WEIGHT),
            color: 'var(--color-success)',
          },
        ]
      : [];
  });

  readonly projection = computed(() => {
    const goal = this.profile()?.goalWeightKg;
    const ema = this.ema();
    if (!goal || !ema.length) return null;
    const last = ema[ema.length - 1];
    const weekly = calcWeeklyWeightChange(
      ema.map((p) => ({ date: p.date, weight: p.ema, trend: p.ema })),
    );
    const date = projectGoalDate(this.today, last.ema, goal, weekly);
    return date ? { date, weight: goal } : null;
  });

  readonly realTdee = computed(() =>
    estimateRealTdee(this._logs(), this.ema(), this.today),
  );
  readonly formulaTdee = computed(
    () => this._nutrition.targetsFor(this.today)?.tdee ?? null,
  );

  readonly waterBars = computed<ChartSeries[]>(() => [
    {
      name: this._tr(T.NUTRITION.WATER),
      color: 'var(--palette-primary-300)',
      values: this.dates().map((d) => this._logs()[d]?.waterMl ?? null),
    },
  ]);
  readonly waterRefs = computed(() => {
    const ml = this._nutrition.targetsFor(this.today)?.waterMl;
    return ml
      ? [{ value: ml, label: this._tr(T.STATS.GOAL), color: 'var(--color-warning)' }]
      : [];
  });

  // =================== TEMPO E ESTUDO ===================
  readonly tasks = this._data.tasks;

  readonly hoursDaily = computed(() => hoursPerDay(this.tasks(), this.dates()));
  readonly totalHours = computed(
    () => Math.round(this.hoursDaily().reduce((a, b) => a + b, 0) * 10) / 10,
  );
  readonly avgHours = computed(
    () => Math.round((this.totalHours() / this.dates().length) * 10) / 10,
  );
  readonly hoursSeries = computed(() => {
    const h = this.hoursDaily();
    const rolling = h.map((_, i) => {
      const win = h.slice(Math.max(0, i - 6), i + 1);
      return Math.round(avg(win) * 100) / 100;
    });
    return {
      bars: [{ name: this._tr(T.STATS.HOURS), color: 'var(--c-primary)', values: h }],
      lines: [
        { name: this._tr(T.STATS.AVG_7D), color: 'var(--c-accent)', values: rolling },
      ],
    };
  });

  readonly weekdayAvg = computed(() =>
    weekdayAverages(this.tasks(), this.from(), this.today),
  );
  readonly weekdayLabels = computed(() => WEEKDAY_KEYS.map((k) => this._tr(k)));
  readonly bestWeekday = computed(() => {
    const a = this.weekdayAvg();
    const max = Math.max(...a);
    return max > 0 ? this.weekdayLabels()[a.indexOf(max)] : null;
  });

  readonly byProject = computed(() =>
    this._keyedChart(
      hoursPerWeekBy(this.tasks(), this.from(), this.today, (t) => [t.projectId]),
      this._data.projects(),
    ),
  );
  readonly byTag = computed(() =>
    this._keyedChart(
      hoursPerWeekBy(this.tasks(), this.from(), this.today, (t) => t.tagIds),
      this._data.tags(),
    ),
  );

  readonly accuracy = computed(() =>
    estimateAccuracy(this.tasks(), Date.parse(`${this.from()}T00:00:00`)),
  );

  // Cronograma
  readonly projectOptions = computed(() =>
    Object.entries(this._data.projects())
      .map(([id, p]) => ({ id, title: p.title }))
      .filter((p) => this.tasks().some((t) => t.projectId === p.id && !t.parentId)),
  );
  private _pickedProject = signal<string | null>(null);
  readonly scheduleProjectId = computed(() => {
    const picked = this._pickedProject();
    const opts = this.projectOptions();
    if (picked && opts.some((o) => o.id === picked)) return picked;
    return (
      opts.find((o) => /estrat/i.test(o.title))?.id ??
      this.byProject().order[0] ??
      opts[0]?.id ??
      null
    );
  });
  readonly schedule = computed(() => {
    const id = this.scheduleProjectId();
    if (!id) return null;
    return scheduleProgress(
      this.tasks().filter((t) => t.projectId === id),
      this.today,
      (ms) => this._dateService.logicalDayStr(ms),
    );
  });

  // =================== HÁBITOS ===================
  readonly habits = computed(() =>
    this._data
      .counters()
      .filter((c) => c.isEnabled)
      .map((c) => habitStats(c, this.dates())),
  );
  readonly habitsAvgRate = computed(() => {
    const h = this.habits();
    return h.length ? Math.round(avg(h.map((x) => x.rate))) : 0;
  });
  readonly habitsWeekly = computed(() => {
    const w = weeklyHabitRate(this.habits(), this.dates(), weekStart);
    return {
      labels: w.weeks.map(shortDate),
      bars: [
        {
          name: this._tr(T.STATS.HABITS_RATE),
          color: 'var(--color-success)',
          values: w.values,
        },
      ],
    };
  });
  /** Cada célula do calendário: intensidade 0..4 (–1 = dia fora do plano). */
  readonly habitHeat = computed(() =>
    this.habits().map((h) => ({
      ...h,
      levels: h.cells.map((v) =>
        v === null ? -1 : v >= 1 ? 4 : v >= 0.66 ? 3 : v >= 0.33 ? 2 : v > 0 ? 1 : 0,
      ),
    })),
  );
  /** Desloca a 1ª coluna para alinhar segunda-feira no topo. */
  readonly heatOffset = computed(
    () => (new Date(`${this.from()}T12:00:00`).getDay() + 6) % 7,
  );
  readonly heatPad = computed(() => Array.from({ length: this.heatOffset() }));

  // =================== HOJE ===================
  readonly todayHours = computed(
    () => Math.round((hoursPerDay(this.tasks(), [this.today])[0] ?? 0) * 10) / 10,
  );
  readonly week7Avg = computed(() => {
    const d = dateRange(addDays(this.today, -7), addDays(this.today, -1));
    const h = hoursPerDay(this.tasks(), d);
    return Math.round(avg(h) * 10) / 10;
  });
  readonly todayDone = computed(
    () =>
      this.tasks().filter(
        (t) =>
          t.isDone &&
          !t.subTaskIds.length &&
          t.doneOn &&
          this._dateService.logicalDayStr(t.doneOn) === this.today,
      ).length,
  );
  readonly todayStudy = computed(() => {
    const id = this.scheduleProjectId();
    if (!id) return null;
    const t = this.tasks().find(
      (x) => x.projectId === id && !x.parentId && x.dueDay === this.today,
    );
    return t ? { isDone: t.isDone } : null;
  });
  readonly todayFood = computed(() => {
    const day = buildDailyTotals(this._logs(), [this.today])[0];
    const t = this._nutrition.targetsFor(this.today);
    const pct = (v: number, goal: number | undefined): number =>
      goal ? Math.min(100, Math.round((v / goal) * 100)) : 0;
    const row = (
      key: string,
      v: number,
      goal: number | undefined,
      unit: string,
    ): TodayRow => ({
      key,
      v,
      goal: goal ?? null,
      unit,
      pct: pct(v, goal),
    });
    return {
      weight: this._logs()[this.today]?.weightKg ?? null,
      rows: [
        row(T.STATS.INTAKE, Math.round(day?.totals.kcal ?? 0), t?.kcal, 'kcal'),
        row(T.NUTRITION.PROTEIN, Math.round(day?.totals.protein ?? 0), t?.protein, 'g'),
        row(T.NUTRITION.WATER, this._logs()[this.today]?.waterMl ?? 0, t?.waterMl, 'ml'),
      ],
    };
  });

  pickProject(id: string): void {
    this._pickedProject.set(id);
  }

  setRange(r: Range): void {
    this.range.set(r);
  }

  private _keyedChart(
    data: { weeks: string[]; series: KeyedSeries[] },
    info: Record<string, StatsGroupInfo>,
  ): { labels: string[]; bars: ChartSeries[]; order: string[]; isEmpty: boolean } {
    const colors = data.series.map((s) => info[s.key]?.color ?? null);
    const isUnique = (c: string | null): boolean =>
      !!c && colors.filter((x) => x === c).length === 1;
    return {
      labels: data.weeks.map(shortDate),
      order: data.series.map((s) => s.key).filter((k) => k !== '__other'),
      isEmpty: !data.series.length,
      bars: data.series.map((s, i) => ({
        name:
          s.key === '__other'
            ? this._tr(T.STATS.OTHER)
            : `${info[s.key]?.title ?? '?'} · ${s.total} h`,
        color:
          s.key === '__other'
            ? 'var(--text-color-muted)'
            : isUnique(colors[i])
              ? (colors[i] as string)
              : FALLBACK_COLORS[i % FALLBACK_COLORS.length],
        values: s.values,
      })),
    };
  }

  private _tr(key: string): string {
    return this._translate.instant(key);
  }
}
