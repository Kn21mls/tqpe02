import {execFileSync} from 'node:child_process';
import {lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile} from 'node:fs/promises';
import {dirname, join, posix, relative, resolve, sep} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {build} from 'esbuild';

const root = fileURLToPath(new URL('../', import.meta.url));
const dist = join(root, 'dist');
const output = '_build';
const target = join(dist, output);
const prefix = 'dist/' + output + '/';
const pages = {'index.html': 'app.js', 'mod.html': 'mod.js', 'ui-kit.html': 'ui-kit.js', 'welcome.html': 'landing.js'};

function outputName(path) {
  path = path.replaceAll('\\', '/');
  if (!path.startsWith(prefix)) throw new Error('Bundle output escapes its generated directory: ' + path);
  return path.slice(prefix.length);
}

export function checkReferences(html, files, imports) {
  for (const [page, entry] of Object.entries(pages)) {
    const scripts = html[page].matchAll(/<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi);
    const local = Array.from(scripts, ([, url]) => url).filter(url => !/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(url));
    if (local.length !== 1 || local[0] !== output + '/' + entry || !files.has(entry)) {
      throw new Error(page + ' must load its generated entry: ' + output + '/' + entry);
    }
  }
  for (const [from, dependency] of imports) {
    if (!files.has(dependency)) throw new Error('Missing bundle import ' + dependency + ' from ' + from);
  }
}

export function checkFiles(expected, actual) {
  for (const [name, bytes] of expected) {
    if (!actual.has(name) || !bytes.equals(actual.get(name))) {
      throw new Error('Missing or stale generated bundle: ' + name + '. Run npm run build.');
    }
  }
  for (const name of actual.keys()) {
    if (!expected.has(name)) throw new Error('Unexpected generated file: ' + name + '. Run npm run build.');
  }
}

function buildIdentity() {
  try {
    const git = (...args) => execFileSync('git', args, {cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']}).trim();
    const sha = git('rev-parse', '--verify', 'HEAD');
    const dirty = Boolean(git('status', '--porcelain', '--untracked-files=normal'));
    return /^[a-f0-9]{40,64}$/.test(sha) ? {sha, dirty} : null;
  } catch {
    // A source tarball is not evidence of a Git revision.
    return null;
  }
}

export async function compileSiteBundles(identity = buildIdentity()) {
  const common = {absWorkingDir: root, bundle: true, format: 'esm', legalComments: 'eof',
    minify: true, outdir: target, write: false, metafile: true,
    define: {NIS_RC07: 'false', NIS_BUILD_IDENTITY: JSON.stringify(identity)}};
  const bundles = await Promise.all([
    build({...common, entryPoints: ['app.js', 'mod.js'], external: ['./room-qr.js'],
      splitting: true, chunkNames: 'chunks/[name]-[hash]'}),
    build({...common, entryPoints: ['ui-kit.js', 'room-qr.js', 'landing.js']}),
  ]);
  const files = new Map(), imports = [];
  for (const {outputFiles, metafile} of bundles) {
    for (const file of outputFiles) {
      const name = outputName(relative(root, file.path).split(sep).join('/'));
      if (files.has(name)) throw new Error('Duplicate generated bundle: ' + name);
      files.set(name, Buffer.from(file.contents));
    }
    for (const [path, details] of Object.entries(metafile.outputs)) {
      const from = outputName(path);
      for (const dep of details.imports) {
        if (dep.external && !dep.path.startsWith('./')) throw new Error('Unresolved bundle import: ' + dep.path);
        imports.push([from, dep.external ? posix.normalize(posix.join(posix.dirname(from), dep.path)) : outputName(dep.path)]);
      }
    }
  }
  const html = Object.fromEntries(await Promise.all(Object.keys(pages).map(async page =>
    [page, await readFile(join(dist, page), 'utf8')])));
  checkReferences(html, files, imports);
  return files;
}

async function readTree(directory, base = '', contents = true) {
  const files = new Map();
  for (const item of await readdir(directory, {withFileTypes: true})) {
    const name = base + item.name, path = join(directory, item.name);
    if (item.isDirectory()) {
      for (const [key, bytes] of await readTree(path, name + '/', contents)) files.set(key, bytes);
    } else if (item.isFile()) files.set(name, contents ? await readFile(path) : null);
    else throw new Error('Unexpected non-file in generated output: ' + name);
  }
  return files;
}

async function ensureDirectory(directory) {
  await mkdir(directory, {recursive: true});
  if (!(await lstat(directory)).isDirectory()) throw new Error('Generated path is not a directory: ' + directory);
}

export async function buildSite() {
  const files = await compileSiteBundles();
  const staging = await mkdtemp(join(dist, '.nis-build-'));
  try {
    for (const [name, bytes] of files) {
      const path = join(staging, name);
      await mkdir(dirname(path), {recursive: true});
      await writeFile(path, bytes);
    }
    await ensureDirectory(target);
    // Publish dependencies (including chunks and the QR module) before entries.
    // Replacing a file by rename lets a serving local process keep its open file.
    const entries = new Set(Object.values(pages));
    const ordered = [...files.keys()].sort((a, b) => Number(entries.has(a)) - Number(entries.has(b)));
    for (const name of ordered) {
      const path = join(target, name);
      await ensureDirectory(dirname(path));
      await rename(join(staging, name), path);
    }
    for (const name of (await readTree(target, '', false)).keys()) {
      if (!files.has(name)) await rm(join(target, name), {force: true});
    }
  } finally {
    await rm(staging, {recursive: true, force: true});
  }
  console.log('Built ' + files.size + ' browser bundles in dist/' + output + '.');
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  if (process.argv[2] === '--check') {
    const expected = await compileSiteBundles();
    let actual;
    try { actual = await readTree(target); }
    catch (error) {
      if (error.code === 'ENOENT') throw new Error('Generated site is missing. Run npm run build.', {cause: error});
      throw error;
    }
    checkFiles(expected, actual);
    console.log('Verified fresh, reproducible browser bundles and entry references.');
  } else if (!process.argv[2]) await buildSite();
  else throw new Error('Usage: node tools/build-site.mjs [--check]');
}
