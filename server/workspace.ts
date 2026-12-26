import { mergeWorkspace, withIds, type Snapshot } from "../lib/merge.ts";
import { activeSession, database, sessionId } from "./database.ts";

// Everyone who can sign in shares one workspace.
const shared = "shared";

async function allowed(request: Request) {
  // Pages from before the shared workspace must reload before they can save.
  return (
    request.headers.get("x-workspace-version") === "2" &&
    !!(await activeSession(sessionId(request)))
  );
}

// Workspaces used to belong to one browser each. Combine them, starting with
// the most edited, and keep every original under an "old:" ID.
async function combineOldWorkspaces() {
  const db = database();
  for (;;) {
    const old = await db.get(
      "SELECT id, payload FROM workspaces WHERE id<>? AND id NOT LIKE 'old:%' ORDER BY revision DESC LIMIT 1",
      shared,
    );
    if (!old) return;
    const row = await db.get(
      "SELECT revision, payload FROM workspaces WHERE id=?",
      shared,
    );
    const add: Snapshot = JSON.parse(String(old.payload));
    const current: Snapshot = row
      ? JSON.parse(String(row.payload))
      : { env: "", imports: [], paths: [] };
    const merged = mergeWorkspace(undefined, add, current);
    // Values already in the shared workspace are kept.
    merged.env = mergeWorkspace(undefined, current, add).env;
    merged.imports = withIds(merged.imports);
    const payload = JSON.stringify(merged);
    if (Buffer.byteLength(payload) <= db.maxWorkspaceBytes) {
      const saved = row
        ? await db.run(
            "UPDATE workspaces SET payload=?, revision=revision+1 WHERE id=? AND revision=?",
            payload,
            shared,
            Number(row.revision),
          )
        : await db.run(
            "INSERT OR IGNORE INTO workspaces(id,revision,payload) VALUES (?,1,?)",
            shared,
            payload,
          );
      if (!saved) continue;
    } else console.warn("An old workspace was too large to combine.");
    await db.run(
      "UPDATE workspaces SET id=? WHERE id=?",
      "old:" + String(old.id),
      String(old.id),
    );
  }
}

export async function GET(request: Request) {
  if (!(await allowed(request))) return new Response(null, { status: 401 });
  await combineOldWorkspaces();
  const known = Number(request.headers.get("x-revision"));
  if (
    known &&
    (await database().get(
      "SELECT 1 FROM workspaces WHERE id=? AND revision=?",
      shared,
      known,
    ))
  )
    return new Response(null, { status: 204 });
  const row = await database().get(
    "SELECT revision, payload FROM workspaces WHERE id=?",
    shared,
  );
  return Response.json(
    row ? { revision: row.revision, ...JSON.parse(String(row.payload)) } : null,
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
export async function PUT(request: Request) {
  if (!(await allowed(request))) return new Response(null, { status: 401 });
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    return new Response(null, { status: 400 });
  const limit = database().maxWorkspaceBytes;
  if (Number(request.headers.get("content-length")) > limit)
    return new Response(null, { status: 413 });
  const raw = await request.text();
  if (Buffer.byteLength(raw) > limit)
    return new Response(null, { status: 413 });
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    return new Response(null, { status: 400 });
  }
  if (
    typeof data?.env !== "string" ||
    !Array.isArray(data.imports) ||
    !Number.isSafeInteger(data.revision) ||
    data.revision < 0
  )
    return new Response(null, { status: 400 });
  const { env, imports, revision } = data;
  const paths = data.paths ?? [];
  if (!Array.isArray(paths) || !paths.every((p) => typeof p === "string"))
    return new Response(null, { status: 400 });
  const payload = JSON.stringify({ env, imports, paths });
  // Reject stale tabs instead of silently overwriting newer edits.
  const db = database();
  const changes =
    revision === 0
      ? await db.run(
          "INSERT OR IGNORE INTO workspaces(id,revision,payload) VALUES (?,1,?)",
          shared,
          payload,
        )
      : await db.run(
          "UPDATE workspaces SET payload=?, revision=revision+1 WHERE id=? AND revision=?",
          payload,
          shared,
          revision,
        );
  return new Response(null, { status: changes ? 204 : 409 });
}
