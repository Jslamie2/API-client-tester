// IndexedDB tiny wrapper
function idb() {
  return new Promise<IDBDatabase>((res, rej) => {
    const r = indexedDB.open("dashwisely-tester", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("kv");
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
export async function idbGet(k: string) {
  const db = await idb();
  return new Promise<any>((res, rej) => {
    db.onversionchange = () => db.close();
    const q = db.transaction("kv").objectStore("kv").get(k);
    db.close();
    q.onsuccess = () => res(q.result);
    q.onerror = () => rej(q.error);
  });
}
export async function idbSet(k: string, v: any) {
  const db = await idb();
  return new Promise<void>((res, rej) => {
    db.onversionchange = () => db.close();
    const tx = db.transaction("kv", "readwrite");
    tx.objectStore("kv").put(v, k);
    db.close();
    tx.oncomplete = () => res();
    tx.onabort = () => rej(tx.error);
  });
}

export function Card({ title, icon, children, right }: any) {
  return (
    <section className="rounded-2xl border border-zinc-200 bg-white p-2 sm:rounded-3xl sm:p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
      <div className="mb-2 flex flex-wrap gap-1 px-1 sm:mb-4 sm:gap-2 sm:px-0 items-center justify-between">
        <h2 className="flex items-center gap-2 text-sm font-bold sm:text-base">
          {icon}
          {title}
        </h2>
        {right}
      </div>
      {children}
    </section>
  );
}
export function Btn({ children, onClick, disabled, variant = "primary" }: any) {
  const cls =
    variant === "primary"
      ? "bg-[#7f1d3a] text-white hover:bg-[#65162e]"
      : variant === "green"
        ? "bg-green-600 text-white"
        : variant === "ghost"
          ? "bg-zinc-100 dark:bg-zinc-800"
          : "bg-blue-600 text-white";
  return (
    <button
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold disabled:opacity-40 ${cls}`}
    >
      {children}
    </button>
  );
}
