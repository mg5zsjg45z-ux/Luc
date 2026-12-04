import {
  DASHBOARD_BLOCKS,
  dashboardLayout,
  dashboardView,
  moveBlock,
  toggleBlock,
} from './finance-dashboard.util';

describe('finance-dashboard.util', () => {
  it('sem configuração usa a ordem padrão, tudo visível', () => {
    const l = dashboardLayout(undefined);
    expect(l.map((i) => i.id)).toEqual(DASHBOARD_BLOCKS.map((b) => b.id));
    expect(l.every((i) => !i.hidden)).toBeTrue();
  });

  it('ignora ids desconhecidos e repetidos e completa os que faltam', () => {
    const l = dashboardLayout([
      { id: 'list', hidden: true },
      { id: 'xyz' },
      { id: 'list' },
      { id: 'tiles' },
    ]);
    expect(l[0]).toEqual({ id: 'list', hidden: true });
    expect(l[1]).toEqual({ id: 'tiles' });
    expect(l.length).toBe(DASHBOARD_BLOCKS.length);
  });

  it('aceita dado corrompido sem quebrar', () => {
    const bad = 'x' as unknown as [];
    expect(dashboardLayout(bad).length).toBe(DASHBOARD_BLOCKS.length);
  });

  it('move para cima e para baixo, sem sair dos limites', () => {
    const l = dashboardLayout(undefined);
    expect(moveBlock(l, 'accounts', -1)[0].id).toBe('accounts');
    expect(moveBlock(l, 'tiles', -1)).toBe(l);
    const last = l[l.length - 1].id;
    expect(moveBlock(l, last, 1)).toBe(l);
  });

  it('esconde e mostra de novo', () => {
    const l = toggleBlock(dashboardLayout(undefined), 'budget');
    expect(dashboardView(l).show['budget']).toBeFalse();
    expect(dashboardView(toggleBlock(l, 'budget')).show['budget']).toBeTrue();
  });

  it('gera a ordem para o CSS', () => {
    const v = dashboardView(moveBlock(dashboardLayout(undefined), 'list', -1));
    expect(v.order['list']).toBe(DASHBOARD_BLOCKS.length - 2);
  });
});
