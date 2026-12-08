export interface Env {
  ASSETS: Fetcher;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    let assetUrl = url;
    if (!path.includes(".") && !path.endsWith("/")) {
      assetUrl = new URL(path + "/", url.origin);
    }
    const res = await env.ASSETS.fetch(new Request(assetUrl, request));
    const headers = new Headers(res.headers);
    headers.set("Access-Control-Allow-Origin", "*");
    headers.delete("X-Frame-Options");
    headers.set("Content-Security-Policy", "frame-ancestors *");
    if (path.endsWith(".webp")) {
      headers.set("Cache-Control", "public, max-age=86400");
    } else if (path.endsWith("world.json")) {
      headers.set("Cache-Control", "public, max-age=60");
    }
    return new Response(res.body, { status: res.status, headers });
  },
};
