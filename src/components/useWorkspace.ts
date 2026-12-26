import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { idbGet, idbSet } from "./shared";
import type { Draft } from "../../lib/client";
import {
  rememberDevice,
  withOwnDevice,
  withoutDevice,
} from "../../lib/deviceId";
import { mergeWorkspace, withIds, type Snapshot } from "../../lib/merge";

type Remote = Snapshot & { revision: number };
type Pending = Snapshot & {
  version?: number;
  pending?: boolean;
  base?: Snapshot;
};
// The database holds the workspace everyone shares. The browser only keeps
// edits that have not been saved yet, and removes them once they are.
const unsaved = "dw-unsaved";
const oldCopy = "dw-client";
const savedEvent = "dw-saved";
const endpoint = "/api/workspace";
const pollMs = 3000;
const empty: Snapshot = { env: "", imports: [], paths: [] };
const pick = ({ env, imports, paths }: Snapshot): Snapshot => ({
  env,
  imports,
  paths: paths ?? [],
});
const fromServer = (remote: Remote): Snapshot => ({
  ...pick(remote),
  env: withOwnDevice(remote.env),
});

class SignedOut extends Error {}
async function call(init: RequestInit = {}) {
  const response = await fetch(endpoint, {
    cache: "no-store",
    ...init,
    headers: {
      "X-Workspace-Version": "2",
      "Content-Type": "application/json",
      ...init.headers,
    },
  });
  if (response.status === 401) {
    location.replace("/");
    throw new SignedOut();
  }
  return response;
}

