// Lets plain Node run the console's lib/ modules in tests: the '@/' alias, imports without a .js ending, and
// lib/ files treated as ES modules (Next.js does all three when it builds the app).
const ROOT = new URL('../', import.meta.url);
const LIB = new URL('lib/', ROOT).href;

export async function resolve(specifier, context, next) {
  const spec = specifier.startsWith('@/') ? new URL(specifier.slice(2), ROOT).href : specifier;
  try {
    return await next(spec, context);
  } catch (e) {
    if ((spec.startsWith('.') || spec.startsWith('file:')) && !spec.endsWith('.js')) return next(`${spec}.js`, context);
    throw e;
  }
}

export async function load(url, context, next) {
  if (url.startsWith(LIB) && url.endsWith('.js')) {
    const r = await next(url, { ...context, format: 'module' });
    return { ...r, format: 'module' };
  }
  return next(url, context);
}
