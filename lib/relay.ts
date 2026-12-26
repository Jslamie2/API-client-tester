// Requests go through the app's own server, because browsers block replies from
// APIs that do not list this site in their CORS settings.
export const relayPath = "/api/relay";
export const relayLimit = 25 * 1024 * 1024;

// Addresses only this computer or its network can reach.
export function isPrivateHost(hostname: string) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (host.includes(":"))
    return /^(?:::|f[cd]|fe[89ab])/.test(host);
  return (
    !host.includes(".") ||
    /\.(?:localhost|local|internal|lan)$/.test(host) ||
    /^(?:0|10|127|169\.254|192\.168|172\.(?:1[6-9]|2\d|3[01])|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\./.test(
      host,
    )
  );
}

export class RelayError extends Error {}

export async function sendRequest(
  url: string,
  init: { method: string; headers: Headers; body?: BodyInit },
  origin: string,
): Promise<Response> {
  const target = new URL(url);
  // The browser can reach these itself. A hosted server cannot.
  if (target.origin === origin || isPrivateHost(target.hostname))
    return fetch(url, { ...init, redirect: "error" });
  const res = await fetch(relayPath, {
    method: "POST",
    headers: {
      "X-Relay-Url": target.href,
      "X-Relay-Method": init.method,
      "X-Relay-Headers": encodeURIComponent(JSON.stringify([...init.headers])),
    },
    body: init.body,
  });
  const status = Number(res.headers.get("x-relay-status"));
  if (!status) {
    if (res.status === 401)
      throw new RelayError("Your session has ended. Sign in again.");
    if (res.status === 413)
      throw new RelayError("The request body is larger than 25 MB.");
    throw new RelayError(
      "Request failed. The server could not reach this URL. Check the address.",
    );
  }
  const location = res.headers.get("x-relay-location");
  const empty = status === 204 || status === 205 || status === 304;
  return new Response(
    location ? "Redirects to " + location : empty ? null : res.body,
    {
      status,
      headers: { "Content-Type": res.headers.get("x-relay-type") ?? "" },
    },
  );
}
