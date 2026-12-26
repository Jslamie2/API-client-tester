import { useLayoutEffect, useEffect, useRef, useState } from "react";
import { idbGet, idbSet } from "./shared";
import type { Draft } from "../../lib/client";

type Snapshot = { env: string; imports: Draft[]; paths?: string[] };
type Stored = Snapshot & {
  version?: number;
  revision?: number;
  pending?: boolean;
};
const storage = "dw-client";
const endpoint = "/api/workspace";
const headers = (key: string) => ({
  "X-Workspace": key,
  "Content-Type": "application/json",
});

export function useWorkspace(legacyEnvironment: string) {
  const [env, setEnv] = useState("");
  const [imports, setImports] = useState<Draft[]>([]);
  const [paths, setPaths] = useState<string[]>([]);
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState("Loading…");
  const [externalChange, markExternal] = useState(0);
  const dirty = useRef(false);
  const key = useRef("");
  const revision = useRef(0);
  const previous = useRef<Snapshot | null>(null);
  const queue = useRef(Promise.resolve());
  useEffect(() => {
    let active = true;
    async function load() {
      const id = localStorage.getItem("dw-workspace") || crypto.randomUUID();
      localStorage.setItem("dw-workspace", id);
      key.current = id;
      const local: Stored | undefined = await idbGet(storage).catch(
        () => undefined,
      );
      let remote: Stored | null = null;
      let online = false;
      try {
        const response = await fetch(endpoint, {
          headers: headers(id),
          cache: "no-store",
        });
        if (response.status === 401) {
          location.replace("/");
          return;
        }
        if (response.ok) {
          remote = await response.json();
          online = true;
        }
      } catch {}
      if (!active) return;
      // A reload can interrupt the local acknowledgement of a committed write.
      const acknowledged =
        local?.pending &&
        remote &&
        remote.env === local.env &&
        JSON.stringify(remote.paths ?? []) ===
          JSON.stringify(local.paths ?? []) &&
        JSON.stringify(remote.imports) === JSON.stringify(local.imports);
      const saved = local?.pending && !acknowledged ? local : (remote ?? local);
      if (acknowledged)
        void idbSet(storage, { ...remote, version: 3, pending: false }).catch(
          () => {},
        );
      if (saved) {
        const snapshot = {
          env:
            !saved.version && !remote && saved.env === legacyEnvironment
              ? ""
              : saved.env,
          imports: saved.imports,
          paths: saved.paths ?? [],
        };
        setPaths(snapshot.paths);
        setEnv(snapshot.env);
        setImports(snapshot.imports);
        revision.current = remote
          ? (saved.revision ?? 0)
          : online
            ? 0
            : (saved.revision ?? 0);
        if (saved === remote || !online) previous.current = snapshot;
      } else previous.current = { env: "", imports: [] };
      setStatus(online ? "SQLite" : "SQLite unavailable");
      setReady(true);
    }
    load().catch(() => {
      if (active) {
        setStatus("Storage unavailable");
        setReady(true);
      }
    });
    return () => {
      active = false;
    };
  }, [legacyEnvironment]);

  // Notify other tester and documentation tabs only after SQLite acknowledges
  // a snapshot. Read the browser cache, keeping credentials out of events.
  useEffect(() => {
    if (!ready) return;
    let active = true;
    async function sync(event: StorageEvent) {
      if (event.key !== "dw-revision" || dirty.current) return;
      const next: Stored | undefined = await idbGet(storage).catch(
        () => undefined,
      );
      if (
        !active ||
        dirty.current ||
        !next ||
        next.pending ||
        !next.revision ||
        next.revision <= revision.current
      )
        return;
      const snapshot = {
        env: next.env,
        imports: next.imports,
        paths: next.paths ?? [],
      };
      revision.current = next.revision;
      previous.current = snapshot;
      setEnv(snapshot.env);
      setImports(snapshot.imports);
      setPaths(snapshot.paths);
      markExternal((n) => n + 1);
      setStatus("Saved to SQLite");
    }
    window.addEventListener("storage", sync);
    return () => {
      active = false;
      window.removeEventListener("storage", sync);
    };
  }, [ready]);

  useLayoutEffect(() => {
    if (!ready || !key.current) return;
    const last = previous.current;
    if (
      last &&
      last.env === env &&
      (last.paths === paths || (!last.paths?.length && !paths.length)) &&
      (last.imports === imports || (!imports.length && !last.imports.length))
    )
      return;
    const current = { env, imports, paths };
    previous.current = current;
    const snapshot = { ...current, version: 3 };
    dirty.current = true;
    setStatus("Saving…");
    // Keep the existing browser cache for reloads during a write or server downtime.
    const cached = idbSet(storage, {
      ...snapshot,
      revision: revision.current,
      pending: true,
    }).then(
      () => true,
      () => false,
    );
    const timer = setTimeout(
      () => {
        queue.current = queue.current.then(async () => {
          const local = await cached;
          try {
            const response = await fetch(endpoint, {
              method: "PUT",
              headers: headers(key.current),
              body: JSON.stringify({ ...snapshot, revision: revision.current }),
            });
            if (response.status === 401) {
              location.replace("/");
              return;
            }
            if (response.status === 409) {
              setStatus("Newer changes in another tab. Reload to sync.");
              await idbSet(storage, { ...snapshot, pending: false }).catch(
                () => {},
              );
              return;
            }
            if (!response.ok) throw Error();
            revision.current++;
            // Newer edits may be waiting. Give their browser copy the new revision
            // so a reload can still save them.
            await idbSet(storage, {
              ...(previous.current ?? current),
              version: 3,
              revision: revision.current,
              pending: previous.current !== current,
            }).catch(() => {});
            if (previous.current === current) {
              dirty.current = false;
              setStatus("Saved to SQLite");
              try {
                localStorage.setItem("dw-revision", String(revision.current));
              } catch {}
            }
          } catch {
            setStatus(local ? "Saved in browser only" : "Save failed");
          }
        });
      },
      last && last.imports.length === imports.length ? 160 : 0,
    );
    return () => clearTimeout(timer);
  }, [env, imports, paths, ready]);
  return {
    env,
    setEnv,
    imports,
    setImports,
    paths,
    setPaths,
    ready,
    status,
    externalChange,
  };
}
