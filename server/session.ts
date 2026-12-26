import {
  activeSession,
  hasAllowedUsers,
  recordActivity,
  issueSession,
  ownerForLogin,
  startSetup,
  finishSetup,
  cookieName,
  lifetime,
  revoke,
  sessionId,
} from "./database.ts";

function result(request: Request, id: string) {
  const secure =
    new URL(request.url).protocol === "https:" ||
    request.headers.get("x-forwarded-proto") === "https";
  return new Response(null, {
    status: 204,
    headers: {
      "Cache-Control": "no-store",
      "Set-Cookie": `${cookieName}=${id}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${id ? lifetime : 0}${secure ? "; Secure" : ""}`,
    },
  });
}

export async function GET(request: Request) {
  const timing = await activeSession(sessionId(request));
  return timing
    ? Response.json(timing, { headers: { "Cache-Control": "no-store" } })
    : new Response(null, { status: 401 });
}
export async function POST(request: Request) {
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    return new Response(null, { status: 415 });
  // Tell a missing setting apart from a wrong username.
  if (!hasAllowedUsers()) return new Response(null, { status: 503 });
  const body = await request.json().catch(() => null);
  const username =
    typeof body?.username === "string" ? body.username.trim() : "";
  if (body?.confirmed === true && typeof body.setupId === "string") {
    const id = await finishSetup(body.setupId);
    if (!id) return new Response(null, { status: 409 });
    await revoke(sessionId(request));
    return result(request, id);
  }
  if (username && username.length <= 256) {
    const owner = await ownerForLogin(username);
    if (owner) {
      await revoke(sessionId(request));
      return result(request, await issueSession(owner));
    }
    const setup = await startSetup(username);
    if (setup) {
      await revoke(sessionId(request));
      return Response.json(setup, {
        status: 202,
        headers: { "Cache-Control": "no-store" },
      });
    }
  }
  return new Response(null, { status: 403 });
}
export async function PATCH(request: Request) {
  const expires = Number(request.headers.get("x-session-expiry"));
  const delay = Number(request.headers.get("x-activity-age"));
  if (!Number.isSafeInteger(delay) || delay < 0 || !expires)
    return new Response(null, { status: 400 });
  return new Response(null, {
    status: (await recordActivity(sessionId(request), expires, delay))
      ? 204 : 401,
  });
}
export async function DELETE(request: Request) {
  const expiry = request.headers.get("x-session-expiry");
  const session = await activeSession(sessionId(request));
  if (expiry && session && session.expires !== Number(expiry))
    return new Response(null, { status: 409 });
  await revoke(sessionId(request));
  return result(request, "");
}
