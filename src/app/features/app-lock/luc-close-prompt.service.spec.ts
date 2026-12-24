import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { of } from 'rxjs';
import { ExecBeforeCloseService } from '../../core/electron/exec-before-close.service';
import { SnackService } from '../../core/snack/snack.service';
import { SyncConfirmedUploadService } from '../../imex/sync/sync-confirmed-upload.service';
import { GlobalConfigService } from '../config/global-config.service';
import { UiHelperService } from '../ui-helper/ui-helper.service';
import { AppLockService } from './app-lock.service';
import { LUC_CLOSE_PROMPT_ID, LucClosePromptService } from './luc-close-prompt.service';

describe('LucClosePromptService', () => {
  let service: LucClosePromptService;
  let setDone: jasmine.Spy;
  let sync: jasmine.Spy;
  let snackOpen: jasmine.Spy;
  let wipe: jasmine.Spy;
  let dialogResults: unknown[];
  let originalEa: unknown;

  const close = (): Promise<void> => service['_handleClose']();

  beforeEach(() => {
    setDone = jasmine.createSpy('setDone');
    sync = jasmine.createSpy('sync').and.resolveTo(true);
    snackOpen = jasmine.createSpy('open');
    wipe = jasmine.createSpy('wipeLocalDataAndQuit');
    dialogResults = [];
    originalEa = (window as unknown as { ea?: unknown }).ea;
    (window as unknown as { ea: unknown }).ea = { wipeLocalDataAndQuit: wipe };

    TestBed.configureTestingModule({
      providers: [
        { provide: ExecBeforeCloseService, useValue: { setDone } },
        {
          provide: GlobalConfigService,
          useValue: { cfg: () => ({ sync: { isEnabled: true } }) },
        },
        {
          provide: SyncConfirmedUploadService,
          useValue: { syncAndConfirmEverythingUploaded: sync },
        },
        { provide: SnackService, useValue: { open: snackOpen } },
        { provide: UiHelperService, useValue: { focusApp: (): void => undefined } },
        {
          provide: MatDialog,
          useValue: { open: () => ({ afterClosed: () => of(dialogResults.shift()) }) },
        },
      ],
    });
    service = TestBed.inject(LucClosePromptService);
  });

  afterEach(() => {
    (window as unknown as { ea: unknown }).ea = originalEa;
  });

  it('sair: libera o fechamento sem sincronizar nem apagar', async () => {
    dialogResults = ['quit'];
    await close();
    expect(setDone).toHaveBeenCalledWith(LUC_CLOSE_PROMPT_ID);
    expect(sync).not.toHaveBeenCalled();
    expect(wipe).not.toHaveBeenCalled();
  });

  it('sincronizar e sair: só libera depois de sincronizar com sucesso', async () => {
    dialogResults = ['sync-quit'];
    await close();
    expect(sync).toHaveBeenCalled();
    expect(setDone).toHaveBeenCalledWith(LUC_CLOSE_PROMPT_ID);
  });

  it('sincronizar e sair: se a sincronização falha, avisa e continua aberto', async () => {
    sync.and.resolveTo(false);
    dialogResults = ['sync-quit'];
    await close();
    expect(snackOpen).toHaveBeenCalledWith(jasmine.objectContaining({ type: 'ERROR' }));
    expect(setDone).not.toHaveBeenCalled();
  });

  it('apagar dados: só apaga depois de sincronizar com sucesso', async () => {
    dialogResults = ['wipe-quit'];
    await close();
    expect(sync).toHaveBeenCalled();
    expect(wipe).toHaveBeenCalledTimes(1);
  });

  it('apagar dados: NÃO apaga se a sincronização falhar', async () => {
    sync.and.resolveTo(false);
    dialogResults = ['wipe-quit'];
    await close();
    expect(wipe).not.toHaveBeenCalled();
    expect(setDone).not.toHaveBeenCalled();
    expect(snackOpen).toHaveBeenCalled();
  });

  it('apagar sem sincronizar: só apaga se a pessoa confirmar', async () => {
    dialogResults = ['wipe-nosync-quit', false];
    await close();
    expect(wipe).not.toHaveBeenCalled();

    dialogResults = ['wipe-nosync-quit', true];
    await close();
    expect(wipe).toHaveBeenCalledTimes(1);
    expect(sync).not.toHaveBeenCalled();
  });

  it('cancelar: nada acontece e o app continua aberto', async () => {
    dialogResults = [undefined];
    await close();
    expect(setDone).not.toHaveBeenCalled();
    expect(wipe).not.toHaveBeenCalled();
    expect(sync).not.toHaveBeenCalled();
  });

  it('com o Luc bloqueado: fecha sem oferecer apagar os dados', async () => {
    const lock = TestBed.inject(AppLockService);
    lock.isLocked.set(true);
    dialogResults = ['wipe-nosync-quit', true];
    await close();
    expect(setDone).toHaveBeenCalledWith(LUC_CLOSE_PROMPT_ID);
    expect(wipe).not.toHaveBeenCalled();
    lock.isLocked.set(false);
  });
});
