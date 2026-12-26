import { isPrivateHost, relayLimit } from "../lib/relay.ts";

// Set by fetch, or meaningful only between the browser and this server.
const skipped =
  /^(?:host|connection|content-length|transfer-encoding|keep-alive|upgrade|expect|te|trailer|accept-encoding|proxy-.*)$/i;

// Sends a signed-in user's request to the API they are testing. Callers must
// check the session first. Nothing here is stored or logged.
export async function relay(
  request: Request,
  send: typeof fetch = fetch,
): Promise<Response> {
  let target: URL;
  const headers = new Headers();
  const method = request.headers.get("x-relay-method") ?? "";
  try {
    target = new URL(request.headers.get("x-relay-url") ?? "");
    const list = JSON.parse(
      decodeURIComponent(request.headers.get("x-relay-headers") ?? ""),
    );
    for (const [key, value] of list)
      if (!skipped.test(key)) headers.append(key, value);
    if (!/^(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/.test(method))
      throw Error();
  } catch {
    return new Response(null, { status: 400 });
  }
  if (!/^https?:$/.test(target.protocol) || isPrivateHost(target.hostname))
    return new Response(null, { status: 400 });
  let body: ArrayBuffer | undefined;
  if (method !== "GET" && method !== "HEAD") {
    if (Number(request.headers.get("content-length")) > relayLimit)
      return new Response(null, { status: 413 });
    body = await request.arrayBuffer();
    if (body.byteLength > relayLimit)
      return new Response(null, { status: 413 });
    if (!body.byteLength) body = undefined;
    // The browser adds the form boundary to its own request.
    const type = request.headers.get("content-type");
    if (!headers.has("content-type") && type?.startsWith("multipart/form-data"))
      headers.set("content-type", type);
  }
  let response: Response;
  try {
    // Do not follow redirects, so a token never reaches another address.
    response = await send(target.href, {
      method,
      headers,
      body,
      redirect: "manual",
    });
  } catch {
    return new Response(null, { status: 502 });
  }
  // Plain text keeps a tested page from running on this site. Cookies and other
  // headers from the API are not passed on.
  const reply = new Headers({
    "Content-Type": "text/plain; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "no-store",
    "X-Relay-Status": String(response.status),
    "X-Relay-Type": response.headers.get("content-type") ?? "",
  });
  const location = response.headers.get("location");
  if (location && response.status >= 300 && response.status < 400)
    reply.set("X-Relay-Location", new URL(location, target).href);
  return new Response(response.body, { headers: reply });
}
