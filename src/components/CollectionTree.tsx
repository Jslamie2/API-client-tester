import { useEffect, useState, type ReactNode } from "react";
import { ChevronRight, Folder, FolderOpen, Plus, Trash2 } from "lucide-react";

type Branch = {
  path: string;
  requests: number[];
  children: Map<string, Branch>;
};

function buildTree(groups: Map<string, number[]>) {
  const roots = new Map<string, Branch>();
  for (const [folder, requests] of groups) {
    let siblings = roots;
    let path = "";
    for (const name of folder.split(" / ")) {
      path = path ? path + " / " + name : name;
      let branch = siblings.get(name);
      if (!branch) {
        branch = { path, requests: [], children: new Map() };
        siblings.set(name, branch);
      }
      if (path === folder) branch.requests = requests;
      siblings = branch.children;
    }
  }
  return roots;
}

const storageKey = "dw-collapsed-folders";

export function CollectionTree({
  groups,
  search,
  renderRequest,
  add,
  remove,
  busy,
}: {
  groups: Map<string, number[]>;
  add: (path: string) => void;
  remove: (path: string) => void;
  busy: boolean;
  search: string;
  renderRequest: (index: number) => ReactNode;
}) {
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const [searchClosed, setSearchClosed] = useState<Set<string>>(new Set());
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
      if (Array.isArray(saved)) setClosed(new Set(saved));
    } catch {}
  }, []);
  useEffect(() => setSearchClosed(new Set()), [search]);

  // Search expands matching paths without changing the normal sidebar.
  const collapsed = search ? searchClosed : closed;
  function toggle(path: string) {
    const next = new Set(collapsed);
    if (next.has(path)) next.delete(path);
    else next.add(path);
    if (search) return setSearchClosed(next);
    setClosed(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify([...next]));
    } catch {}
  }

  function renderBranches(branches: Map<string, Branch>, depth = 0): ReactNode {
    return [...branches].map(([name, branch]) => {
      const expanded = !collapsed.has(branch.path);
      const Icon = expanded ? FolderOpen : Folder;
      return (
        <div key={branch.path}>
          <div className="flex items-center">
            <h3 className="min-w-0 flex-1">
              <button
                type="button"
                aria-expanded={expanded}
                onClick={() => toggle(branch.path)}
                className="flex w-full items-center gap-1.5 rounded-lg px-1 py-2 text-left text-sm font-semibold hover:bg-zinc-200 focus-visible:outline-blue-500 dark:hover:bg-zinc-800"
              >
                <ChevronRight
                  size={15}
                  className={
                    "shrink-0 transition-transform " +
                    (expanded ? "rotate-90" : "")
                  }
                />
                <Icon
                  size={16}
                  className="shrink-0 text-blue-600 dark:text-blue-400"
                />
                <span className="min-w-0">{name}</span>
              </button>
            </h3>
            <button
              disabled={busy}
              aria-label={"Add endpoint to " + branch.path}
              title="Add endpoint"
              className="rounded p-1.5 text-blue-600 hover:bg-blue-100 dark:text-blue-400 dark:hover:bg-blue-950"
              onClick={() => {
                if (!expanded) toggle(branch.path);
                add(branch.path);
              }}
            >
              <Plus size={16} />
            </button>
            <button
              disabled={busy}
              aria-label={"Delete collection " + branch.path}
              title="Delete collection or folder"
              className="rounded p-1.5 text-zinc-500 hover:bg-rose-100 hover:text-rose-700"
              onClick={() => remove(branch.path)}
            >
              <Trash2 size={15} />
            </button>
          </div>
          {expanded && (
            <div
              className={
                depth < 3
                  ? "ml-2 border-l border-zinc-200 pl-1 dark:border-zinc-800"
                  : ""
              }
            >
              {!branch.requests.length && !branch.children.size && (
                <p className="py-2 text-xs text-zinc-500">No endpoints</p>
              )}
              {branch.requests.map(renderRequest)}
              {renderBranches(branch.children, depth + 1)}
            </div>
          )}
        </div>
      );
    });
  }
  return <>{renderBranches(buildTree(groups))}</>;
}
