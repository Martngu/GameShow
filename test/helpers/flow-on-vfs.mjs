// Runs the full flow with node:fs aliased to the in-memory file system (started by test/app.test.js as a child process).
import { createVfs } from '../../worker/vfs.js';
import { setVfs } from '../../worker/fs-shim.js';
const vfs = createVfs();
setVfs(vfs);
const { runFlow } = await import('./flow.mjs');
console.log(await runFlow({ baseDir: '' }));
console.log(`files kept: ${[...vfs.files.keys()].filter((k) => k.endsWith('.json')).length}`);
process.exit(0);
