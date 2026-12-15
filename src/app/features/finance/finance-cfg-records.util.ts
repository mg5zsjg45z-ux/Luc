import { FinanceCfg } from './finance.model';
import { migrateCfg } from './finance-migrate.util';

/**
 * Registros das configurações das Finanças no armazenamento sincronizado.
 *
 * Antes, contas, categorias, pessoas, tags, fixas, metas, dívidas etc. ficavam
 * todas num único registro (`luc-finance:cfg`). A sincronização resolve
 * conflitos por registro, ficando com a gravação mais nova, então dois
 * aparelhos que mexiam nas configurações ao mesmo tempo (um cria uma
 * categoria, o outro uma tag) perdiam a mudança um do outro.
 *
 * Agora cada peça tem o seu registro:
 *   luc-finance:cfg:item:<lista>:<id>   {"pos": n, "item": {...}}  um item de lista
 *   luc-finance:cfg:map:<mapa>:<código> {"k": chave, "v": valor}   uma chave de mapa
 *   luc-finance:cfg:value:<campo>       {"v": valor}               um campo simples
 * Qualquer um deles pode ser `{"deleted": true}`: remove o que vem da base.
 *
 * Nos mapas, o id do registro leva só um código calculado da chave, nunca a
 * chave: as palavras aprendidas são texto do usuário e o id do registro não é
 * criptografado na sincronização nem pode ir para o log. O orçamento por mês
 * tem um registro por mês inteiro: mover valor entre categorias tira de uma e
 * põe em outra, e as duas pontas precisam ficar juntas num conflito.
 *
 * O Luc build 277 gravou mapas como `luc-finance:cfg:key:<mapa>:<chave>`
 * (palavra aprendida, ou mês e categoria do orçamento). Esses registros ainda
 * são lidos; quem grava a mesma chave no formato novo apaga os antigos dela.
 *
 * O registro antigo `luc-finance:cfg` nunca é regravado nem apagado: ele é a
 * base (sem ele, a base é a configuração padrão). Só o que muda ganha registro
 * próprio, que vale mais que a base. Apagar algo que existe na base grava uma
 * remoção; apagar algo que só existe no registro próprio apaga esse registro.
 *
 * A ordem das listas vem de `pos` (itens da base sem registro usam a posição
 * na base). Ao reordenar, só os itens que saem do lugar ganham nova posição,
 * entre os vizinhos; assim criar ou apagar um item não regrava os outros.
 */
export const CFG_RECORD_PREFIX = 'luc-finance:cfg:';

/** Listas com `id` em cada item, gravadas item a item. */
export const CFG_LIST_FIELDS = [
  'accounts',
  'categories',
  'people',
  'tags',
  'recurring',
  'rules',
  'goals',
  'debts',
  'favorites',
  'savedFilters',
  'dashboard',
] as const;

/** Mapas gravados chave a chave (no orçamento, a chave é o mês). */
export const CFG_MAP_FIELDS = ['learned', 'budgetByMonth'] as const;

/** Formato do build 277 (só lido): níveis de chave no id até o valor. */
const OLD_KEY_DEPTH: Record<MapField, number> = { learned: 1, budgetByMonth: 2 };

type ListField = (typeof CFG_LIST_FIELDS)[number];
type MapField = (typeof CFG_MAP_FIELDS)[number];

const LIST_SET = new Set<string>(CFG_LIST_FIELDS);
const MAP_SET = new Set<string>(CFG_MAP_FIELDS);
const HASH_RE = /^[0-9a-f]{16}$/;

/** Abaixo disso não cabe mais posição entre dois vizinhos: renumera a lista. */
const MIN_POS_GAP = 1e-9;

export type CfgRecordId =
  | { kind: 'item'; field: string; itemId: string }
  | { kind: 'map'; field: string; hash: string }
  /** Formato do build 277, só lido. */
  | { kind: 'key'; field: string; path: string[] }
  | { kind: 'value'; field: string };

export interface CfgRecords {
  /** Conteúdo do registro antigo `luc-finance:cfg` (null = não existe). */
  legacy: unknown;
  /** id do registro → conteúdo já lido. */
  overlays: Map<string, unknown>;
}

export interface CfgWrites {
  persist: [string, string][];
  remove: string[];
}

interface PosItem {
  id: string;
  pos: number;
  item: unknown;
}

const enc = encodeURIComponent;

export const emptyCfgRecords = (): CfgRecords => ({ legacy: null, overlays: new Map() });

export const cfgItemRecordId = (field: string, itemId: string): string =>
  `${CFG_RECORD_PREFIX}item:${enc(field)}:${enc(itemId)}`;

/**
 * Código de 64 bits da chave (duas variações de FNV-1a/murmur): estável entre
 * aparelhos, para a mesma chave cair sempre no mesmo registro.
 */
