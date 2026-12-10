// Runs one export in its OWN process, so the website keeps answering while the zip is built.
// Started by server/index.js with child_process.fork; talks back with process.send.
//   parent -> child: { root, show, name, code, platforms, outDir, cacheDir }
//   child -> parent: { log } while working, then { done: { zipPath, bytes } } or { error }
import os from 'node:os';
import { buildPack } from './build-pack.mjs';

try {
  os.setPriority(0, 19); // lowest CPU priority: the website and the game always come first
} catch {
  /* not allowed here: carry on at normal priority */
}

process.once('message', async (job) => {
  try {
    const result = await buildPack({ ...job, log: (line) => process.send({ log: line }) });
    process.send({ done: { zipPath: result.zipPath, bytes: result.bytes } }, () => process.exit(0));
  } catch (error) {
    process.send({ error: error?.message || 'The export failed.' }, () => process.exit(1));
  }
});
