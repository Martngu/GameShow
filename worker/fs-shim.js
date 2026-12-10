// wrangler aliases "node:fs" to this file for the Worker build. Call setVfs() once before using any store.
let active = null;
export const setVfs = (vfs) => {
  active = vfs;
};
const need = () => {
  if (!active) throw new Error('fs-shim: setVfs() was not called yet');
  return active;
};
const pass = (group) => new Proxy({}, { get: (_, name) => (...args) => need()[group][name](...args) });
export const promises = pass('promises');
const sync = pass('sync');
export const readFileSync = (...a) => sync.readFileSync(...a);
export const writeFileSync = (...a) => sync.writeFileSync(...a);
export const renameSync = (...a) => sync.renameSync(...a);
export const existsSync = (...a) => sync.existsSync(...a);
export const mkdirSync = (...a) => sync.mkdirSync(...a);
export const readdirSync = (...a) => sync.readdirSync(...a);
export const cpSync = () => undefined; // seeding is done another way on Cloudflare
export default { promises, readFileSync, writeFileSync, renameSync, existsSync, mkdirSync, readdirSync, cpSync };
