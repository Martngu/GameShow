// Builds a play-only game pack: one finished show plus everything needed to play it, in one zip.
// Used by `npm run pack` (scripts/make-pack.mjs) and by the Export button on /templates (server).
//
// buildPack({ root, show, name, code, platforms, outDir, cacheDir, log }) -> { zipPath, folderName, files, bytes }
//   root       the app folder (has dist/, server/, public/, package.json)
//   show       the show object to pack
//   name       name used for the folder and zip (default: the show's name)
//   code       optional access code for the host page
//   platforms  ['win', 'mac'] (default) | [] for none (the friend then needs Node 20+)
//   outDir     where the zip goes; a temporary staging folder is created inside it and removed
//   cacheDir   where downloaded Node programs are kept between exports
import { cpSync, createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync, copyFileSync, chmodSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import path from 'node:path';
import { listFiles, writeZip } from './zip.mjs';

export const NODE_VERSION = '22.12.0';

export class PackError extends Error {}

const RUNTIMES = {
  win: [{ dir: 'win', file: `node-v${NODE_VERSION}-win-x64.zip`, inner: `node-v${NODE_VERSION}-win-x64/node.exe`, exe: 'node.exe' }],
  mac: [
    { dir: 'mac-arm64', file: `node-v${NODE_VERSION}-darwin-arm64.tar.gz`, inner: `node-v${NODE_VERSION}-darwin-arm64/bin/node`, exe: 'node' },
    { dir: 'mac-x64', file: `node-v${NODE_VERSION}-darwin-x64.tar.gz`, inner: `node-v${NODE_VERSION}-darwin-x64/bin/node`, exe: 'node' },
  ],
};

export const slugOf = (name) => String(name).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'game';

/**
 * The packages the server needs at run time (dependencies of dependencies included), found by
 * walking package.json files inside node_modules. Returns top-level package names, or null if
 * something is missing (then the caller falls back to `npm ci`).
 */
export function productionModules(root) {
  const modules = path.join(root, 'node_modules');
  const readPkg = (dir) => {
    try {
      return JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'));
    } catch {
      return null;
    }
  };
  const top = new Set();
  const seen = new Set();
  const visit = (name, fromDir, optional) => {
    const nested = path.join(fromDir, 'node_modules', name);
    const dir = existsSync(path.join(nested, 'package.json')) ? nested : path.join(modules, name);
    if (seen.has(dir)) return true;
    const pkg = readPkg(dir);
    if (!pkg) return optional;
    seen.add(dir);
    if (dir === path.join(modules, name)) top.add(name);
    for (const dep of Object.keys(pkg.dependencies ?? {})) if (!visit(dep, dir, false)) return false;
    for (const dep of Object.keys(pkg.optionalDependencies ?? {})) visit(dep, dir, true);
    return true;
  };
  const rootPkg = readPkg(root);
  if (!rootPkg) return null;
  for (const dep of Object.keys(rootPkg.dependencies ?? {})) if (!visit(dep, root, false)) return null;
  return [...top].sort();
}

export async function buildPack({ root, show, name, code = '', platforms = ['win', 'mac'], outDir, cacheDir, log = () => {} }) {
  if (!show) throw new PackError('There is no show to pack.');
  if (!existsSync(path.join(root, 'dist', 'index.html'))) throw new PackError('There is no build yet. Run "npm run build" first.');
  for (const p of platforms) if (!RUNTIMES[p]) throw new PackError(`Unknown platform "${p}". Use win, mac, all or none.`);

  name = String(name || show.name || 'Game').slice(0, 80);
  const accessCode = String(code ?? '').slice(0, 40);
  const folderName = `meowney-money-${slugOf(name)}`;
  const out = path.resolve(outDir);
  const cache = path.resolve(cacheDir ?? path.join(out, '.cache'));
  const stage = path.join(out, `.stage-${folderName}-${process.pid}-${Date.now().toString(36)}`);
  const stageApp = path.join(stage, folderName);
  mkdirSync(stageApp, { recursive: true });
  mkdirSync(cache, { recursive: true });

  try {
    log(`Packing "${show.name}" as ${folderName}`);

    // 1. The app itself: the current build and the server.
    cpSync(path.join(root, 'dist'), path.join(stageApp, 'dist'), { recursive: true });
    cpSync(path.join(root, 'server'), path.join(stageApp, 'server'), { recursive: true });
    for (const dir of ['audio']) if (existsSync(path.join(root, 'public', dir))) cpSync(path.join(root, 'public', dir), path.join(stageApp, 'public', dir), { recursive: true });
    mkdirSync(path.join(stageApp, 'public', 'uploads'), { recursive: true });
    const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
    writeFileSync(path.join(stageApp, 'package.json'), JSON.stringify({ name: folderName, version: pkg.version, private: true, type: 'module', dependencies: pkg.dependencies }, null, 2));
    const modules = productionModules(root);
    if (modules) {
      log('Copying the packages the server needs...');
      mkdirSync(path.join(stageApp, 'node_modules'), { recursive: true });
      for (const m of modules) cpSync(path.join(root, 'node_modules', m), path.join(stageApp, 'node_modules', m), { recursive: true });
    } else {
      log('Installing the few packages the server needs (needs internet once)...');
      copyFileSync(path.join(root, 'package-lock.json'), path.join(stageApp, 'package-lock.json'));
      execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['ci', '--omit=dev', '--no-audit', '--no-fund'], { cwd: stageApp, stdio: 'ignore', shell: process.platform === 'win32' });
    }

    // 2. The show, and the pictures it uses.
    const json = JSON.stringify(show);
    const used = [...new Set([...json.matchAll(/\/uploads\/([A-Za-z0-9._-]+)/g)].map((m) => m[1]))];
    let missing = 0;
    for (const file of used) {
      const from = path.join(root, 'public', 'uploads', file);
      if (existsSync(from)) copyFileSync(from, path.join(stageApp, 'public', 'uploads', file));
      else missing++;
    }
    writeFileSync(path.join(stageApp, 'pack.json'), JSON.stringify({ name, accessCode, builtWith: pkg.version, show }, null, 1));
    log(`${used.length - missing} picture(s) included${missing ? `, ${missing} missing from public/uploads` : ''}.`);

    // 3. Node, so the friend installs nothing. Downloaded once, checked against nodejs.org's checksums.
    let sums = null;
    const runtimeFiles = [];
    const renameOrCopy = (from, to) => {
      try {
        renameSync(from, to);
      } catch {
        copyFileSync(from, to); // different disks
      }
    };
    const fetchRuntime = async (item) => {
      const archive = path.join(cache, item.file);
      if (!existsSync(archive)) {
        log(`Downloading ${item.file} (first time only)...`);
        const base = `https://nodejs.org/dist/v${NODE_VERSION}`;
        try {
          sums ??= await (await fetch(`${base}/SHASUMS256.txt`)).text();
          const response = await fetch(`${base}/${item.file}`);
          if (!response.ok) throw new PackError(`Could not download ${item.file} (${response.status}).`);
          await pipeline(Readable.fromWeb(response.body), createWriteStream(`${archive}.part`));
        } catch (error) {
          rmSync(`${archive}.part`, { force: true });
          throw error instanceof PackError ? error : new PackError(`Could not download ${item.file}: this computer cannot reach nodejs.org.`);
        }
        const want = sums.split('\n').find((l) => l.endsWith(item.file))?.split(/\s+/)[0];
        const got = createHash('sha256').update(readFileSync(`${archive}.part`)).digest('hex');
        if (!want || want !== got) {
          rmSync(`${archive}.part`, { force: true });
          throw new PackError(`The downloaded ${item.file} did not match its checksum. Try again.`);
        }
        renameSync(`${archive}.part`, archive);
      }
      // The program itself is unpacked ONCE and kept in the cache, so later exports skip the slow
      // unpacking and the zip reads it straight from there (no copy into the staging folder).
      const cached = path.join(cache, `node-v${NODE_VERSION}-${item.dir}-${item.exe}`);
      if (existsSync(cached)) {
        runtimeFiles.push({ name: `${folderName}/runtime/${item.dir}/${item.exe}`, file: cached });
        return;
      }
      const work = path.join(stage, `x-${item.dir}`);
      mkdirSync(work, { recursive: true });
      // Only the one file we need is pulled out of the archive.
      const attempts = item.file.endsWith('.zip')
        ? [['tar', ['-xf', archive, '-C', work, item.inner]], ['unzip', ['-q', archive, item.inner, '-d', work]]]
        : [['tar', ['-xzf', archive, '-C', work, item.inner]]];
      let done = false;
      for (const [cmd, a] of attempts) {
        try {
          execFileSync(cmd, a, { stdio: 'ignore' });
          done = existsSync(path.join(work, item.inner));
          if (done) break;
        } catch {
          /* try the next tool */
        }
      }
      if (!done) throw new PackError(`Could not unpack ${item.file}. Install "tar" or "unzip" and try again.`);
      renameOrCopy(path.join(work, item.inner), `${cached}.part`);
      chmodSync(`${cached}.part`, 0o755);
      renameSync(`${cached}.part`, cached);
      rmSync(work, { recursive: true, force: true });
      runtimeFiles.push({ name: `${folderName}/runtime/${item.dir}/${item.exe}`, file: cached });
    };
    for (const p of platforms) for (const item of RUNTIMES[p]) await fetchRuntime(item);

    // 4. Start scripts and the guide.
    const crlf = (text) => text.replace(/\r?\n/g, '\r\n');
    writeFileSync(path.join(stageApp, 'Start Meowney Money.bat'), crlf(`@echo off
title Meowney Money
cd /d "%~dp0"
set OPEN_BROWSER=1
if exist "runtime\\win\\node.exe" (
  "runtime\\win\\node.exe" server\\index.js
) else (
  where node >nul 2>nul || (echo Node.js was not found. Install it from https://nodejs.org and start again. & pause & exit /b 1)
  node server\\index.js
)
pause
`));
    writeFileSync(path.join(stageApp, 'Start Meowney Money.command'), `#!/bin/bash
cd "$(dirname "$0")"
export OPEN_BROWSER=1
xattr -dr com.apple.quarantine . 2>/dev/null
if [ "$(uname -m)" = "arm64" ]; then N=runtime/mac-arm64/node; else N=runtime/mac-x64/node; fi
if [ ! -x "$N" ]; then
  N=$(command -v node) || { echo "Node.js was not found. Install it from https://nodejs.org and start again."; read -r; exit 1; }
fi
"$N" server/index.js
echo; echo "The game stopped. Press Return to close."; read -r
`);
    writeFileSync(path.join(stageApp, 'READ ME FIRST.txt'), crlf(guideText(name, Boolean(accessCode))));

    // 5. Zip it, keeping the scripts and Node runnable on Mac.
    const exec = (n) => (n.endsWith('.command') || n.startsWith(`${folderName}/runtime/`) || n.endsWith('.bat') ? 0o755 : 0o644);
    mkdirSync(out, { recursive: true });
    const zipPath = path.join(out, `${folderName}.zip`);
    const result = writeZip(zipPath, [...listFiles(stageApp, folderName), ...runtimeFiles], exec);
    return { zipPath, folderName, files: result.files, bytes: result.bytes };
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

export function guideText(name, hasCode) {
  return `MEOWNEY MONEY - ${name}
=====================================================

This is a play-only copy of the game. You do not need to install anything,
create an account or be online (apart from the phones joining over Wi-Fi).
Nothing in it can be edited: it only plays the show.

WHAT YOU NEED
- One computer to be the HOST (Windows or Mac), ideally connected to a TV or beamer.
- Everybody's phone, on the SAME Wi-Fi as that computer.


-----------------------------------------------------
WINDOWS
-----------------------------------------------------
1. Right-click the zip file and choose "Extract All..." and then "Extract".
   Do NOT start the game from inside the zip: extract it first.
2. Open the extracted folder and double-click "Start Meowney Money.bat".
3. If Windows says "Windows protected your PC": click "More info", then "Run anyway".
4. If Windows asks about the firewall: tick "Private networks" and click "Allow access".
   Phones cannot join without this.
5. A black window opens (leave it open: it IS the game) and your browser opens the host page.
6. To stop: close the black window.


-----------------------------------------------------
MAC
-----------------------------------------------------
1. Double-click the zip file to unzip it.
2. Open the unzipped folder. The first time, RIGHT-CLICK (or Control-click)
   "Start Meowney Money.command", choose "Open", then click "Open" again in the box.
   (A normal double-click can be blocked the first time. After that, double-click works.)
3. If a box asks whether "Terminal" may access files or the network, click "Allow" or "OK".
4. A Terminal window opens (leave it open: it IS the game) and your browser opens the host page.
5. To stop: press Control+C in that window, or close it.


-----------------------------------------------------
PLAYING
-----------------------------------------------------
1. The host page opens in your browser${hasCode ? ' and asks for the access code you were given' : ''}.
2. Press "Open big screen" and drag that window to the TV or beamer.
3. The big screen shows an address (looks like 192.168.1.20:3000/play) and a 4-digit room code.
4. Everyone opens that address on their phone and types the room code.


-----------------------------------------------------
IF SOMETHING GOES WRONG
-----------------------------------------------------
- Phones cannot open the address: the Wi-Fi may stop devices from seeing each other
  (guest, hotel or school Wi-Fi do this). Use a home network, or switch on the
  computer's hotspot and have everyone join that Wi-Fi.
- Windows: the firewall is blocking it. Open Windows Security > Firewall & network protection >
  "Allow an app through firewall", and allow "Meowney Money" / node.exe on Private networks.
- "Port 3000 is busy": the game is already running in another window. Close it and try again.
- The host page did not open: type  http://localhost:3000/host  in your browser.
`;
}
