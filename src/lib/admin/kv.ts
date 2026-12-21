import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import type { Firestore } from '@google-cloud/firestore';

type Mirror<T> = { key: string; value: (current: T) => unknown };
type Expiry<T> = number | ((value: T) => number | undefined);
type Window = { before: string };
type Entry<T> = { key: string; value: T };
export interface KV {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T, expiresAt?: number): Promise<void>;
  delete(key: string): Promise<void>;
  // The callback is pure. A Firestore transaction may run it more than once.
  update<T>(
    key: string,
    change: (old: T | undefined) => T,
    expiresAt?: Expiry<T>,
    mirror?: Mirror<T>,
  ): Promise<T>;
  list<T>(prefix: string, limit?: number, window?: Window): Promise<Entry<T>[]>;
  prune(limit?: number): Promise<number>;
}

function validKey(key: string) {
  if (!/^[\x20-\x7e]{1,500}$/.test(key) || key.includes('/') || /^(__.*__|\.{1,2})$/.test(key))
    throw new Error('Invalid storage key');
  return key;
}

function expiry<T>(value: T, ttl?: Expiry<T>) {
  const ms = typeof ttl === 'function' ? ttl(value) : ttl;
  if (ms !== undefined && !Number.isSafeInteger(ms)) throw new Error('Invalid expiry');
  return ms;
}

function encode(value: unknown) {
  const json = JSON.stringify(value);
  if (!json || Buffer.byteLength(json) > 950000) throw new Error('Invalid document size');
  return json;
}

