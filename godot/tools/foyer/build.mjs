import {build} from 'esbuild';
import {readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const here = name => new URL(name,import.meta.url);
const target = process.argv[2];
const original = await readFile(target,'utf8');
const config = JSON.parse(original.match(/const GODOT_CONFIG\s*=\s*(\{[^\n]+\});/u)?.[1] ?? 'null');
if (!config?.fileSizes?.['index.pck'] || config.executable!=='index' || !/GODOT_THREADS_ENABLED\s*=\s*false/.test(original))
  throw new Error('Expected the pinned single-thread Godot Web export');
const js = await build({entryPoints:[fileURLToPath(here('entrance.js'))],bundle:true,minify:true,format:'iife',target:'es2021',write:false,
  define:{NIS_GODOT_CONFIG:JSON.stringify(config)}});
const license = await readFile(here('../../../node_modules/animejs/LICENSE.md'),'utf8');
const script = '/*! Anime.js\n'+license+'*/\n'+js.outputFiles[0].text;
const still = (await readFile(here('../../../dist/night-corridor-800.webp'))).toString('base64');
const shell = (await readFile(here('index.html'),'utf8'))
  .replace('<!--LOBBY_STILL-->',()=>still).replace('/*NIS_FOYER*/',()=>script.replace(/<\/script/gi,'<\\/script'));
await writeFile(target,shell);
