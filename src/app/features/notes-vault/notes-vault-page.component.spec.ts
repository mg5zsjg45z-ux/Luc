import { signal } from '@angular/core';
import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { provideMockStore } from '@ngrx/store/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { SnackService } from '../../core/snack/snack.service';
import { ClipboardImageService } from '../../core/clipboard-image/clipboard-image.service';
import { provideMarkdown } from 'ngx-markdown';
import { BehaviorSubject } from 'rxjs';
import { TaskService } from '../tasks/task.service';
import { DateService } from '../../core/date/date.service';
import { Note } from '../note/note.model';
import { NoteService } from '../note/note.service';
import { selectAllProjects } from '../project/store/project.selectors';
import { VoiceDictationService } from '../../ui/voice-dictation/voice-dictation.service';
import { WindowFullscreenService } from '../../ui/fullscreen/window-fullscreen.service';
import {
  BODY_FULL_CLASS,
  NotesVaultPageComponent,
  SAVE_DELAY_MS,
} from './notes-vault-page.component';

describe('NotesVaultPageComponent', () => {
  const makeNote = (id: string, content: string): Note => ({
    id,
    content,
    created: 0,
    modified: 0,
    projectId: null,
    isPinnedToToday: false,
  });
  const notes = [
    makeNote('pcr', 'pasta: Medicina\n# PCR'),
    makeNote('diario', '# Diário'),
  ];
  let images: jasmine.SpyObj<ClipboardImageService>;
  let update: jasmine.Spy;
  let add: jasmine.Spy;
  let addTask: jasmine.Spy;
  let notes$: BehaviorSubject<Note[]>;

  beforeEach(() => {
    const getItem = spyOn(Storage.prototype, 'getItem').and.callThrough();
    getItem.withArgs('caderno.expanded').and.returnValue(null);
    localStorage.removeItem('luc.notes-drafts');
    localStorage.removeItem('caderno.tabs');
    localStorage.removeItem('luc.notes-versions');
    localStorage.removeItem('luc.notes-trash');
    images = jasmine.createSpyObj<ClipboardImageService>('ClipboardImageService', [
      'saveImage',
      'hasResolvableImages',
      'resolveMarkdownImages',
      'resolveClipboardImageUrl',
      'getImageUrl',
    ]);
    images.hasResolvableImages.and.callFake((source) => source.includes('indexeddb://'));
    images.resolveMarkdownImages.and.callFake(async (source) =>
      source.replaceAll('indexeddb://clipboard-images/test', 'blob:local-test'),
    );
    images.resolveClipboardImageUrl.and.resolveTo(null);
    images.saveImage.and.resolveTo('indexeddb://clipboard-images/test');
    images.getImageUrl.and.returnValue('indexeddb://clipboard-images/test');
    update = jasmine.createSpy('update');
    add = jasmine.createSpy('add');
    let n = 0;
    addTask = jasmine.createSpy('addTask').and.callFake(() => `t${++n}`);
    notes$ = new BehaviorSubject<Note[]>(notes);
    TestBed.configureTestingModule({
      imports: [NotesVaultPageComponent],
      providers: [
        provideTranslateService(),
        provideMarkdown(),
        { provide: ClipboardImageService, useValue: images },
        { provide: SnackService, useValue: { open: jasmine.createSpy('open') } },
        provideMockStore({ selectors: [{ selector: selectAllProjects, value: [] }] }),
        { provide: TaskService, useValue: { add: addTask } },
        {
          provide: DateService,
          useValue: {
            todayStr: () => '2026-12-12',
            getLogicalTodayDate: () => new Date(2026, 11, 12),
          },
        },
        { provide: NoteService, useValue: { notes$, update, add } },
        // Dictation only exists in the Windows desktop app: hide the mic here.
        { provide: VoiceDictationService, useValue: { isAvailable: false } },
      ],
    });
  });

  it('inserts a permanent local image reference without storing a blob URL', async () => {
    const fixture = TestBed.createComponent(NotesVaultPageComponent);
    const cmp = fixture.componentInstance;
    fixture.detectChanges();
    cmp.select('pcr');
    fixture.detectChanges();
    await cmp.insertLocalImage(new Blob(['image'], { type: 'image/png' }));
    expect(cmp.body()).toContain('indexeddb://clipboard-images/test');
    expect(cmp.body()).toContain('# PCR');
    expect(cmp.body()).not.toContain('blob:');
    fixture.destroy();
  });

  it('never inserts a pending image into a different note', async () => {
    const fixture = TestBed.createComponent(NotesVaultPageComponent);
    const cmp = fixture.componentInstance;
    fixture.detectChanges();
    cmp.select('pcr');
    fixture.detectChanges();
    let complete!: (url: string) => void;
    images.saveImage.and.returnValue(
      new Promise<string>((resolve) => {
        complete = resolve;
      }),
    );
    const pending = cmp.insertLocalImage(new Blob(['image'], { type: 'image/png' }));
    cmp.select('diario');
    fixture.detectChanges();
    complete('indexeddb://clipboard-images/test');
    await pending;
    expect(cmp.body()).toBe('# Diário');
    fixture.destroy();
  });

  it('rejects active image formats without altering the note', async () => {
    const fixture = TestBed.createComponent(NotesVaultPageComponent);
    const cmp = fixture.componentInstance;
    fixture.detectChanges();
    cmp.select('pcr');
    fixture.detectChanges();
    await cmp.insertLocalImage(new Blob(['<svg/>'], { type: 'image/svg+xml' }));
    expect(images.saveImage).not.toHaveBeenCalled();
    expect(cmp.body()).toBe('# PCR');
    fixture.destroy();
  });

  it('renders Medicina and its note separately from the root note', () => {
    const fixture = TestBed.createComponent(NotesVaultPageComponent);
    fixture.detectChanges();
    fixture.componentInstance.toggleFolder('Medicina');
    fixture.detectChanges();

    const page: HTMLElement = fixture.nativeElement;
    const group = page.querySelector('.folder-group');
    expect(group?.querySelector('.folder-toggle')?.textContent).toContain('Medicina');
    expect(
      group?.querySelector('.item:not(.folder-toggle) .item-title')?.textContent,
    ).toContain('PCR');
    expect(group?.textContent).not.toContain('Diário');
    expect(page.querySelector('.list > .item')?.textContent).toContain('Diário');
  });

  it('o botão da pasta abre o gráfico só com as notas dela', () => {
    const fixture = TestBed.createComponent(NotesVaultPageComponent);
    fixture.detectChanges();
    const cmp = fixture.componentInstance;

    (fixture.nativeElement as HTMLElement)
      .querySelector<HTMLButtonElement>('.folder-graph:not(.folder-action)')!
      .click();

    expect(cmp.isGraph()).toBe(true);
    expect(cmp.graphFolder()).toBe('Medicina');
    expect(cmp.graphNotes().map((n) => n.id)).toEqual(['pcr']);

    cmp.toggleGraph();
    cmp.toggleGraph();
    expect(
      cmp
        .graphNotes()
        .map((n) => n.id)
        .sort(),
    ).toEqual(['diario', 'pcr']);
  });

  it('saves a folder change while preserving the note body', fakeAsync(() => {
    const fixture = TestBed.createComponent(NotesVaultPageComponent);
    fixture.componentInstance.select('pcr');
    fixture.detectChanges();

    fixture.componentInstance.setFolder('Bíblia');
    expect(update).not.toHaveBeenCalled();

    tick(SAVE_DELAY_MS);

    expect(update).toHaveBeenCalledOnceWith('pcr', {
      content: 'pasta: Bíblia\n# PCR',
      modified: jasmine.any(Number),
    });
  }));

  it('renomeia a pasta mudando só a linha pasta: das notas dela', () => {
    const fixture = TestBed.createComponent(NotesVaultPageComponent);
    fixture.componentInstance.startRenameFolder('Medicina');
    fixture.componentInstance.commitFolderEdit('Saúde');

    expect(update).toHaveBeenCalledOnceWith('pcr', {
      content: 'pasta: Saúde\n# PCR',
      modified: jasmine.any(Number),
    });
  });

  it('apagar a pasta move as notas para fora, sem apagar nada', () => {
    const remove = jasmine.createSpy('remove');
    TestBed.inject(NoteService).remove = remove;
    const fixture = TestBed.createComponent(NotesVaultPageComponent);
    fixture.componentInstance.deleteFolder('Medicina');

    expect(update).toHaveBeenCalledOnceWith('pcr', {
      content: '# PCR',
      modified: jasmine.any(Number),
    });
    expect(remove).not.toHaveBeenCalled();
  });

  it('abre uma nota existente já editando, com a barra de formatação', fakeAsync(() => {
    const fixture = TestBed.createComponent(NotesVaultPageComponent);
    fixture.componentInstance.select('pcr');
    fixture.detectChanges();
    tick();

    const page: HTMLElement = fixture.nativeElement;
    expect(fixture.componentInstance.isEditing()).toBe(true);
    expect(page.querySelector('note-format-toolbar')).not.toBeNull();
    expect(page.querySelector('live-markdown-editor')).not.toBeNull();
  }));

  it('Ctrl+O abre a troca rápida e bloqueia o atalho do navegador', () => {
    const fixture = TestBed.createComponent(NotesVaultPageComponent);
    fixture.detectChanges();

    const ev = new KeyboardEvent('keydown', {
      key: 'o',
      ctrlKey: true,
      cancelable: true,
    });
    document.dispatchEvent(ev);
    fixture.detectChanges();

    expect(ev.defaultPrevented).toBe(true);
    expect(fixture.componentInstance.isSwitcherOpen()).toBe(true);
    expect(fixture.nativeElement.querySelector('note-switcher')).not.toBeNull();
  });

  it('ao trocar de nota pela troca rápida, salva antes o texto pendente', () => {
    const fixture = TestBed.createComponent(NotesVaultPageComponent);
    const page = fixture.componentInstance;
    page.select('pcr');
    fixture.detectChanges();
    page.onBodyChange('# PCR\nnovo texto');
    page.openSwitcher();

    page.onSwitcherPick('diario');

    expect(update).toHaveBeenCalledOnceWith('pcr', {
      content: 'pasta: Medicina\n# PCR\nnovo texto',
      modified: jasmine.any(Number),
    });
    expect(page.selectedId()).toBe('diario');
    expect(page.isSwitcherOpen()).toBe(false);
  });

  it('começa com as pastas fechadas e lembra as que foram abertas', () => {
    const fixture = TestBed.createComponent(NotesVaultPageComponent);
    fixture.detectChanges();
    const page: HTMLElement = fixture.nativeElement;
    expect(page.querySelector('.folder-group .item:not(.folder-toggle)')).toBeNull();
    const setItem = spyOn(Storage.prototype, 'setItem');
    fixture.componentInstance.toggleFolder('Medicina');
    fixture.detectChanges();
    expect(page.querySelector('.folder-group .item:not(.folder-toggle)')).not.toBeNull();
    expect(setItem).toHaveBeenCalledWith('caderno.expanded', '["Medicina"]');
  });

  it('no celular, abrir uma nota mostra o botão de voltar e ele volta à lista', () => {
    const fixture = TestBed.createComponent(NotesVaultPageComponent);
    fixture.detectChanges();
    const page = fixture.componentInstance;
    const el: HTMLElement = fixture.nativeElement;
    expect(page.hasOpen()).toBe(false);
    expect(el.querySelector('.back-to-list')).toBeNull();

    page.select('diario');
    fixture.detectChanges();
    expect(page.hasOpen()).toBe(true);
    expect(el.querySelector('.page')?.classList).toContain('has-open');

    el.querySelector<HTMLButtonElement>('.back-to-list')?.click();
    fixture.detectChanges();
    expect(page.hasOpen()).toBe(false);
    expect(page.selectedId()).toBeNull();
    expect(el.querySelector('.page')?.classList).not.toContain('has-open');
  });

  describe('tela cheia', () => {
    let isFullscreen: ReturnType<typeof signal<boolean>>;
    let allowed: boolean;
    let fakeFullscreen: { enter: jasmine.Spy; exit: jasmine.Spy };

    beforeEach(() => {
      isFullscreen = signal(false);
      allowed = true;
      fakeFullscreen = {
        enter: jasmine.createSpy('enter').and.callFake(async () => {
          if (allowed) isFullscreen.set(true);
        }),
        exit: jasmine.createSpy('exit').and.callFake(async () => {
          isFullscreen.set(false);
        }),
      };
      TestBed.overrideProvider(WindowFullscreenService, {
        useValue: { ...fakeFullscreen, isFullscreen: isFullscreen.asReadonly() },
      });
    });

    const create = (): NotesVaultPageComponent => {
      const fixture = TestBed.createComponent(NotesVaultPageComponent);
      fixture.detectChanges();
      return fixture.componentInstance;
    };

    it('põe a janela inteira em tela cheia, para menus e diálogos continuarem visíveis', async () => {
      const page = create();
      await page.toggleFull();
      TestBed.tick();
      expect(fakeFullscreen.enter).toHaveBeenCalledWith();
      expect(page.isFull()).toBe(true);
      expect(document.body.classList).toContain(BODY_FULL_CLASS);
      await page.toggleFull();
      TestBed.tick();
      expect(fakeFullscreen.exit).toHaveBeenCalled();
      expect(page.isFull()).toBe(false);
      expect(document.body.classList).not.toContain(BODY_FULL_CLASS);
    });

    it('se a janela não puder ficar em tela cheia (iPhone), usa só o modo da página', async () => {
      allowed = false;
      const page = create();
      await page.toggleFull();
      expect(page.isFull()).toBe(true);
      await page.toggleFull();
      expect(page.isFull()).toBe(false);
      expect(fakeFullscreen.exit).not.toHaveBeenCalled();
    });

    it('volta ao normal quando a tela cheia acaba pelo Esc', async () => {
      const page = create();
      await page.toggleFull();
      isFullscreen.set(false);
      TestBed.tick();
      expect(page.isFull()).toBe(false);
    });

    it('não desliga o F11 que já estava ligado antes', async () => {
      isFullscreen.set(true);
      const page = create();
      await page.toggleFull();
      expect(page.isFull()).toBe(true);
      await page.toggleFull();
      expect(page.isFull()).toBe(false);
      expect(fakeFullscreen.exit).not.toHaveBeenCalled();
    });
  });

  describe('rascunhos e conflitos (P0.1)', () => {
    afterEach(() => localStorage.removeItem('luc.notes-drafts'));

    const open = (id: string): NotesVaultPageComponent => {
      const fixture = TestBed.createComponent(NotesVaultPageComponent);
      fixture.detectChanges();
      fixture.componentInstance.select(id);
      fixture.detectChanges();
      return fixture.componentInstance;
    };

    it('guarda o texto no aparelho na hora, antes do salvamento', fakeAsync(() => {
      const page = open('diario');
      page.onBodyChange('# Diário\nmais');
      expect(page.saveState()).toBe('pending');
      expect(
        JSON.parse(localStorage.getItem('luc.notes-drafts')!)['diario'].content,
      ).toBe('# Diário\nmais');
      tick(SAVE_DELAY_MS);
      expect(update).toHaveBeenCalledTimes(1);
      expect(page.saveState()).toBe('saved');
    }));

    it('só apaga o rascunho local depois que a nota salva mostra o mesmo texto', fakeAsync(() => {
      const page = open('diario');
      page.onBodyChange('# Diário\nmais');
      tick(SAVE_DELAY_MS);
      expect(localStorage.getItem('luc.notes-drafts')).not.toBeNull();
      notes$.next([notes[0], { ...notes[1], content: '# Diário\nmais' }]);
      TestBed.tick();
      expect(localStorage.getItem('luc.notes-drafts')).toBeNull();
    }));

    it('não sobrescreve uma mudança de outro aparelho: pede escolha e guarda as duas versões', fakeAsync(() => {
      const page = open('diario');
      page.onBodyChange('# Diário\nminha');
      notes$.next([notes[0], { ...notes[1], content: '# Diário\nde outro aparelho' }]);
      TestBed.tick();
      expect(page.saveState()).toBe('conflict');
      tick(SAVE_DELAY_MS);
      expect(update).not.toHaveBeenCalled();

      page.keepMine();
      expect(update).toHaveBeenCalledOnceWith('diario', {
        content: '# Diário\nminha',
        modified: jasmine.any(Number),
      });
      expect(add.calls.mostRecent().args[0].content).toContain('de outro aparelho');
    }));

    it('usar a do outro aparelho guarda a minha como cópia', fakeAsync(() => {
      const page = open('diario');
      page.onBodyChange('# Diário\nminha');
      notes$.next([notes[0], { ...notes[1], content: '# Diário\nremota' }]);
      TestBed.tick();
      page.useTheirs();
      expect(add.calls.mostRecent().args[0].content).toContain('minha');
      expect(page.draft()).toBe('# Diário\nremota');
      expect(page.saveState()).toBe('saved');
      expect(update).not.toHaveBeenCalled();
    }));

    it('sair da nota em conflito e voltar mantém o conflito e o texto digitado', fakeAsync(() => {
      const page = open('diario');
      page.onBodyChange('# Diário\nminha');
      notes$.next([notes[0], { ...notes[1], content: '# Diário\nremota' }]);
      TestBed.tick();
      page.select('pcr');
      TestBed.tick();
      expect(page.saveState()).toBe('saved');
      page.select('diario');
      TestBed.tick();
      expect(page.saveState()).toBe('conflict');
      expect(page.draft()).toBe('# Diário\nminha');
      expect(page.conflictRemote()).toBe('# Diário\nremota');
      tick(SAVE_DELAY_MS);
      expect(update).not.toHaveBeenCalled();
    }));

    it('trocar de nota fecha o histórico da nota anterior', () => {
      const page = open('diario');
      page.isHistoryOpen.set(true);
      page.versions.set([{ content: 'x', at: 1 }]);
      page.select('pcr');
      expect(page.isHistoryOpen()).toBeFalse();
      expect(page.versions()).toEqual([]);
    });

    it('mostra a mudança de outro aparelho quando nada foi digitado aqui', () => {
      const page = open('diario');
      notes$.next([notes[0], { ...notes[1], content: '# Diário\nremota' }]);
      TestBed.tick();
      expect(page.draft()).toBe('# Diário\nremota');
      expect(page.saveState()).toBe('saved');
    });

    it('nota apagada em outro lugar enquanto se edita vira nota nova', fakeAsync(() => {
      const page = open('diario');
      page.onBodyChange('# Diário\nimportante');
      notes$.next([notes[0]]);
      TestBed.tick();
      expect(add.calls.mostRecent().args[0].content).toContain('importante');
      expect(page.selectedId()).toBeNull();
    }));

    it('recupera ao abrir o que ficou de um fechamento abrupto', () => {
      localStorage.setItem(
        'luc.notes-drafts',
        JSON.stringify({
          diario: { content: '# Diário\nnão salvo', base: '# Diário', at: 1 },
          sumiu: { content: '# Sumiu\ntexto', base: '# Sumiu', at: 1 },
        }),
      );
      const fixture = TestBed.createComponent(NotesVaultPageComponent);
      fixture.detectChanges();
      TestBed.tick();
      expect(update).toHaveBeenCalledOnceWith('diario', {
        content: '# Diário\nnão salvo',
        modified: jasmine.any(Number),
      });
      expect(add.calls.mostRecent().args[0].content).toContain('texto');
    });
  });

  it('guarda favoritas só neste aparelho e mostra no topo da lista', () => {
    localStorage.removeItem('caderno.favorites');
    const fixture = TestBed.createComponent(NotesVaultPageComponent);
    fixture.detectChanges();
    const page = fixture.componentInstance;
    page.toggleFavorite('diario');
    fixture.detectChanges();
    expect(page.favoriteItems().map((i) => i.note.id)).toEqual(['diario']);
    expect(JSON.parse(localStorage.getItem('caderno.favorites')!)).toEqual(['diario']);
    expect(fixture.nativeElement.querySelector('.favorites-title')).not.toBeNull();
    page.toggleFavorite('diario');
    expect(page.favoriteItems()).toEqual([]);
    localStorage.removeItem('caderno.favorites');
  });

  it('Ctrl+P abre o seletor de notas', () => {
    const fixture = TestBed.createComponent(NotesVaultPageComponent);
    fixture.detectChanges();
    fixture.componentInstance.onDocumentKeydown(
      new KeyboardEvent('keydown', { key: 'p', ctrlKey: true }),
    );
    expect(fixture.componentInstance.isSwitcherOpen()).toBe(true);
  });

  it('Nota de hoje cria a nota da data uma vez e depois só abre', () => {
    const fixture = TestBed.createComponent(NotesVaultPageComponent);
    fixture.detectChanges();
    fixture.componentInstance.openToday();
    expect(add).toHaveBeenCalledTimes(1);
    const created = add.calls.mostRecent().args[0];
    expect(created.content).toBe('pasta: Diário\n# 2026-12-12\n\n');
    notes$.next([...notes, makeNote(created.id, created.content)]);
    TestBed.tick();
    fixture.componentInstance.openToday();
    expect(add).toHaveBeenCalledTimes(1);
    expect(fixture.componentInstance.selectedId()).toBe(created.id);
  });

  it('cria tarefas das linhas [ ] e marca as linhas, sem repetir', fakeAsync(() => {
    const fixture = TestBed.createComponent(NotesVaultPageComponent);
    fixture.detectChanges();
    const page = fixture.componentInstance;
    page.select('diario');
    page.onBodyChange('# Diário\n- [ ] Ler\n- [x] Ok\n- [ ] Escrever');
    expect(page.convertibleItems().length).toBe(2);
    page.convertChecklist();
    expect(addTask.calls.allArgs().map((a) => a[0])).toEqual(['Ler', 'Escrever']);
    expect(page.body()).toContain('- [ ] Ler <!-- tarefa:t1 -->');
    page.convertChecklist();
    expect(addTask).toHaveBeenCalledTimes(2);
    tick(SAVE_DELAY_MS);
  }));

  it('agenda 5 revisões como tarefas uma só vez', fakeAsync(() => {
    const fixture = TestBed.createComponent(NotesVaultPageComponent);
    fixture.detectChanges();
    const page = fixture.componentInstance;
    page.select('diario');
    expect(page.canScheduleReviews()).toBe(true);
    page.scheduleReviews();
    expect(addTask).toHaveBeenCalledTimes(5);
    expect(addTask.calls.argsFor(0)[0]).toBe('Revisar: Diário');
    expect(addTask.calls.argsFor(0)[2]).toEqual({ dueDay: '2026-12-13' });
    expect(page.canScheduleReviews()).toBe(false);
    page.scheduleReviews();
    expect(addTask).toHaveBeenCalledTimes(5);
    tick(SAVE_DELAY_MS);
  }));

  it('legenda do gráfico lista as pastas e filtra ao clicar', () => {
    const fixture = TestBed.createComponent(NotesVaultPageComponent);
    fixture.detectChanges();
    const page = fixture.componentInstance;
    expect(page.graphLegend().map((l) => l.path)).toEqual(['Medicina']);
    expect(page.graphLegend()[0].color).toContain('hsl');
    page.toggleGraphFolder('Medicina');
    expect(page.graphFolder()).toBe('Medicina');
    page.toggleGraphFolder('Medicina');
    expect(page.graphFolder()).toBe('');
  });

  it('estuda cartões "pergunta :: resposta" e repete os errados', fakeAsync(() => {
    const fixture = TestBed.createComponent(NotesVaultPageComponent);
    fixture.detectChanges();
    const page = fixture.componentInstance;
    page.select('diario');
    page.onBodyChange('# D\nA :: 1\nB :: 2');
    expect(page.cards().length).toBe(2);
    page.startStudy();
    page.answerCard(true);
    page.answerCard(false);
    expect(page.studyCard()).toBeNull();
    expect(page.studyMissed().length).toBe(1);
    page.studyMissedCards();
    expect(page.studyDeck()!.length).toBe(1);
    page.endStudy();
    expect(page.studyDeck()).toBeNull();
    tick(SAVE_DELAY_MS);
  }));

  it('Modelos: sem modelos cria os de estudo; escolher um cria nota nova com a data', () => {
    const fixture = TestBed.createComponent(NotesVaultPageComponent);
    fixture.detectChanges();
    const page = fixture.componentInstance;
    page.openTemplates();
    expect(add).toHaveBeenCalledTimes(2);
    expect(add.calls.argsFor(0)[0].content).toContain('pasta: Modelos');
    expect(add.calls.argsFor(0)[0].content).toContain('# Aula {{data}}');
    expect(page.isTemplatePick()).toBe(true);
    const tpl = makeNote('tpl', 'pasta: Modelos\n# Aula {{data}}');
    notes$.next([...notes, tpl]);
    TestBed.tick();
    page.onSwitcherPick('tpl');
    expect(add).toHaveBeenCalledTimes(3);
    expect(add.calls.mostRecent().args[0].content).toBe('# Aula 2026-12-12');
    expect(page.isTemplatePick()).toBe(false);
  });

  it('abas: cada nota aberta ganha uma aba e fechar a aba não apaga a nota', () => {
    const fixture = TestBed.createComponent(NotesVaultPageComponent);
    fixture.detectChanges();
    const page = fixture.componentInstance;
    page.select('pcr');
    TestBed.tick();
    page.select('diario');
    TestBed.tick();
    fixture.detectChanges();
    expect(page.tabItems().map((t) => t.note.id)).toEqual(['pcr', 'diario']);
    const element: HTMLElement = fixture.nativeElement;
    expect(element.querySelectorAll('.tab').length).toBe(2);
    element.querySelectorAll<HTMLButtonElement>('.tab-close')[1].click();
    TestBed.tick();
    fixture.detectChanges();
    expect(page.selectedId()).toBe('pcr');
    expect(page.tabItems().map((t) => t.note.id)).toEqual(['pcr']);
    expect(element.querySelectorAll('.tab').length).toBe(1);
    expect(element.querySelector('.tab-title')?.textContent).toContain('PCR');
    expect(page.items().some((i) => i.note.id === 'diario')).toBe(true);

    element.querySelector<HTMLButtonElement>('.tab-close')!.click();
    TestBed.tick();
    fixture.detectChanges();
    expect(page.selectedId()).toBeNull();
    expect(page.tabItems()).toEqual([]);
    expect(element.querySelector('.tabs')).toBeNull();
    expect(page.items().length).toBe(2);
    localStorage.removeItem('caderno.tabs');
  });

  it('abas: fechar a aba inativa mantém a última aba ativa visível', () => {
    const fixture = TestBed.createComponent(NotesVaultPageComponent);
    fixture.detectChanges();
    const page = fixture.componentInstance;
    page.select('pcr');
    TestBed.tick();
    page.select('diario');
    TestBed.tick();
    fixture.detectChanges();

    const element: HTMLElement = fixture.nativeElement;
    element.querySelectorAll<HTMLButtonElement>('.tab-close')[0].click();
    TestBed.tick();
    fixture.detectChanges();

    expect(page.selectedId()).toBe('diario');
    expect(page.tabItems().map((t) => t.note.id)).toEqual(['diario']);
    expect(element.querySelectorAll('.tab').length).toBe(1);
    expect(element.querySelector('.tab-title')?.textContent).toContain('Diário');
    expect(element.querySelector('.tab-close')).not.toBeNull();
    expect(page.items().length).toBe(2);
  });

  it('guarda a versão anterior ao salvar e permite restaurar sem perder o texto atual', fakeAsync(() => {
    const fixture = TestBed.createComponent(NotesVaultPageComponent);
    fixture.detectChanges();
    const page = fixture.componentInstance;
    page.select('diario');
    page.onBodyChange('# Diário\nnovo');
    tick(SAVE_DELAY_MS);
    page.toggleHistory();
    expect(page.versions().map((v) => v.content)).toEqual(['# Diário']);
    page.restoreVersion(page.versions()[0]);
    expect(page.draft()).toBe('# Diário');
    expect(page.versions().some((v) => v.content === '# Diário\nnovo')).toBe(true);
  }));

  it('lixeira: nota apagada pode ser restaurada como nota nova', () => {
    const fixture = TestBed.createComponent(NotesVaultPageComponent);
    fixture.detectChanges();
    const page = fixture.componentInstance;
    localStorage.setItem(
      'luc.notes-trash',
      JSON.stringify([{ id: 'x', content: '# Apagada', at: 1 }]),
    );
    page.openTrash();
    expect(page.trash().length).toBe(1);
    page.restoreFromTrash(page.trash()[0]);
    expect(add.calls.mostRecent().args[0].content).toBe('# Apagada');
    expect(page.trash()).toEqual([]);
  });

  it('prévia: citação com [!dica] vira caixa colorida, citação comum não muda', () => {
    const fixture = TestBed.createComponent(NotesVaultPageComponent);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const holder = document.createElement('div');
    holder.className = 'markdown-parsed';
    holder.innerHTML =
      '<blockquote><p>[!dica] Beba água</p></blockquote><blockquote><p>citação</p></blockquote>';
    root.appendChild(holder);
    fixture.componentInstance.onPreviewReady();
    const [a, b] = Array.from(holder.querySelectorAll('blockquote'));
    expect(a.dataset['callout']).toBe('dica');
    expect(a.textContent).toBe('Beba água');
    expect(b.dataset['callout']).toBeUndefined();
  });

  it('tela dividida: mostra outra nota ao lado só para leitura e fecha', () => {
    const fixture = TestBed.createComponent(NotesVaultPageComponent);
    fixture.detectChanges();
    const page = fixture.componentInstance;
    page.select('diario');
    page.pickSplit();
    expect(page.isSwitcherOpen()).toBe(true);
    page.onSwitcherPick('pcr');
    fixture.detectChanges();
    expect(page.splitItem()?.note.id).toBe('pcr');
    expect(fixture.nativeElement.querySelector('.pane-side')).not.toBeNull();
    expect(page.splitRendered()).toContain('# PCR');
    page.pickSplit();
    expect(page.splitItem()).toBeNull();
    // the same note cannot be shown beside itself
    page.splitId.set('diario');
    expect(page.splitItem()).toBeNull();
  });

  it('"Notas que citam esta" fica abaixo da nota longa, sem cobrir o texto', () => {
    const fixture = TestBed.createComponent(NotesVaultPageComponent);
    const root: HTMLElement = fixture.nativeElement;
    root.style.height = '400px';
    fixture.detectChanges();
    const page = fixture.componentInstance;
    page.select('pcr');
    page.toggleEdit();
    fixture.detectChanges();
    expect(page.isEditing()).toBe(false);
    // A note much taller than the window, like the PCR class notes.
    const tall = document.createElement('div');
    tall.style.height = '2000px';
    root.querySelector('.preview')!.appendChild(tall);

    const note = root.querySelector('.pane-main')!.getBoundingClientRect();
    const sections = root.querySelectorAll('section.links');
    const backlinks = sections[sections.length - 1].getBoundingClientRect();
    expect(note.height).toBeGreaterThanOrEqual(2000);
    expect(backlinks.top).toBeGreaterThanOrEqual(note.bottom - 1);
    fixture.destroy();
  });
});
