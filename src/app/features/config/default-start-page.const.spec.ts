import {
  DefaultStartPage,
  getStartPageViewId,
  toViewStartPage,
  VIEW_START_PAGE_PREFIX,
} from './default-start-page.const';

describe('default-start-page.const', () => {
  it('não muda os números salvos na configuração do usuário', () => {
    expect(DefaultStartPage.Today).toBe(0);
    expect(DefaultStartPage.Inbox).toBe(1);
    expect(DefaultStartPage.Planner).toBe(2);
    expect(DefaultStartPage.Schedule).toBe(3);
    expect(DefaultStartPage.Boards).toBe(4);
  });

  it('ida e volta do id de uma visão', () => {
    expect(toViewStartPage('b1')).toBe(`${VIEW_START_PAGE_PREFIX}b1`);
    expect(getStartPageViewId(toViewStartPage('b1'))).toBe('b1');
  });

  it('só reconhece páginas "view:" com id', () => {
    expect(getStartPageViewId('view:')).toBeUndefined();
    expect(getStartPageViewId('projeto-1')).toBeUndefined();
    expect(getStartPageViewId(2)).toBeUndefined();
    expect(getStartPageViewId(undefined)).toBeUndefined();
  });
});
