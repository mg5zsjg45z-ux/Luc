import { TestBed } from '@angular/core/testing';
import { BehaviorSubject } from 'rxjs';
import { OperationLogStoreService } from '../../op-log/persistence/operation-log-store.service';
import { SyncProviderManager } from '../../op-log/sync-providers/provider-manager.service';
import { SyncConfirmedUploadService } from './sync-confirmed-upload.service';
import { SyncWrapperService } from './sync-wrapper.service';

describe('SyncConfirmedUploadService (guard before erasing local data)', () => {
  let service: SyncConfirmedUploadService;
  let sync: jasmine.Spy;
  let status$: BehaviorSubject<string>;
  let getUnsynced: jasmine.Spy;
  let inProgress$: BehaviorSubject<boolean>;

  beforeEach(() => {
    sync = jasmine.createSpy('sync').and.resolveTo('InSync');
    status$ = new BehaviorSubject<string>('IN_SYNC');
    inProgress$ = new BehaviorSubject<boolean>(false);
    getUnsynced = jasmine.createSpy('getUnsynced').and.resolveTo([]);
    TestBed.configureTestingModule({
      providers: [
        {
          provide: SyncWrapperService,
          useValue: { sync, isSyncInProgress$: inProgress$ },
        },
        { provide: SyncProviderManager, useValue: { syncStatus$: status$ } },
        { provide: OperationLogStoreService, useValue: { getUnsynced } },
      ],
    });
    service = TestBed.inject(SyncConfirmedUploadService);
  });

  it('is true only when synced, IN_SYNC and nothing is left unsent', async () => {
    expect(await service.syncAndConfirmEverythingUploaded()).toBeTrue();
    expect(sync).toHaveBeenCalledWith(true);
  });

  it('is false when an upload was only postponed (UpdateRemote + UNKNOWN_OR_CHANGED)', async () => {
    sync.and.resolveTo('UpdateRemote');
    status$.next('UNKNOWN_OR_CHANGED');
    expect(await service.syncAndConfirmEverythingUploaded()).toBeFalse();
  });

  it('is false when the sync failed', async () => {
    sync.and.resolveTo('HANDLED_ERROR');
    status$.next('ERROR');
    expect(await service.syncAndConfirmEverythingUploaded()).toBeFalse();
  });

  it('is false when edits were made during the sync and are still unsent', async () => {
    getUnsynced.and.resolveTo([{}]);
    expect(await service.syncAndConfirmEverythingUploaded()).toBeFalse();
  });

  describe('isEverythingUploadedNow (last check before erasing)', () => {
    it('is true when IN_SYNC, idle and nothing is unsent', async () => {
      expect(await service.isEverythingUploadedNow()).toBeTrue();
      expect(sync).not.toHaveBeenCalled();
    });

    it('is false when an operation is still pending upload', async () => {
      getUnsynced.and.resolveTo([{}]);
      expect(await service.isEverythingUploadedNow()).toBeFalse();
    });

    it('is false while a sync is running', async () => {
      inProgress$.next(true);
      expect(await service.isEverythingUploadedNow()).toBeFalse();
    });

    it('is false when the status is not IN_SYNC', async () => {
      status$.next('UNKNOWN_OR_CHANGED');
      expect(await service.isEverythingUploadedNow()).toBeFalse();
    });
  });
});
