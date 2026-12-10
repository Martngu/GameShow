// Builds a play-only game pack from the command line: one finished show plus everything needed to
// play it, in one zip. (The same thing is available as the Export button on /templates for admins.)
//
//   npm run build                                   (once, and again after any update to the game)
//   npm run pack -- --show meowney-time --code 1234 --name "Cat Night"
//
// Options
//   --show <id>        the show to pack (its file name in games/ without .json). Required.
//   --name <text>      name used for the folder and zip (default: the show's name)
//   --code <text>      access code for the host page (leave out for no code)
//   --platform <list>  win, mac or all (default) to bundle Node so nothing has to be installed;
//                      none = no bundled Node (the friend must have Node 20+)
//   --out <folder>     where to put it (default: packs/)
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTemplateStore } from '../server/templates.js';
import { buildPack } from './lib/build-pack.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const args = {};
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a.startsWith('--')) args[a.slice(2)] = process.argv[i + 1]?.startsWith('--') || process.argv[i + 1] === undefined ? true : process.argv[++i];
}
const die = (message) => {
  console.error(`\n  ${message}\n`);
  process.exit(1);
};

if (!args.show || args.show === true) die('Say which show to pack: npm run pack -- --show <id>   (ids are the file names in games/)');
const show = await createTemplateStore(path.join(root, 'games')).get(String(args.show)).catch(() => null);
if (!show) die(`No show called "${args.show}" in games/.`);
const out = path.resolve(root, args.out && args.out !== true ? args.out : 'packs');
const platforms = String(args.platform ?? 'all') === 'all' ? ['win', 'mac'] : String(args.platform) === 'none' ? [] : String(args.platform).split(',');

try {
  const result = await buildPack({
    root,
    show,
    name: args.name && args.name !== true ? String(args.name) : show.name,
    code: args.code && args.code !== true ? String(args.code) : '',
    platforms,
    outDir: out,
    cacheDir: path.join(out, '.cache'),
    log: (line) => console.log(`  ${line}`),
  });
  console.log(`\n  Done: ${result.zipPath}\n  ${result.files} files, ${(result.bytes / 1048576).toFixed(1)} MB. Give friends this one zip.\n`);
} catch (error) {
  die(error.message);
}
