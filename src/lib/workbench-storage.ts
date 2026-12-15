import type { ToolInput, ToolReport } from "@/lib/local-workbench";

export type SavedWorkbenchRun = {
  id: string;
  slug: string;
  createdAt: string;
  input: ToolInput;
  report: ToolReport;
};

const DB_NAME = "ml-inspector-workbench";
const STORE = "runs";

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open local storage."));
  });
}

function transaction<T>(
  db: IDBDatabase,
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    tx.onerror = () => reject(tx.error ?? new Error("Local storage failed."));
    const request = action(tx.objectStore(STORE));
    let result: T;
    request.onsuccess = () => {
      result = request.result;
    };
    tx.oncomplete = () => resolve(result);
  }).finally(() => db.close());
}

export async function listSavedRuns(slug: string): Promise<SavedWorkbenchRun[]> {
  const db = await openDatabase();
  const runs = await transaction<SavedWorkbenchRun[]>(db, "readonly", (store) => store.getAll());
  return runs
    .filter((run) => run.slug === slug)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 30);
}

export async function saveRun(slug: string, input: ToolInput, report: ToolReport): Promise<void> {
  const db = await openDatabase();
  const run: SavedWorkbenchRun = {
    id: crypto.randomUUID(),
    slug,
    createdAt: new Date().toISOString(),
    input: { ...input },
    report,
  };
  await transaction<IDBValidKey>(db, "readwrite", (store) => store.put(run));
}

export async function deleteRun(id: string): Promise<void> {
  const db = await openDatabase();
  await transaction<undefined>(db, "readwrite", (store) => store.delete(id));
}
