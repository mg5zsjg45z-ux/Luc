import { TestBed } from '@angular/core/testing';
import { MAX_TABS, NotesLocalStateService } from './notes-local-state.service';

describe('NotesLocalStateService', () => {
  beforeEach(() => {
    localStorage.removeItem('caderno.favorites');
    localStorage.removeItem('caderno.tabs');
  });
  afterEach(() => {
    localStorage.removeItem('caderno.favorites');
    localStorage.removeItem('caderno.tabs');
  });

  it('keeps favourites on this device and reads them back', () => {
    TestBed.inject(NotesLocalStateService).toggleFavorite('a');
    expect(JSON.parse(localStorage.getItem('caderno.favorites')!)).toEqual(['a']);
    TestBed.resetTestingModule();
    expect(TestBed.inject(NotesLocalStateService).favorites().has('a')).toBe(true);
    TestBed.inject(NotesLocalStateService).toggleFavorite('a');
    expect(TestBed.inject(NotesLocalStateService).favorites().size).toBe(0);
  });

  it('adds each tab once and drops the oldest over the limit', () => {
    const s = TestBed.inject(NotesLocalStateService);
    for (let i = 0; i < MAX_TABS + 3; i++) s.addTab(`n${i}`);
    s.addTab('n5');
    expect(s.tabIds().length).toBe(MAX_TABS);
    expect(s.tabIds()[0]).toBe('n3');
    expect(s.tabIds().at(-1)).toBe(`n${MAX_TABS + 2}`);
  });

  it('removes a tab and returns the rest; ignores broken storage', () => {
    const s = TestBed.inject(NotesLocalStateService);
    s.addTab('a');
    s.addTab('b');
    expect(s.removeTab('a')).toEqual(['b']);
    localStorage.setItem('caderno.tabs', '{oops');
    TestBed.resetTestingModule();
    expect(TestBed.inject(NotesLocalStateService).tabIds()).toEqual([]);
  });
});