export const cfgKeyHash = (key: string): string => {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < key.length; i++) {
    const c = key.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const hex = (n: number): string => (n >>> 0).toString(16).padStart(8, '0');
  return hex(h2) + hex(h1);
};

export const cfgMapRecordId = (field: string, key: string): string =>
  `${CFG_RECORD_PREFIX}map:${enc(field)}:${cfgKeyHash(key)}`;

/** Id no formato do build 277 (só para ler e apagar registros antigos). */
export const cfgOldKeyRecordId = (field: string, path: string[]): string =>
  `${CFG_RECORD_PREFIX}key:${enc(field)}:${path.map(enc).join(':')}`;

export const cfgValueRecordId = (field: string): string =>
  `${CFG_RECORD_PREFIX}value:${enc(field)}`;

export const parseCfgRecordId = (id: string): CfgRecordId | null => {
  if (!id.startsWith(CFG_RECORD_PREFIX)) return null;
  try {
    const [kind, ...rest] = id.slice(CFG_RECORD_PREFIX.length).split(':');
    const parts = rest.map((p) => decodeURIComponent(p));
    if (parts.some((p) => !p)) return null;
    if (kind === 'item' && parts.length === 2 && LIST_SET.has(parts[0])) {
      return { kind, field: parts[0], itemId: parts[1] };
    }
    if (kind === 'map' && parts.length === 2 && MAP_SET.has(parts[0])) {
      return HASH_RE.test(parts[1]) ? { kind, field: parts[0], hash: parts[1] } : null;
    }
    if (kind === 'key' && MAP_SET.has(parts[0])) {
      const depth = OLD_KEY_DEPTH[parts[0] as MapField];
      const path = parts.slice(1);
      return path.length === depth ? { kind, field: parts[0], path } : null;
    }
    if (kind === 'value' && parts.length === 1 && isValueField(parts[0])) {
      return { kind, field: parts[0] };
    }
  } catch {
    return null;
  }
  return null;
};

const isValueField = (field: string): boolean =>
  !LIST_SET.has(field) && !MAP_SET.has(field) && field !== '__proto__';

const isObj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);

const isDeleted = (r: unknown): boolean => isObj(r) && r.deleted === true;

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

const itemId = (item: unknown): string | null => {
  const id = isObj(item) ? item.id : undefined;
  return typeof id === 'string' && id ? id : null;
};

/** Base: o registro antigo normalizado, ou a configuração padrão. */
export const cfgBase = (records: CfgRecords): FinanceCfg =>
  migrateCfg(records.legacy ?? {});

/** Itens atuais de uma lista, com posição, já na ordem. */
const listItems = (
  records: CfgRecords,
  base: FinanceCfg,
  field: ListField,
): PosItem[] => {
  const byId = new Map<string, PosItem>();
  const baseList = (base[field] as unknown[] | undefined) ?? [];
  baseList.forEach((item, i) => {
    const id = itemId(item);
    if (id && !byId.has(id)) byId.set(id, { id, pos: i, item });
  });
  const prefix = `${CFG_RECORD_PREFIX}item:${enc(field)}:`;
  for (const [recId, rec] of records.overlays) {
    if (!recId.startsWith(prefix)) continue;
    const parsed = parseCfgRecordId(recId);
    if (parsed?.kind !== 'item') continue;
    if (isDeleted(rec)) {
      byId.delete(parsed.itemId);
      continue;
    }
    const r = rec as { pos?: unknown; item?: unknown };
    if (!isObj(r) || typeof r.pos !== 'number' || !Number.isFinite(r.pos)) continue;
    if (itemId(r.item) !== parsed.itemId) continue;
    byId.set(parsed.itemId, { id: parsed.itemId, pos: r.pos, item: r.item });
  }
  return [...byId.values()].sort((a, b) =>
    a.pos !== b.pos ? a.pos - b.pos : a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
  );
};

interface MapEntry {
  key: string;
  v: unknown;
}

const ownEntries = (map: unknown): [string, unknown][] =>
  isObj(map) ? Object.entries(map).filter(([k]) => k !== '__proto__') : [];

/** Registros antigos (build 277) de uma chave do mapa. */
const oldKeyRecords = (records: CfgRecords, field: MapField, key: string): string[] => {
  const prefix = `${CFG_RECORD_PREFIX}key:${enc(field)}:${enc(key)}`;
  return [...records.overlays.keys()].filter((id) => {
    if (id !== prefix && !id.startsWith(`${prefix}:`)) return false;
    const parsed = parseCfgRecordId(id);
    return parsed?.kind === 'key' && parsed.field === field && parsed.path[0] === key;
  });
};

