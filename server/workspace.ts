import { database, sessionId, activeSession } from "./database.ts";
// Keep the random workspace key out of URLs and access logs.
function workspace(request: Request) {
  const key = request.headers.get("x-workspace");
  return key && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(key)
    ? key
    : null;
}
export async function GET(request: Request) {
  if (!(await activeSession(sessionId(request))))
    return new Response(null, { status: 401 });
  const key = workspace(request);
  if (!key) return new Response(null, { status: 400 });
  const row = await database().get(
    "SELECT revision, payload FROM workspaces WHERE id=?",
    key,
  );
  return Response.json(
    row ? { revision: row.revision, ...JSON.parse(String(row.payload)) } : null,
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
export async function PUT(request: Request) {
  if (!(await activeSession(sessionId(request))))
    return new Response(null, { status: 401 });
  const key = workspace(request);
  if (
    !key ||
    !request.headers.get("content-type")?.startsWith("application/json")
  )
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
          key,
          payload,
        )
      : await db.run(
          "UPDATE workspaces SET payload=?, revision=revision+1 WHERE id=? AND revision=?",
          payload,
          key,
          revision,
        );
  return new Response(null, { status: changes ? 204 : 409 });
}
