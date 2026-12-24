import { Injectable, signal } from '@angular/core';

const DB_NAME = 'luc-finance-attachments';
const STORE = 'photos';
const MAX_INPUT_BYTES = 15 * 1024 * 1024;
const MAX_SIDE = 1280;

/**
 * Fotos de comprovantes, guardadas só neste computador (IndexedDB). Não vão para a
 * sincronização nem para a exportação: o lançamento sincroniza, a foto fica aqui.
 */
@Injectable({ providedIn: 'root' })
export class FinanceAttachmentService {
  /** Ids de lançamentos que têm foto neste computador. */
  readonly ids = signal<ReadonlySet<string>>(new Set());

  private _db?: Promise<IDBDatabase>;

  private _open(): Promise<IDBDatabase> {
    this._db ??= new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = (): void => {
        req.result.createObjectStore(STORE);
      };
      req.onsuccess = (): void => resolve(req.result);
      req.onerror = (): void => reject(req.error);
    });
    return this._db;
  }

  private async _tx<T>(
    mode: IDBTransactionMode,
    run: (s: IDBObjectStore) => IDBRequest<T>,
  ): Promise<T> {
    const db = await this._open();
    return new Promise<T>((resolve, reject) => {
      const req = run(db.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = (): void => resolve(req.result);
      req.onerror = (): void => reject(req.error);
    });
  }

  /**
   * Carrega a lista de fotos e apaga as de lançamentos que não existem mais. Só
   * chame com todos os lançamentos já carregados; `canClean` false (alguma
   * leitura falhou) ou lista vazia não apagam nada: as fotos não têm outra cópia.
   */
  async load(existingTxIds: ReadonlySet<string>, canClean = true): Promise<void> {
    try {
      const keys = (await this._tx('readonly', (s) => s.getAllKeys())) as string[];
      const keep = new Set<string>();
      for (const k of keys) {
        if (existingTxIds.has(k)) keep.add(k);
        else if (canClean && existingTxIds.size)
          await this._tx('readwrite', (s) => s.delete(k));
      }
      this.ids.set(keep);
    } catch {
      this.ids.set(new Set());
    }
  }

  async get(txId: string): Promise<Blob | null> {
    try {
      return (
        ((await this._tx('readonly', (s) => s.get(txId))) as Blob | undefined) ?? null
      );
    } catch {
      return null;
    }
  }

  /** Reduz a imagem (lado maior 1280 px, JPEG) e guarda. Devolve false se não for imagem ou der erro. */
  async put(txId: string, file: File): Promise<boolean> {
    if (!file.type.startsWith('image/') || file.size > MAX_INPUT_BYTES) return false;
    try {
      const bmp = await createImageBitmap(file);
      const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bmp.width * scale));
      canvas.height = Math.max(1, Math.round(bmp.height * scale));
      canvas.getContext('2d')?.drawImage(bmp, 0, 0, canvas.width, canvas.height);
      bmp.close();
      const blob = await new Promise<Blob | null>((r) =>
        canvas.toBlob(r, 'image/jpeg', 0.75),
      );
      if (!blob) return false;
      await this._tx('readwrite', (s) => s.put(blob, txId));
      this.ids.update((p) => new Set([...p, txId]));
      return true;
    } catch {
      return false;
    }
  }

  async remove(txId: string): Promise<void> {
    try {
      await this._tx('readwrite', (s) => s.delete(txId));
    } catch {
      // ignorar: a foto some da lista de qualquer forma
    }
    this.ids.update((p) => {
      const n = new Set(p);
      n.delete(txId);
      return n;
    });
  }
}