/** Chaves atuais de um mapa, pelo id do registro no formato novo. */
const mapEntries = (
  records: CfgRecords,
  base: FinanceCfg,
  field: MapField,
): Map<string, MapEntry> => {
  const out = new Map<string, MapEntry>();
  for (const [key, v] of ownEntries(base[field])) {
    out.set(cfgMapRecordId(field, key), { key, v });
  }
  // Formato do build 277: chave (ou mês e categoria) no próprio id.
  const oldPrefix = `${CFG_RECORD_PREFIX}key:${enc(field)}:`;
  for (const [recId, rec] of records.overlays) {
    if (!recId.startsWith(oldPrefix)) continue;
    const parsed = parseCfgRecordId(recId);
    if (parsed?.kind !== 'key' || parsed.path.includes('__proto__')) continue;
    const [key, sub] = parsed.path;
    const id = cfgMapRecordId(field, key);
    const has = isObj(rec) && 'v' in rec;
    if (sub === undefined) {
      if (isDeleted(rec)) out.delete(id);
      else if (has) out.set(id, { key, v: rec.v });
      continue;
    }
    const month = { ...(isObj(out.get(id)?.v) ? (out.get(id)?.v as object) : {}) };
    if (isDeleted(rec)) delete (month as Record<string, unknown>)[sub];
    else if (has) (month as Record<string, unknown>)[sub] = rec.v;
    else continue;
    out.set(id, { key, v: month });
  }
  // Formato novo: vale mais que o antigo e que a base.
  const prefix = `${CFG_RECORD_PREFIX}map:${enc(field)}:`;
  for (const [recId, rec] of records.overlays) {
    if (!recId.startsWith(prefix)) continue;
    if (parseCfgRecordId(recId)?.kind !== 'map') continue;
    if (isDeleted(rec)) {
      out.delete(recId);
      continue;
    }
    if (!isObj(rec) || typeof rec.k !== 'string' || !('v' in rec)) continue;
    if (rec.k === '__proto__' || cfgMapRecordId(field, rec.k) !== recId) continue;
    if (field === 'budgetByMonth' && !isObj(rec.v)) continue;
    out.set(recId, { key: rec.k, v: rec.v });
  }
  return out;
};

/** Campos simples atuais (tudo que não é lista nem mapa). */
const valueEntries = (records: CfgRecords, base: FinanceCfg): Map<string, unknown> => {
  const out = new Map<string, unknown>();
  for (const [k, v] of Object.entries(base)) {
    if (isValueField(k) && v !== undefined) out.set(k, v);
  }
  for (const [recId, rec] of records.overlays) {
    const parsed = parseCfgRecordId(recId);
    if (parsed?.kind !== 'value') continue;
    if (isDeleted(rec)) out.delete(parsed.field);
    else if (isObj(rec) && 'v' in rec) out.set(parsed.field, rec.v);
  }
  return out;
};

/** Monta a configuração: base + registros próprios. */
export const buildCfg = (records: CfgRecords): FinanceCfg => {
  const base = cfgBase(records);
  const out: Record<string, unknown> = Object.fromEntries(valueEntries(records, base));
  for (const field of CFG_LIST_FIELDS) {
    const items = listItems(records, base, field);
    // Listas opcionais ausentes na base continuam ausentes até ganharem itens.
    if (items.length || base[field] !== undefined) out[field] = items.map((x) => x.item);
  }
  for (const field of CFG_MAP_FIELDS) {
    const entries = mapEntries(records, base, field);
    if (entries.size || base[field] !== undefined) {
      out[field] = Object.fromEntries([...entries.values()].map((e) => [e.key, e.v]));
    }
  }
  return migrateCfg(out);
};

/**
 * Posições novas para a lista na ordem pedida. Os itens que já estão em ordem
 * entre si (a maior sequência crescente) mantêm a posição; os outros ganham
 * uma posição entre os vizinhos.
 */
