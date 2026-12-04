import { FinanceAccountType, FinanceCategory } from './finance.model';

/** Ícones Material (os mesmos do resto do Luc) para categorias e contas. */
const DEFAULT_CATEGORY_ICONS: Record<string, string> = {
  mercado: 'shopping_cart',
  ['comer-fora']: 'restaurant',
  transporte: 'directions_car',
  casa: 'home',
  saude: 'medication',
  lucas: 'child_care',
  estudo: 'school',
  lazer: 'celebration',
  outros: 'category',
  renda: 'payments',
};

export const categoryIcon = (cat: Pick<FinanceCategory, 'id' | 'icon'>): string =>
  cat.icon?.trim() || DEFAULT_CATEGORY_ICONS[cat.id] || 'label';

export const accountIcon = (type: FinanceAccountType): string =>
  type === 'card' ? 'credit_card' : type === 'cash' ? 'payments' : 'account_balance';
