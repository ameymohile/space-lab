import { requireScenario, type Scenario } from "./scenario.js";

type SavedScenario = { id: number; scenario: Scenario };

export interface ScenarioStore {
  list(): Promise<SavedScenario[]>;
  get(id: number): Promise<Scenario | undefined>;
  put(scenario: Scenario, id?: number): Promise<number>;
  duplicate(id: number, name: string): Promise<number>;
  delete(id: number): Promise<void>;
  getAutosave(): Promise<Scenario | undefined>;
  saveAutosave(scenario: Scenario): Promise<void>;
  clearAutosave(): Promise<void>;
}

const STORE = "scenarios";
const AUTOSAVE = "autosave";
const UNAVAILABLE =
  "Local storage is unavailable. Check browser privacy settings or export a JSON file.";

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    try {
      const request = indexedDB.open("space-lab", 1);
      let blocked = false;
      request.onupgradeneeded = () => {
        request.result.createObjectStore(STORE, { keyPath: "id", autoIncrement: true });
      };
      request.onblocked = () => {
        blocked = true;
        reject(new Error("Close other Space Lab tabs and try again."));
      };
      request.onerror = () => reject(new Error(UNAVAILABLE, { cause: request.error }));
      request.onsuccess = () => {
        if (blocked) request.result.close();
        else resolve(request.result);
      };
    } catch (cause) {
      reject(new Error(UNAVAILABLE, { cause }));
    }
  });
}

async function transact<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      const request = run(transaction.objectStore(STORE));
      // A successful request can still roll back, for example when quota runs out.
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
    });
  } catch (cause) {
    throw new Error("Local storage failed. Check available space and browser permissions.", {
      cause,
    });
  } finally {
    db.close();
  }
}

function manualId(id: number): number {
  if (!Number.isSafeInteger(id) || id < 1) throw new Error("Choose a valid saved scenario.");
  return id;
}

async function get(id: number | typeof AUTOSAVE) {
  const row = await transact("readonly", (store) => store.get(id));
  return row === undefined ? undefined : requireScenario(row.scenario);
}

async function put(scenario: Scenario, id?: number) {
  const copy = requireScenario(scenario);
  if (id !== undefined) manualId(id);
  const key = await transact("readwrite", (store) =>
    id === undefined ? store.add({ scenario: copy }) : store.put({ id, scenario: copy }),
  );
  return manualId(Number(key));
}

export const scenarioStore: ScenarioStore = {
  async list() {
    // IndexedDB sorts string keys after all numbers. Exclude the autosave slot.
    const rows = await transact("readonly", (store) =>
      store.getAll(IDBKeyRange.upperBound(Infinity)),
    );
    return rows.map((row) => ({ id: manualId(row.id), scenario: requireScenario(row.scenario) }));
  },
  async get(id) {
    return get(manualId(id));
  },
  put,
  async duplicate(id, name) {
    const scenario = await get(manualId(id));
    if (!scenario) throw new Error("The saved scenario could not be found.");
    return put({ ...scenario, name, createdAt: new Date().toISOString() });
  },
  async delete(id) {
    const key = manualId(id);
    await transact("readwrite", (store) => store.delete(key));
  },
  getAutosave() {
    return get(AUTOSAVE);
  },
  async saveAutosave(scenario) {
    const copy = requireScenario(scenario);
    await transact("readwrite", (store) => store.put({ id: AUTOSAVE, scenario: copy }));
  },
  async clearAutosave() {
    await transact("readwrite", (store) => store.delete(AUTOSAVE));
  },
};