const plan = (next: string[], current: Map<string, number>): Map<string, number> => {
  const known = next.map((id) => current.get(id));
  // Mesma ordem de listItems: posição e, empatada, id. Itens de dois aparelhos
  // com a mesma posição e já em ordem ficam como estão.
  const before = (a: number, b: number): boolean => {
    const pa = known[a] as number;
    const pb = known[b] as number;
    return pa < pb || (pa === pb && next[a] < next[b]);
  };
  // Maior subsequência crescente das posições conhecidas (O(n log n)).
  const tails: number[] = [];
  const prev = new Array<number>(next.length).fill(-1);
  known.forEach((pos, i) => {
    if (pos === undefined) return;
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (before(tails[mid], i)) lo = mid + 1;
      else hi = mid;
    }
    prev[i] = lo > 0 ? tails[lo - 1] : -1;
    tails[lo] = i;
  });
  const keep = new Set<number>();
  for (let i = tails.length ? tails[tails.length - 1] : -1; i >= 0; i = prev[i]) {
    keep.add(i);
  }

  const out = new Map<string, number>();
  let i = 0;
  let lastPos = Number.NEGATIVE_INFINITY;
  while (i < next.length) {
    if (keep.has(i)) {
      lastPos = known[i] as number;
      out.set(next[i], lastPos);
      i++;
      continue;
    }
    let j = i;
    while (j < next.length && !keep.has(j)) j++;
    const count = j - i;
    const nextPos = j < next.length ? (known[j] as number) : undefined;
    const lo = Number.isFinite(lastPos) ? lastPos : (nextPos ?? 0) - count - 1;
    const hi = nextPos ?? lo + count + 1;
    if ((hi - lo) / (count + 1) < MIN_POS_GAP) return renumber(next);
    for (let k = 0; k < count; k++) {
      out.set(next[i + k], lo + ((hi - lo) * (k + 1)) / (count + 1));
    }
    lastPos = hi;
    i = j;
    if (j < next.length) {
      out.set(next[j], nextPos as number);
      i = j + 1;
    }
  }
  return out;
};

const renumber = (ids: string[]): Map<string, number> =>
  new Map(ids.map((id, i) => [id, i]));

/**
 * O que gravar para a configuração passar a ser `next`. Só o que mudou ganha
 * registro; nada do que outro aparelho mexeu é regravado.
 */
export const diffCfg = (records: CfgRecords, nextRaw: FinanceCfg): CfgWrites => {
  const next = migrateCfg(nextRaw);
  const base = cfgBase(records);
  const writes: CfgWrites = { persist: [], remove: [] };
  const drop = (recId: string, inBase: boolean): void => {
    if (inBase) writes.persist.push([recId, JSON.stringify({ deleted: true })]);
    else if (records.overlays.has(recId)) writes.remove.push(recId);
  };

  // Listas
  for (const field of CFG_LIST_FIELDS) {
    const cur = listItems(records, base, field);
    const curById = new Map(cur.map((x) => [x.id, x]));
    const baseIds = new Set(
      ((base[field] as unknown[] | undefined) ?? []).map(itemId).filter(Boolean),
    );
    const nextItems: unknown[] = [];
    const nextIds: string[] = [];
    const seen = new Set<string>();
    for (const item of (next[field] as unknown[] | undefined) ?? []) {
      const id = itemId(item);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      nextIds.push(id);
      nextItems.push(item);
    }
    const positions = plan(nextIds, new Map(cur.map((x) => [x.id, x.pos])));
    nextIds.forEach((id, i) => {
      const old = curById.get(id);
      const pos = positions.get(id) as number;
      if (old && old.pos === pos && same(old.item, nextItems[i])) return;
      writes.persist.push([
        cfgItemRecordId(field, id),
        JSON.stringify({ pos, item: nextItems[i] }),
      ]);
    });
    for (const old of cur) {
      if (!seen.has(old.id)) drop(cfgItemRecordId(field, old.id), baseIds.has(old.id));
    }
  }

  // Mapas
  for (const field of CFG_MAP_FIELDS) {
    const cur = mapEntries(records, base, field);
    const baseIds = new Set(
      ownEntries(base[field]).map(([key]) => cfgMapRecordId(field, key)),
    );
    const nextIds = new Set<string>();
    for (const [key, v] of ownEntries(next[field])) {
      const recId = cfgMapRecordId(field, key);
      nextIds.add(recId);
      const old = cur.get(recId);
      if (old && same(old.v, v)) continue;
      writes.persist.push([recId, JSON.stringify({ k: key, v })]);
      writes.remove.push(...oldKeyRecords(records, field, key));
    }
    for (const [recId, { key }] of cur) {
      if (nextIds.has(recId)) continue;
      drop(recId, baseIds.has(recId));
      writes.remove.push(...oldKeyRecords(records, field, key));
    }
  }

  // Campos simples
  const cur = valueEntries(records, base);
  const nextValues = new Map(
    Object.entries(next).filter(([k, v]) => isValueField(k) && v !== undefined),
  );
  for (const [field, v] of nextValues) {
    if (cur.has(field) && same(cur.get(field), v)) continue;
    writes.persist.push([cfgValueRecordId(field), JSON.stringify({ v })]);
  }
  for (const field of cur.keys()) {
    if (!nextValues.has(field)) {
      const baseHas = (base as unknown as Record<string, unknown>)[field] !== undefined;
      drop(cfgValueRecordId(field), baseHas);
    }
  }
  return writes;
};

/** Aplica gravações locais aos registros em memória. */
export const applyCfgWrites = (records: CfgRecords, writes: CfgWrites): void => {
  for (const [id, json] of writes.persist) records.overlays.set(id, JSON.parse(json));
  for (const id of writes.remove) records.overlays.delete(id);
};
