// Test helper: makes `node:fs` resolve to the Worker's file-system shim, the way wrangler's "alias" does on Cloudflare.
import { register } from 'node:module';
const hooks = `
export async function resolve(specifier, context, next) {
  if (specifier === 'node:fs' && !context.parentURL?.endsWith('/worker/fs-shim.js')) return { url: ${JSON.stringify(new URL('../../worker/fs-shim.js', import.meta.url).href)}, shortCircuit: true };
  return next(specifier, context);
}`;
register(`data:text/javascript,${encodeURIComponent(hooks)}`);