export class LocalKV implements KV {
  private db: DatabaseSync;
  constructor(file = ':memory:') {
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA busy_timeout=5000;
      PRAGMA secure_delete=ON;
      CREATE TABLE IF NOT EXISTS records(key TEXT PRIMARY KEY, payload TEXT NOT NULL, expires INTEGER);
      CREATE INDEX IF NOT EXISTS expire_records ON records(expires);
    `);
  }
  private read<T>(key: string): T | undefined {
    const row = this.db
      .prepare('SELECT payload FROM records WHERE key=? AND (expires IS NULL OR expires>?)')
      .get(validKey(key), Date.now());
    return row && JSON.parse(String(row.payload));
  }
  private write(key: string, value: unknown, expiresAt?: number) {
    this.db
      .prepare('INSERT OR REPLACE INTO records VALUES (?,?,?)')
      .run(validKey(key), encode(value), expiresAt ?? null);
  }
  async get<T>(key: string) {
    return this.read<T>(key);
  }
  async set<T>(key: string, value: T, expiresAt?: number) {
    this.write(key, value, expiresAt);
  }
  async delete(key: string) {
    this.db.prepare('DELETE FROM records WHERE key=?').run(validKey(key));
  }
  async update<T>(
    key: string,
    change: (old: T | undefined) => T,
    ttl?: Expiry<T>,
    mirror?: Mirror<T>,
  ) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = change(this.read<T>(key));
      const expiresAt = expiry(result, ttl);
      this.write(key, result, expiresAt);
      if (mirror) {
        const value = mirror.value(result);
        if (value === undefined)
          this.db.prepare('DELETE FROM records WHERE key=?').run(validKey(mirror.key));
        else this.write(mirror.key, value, expiresAt);
      }
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }
  async list<T>(prefix: string, limit = 250, window?: Window): Promise<Entry<T>[]> {
    if (window) {
      return this.db
        .prepare(
          `SELECT key,payload FROM records
        WHERE key>=? AND key<? AND expires>? AND (CAST(expires AS TEXT) || ':' || key) < ?
        ORDER BY expires DESC, key DESC LIMIT ?`,
        )
        .all(validKey(prefix), prefix + '\u007f', Date.now(), window.before || '~', limit)
        .map((row) => ({ key: String(row.key), value: JSON.parse(String(row.payload)) }));
    }
    return this.db
      .prepare(
        'SELECT key,payload FROM records WHERE key>=? AND key<? AND (expires IS NULL OR expires>?) ORDER BY key DESC LIMIT ?',
      )
      .all(validKey(prefix), prefix + '\u007f', Date.now(), Number.isFinite(limit) ? limit : -1)
      .map((row) => ({ key: String(row.key), value: JSON.parse(String(row.payload)) }));
  }
  async prune(limit = 400) {
    return this.purgeExpired(limit);
  }
  private nextCleanup = 0;
  cleanupIfDue() {
    const now = Date.now();
    if (now < this.nextCleanup) return;
    const removed = this.purgeExpired(400);
    this.nextCleanup = now + (removed === 400 ? 1000 : 15 * 60_000);
  }
  private purgeExpired(limit: number) {
    return Number(
      this.db
        .prepare(
          'DELETE FROM records WHERE key IN (SELECT key FROM records WHERE expires<=? LIMIT ?)',
        )
        .run(Date.now(), limit).changes,
    );
  }
  close() {
    this.db.close();
  }
}

type DocumentData = { payload: string; expiresAt?: { toMillis(): number } };
function decode<T>(data?: DocumentData): T | undefined {
  if (!data || (data.expiresAt && data.expiresAt.toMillis() <= Date.now())) return;
  return JSON.parse(data.payload);
}
function documentData(key: string, value: unknown, ttl?: number) {
  const group = key.startsWith('chat:index:')
    ? 'chat:index:'
    : key.startsWith('chat:block:')
      ? 'chat:block:'
      : null;
  return {
    key,
    ...(group && ttl && { timeline: group + ttl + ':' + key }),
    payload: encode(value),
    ...(ttl !== undefined && { expiresAt: new Date(ttl) }),
  };
}

export class FirestoreKV implements KV {
  private client: Promise<Firestore>;
  constructor(
    projectId?: string,
    private collection = 'portfolio',
  ) {
    this.client = import('@google-cloud/firestore').then(
      ({ Firestore }) => new Firestore({ projectId }),
    );
  }
  private async ref(key: string) {
    return (await this.client).collection(this.collection).doc(validKey(key));
  }
  async get<T>(key: string) {
    const snapshot = await (await this.ref(key)).get();
    return decode<T>(snapshot.data() as DocumentData | undefined);
  }
  async set<T>(key: string, value: T, expiresAt?: number) {
    await (await this.ref(key)).set(documentData(key, value, expiresAt));
  }
  async delete(key: string) {
    await (await this.ref(key)).delete();
  }
  async update<T>(
    key: string,
    change: (old: T | undefined) => T,
    ttl?: Expiry<T>,
    mirror?: Mirror<T>,
  ) {
    const ref = await this.ref(key);
    return ref.firestore.runTransaction(async (tx) => {
      const snapshot = await tx.get(ref);
      const result = change(decode<T>(snapshot.data() as DocumentData | undefined));
      const expiresAt = expiry(result, ttl);
      tx.set(ref, documentData(key, result, expiresAt));
      if (mirror) {
        const index = ref.parent.doc(validKey(mirror.key));
        const value = mirror.value(result);
        if (value === undefined) tx.delete(index);
        else tx.set(index, documentData(mirror.key, value, expiresAt));
      }
      return result;
    });
  }
  async list<T>(prefix: string, limit = 250, window?: Window) {
    if (window) {
      const db = await this.client;
      const after = prefix + Date.now() + ':~';
      const before = prefix + (window.before || '~');
      const rows = await db
        .collection(this.collection)
        .where('timeline', '>', after)
        .where('timeline', '<', before)
        .orderBy('timeline', 'desc')
        .limit(limit)
        .get();
      return rows.docs.flatMap((row) => {
        const value = decode<T>(row.data() as DocumentData);
        return value === undefined ? [] : [{ key: row.id, value }];
      });
    }
    // The built-in document ID index cannot scan backwards. Use an indexed field.
    const records: Entry<T>[] = [];
    const query = (await this.client)
      .collection(this.collection)
      .where('key', '>=', validKey(prefix))
      .where('key', '<', prefix + '\u007f')
      .orderBy('key', 'desc');
    let after: string | undefined;
    while (records.length < limit) {
      const size = Math.min(limit - records.length, 250);
      const page = await (after ? query.startAfter(after) : query).limit(size).get();
      for (const row of page.docs) {
        const value = decode<T>(row.data() as DocumentData);
        if (value !== undefined) records.push({ key: row.id, value });
      }
      if (page.size < size) break;
      after = page.docs[page.size - 1].id;
    }
    return records;
  }
  async prune(limit = 400) {
    const db = await this.client;
    return db.runTransaction(async (tx) => {
      const rows = await tx.get(
        db.collection(this.collection).where('expiresAt', '<=', new Date()).limit(limit),
      );
      for (const row of rows.docs) tx.delete(row.ref);
      return rows.size;
    });
  }
  async close() {
    await (await this.client).terminate();
  }
}

let storage: KV | undefined;
export function getKV(): KV {
  if (storage) {
    if (storage instanceof LocalKV && !import.meta.env.TEST) storage.cleanupIfDue();
    return storage;
  }
  if (!import.meta.env.TEST && process.env.PORTFOLIO_STORE === 'firestore') {
    if (!process.env.GOOGLE_CLOUD_PROJECT) throw new Error('Missing Firestore project');
    storage = new FirestoreKV(process.env.GOOGLE_CLOUD_PROJECT);
  } else {
    if (import.meta.env.PROD && process.env.PORTFOLIO_PREVIEW !== '1')
      throw new Error('Configure Firestore');
    const dir = resolve(process.env.CHAT_DATA_DIR || '.chat-data');
    if (
      ['public', 'src', 'dist', 'private-assets'].some((root) =>
        (dir + sep).startsWith(resolve(root) + sep),
      )
    )
      throw new Error('Unsafe storage path');
    if (!import.meta.env.TEST) mkdirSync(dir, { recursive: true, mode: 0o700 });
    const local = new LocalKV(import.meta.env.TEST ? ':memory:' : resolve(dir, 'portfolio.sqlite'));
    if (!import.meta.env.TEST) local.cleanupIfDue();
    storage = local;
  }
  return storage;
}
