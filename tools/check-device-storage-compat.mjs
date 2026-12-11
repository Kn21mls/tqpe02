import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
if (process.argv.length !== 4) throw new Error('Usage: node tools/check-device-storage-compat.mjs PREVIOUS_CHECKOUT WAVE10_CHECKOUT');
const [oldPath, newPath] = process.argv.slice(2).map(dir => path.resolve(dir));
const sha = dir=>execFileSync('git',['rev-parse','HEAD'],{cwd:dir,encoding:'utf8'}).trim();
assert.equal(sha(oldPath),'fd955128056ec9eaf56187bc4ee006792fed75ed');
assert.equal(sha(newPath),'74b924ff8ea2ec66fe2e017c1053d3e8150c0031');
const load=(dir,file)=>import(pathToFileURL(path.join(dir,file)));
const open=async(dir,name)=>JSON.parse(await fs.readFile(path.join(dir,'dist',name)));
const [oldMap,newMap,oldDraw,newDraw,oldRecord,newRecord,oldKeys,newKeys,three]=await Promise.all([
 open(oldPath,'school-map.json'),open(newPath,'school-map.json'),
 load(oldPath,'chalk-drawings.js'),load(newPath,'chalk-drawings.js'),
 load(oldPath,'basket-record.js'),load(newPath,'basket-record.js'),
 load(oldPath,'key-bindings.js'),load(newPath,'key-bindings.js'),
 load(newPath,'node_modules/three/build/three.module.js'),
]);
assert.equal(oldMap.version,newMap.version);
assert.equal(oldMap.geometry.sha256,newMap.geometry.sha256);
const store=new Map(), storage={
 getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,String(value))
};
const deviceLocal='nis-hoop-challenge-best-ms';
storage.setItem(deviceLocal,'18450');
const material=new three.MeshBasicMaterial();
material.name='chalkboard';
const board=new three.Mesh(new three.BoxGeometry(2,1.2,.025),material);
board.name='device-compat-fixture';
board.updateMatrixWorld(true);
const da=oldDraw.indexChalkBoards([board]), db=newDraw.indexChalkBoards([board]);
const a=oldDraw.createChalkStorage(oldMap.version,da.boards,()=>storage);
const b=newDraw.createChalkStorage(newMap.version,db.boards,()=>storage);
const first={board,points:[new three.Vector3(-.25,.1,.014)]};
const second={board,points:[new three.Vector3(.25,.1,.013)]};
a.save([first],da.signatureOf);
assert.deepEqual(b.load().map(x=>x.points),[[[-.25,.1,.014]]]);
b.save([first,second],db.signatureOf);
assert.deepEqual(a.load().map(x=>x.points),[[[-.25,.1,.014]],[[.25,.1,.013]]]);
const invalid=oldDraw.createChalkStorage('f'.repeat(64),da.boards,()=>storage);
assert.deepEqual(invalid.load(),[]);
assert.equal(a.load().length,2);
const oldBasket=oldRecord.createBasketRecord(()=>storage);
oldBasket.note(3);
const newBasket=newRecord.createBasketRecord(()=>storage);
assert.equal(newBasket.best,3);
newBasket.note(2);
assert.equal(oldRecord.createBasketRecord(()=>storage).best,3);
newBasket.note(4);
assert.equal(oldRecord.createBasketRecord(()=>storage).best,4);
assert.equal(storage.getItem(deviceLocal),'18450');
oldKeys.loadBindings({use:'KeyP',emote:'KeyU'});
newKeys.loadBindings(JSON.parse(JSON.stringify(oldKeys.exportBindings())));
assert.equal(newKeys.resolve('KeyP'),'KeyE');
assert.equal(newKeys.resolve('KeyU'),'KeyB');
oldKeys.loadBindings(JSON.parse(JSON.stringify(newKeys.exportBindings())));
assert.equal(oldKeys.resolve('KeyP'),'KeyE');
assert.equal(oldKeys.resolve('KeyU'),'KeyB');
console.log('fd955128 → 74b924f → fd955128, exact modules on pinned identical map: synthetic chalk strokes restored both ways; mismatched map reads empty without erasing; basketball best 3 preserved and 4 read after rollback; saved control bindings preserved; unrelated new key untouched. Isolated in-memory fixture, not a browser export or public data migration.');
