// Local scenario storage. The IndexedDB factory is injected so the logic runs against a fake in
// node (tests/e2e/persistence-unit.mjs). Rows are untrusted on read and validated both ways.
import { type NameRule, quote, requireScenario, type Scenario, ScenarioError } from "./scenario";

export type SavedScenario = { id: number; scenario: Scenario };
/**
 * A row stored under a key the app never writes (not a positive safe integer, not the autosave
 * slot): planted by other same-origin code or corrupt (SECURITY-0087 L4). Listed so it can be
 * seen and deleted. `label` is safe display text; `token` is unique within one list() result.
 * Only a handle from list() can delete the row: the raw key stays inside the store.
 */
export type OddKey = { readonly label: string; readonly token: string };
/**
 * A stored row that no longer validates (corrupt, or saved by a newer app), or any row under an
 * odd key. Kept, not hidden.
 */
export type UnreadableScenario = { id: number | OddKey; message: string };
export type ScenarioList = { saved: SavedScenario[]; unreadable: UnreadableScenario[] };

export type StoreErrorCode = "unavailable" | "blocked" | "failed" | "invalid" | "notFound";

/** Every store rejection. `message` is a user-readable sentence; `code` drives the UI choice. */
export class StoreError extends Error {
  override name = "StoreError";
  readonly code: StoreErrorCode;
  constructor(code: StoreErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.code = code;
  }
}

export interface ScenarioStore {
  /** Manual saves in id order, plus rows that fail validation. Excludes the autosave slot. */
  list(): Promise<ScenarioList>;
  get(id: number): Promise<Scenario | undefined>;
  /** Insert (no id) or upsert (id). Resolves to the id only after the transaction commits. */
  put(scenario: Scenario, id?: number): Promise<number>;
  /** Independent copy under a new id, new name and new createdAt. */
  duplicate(id: number, name: string): Promise<number>;
  /** Delete a manual save by id, or an odd-key row by the handle list() returned for it. */
  delete(id: number | OddKey): Promise<void>;
  getAutosave(): Promise<Scenario | undefined>;
  saveAutosave(scenario: Scenario): Promise<void>;
  clearAutosave(): Promise<void>;
}

export const DB_NAME = "space-lab";
export const DB_VERSION = 1;
export const STORE_NAME = "scenarios";
export const AUTOSAVE_KEY = "autosave";

const UNAVAILABLE =
  "Local storage is unavailable, for example in a private window. Export a JSON file instead.";
const FAILED = "Local storage failed. Check free disk space and browser permissions.";

type Key = number | typeof AUTOSAVE_KEY;

function savedId(id: unknown): number {
  if (typeof id !== "number" || !Number.isSafeInteger(id) || id < 1) {
    throw new StoreError("invalid", "Choose a valid saved scenario.");
  }
  return id;
}

/** Writes use the current name rule, reads of stored rows the older one (scenario-v1 M2). */
function validated(scenario: unknown, rule: NameRule = "current"): Scenario {
  try {
    return requireScenario(scenario, rule);
  } catch (error) {
    if (error instanceof ScenarioError) throw new StoreError("invalid", error.message);
    throw error;
  }
}

const ODD_ROW =
  "This entry is stored under a key Space Lab never uses, so it was not saved by this app. Delete it.";

/** Safe display text for an untrusted IndexedDB key. */
function describeKey(key: unknown): string {
  if (typeof key === "string") return `with key ${quote(key)}`;
  if (typeof key === "number") return `with number key ${String(key)}`;
  if (Array.isArray(key)) return "with a list key";
  if (key instanceof Date) return "with a date key";
  return "with an unusual key";
}

/** A row's recipe, or the reason it cannot be used. Rows are `{ id, scenario }`. */
function readRow(row: unknown): Scenario {
  const scenario =
    row !== null && typeof row === "object" ? (row as { scenario?: unknown }).scenario : undefined;
  return validated(scenario, "stored");
}

