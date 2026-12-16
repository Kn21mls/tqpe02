// Exact local asset transport/retention, not browser or route acceptance.
// Before this check: NIS_GEOMETRY_PILOT=1 npm run build
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Texture,Vector3,Raycaster} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {acceleratedRaycast,computeBoundsTree} from 'three-mesh-bvh';
import {validateSchoolMap} from '../school-map.js';
import {createStreamingPlan} from '../streaming-plan.js';
import {openGeometryPilot} from '../geometry-stream.js';
const folder=fileURLToPath(new URL('../dist/room-305',import.meta.url));
const read=rel=>readFile(join(folder,rel));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const map=validateSchoolMap(JSON.parse(await read('school-map.json')));
const pin=map.geometry.sha256.slice(0,16);
const index=JSON.parse(await read('maps/geometry-v2-'+pin+'.json'));
const parent=JSON.parse(await read('maps/stream-v1-'+pin+'.json'));
let firstDetail, corruptCount=0, corruptUntil=3, corruptIndex=false, hold=false, held;
let requestList=[];
const server=createServer(async (req,res)=>{
 const rel=new URL(req.url,'http://127.0.0.1').pathname.slice(1);
 assert.ok(resolve(folder,rel).startsWith(folder+'/'));
 requestList.push(rel);
 let bytes=await read(rel);
 if(rel.includes('/geo-zone-')){
   firstDetail ||= rel;
   if (rel===firstDetail && corruptCount<corruptUntil) {
     corruptCount++;
     bytes=Buffer.from(bytes);
     bytes[bytes.length-99]^=0xff;
   }
   if(hold){
     held={rel,res,closed:false};
     res.once('close',()=>{held.closed=true;});
     return;
   }
 }
 if(corruptIndex&&rel.startsWith('maps/geometry-v2-')){
   bytes=Buffer.from(bytes);
   bytes[20]^=0x01;
 }
 res.writeHead(200,{'Content-Length':bytes.length});
 res.end(bytes);
});
server.listen(0,'127.0.0.1');
await once(server,'listening');
const origin='http://127.0.0.1:'+server.address().port;
const nativeFetch=globalThis.fetch;
globalThis.fetch=(rel,opts)=>{
 const url=new URL(rel,origin);
 assert.equal(url.origin,origin);
 return nativeFetch(url,opts);
};
let stream, controller;
const renderer={getContext:()=>({isContextLost:()=>false})};
const reasons=[];
const warn=console.warn;
console.warn=(...items)=>reasons.push(items.map(x=>x?.message??String(x)).join(' '));
async function stack(){
 return createStreamingPlan(map,map.defaultSpawnId,{
   signal:new AbortController().signal,
   async prepareGeometry(io){
     const on=await openGeometryPilot(io,{renderer,invalidate(){},async nextUpload(){ }});
     controller=on.controller;
     return on.core;
   }
 });
}
try {
 stream=await stack();
 assert.equal(hash(Buffer.from(stream.core)),index.core.sha256);
 const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
 loader.register(()=>({name:'NoGPUTextures',loadTexture:async()=>new Texture()}));
 const gltf=await loader.parseAsync(stream.core,'');
 const keys=new Set(index.zones.flatMap(z=>z.targets.map(t=>t.mesh+':'+t.primitive)));
 const originals=[];
 gltf.scene.updateMatrixWorld(true);
 gltf.scene.traverse(mesh=>{
   const ref=gltf.parser.associations.get(mesh);
   if(!mesh.isMesh||!keys.has(ref?.meshes+':'+ref?.primitives))return;
   mesh.matrixAutoUpdate=false;
   mesh.geometry.boundsTree=computeBoundsTree.call(mesh.geometry);
   mesh.raycast=acceleratedRaycast;
   originals.push(mesh);
 });
 assert.equal(originals.length,6);
 const pick=originals[0];
 const ray = new Raycaster();
 const p = pick.geometry.attributes.position;
 const idx=pick.geometry.index;
 let before;
 for(let i=0;i<64&&!before;i+=3){
   const a=new Vector3().fromBufferAttribute(p,idx.getX(i));
   const b=new Vector3().fromBufferAttribute(p,idx.getX(i+1)),c=new Vector3().fromBufferAttribute(p,idx.getX(i+2));
   const dir=b.clone().sub(a).cross(c.clone().sub(a)).normalize();
   const start=a.add(b).add(c).multiplyScalar(1/3).addScaledVector(dir,.18);
   ray.set(start,dir.negate());ray.far=.4;
   before=ray.intersectObject(pick,false)[0];
 }
 assert.ok(before);
 controller.bind(gltf);
 controller.start();
 const spawn=new Vector3().fromArray(map.spawns.find(s=>s.id===map.defaultSpawnId).position);
 const stopped={x:0,z:0};
 await controller.tick(0,spawn,stopped,true,10);
 assert.equal(corruptCount,3);
 assert.equal(controller.stats().residentCount,0);
 assert.ok(reasons.some(r=>r.includes('School asset hash mismatch')));
 // Keep a synthetic monotonic clock; actual loopback HTTP, digest checks and
 // glTF mesh decoding are exercised. No browser frame or motion claim.
 await controller.tick(12001,spawn,stopped,true,10);
 assert.equal(controller.stats().residentCount,1);
 const retry=controller.stats();
 assert.ok(retry.residentBytes>0 && retry.residentBytes<=4_500_000);
 assert.equal(ray.intersectObject(pick,false)[0].distance,before.distance);
 hold=true;
 const loading=controller.tick(12002,spawn,stopped,true,10);
 assert.ok(loading);
 for(let i=0;!held&&i<200;i++)await new Promise(r=>setTimeout(r,10));
 assert.ok(held);
 controller.suspend();
 await loading;
 assert.equal(controller.stats().inFlight,null);
 assert.equal(controller.stats().residentCount,1);
 const far=spawn.clone().add(new Vector3(0,18,0));
 controller.tick(13000,far,stopped,true,10);
 controller.tick(15201,far,stopped,true,10);
 assert.equal(controller.stats().residentBytes,0);

 // Exhaust both jobs for the same real sector. Waiting in place must not
 // re-request a broken asset; walking out to a different spawn and back may.
 hold=false;
 corruptUntil=9;
 const sector=index.zones.find(z=>z.url===firstDetail).id;
 const detailRequests=()=>requestList.filter(url=>url===firstDetail).length;
 await controller.tick(16000,spawn,stopped,true,10);
 await controller.tick(28001,spawn,stopped,true,10);
 assert.equal(corruptCount,9);
 const exhausted=detailRequests();
 await controller.tick(52000,spawn,stopped,true,10);
 assert.equal(detailRequests(),exhausted);
 assert.ok(!controller.stats().native.includes(sector));
 const gallery=new Vector3().fromArray(map.spawns.find(s=>s.id==='glass-gallery').position);
 await controller.tick(53000,gallery,stopped,true,10);
 await controller.tick(55201,gallery,stopped,true,10);
 assert.equal(detailRequests(),exhausted);
 await controller.tick(55202,spawn,stopped,true,10);
 assert.equal(detailRequests(),exhausted+1);
 assert.ok(controller.stats().native.includes(sector));
 assert.equal(ray.intersectObject(pick,false)[0].distance,before.distance);
 controller.dispose();
 stream.dispose();
 assert.ok(originals.every(o=>o.visible));
 const after=ray.intersectObject(pick,false)[0];
 assert.equal(after.distance,before.distance);
 assert.equal(after.object,before.object);
 corruptIndex=true;
 requestList=[];
 stream=await stack();
 assert.equal(hash(Buffer.from(stream.core)),parent.core.sha256,'invalid optional index retains texture-only V1 core');
 assert.equal(requestList.filter(x=>x.includes('/geo-')).length,0,'no duplicate candidate geometry download on index mismatch');
 assert.equal(requestList.filter(x=>x.includes(parent.core.url+'.part')).length,parent.core.parts.length);
 stream.dispose();
 console.log(JSON.stringify({test:'exact RC07 Node loopback, real HTTP and glTF; no browser claim',
   invalidChunkResponses:corruptCount,bufferBytesAfterRetry:retry.residentBytes,
   exhaustedJobsStayQuiet:true,recoveredAfterSectorReturn:true,
   abortKeptPriorPackage:true,restoredProxies:true,identicalAuthoritativeRay:true,
   corruptedOptionalIndexFellBack:true,fallbackDownloadedOneCore:true},null,2));
} finally {
 console.warn=warn;
 globalThis.fetch=nativeFetch;
 server.closeAllConnections();
 server.close();
}
