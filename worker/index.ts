import handler from "vinext/server/fetch-handler";
import { MEDIA_PATH, serveMedia } from "../lib/media-serve";
import { runWithConnectorBinding } from "../lib/connector-context";
import type { ConnectorBinding } from "../lib/connector-contract.mjs";
import { renewSession } from "../lib/auth-core";

const worker = {
  fetch(request: Request, env: Cloudflare.Env, ctx: ExecutionContext<{ CONNECTORS?: ConnectorBinding }>) {
    // Store photos skip the website framework entirely: straight from the edge cache or R2.
    if ((request.method === "GET" || request.method === "HEAD") && MEDIA_PATH.test(new URL(request.url).pathname)) {
      return serveMedia(request, (env as unknown as { BUCKET?: Parameters<typeof serveMedia>[1] }).BUCKET, p => ctx.waitUntil(p));
    }
    let binding = ctx.props?.CONNECTORS;
    // Local preview emulates the same request-scoped capability. This branch and
    // the auxiliary service binding are absent from production builds.
    if (import.meta.env.DEV && !binding && env.CONNECTORS) {
      const preview = env.CONNECTORS;
      const expiresAt = Date.now() + 60_000;
      binding = {
        async getContext() {
          if (Date.now() >= expiresAt) return { status: "request_context_expired" };
          return preview.getContext?.() ?? { status: "binding_unavailable" };
        },
        async invoke(connectorId, actionName, args) {
          if (Date.now() >= expiresAt) {
            return { status: "request_context_expired", message: "This request has expired. Please try again." };
          }
          return preview.invoke(connectorId, actionName, args);
        },
      };
    }
    return runWithConnectorBinding(binding, async () => {
      let response = await handler.fetch(request, env, ctx);
      // Keep signed-in customers signed in: the shop loads /api/store on every visit, so renew there.
      if (request.method === "GET" && new URL(request.url).pathname === "/api/store" && response.ok) {
        try {
          const renewed = await renewSession(env as unknown as Parameters<typeof renewSession>[0], request.headers.get("cookie"));
          if (renewed) { const headers = new Headers(response.headers); headers.append("Set-Cookie", renewed); response = new Response(response.body, { status: response.status, statusText: response.statusText, headers }); }
        } catch { /* renewal is best-effort; the session itself is unchanged */ }
      }
      if (response.headers.get("Content-Type")?.includes("text/html")) {
        const headers = new Headers(response.headers);
        headers.set("Cache-Control", "private, no-store, max-age=0");
        headers.set("CDN-Cache-Control", "no-store");
        headers.set("Cloudflare-CDN-Cache-Control", "no-store");
        return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
      }
      return response;
    });
  },
};

export default worker;
