import {
  FinanceAccount,
  FinanceCategory,
  FinanceFavorite,
  FinanceSavedFilter,
  FinanceTx,
} from './finance.model';
import { TxFilter } from './finance-filter.util';

const MAX_FAVORITES = 30;
const MAX_SAVED_FILTERS = 20;

/** Favoritos válidos; descarta registros quebrados e os que apontam para conta ou categoria que não existe mais. */
export const validFavorites = (
  favs: FinanceFavorite[] | undefined,
  accounts: FinanceAccount[],
  categories: FinanceCategory[],
): FinanceFavorite[] =>
  (Array.isArray(favs) ? favs : []).filter(
    (f) =>
      !!f &&
      typeof f.id === 'string' &&
      typeof f.desc === 'string' &&
      Number.isInteger(f.amountCents) &&
      f.amountCents > 0 &&
      (f.kind === 'in' || f.kind === 'out') &&
      accounts.some((a) => a.id === f.accountId && !a.archived) &&
      categories.some((c) => c.id === f.categoryId),
  );

/** Cria o favorito a partir de um lançamento; transferências não viram favorito. */
export const favoriteFromTx = (tx: FinanceTx, id: string): FinanceFavorite | null =>
  tx.kind === 'transfer' || tx.amountCents <= 0
    ? null
    : {
        id,
        desc: tx.desc.slice(0, 80),
        amountCents: tx.amountCents,
        kind: tx.kind,
        categoryId: tx.categoryId,
        accountId: tx.accountId,
        ...(tx.personId ? { personId: tx.personId } : {}),
      };

/** Mesmo favorito (descrição, valor, conta e tipo) não entra duas vezes; o limite é 30. */
export const addFavorite = (
  favs: FinanceFavorite[],
  fav: FinanceFavorite,
): FinanceFavorite[] => {
  const same = (f: FinanceFavorite): boolean =>
    f.desc === fav.desc &&
    f.amountCents === fav.amountCents &&
    f.accountId === fav.accountId &&
    f.kind === fav.kind;
  if (favs.some(same)) return favs;
  return [...favs, fav].slice(-MAX_FAVORITES);
};

export const validSavedFilters = (
  list: FinanceSavedFilter[] | undefined,
): FinanceSavedFilter[] =>
  (Array.isArray(list) ? list : []).filter(
    (f) => !!f && typeof f.id === 'string' && typeof f.name === 'string' && !!f.name,
  );

export const filterToSaved = (
  f: TxFilter,
  id: string,
  name: string,
): FinanceSavedFilter => ({
  id,
  name: name.trim().slice(0, 40),
  ...(f.text?.trim() ? { text: f.text.trim() } : {}),
  ...(f.kind ? { kind: f.kind } : {}),
  ...(f.categoryId ? { categoryId: f.categoryId } : {}),
  ...(f.accountId ? { accountId: f.accountId } : {}),
  ...(f.personId ? { personId: f.personId } : {}),
  ...(f.tagId ? { tagId: f.tagId } : {}),
  ...(f.minCents != null ? { minCents: f.minCents } : {}),
  ...(f.maxCents != null ? { maxCents: f.maxCents } : {}),
});

export const savedToFilter = (s: FinanceSavedFilter): TxFilter => {
  const out: TxFilter = { ...s };
  delete (out as { id?: string }).id;
  delete (out as { name?: string }).name;
  return out;
};

export const addSavedFilter = (
  list: FinanceSavedFilter[],
  s: FinanceSavedFilter,
): FinanceSavedFilter[] =>
  [...list.filter((x) => x.name !== s.name), s].slice(-MAX_SAVED_FILTERS);