export function useWorkspace(legacyEnvironment: string) {
  const [env, setEnv] = useState("");
  const [imports, setRows] = useState<Draft[]>([]);
  const [paths, setPaths] = useState<string[]>([]);
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState("Loading…");
  const [externalChange, markExternal] = useState(0);
  const setImports = useCallback(
    (next: Draft[] | ((rows: Draft[]) => Draft[])) =>
      setRows((rows) =>
        withIds(typeof next === "function" ? next(rows) : next),
      ),
    [],
  );
  // What this tab shows, and the saved version it is based on.
  const shown = useRef<Snapshot>(empty);
  const base = useRef<Snapshot>(empty);
  const revision = useRef(0);
  const dirty = useRef(false);
  const saving = useRef(false);
  const timer = useRef(0);

  function show(next: Snapshot) {
    const changed =
      JSON.stringify(next.imports) !== JSON.stringify(shown.current.imports);
    shown.current = next;
    setEnv(next.env);
    setRows(next.imports);
    setPaths(next.paths ?? []);
    if (changed) markExternal((n) => n + 1);
  }
  function keepUnsaved() {
    return idbSet(unsaved, { ...shown.current, base: base.current }).catch(
      () => {},
    );
  }

  async function save() {
    if (saving.current || !dirty.current) return;
    saving.current = true;
    clearTimeout(timer.current);
    try {
      while (dirty.current) {
        const current = shown.current;
        const response = await call({
          method: "PUT",
          body: JSON.stringify({
            ...current,
            env: withoutDevice(current.env),
            revision: revision.current,
          }),
        });
        if (response.status === 409) {
          // Someone else saved first. Combine both and save the result.
          const latest = await call();
          const remote: Remote | null = latest.ok ? await latest.json() : null;
          if (!remote) throw Error();
          const next = fromServer(remote);
          const merged = mergeWorkspace(base.current, shown.current, next);
          revision.current = remote.revision;
          base.current = next;
          show(merged);
          dirty.current = JSON.stringify(merged) !== JSON.stringify(next);
          if (dirty.current) void keepUnsaved();
          continue;
        }
        if (response.status === 413) {
          setStatus("Too large to save. Remove some data.");
          return;
        }
        if (!response.ok) throw Error();
        revision.current++;
        base.current = current;
        dirty.current = shown.current !== current;
      }
      await idbSet(unsaved, null).catch(() => {});
      // An edit made during that step still needs its own copy.
      if (dirty.current) void keepUnsaved();
      else setStatus("Saved to SQLite");
      try {
        // Tell other tabs in this browser to refresh now.
        localStorage.setItem(savedEvent, String(Date.now()));
      } catch {}
    } catch (error) {
      if (!(error instanceof SignedOut)) setStatus("Not saved yet. Retrying…");
    } finally {
      saving.current = false;
      if (dirty.current) schedule(pollMs);
    }
  }
  function schedule(delay: number) {
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void save(), delay);
  }

  useEffect(() => {
    let active = true;
    let retry = 0;
    async function load() {
      const response = await call();
      if (!response.ok) throw Error();
      const remote: Remote | null = await response.json();
      const pending: Pending | null = await idbGet(unsaved).catch(() => null);
      const old: Pending | null = await idbGet(oldCopy).catch(() => null);
      if (!active) return;
      const saved = remote ? fromServer(remote) : empty;
      let view = saved;
      if (pending) view = mergeWorkspace(pending.base, pick(pending), view);
      // Earlier versions kept a full copy here. Only unsaved edits matter now.
      if (old?.pending)
        view = mergeWorkspace(
          undefined,
          {
            ...pick(old),
            env: !old.version && old.env === legacyEnvironment ? "" : old.env,
          },
          view,
        );
      view = {
        ...view,
        env: withOwnDevice(view.env),
        imports: withIds(view.imports),
      };
      revision.current = remote?.revision ?? 0;
      base.current = saved;
      shown.current = view;
      setEnv(view.env);
      setRows(view.imports);
      setPaths(view.paths ?? []);
      dirty.current = JSON.stringify(view) !== JSON.stringify(saved);
      setReady(true);
      if (dirty.current) {
        setStatus("Saving…");
        await keepUnsaved();
        void save();
      } else {
        setStatus("SQLite");
        if (pending) void idbSet(unsaved, null).catch(() => {});
      }
      if (old) {
        if (old.pending) await idbSet(oldCopy + "-old", old).catch(() => {});
        await idbSet(oldCopy, null).catch(() => {});
      }
    }
    function start() {
      load().catch((error) => {
        if (!active || error instanceof SignedOut) return;
        setStatus("Cannot reach the database. Retrying…");
        retry = window.setTimeout(start, pollMs);
      });
    }
    start();
    return () => {
      active = false;
      clearTimeout(retry);
    };
  }, [legacyEnvironment]);

  // Pick up changes made by other people.
  useEffect(() => {
    if (!ready) return;
    let checking = false;
    let failed = false;
    async function refresh() {
      if (checking || document.hidden || dirty.current || saving.current)
        return;
      checking = true;
      const known = revision.current;
      try {
        const response = await call({
          headers: { "X-Revision": String(known) },
        });
        if (!response.ok) throw Error();
        const remote: Remote | null =
          response.status === 204 ? null : await response.json();
        // Skip the reply if an edit started while it was on the way.
        if (dirty.current || saving.current || revision.current !== known)
          return;
        if (remote) {
          const next = fromServer(remote);
          revision.current = remote.revision;
          base.current = next;
          show(next);
        }
        if (remote || failed) setStatus("Saved to SQLite");
        failed = false;
      } catch (error) {
        if (error instanceof SignedOut) return;
        failed = true;
        setStatus("Cannot reach the database. Retrying…");
      } finally {
        checking = false;
      }
    }
    const now = () => void refresh();
    const onStorage = (event: StorageEvent) => {
      if (event.key === savedEvent) now();
    };
    const interval = setInterval(now, pollMs);
    window.addEventListener("focus", now);
    window.addEventListener("storage", onStorage);
    document.addEventListener("visibilitychange", now);
    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", now);
      window.removeEventListener("storage", onStorage);
      document.removeEventListener("visibilitychange", now);
    };
  }, [ready]);

  useLayoutEffect(() => {
    if (!ready) return;
    const last = shown.current;
    if (last.env === env && last.imports === imports && last.paths === paths)
      return;
    rememberDevice(last.env, env);
    shown.current = { env, imports, paths };
    dirty.current = true;
    setStatus("Saving…");
    void keepUnsaved();
    schedule(last.imports.length === imports.length ? 160 : 0);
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
