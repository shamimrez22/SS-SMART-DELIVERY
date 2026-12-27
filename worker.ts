import { onRequest } from './functions/api/[[path]].ts';

interface WorkerEnv {
  ASSETS: { fetch: (request: Request) => Promise<Response> };
  DB?: unknown;
  IMAGES?: unknown;
  [key: string]: unknown;
}

const jsonError = (message: string, status: number) =>
  new Response(JSON.stringify({ error: message }), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    const isApi = url.pathname === '/api' || url.pathname.startsWith('/api/');

    if (isApi) {
      // Prevent confusing 500s while the account's D1/R2 resources are not yet bound.
      if (!env.DB) return jsonError('CLOUDFLARE_D1_BINDING_NOT_CONFIGURED', 503);
      if (url.pathname.startsWith('/api/media/') && !env.IMAGES) {
        return jsonError('CLOUDFLARE_R2_BINDING_NOT_CONFIGURED', 503);
      }

      const path = url.pathname.replace(/^\/api\/?/, '').split('/').filter(Boolean);
      return onRequest({
        request,
        env: env as never,
        params: { path },
      });
    }

    return env.ASSETS.fetch(request);
  },
};