export function createIndexedDbStore(
  factory: () => IDBFactory | undefined = () => globalThis.indexedDB,
): ScenarioStore {
  function open(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      let request: IDBOpenDBRequest;
      try {
        // Even reading `indexedDB` can throw (SecurityError) in sandboxed contexts.
        const idb = factory();
        if (!idb) throw new Error("IndexedDB is not defined");
        request = idb.open(DB_NAME, DB_VERSION);
      } catch (cause) {
        reject(new StoreError("unavailable", UNAVAILABLE, { cause }));
        return;
      }
      let settled = false;
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: "id", autoIncrement: true });
        }
      };
      request.onblocked = () => {
        settled = true;
        reject(new StoreError("blocked", "Close other Space Lab tabs, then try again."));
      };
      request.onerror = () => {
        if (settled) return;
        settled = true;
        const cause = request.error;
        reject(
          cause?.name === "VersionError"
            ? new StoreError(
                "failed",
                "Saved scenarios were written by a newer version of Space Lab.",
                { cause },
              )
            : new StoreError("unavailable", UNAVAILABLE, { cause }),
        );
      };
      request.onsuccess = () => {
        const db = request.result;
        if (settled) {
          db.close();
          return;
        }
        settled = true;
        db.onversionchange = () => db.close();
        resolve(db);
      };
    });
  }

  async function transact<T>(
    mode: IDBTransactionMode,
    run: (store: IDBObjectStore) => IDBRequest<T>,
  ): Promise<T> {
    const db = await open();
    try {
      return await new Promise<T>((resolve, reject) => {
        const transaction = db.transaction(STORE_NAME, mode);
        const request = run(transaction.objectStore(STORE_NAME));
        // A successful request can still roll back (quota), so resolve on commit only.
        transaction.oncomplete = () => resolve(request.result);
        transaction.onabort = () => reject(transaction.error ?? request.error);
      });
    } catch (cause) {
      if (cause instanceof StoreError) throw cause;
      throw new StoreError("failed", FAILED, { cause });
    } finally {
      db.close();
    }
  }

  async function read(key: Key): Promise<Scenario | undefined> {
    const row = await transact<unknown>("readonly", (store) => store.get(key));
    if (row === undefined) return undefined;
    try {
      return readRow(row);
    } catch (error) {
      if (!(error instanceof StoreError)) throw error;
      const label = key === AUTOSAVE_KEY ? "The autosaved scenario" : `Saved scenario ${key}`;
      throw new StoreError("invalid", `${label} cannot be opened. ${error.message}`);
    }
  }

  async function put(scenario: Scenario, id?: number): Promise<number> {
    // Validate (and detach) before the async gap so later caller mutation cannot leak in.
    const copy = validated(scenario);
    const key = id === undefined ? undefined : savedId(id);
    const stored = await transact("readwrite", (store) =>
      key === undefined ? store.add({ scenario: copy }) : store.put({ id: key, scenario: copy }),
    );
    return savedId(stored);
  }

  // Raw keys of odd rows, reachable only through the handles list() hands out.
  const oddKeys = new WeakMap<OddKey, IDBValidKey>();

  return {
    async list() {
      const rows = await transact<unknown[]>("readonly", (store) => store.getAll());
      const result: ScenarioList = { saved: [], unreadable: [] };
      let odd = 0;
      for (const row of rows) {
        const id = row !== null && typeof row === "object" ? (row as { id?: unknown }).id : null;
        if (id === AUTOSAVE_KEY) continue; // offered by getAutosave, not listed
        if (typeof id !== "number" || !Number.isSafeInteger(id) || id < 1) {
          // With keyPath "id", a row's id is its key; null only for a malformed fake row.
          if (id === null || id === undefined) continue;
          odd++;
          const handle: OddKey = Object.freeze({
            label: `entry ${odd} ${describeKey(id)}`,
            token: `odd-${odd}`,
          });
          oddKeys.set(handle, id as IDBValidKey);
          result.unreadable.push({ id: handle, message: ODD_ROW });
          continue;
        }
        try {
          result.saved.push({ id, scenario: readRow(row) });
        } catch (error) {
          if (!(error instanceof StoreError)) throw error;
          result.unreadable.push({ id, message: error.message });
        }
      }
      return result;
    },
    async get(id) {
      return read(savedId(id));
    },
    // An async function validates synchronously, before the caller can mutate its argument.
    put,
    async duplicate(id, name) {
      const source = await read(savedId(id));
      if (!source) throw new StoreError("notFound", "That saved scenario no longer exists.");
      return put({ ...source, name, createdAt: new Date().toISOString() });
    },
    async delete(id) {
      if (typeof id === "object" && id !== null) {
        const raw = oddKeys.get(id);
        if (raw === undefined) throw new StoreError("invalid", "Choose a valid saved scenario.");
        await transact("readwrite", (store) => store.delete(raw));
        return;
      }
      const key = savedId(id);
      await transact("readwrite", (store) => store.delete(key));
    },
    getAutosave() {
      return read(AUTOSAVE_KEY);
    },
    async saveAutosave(scenario) {
      const copy = validated(scenario);
      await transact("readwrite", (store) => store.put({ id: AUTOSAVE_KEY, scenario: copy }));
    },
    async clearAutosave() {
      await transact("readwrite", (store) => store.delete(AUTOSAVE_KEY));
    },
  };
}

/** The app's store, bound lazily to the browser's IndexedDB. */
export const scenarioStore: ScenarioStore = createIndexedDbStore();
