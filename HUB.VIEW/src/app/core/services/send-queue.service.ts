import { inject, Injectable } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { QueuedSend } from '../../models/queued-send.model';

/** Database and object store names; one store is all the queue needs. */
const DB_NAME = 'hub-send-queue';
const STORE = 'queued';
const DB_VERSION = 1;

/**
 * How long a queued message keeps trying before it is treated as stale.
 *
 * Seven days rather than forever: a message typed offline is about a conversation, and delivering
 * one a fortnight late is worse than not delivering it — the thread has moved on and the sender
 * has forgotten it existed. Retrying indefinitely also means a permanently-failing send is
 * re-posted on every reconnect for the life of the install.
 */
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Durable store for messages typed while offline (spec page 17, note 3).
 *
 * The optimistic-send path already handled queueing and ordered replay; it just held the pending
 * requests in memory, so closing the tab silently discarded messages the UI had promised to send.
 * This keeps them in IndexedDB instead — chosen over localStorage because it is asynchronous and
 * is not bounded by the ~5MB string budget that an attachment-carrying queue could reach.
 *
 * Every method resolves rather than rejects when IndexedDB is unavailable (private browsing,
 * blocked storage, an old browser). Losing durability degrades the queue to its previous
 * in-memory behaviour; it must never stop the user sending.
 */
@Injectable({ providedIn: 'root' })
export class SendQueueService {
  private readonly document = inject(DOCUMENT);

  /** Open handle, opened once and reused; null until the first call, false when unavailable. */
  private db: IDBDatabase | null | false = null;

  /**
   * Saves (or replaces) a queued send.
   * @param entry The message awaiting delivery.
   * @returns Resolves once written, or immediately when storage is unavailable.
   */
  async save(entry: QueuedSend): Promise<void> {
    const db = await this.open();
    if (!db) return;
    await this.tx(db, 'readwrite', store => store.put(entry));
  }

  /**
   * Every queued send for one author, oldest first, dropping anything past {@link MAX_AGE_MS}.
   * @param authorId The signed-in user; a queue left by a previous session is ignored.
   * @returns The sends to restore, in the order they were typed.
   */
  async list(authorId: string): Promise<QueuedSend[]> {
    const db = await this.open();
    if (!db) return [];
    const all = await this.tx<QueuedSend[]>(db, 'readonly', store => store.getAll());
    if (!all) return [];

    const cutoff = Date.now() - MAX_AGE_MS;
    const stale = all.filter(e => e.queuedAt < cutoff);
    // Expiring on read keeps it to one code path: no timer, no startup sweep.
    for (const e of stale) await this.remove(e.clientMessageId);

    return all
      .filter(e => e.authorId === authorId && e.queuedAt >= cutoff)
      .sort((a, b) => a.queuedAt - b.queuedAt);
  }

  /**
   * Drops a send, once the server has confirmed it or the user has discarded it.
   * @param clientMessageId The send's idempotency key.
   */
  async remove(clientMessageId: string): Promise<void> {
    const db = await this.open();
    if (!db) return;
    await this.tx(db, 'readwrite', store => store.delete(clientMessageId));
  }

  /** Opens the database once, remembering failure so a blocked store is not retried per call. */
  private open(): Promise<IDBDatabase | null> {
    if (this.db === false) return Promise.resolve(null);
    if (this.db) return Promise.resolve(this.db);

    const idb = this.document.defaultView?.indexedDB;
    if (!idb) { this.db = false; return Promise.resolve(null); }

    return new Promise(resolve => {
      let req: IDBOpenDBRequest;
      try {
        req = idb.open(DB_NAME, DB_VERSION);
      } catch {
        this.db = false; resolve(null); return;
      }
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE)) {
          req.result.createObjectStore(STORE, { keyPath: 'clientMessageId' });
        }
      };
      req.onsuccess = () => { this.db = req.result; resolve(req.result); };
      req.onerror = () => { this.db = false; resolve(null); };
      req.onblocked = () => { this.db = false; resolve(null); };
    });
  }

  /**
   * Runs one store operation inside a transaction.
   * @param db Open database.
   * @param mode Transaction mode.
   * @param op Operation to run against the store.
   * @returns The request's result, or null if the transaction failed.
   */
  private tx<T>(
    db: IDBDatabase,
    mode: IDBTransactionMode,
    op: (store: IDBObjectStore) => IDBRequest,
  ): Promise<T | null> {
    return new Promise(resolve => {
      let request: IDBRequest;
      try {
        request = op(db.transaction(STORE, mode).objectStore(STORE));
      } catch {
        resolve(null); return;
      }
      request.onsuccess = () => resolve(request.result as T);
      request.onerror = () => resolve(null);
    });
  }
}
