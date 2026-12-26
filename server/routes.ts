import * as session from "./session.ts";
import * as workspace from "./workspace.ts";

type Handler = (request: Request) => Response | Promise<Response>;
const routes: Record<string, Partial<Record<string, Handler>>> = {
  "/api/session": { ...session },
  "/api/workspace": { ...workspace },
};

// Shared by the Node.js server and the Cloudflare Worker.
export async function handleApi(request: Request): Promise<Response> {
  const { pathname } = new URL(request.url);
  const route = Object.hasOwn(routes, pathname) ? routes[pathname] : undefined;
  if (!route) return new Response(null, { status: 404 });
  const handler = Object.hasOwn(route, request.method)
    ? route[request.method]
    : undefined;
  return handler ? handler(request) : new Response(null, { status: 405 });
}
