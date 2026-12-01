import { api, token } from "./api";

export type LocalBill = {
  idempotencyKey: string;
  body: Record<string, unknown>;
  status: "waiting" | "failed";
  error?: string;
  createdAt: string;
  amountPaise: number;
  title: string;
  docType: string;
};

function openDb() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("mybill", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("queue", { keyPath: "idempotencyKey" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function run<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>) {
  return openDb().then((db) => new Promise<T>((resolve, reject) => {
    const tx = db.transaction("queue", mode);
    const request = fn(tx.objectStore("queue"));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }));
}

export function isForcedOffline() {
  return localStorage.getItem("mybill_offline") === "1" || (typeof navigator !== "undefined" && !navigator.onLine);
}

export function setForcedOffline(value: boolean) {
  localStorage.setItem("mybill_offline", value ? "1" : "0");
}

export async function queueBill(bill: LocalBill) {
  await run("readwrite", (store) => store.put(bill));
}

export async function localBills() {
  return (await run<LocalBill[]>("readonly", (store) => store.getAll())) || [];
}

export async function retryBill(key: string) {
  const bill = await run<LocalBill | undefined>("readonly", (store) => store.get(key));
  if (!bill) return;
  bill.status = "waiting";
  bill.error = undefined;
  await queueBill(bill);
}

async function removeBill(key: string) {
  await run("readwrite", (store) => store.delete(key));
}

export async function flushQueue() {
  if (isForcedOffline() || !token()) return [];
  const bills = await localBills();
  const waiting = bills.filter((bill) => bill.status === "waiting" || bill.status === "failed");
  if (!waiting.length) return [];
  try {
    const result = await api<{ results: { idempotencyKey: string; error?: string; document?: unknown }[] }>("/api/sync", {
      method: "POST",
      body: JSON.stringify({ documents: waiting.map((bill) => bill.body) }),
    });
    for (const item of result.results) {
      if (item.document) await removeBill(item.idempotencyKey);
      else {
        const bill = waiting.find((entry) => entry.idempotencyKey === item.idempotencyKey);
        if (bill) {
          bill.status = "failed";
          bill.error = item.error;
          await queueBill(bill);
        }
        await api("/api/sync", { method: "POST", body: JSON.stringify({ documents: [] }) }).catch(() => undefined);
      }
    }
    return result.results;
  } catch {
    for (const bill of waiting) {
      bill.status = "failed";
      bill.error = "sync_failed";
      await queueBill(bill);
    }
    return [];
  }
}
