import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

// Dimensions below are in millimetres. +Z faces the user. Both views
// share button, lens, fingertip and wrist anchors.
function outline(w,h,r) {
  const s = new T.Shape(), x=w/2, y=h/2;
  s.moveTo(-x+r,-y);
  s.lineTo(x-r,-y); s.quadraticCurveTo(x,-y,x,-y+r);
  s.lineTo(x,y-r); s.quadraticCurveTo(x,y,x-r,y);
  s.lineTo(-x+r,y); s.quadraticCurveTo(-x,y,-x,y-r);
  s.lineTo(-x,-y+r); s.quadraticCurveTo(-x,-y,-x+r,-y);
  return s;
}

function slab(w,h,r,d) {
  const bevel = Math.min(.85,d*.35);
  return new T.ExtrudeGeometry(outline(w,h,r), {depth:d-2*bevel, curveSegments:3,
    bevelSize:bevel, bevelThickness:bevel, bevelSegments:1}).translate(0,0,-d/2+bevel);
}

// Tapered elliptical rings around a joint path. Keep a continuous normal
// around the bend so the distal phalanges wrap over the edge of the case.
function loft(path) {
  const verts=[], indices=[], n=12;
  const points=path.map(([x,y,z])=>new T.Vector3(x,y,z));
  let axis = new T.Vector3(0,0,1);
  points.forEach((p,i)=>{
    const t=new T.Vector3().subVectors(points[Math.min(i+1,path.length-1)],points[Math.max(i-1,0)]).normalize();
    if (Math.abs(t.dot(axis))>.98) axis.set(0,1,0);
    const u=new T.Vector3().crossVectors(t,axis).normalize();
    axis.crossVectors(u,t).normalize();
    for(let j=0;j<n;j++) {
      const a=j*2*Math.PI/n, k=i*n+j, next=i*n+(j+1)%n;
      verts.push(...p.clone().addScaledVector(axis,Math.cos(a)*(path[i][4]??path[i][3]))
        .addScaledVector(u,Math.sin(a)*path[i][3]).toArray());
      if(i) indices.push(k-n,next-n,k,k,next-n,next);
    }
  });
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(verts,3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

export function createCamcorderModel(screen) {
  const root=new T.Group(), objects=new T.Group();
  root.name='Operators • VHS-C 02';
  root.add(objects);
  objects.scale.setScalar(.001);
  const staticParts=new Map();
  const finish=(color,shininess=20)=>new T.MeshPhongMaterial({color,shininess});
  const metal=finish(0x54585b,75), shell=finish(0x24272b), glass=finish(0x080a10,100);
  const skin=finish(0xb77b5e,9), nail=finish(0xd9a48b), cuff=finish(0xbab7ad), sleeve=finish(0x192339);
  skin.specular.set(0x100907);
  const led=new T.MeshBasicMaterial({color:0x4c2926,toneMapped:false});
  const worldScreen=screen ? null : finish(0x121723,55);
  function part(g,mat,x=0,y=0,z=0,parent=objects) {
    g.translate(x,y,z);
    if(!staticParts.has(parent)) staticParts.set(parent,new Map());
    const batch=staticParts.get(parent);
    if(!batch.has(mat)) batch.set(mat,[]);
    const geo=g.index ? g.toNonIndexed() : g;
    if (geo !== g) g.dispose();
    geo.deleteAttribute('uv');
    batch.get(mat).push(geo);
  }
  function disc(radius,x,y,z,mat,depth=1) {
    part(new T.CylinderGeometry(radius,radius,depth,24).rotateX(Math.PI/2),mat,x,y,z);
  }
  // VHS-C mechanism, lens barrel and flip-out monitor. The remote crew
  // sees the glass, microphone, woven hand strap and the live tally lamp.
  const alloy=finish(0x969998,48), rubber=finish(0x141618,5);
  const amber=finish(0xdc7e37), oxide=finish(0x862c26,42);
  const lens=finish(0x214756,110);
  const box=(w,h,d,x,y,z,m)=>part(new T.BoxGeometry(w,h,d),m,x,y,z);
  const body=(w,h,r,d,x,y,z,m)=>part(slab(w,h,r,d),m,x,y,z);
  const ring=(r,t,x,y,z,m)=>part(new T.TorusGeometry(r,t,6,30),m,x,y,z);
  body(75,87,9,125,74,0,-61,shell);
  body(73,47,8,56,74,22,-112,metal);
  body(68,81,7,4,74,0,2,metal);
  body(63,78,5,4,74,-.5,4,shell);
  // Cassette door, sprung latch and recessed vents.
  body(43,56,3,4,68,-7,7,rubber);
  body(40,52,2.5,3,68,-7,9,shell);
  for(let i=0;i<6;i++) box(32,1.45,1.2,68,-28+i*3,11,rubber);
  box(36,1,1,68,14,11,alloy);
  box(11,1,1.2,80,14,11,amber);
  for(const y of [32,-30]) {
    disc(2.7,99,y,6,rubber,1.5);
    disc(1.7,99,y,7,metal);
    box(2.5,.45,.3,99,y,7.5,rubber);
  }
  for(const [i,m] of [metal,alloy,metal].entries()) body(8,3,1,2,98,-14-5*i,7,m);
  // Red mechanical REC switch and fluted AE dial.
  disc(10,98,6,7,rubber,3);
  disc(8.5,98,6,9,alloy,1.8);
  disc(7,98,6,11,oxide,3);
  ring(5.9,.58,98,6,12.6,amber);
  disc(8,98,24,7,rubber,4);
  disc(6,98,24,10,metal);
  box(1,4,1,98,28,11,alloy);
  // Rubber eyecup and dioptre. Off-axis to keep the LCD unobstructed.
  body(39,25,7,57,63,40,-22,metal);
  disc(16,63,41,10,shell,20);
  for(let i=0;i<4;i++) ring(15+i*.9,1.55,63,41,14+i*3,rubber);
  ring(18,3.2,63,41,26,rubber);
  disc(17,63,41,22,rubber,5);
  disc(12,63,41,25,glass,1);
  disc(9,63,41,25.6,lens,1);
  disc(6,63,41,26.2,glass,1);
  // Padded carry handle and zoom rocker.
  for(const z of [-103,-34]) body(12,17,2,15,77,51,z,shell);
  body(18,10,3,91,77,60,-69,rubber);
  for(let j=0;j<6;j++) box(18,1,2,77,65,-86+j*7,metal);
  body(12,8,3,26,100,44,-25,rubber);
  box(10,1,2,100,48,-22,alloy);
  // Glass looks away from the operator (-Z). Lens shade projects past
  // the handgrip; keep the outer rims distinct even at classroom distance.
  for (const [radius,z,depth,material] of [
    [32,-131,25,shell],[30,-148,11,rubber],[30.5,-155,3,alloy],
    [32,-164,14,rubber],[33,-172,2,amber],[35,-178,10,shell],
    [33,-183,2,rubber],[29,-184,1,metal],[27,-185,1,glass],[22,-186,1,lens],
    [18,-187,1,glass],[11,-188,1,lens],[6,-189,1,glass],
  ]) disc(radius,74,5,z,material,depth);
  for(const z of [-158,-162,-166,-170]) ring(32,1,74,5,z,metal);
  disc(4,66,15,-188,alloy,.5);
  body(46,14,5,45,73,46,-123,rubber);
  for(let i=0;i<9;i++) box(1.2,11,1,57+i*4,46,-146,metal);
  body(17,6,1,2,73,36,-146,led);
  disc(2.3,50,25,7,led,2);
  // A hinged 2:1 finder, with a silver trim and an actual live optical feed.
  body(141,84,4,9,-39,0,0,metal);
  body(140,83,4,2,-39,0,4.6,shell);
  body(132,67,1.4,1,-39,1,6,rubber);
  const panel = new T.Mesh(new T.PlaneGeometry(128,64),screen ?? worldScreen);
  panel.name='VHS-C / live finder';
  panel.position.set(-39,1,6.7);
  objects.add(panel);
  for(const y of [27,-27]) body(10,21,2,10,34,y,1,metal);
  for(const y of [36,18,-18,-36]) box(10,1,10,34,y,1,alloy);
  box(23,1,1,-88,-36,6,alloy);
  box(7,1,1,-72,-36,6,amber);
  for(let i=0;i<4;i++) body(5,2,.5,1,20-i*8,-36,6,metal);
  // A loop wraps the operator's right hand; the loose end descends to the cuff.
  part(loft([[108,28,-27,8,2],[132,23,-15,9,3],[145,13,4,10,3],[148,-9,15,11,3],
    [143,-25,14,10,3],[124,-32,-1,9,3],[108,-31,-13,7,2]]),rubber);
  body(4,25,1,18,146,1,12,shell);
  for(let i=0;i<3;i++) box(4,1,16,148,6-i*4,12,metal);
  let badge;
  if (screen && typeof document !== 'undefined') {
    const label=document.createElement('canvas');
    label.width=256; label.height=128;
    const c=label.getContext('2d');
    if (c) {
      c.fillStyle='#212427'; c.fillRect(0,0,256,128);
      c.fillStyle='#ece7d6'; c.font='italic 900 66px Arial'; c.fillText('VHS-C',13,65);
      c.fillStyle='#e4a55b'; c.font='bold 26px monospace'; c.fillText('NIS   //   02',15,108);
      badge=new T.CanvasTexture(label);
      badge.colorSpace=T.SRGBColorSpace;
      const plate=new T.Mesh(new T.PlaneGeometry(34,17),new T.MeshBasicMaterial({map:badge,toneMapped:false}));
      plate.position.set(68,2,11.1);
      objects.add(plate);
    }
  }
  const thumb = new T.Group();
  for (const side of [-1,1]) {
    const hand=new T.Group();
    hand.scale.x=side;
    hand.position.x=side*32;
    objects.add(hand);
    const add=(g,mat)=>part(g,mat,0,0,0,hand);
    add(loft([[121,-67,42,16,15],[112,-50,33,26,20],[102,-32,22,28,21],
      [98,-17,13,23,19],[95,0,7,18,15],[92,13,5,13,11],[92,20,4,3,3],[92,21,4,.1]]),skin);
    for(let i=0;i<4;i++) {
      const y=24-i*15, end=side===1 && i<2 ? 68 : 47+i*4;
      add(loft([[98,y-15,2,8],[95,y-6,-5,8],[87,y,-10,7.6],[78,y+1,-12,7.4],
        [end+7,y,-12,7],[end+2,y,-12,5.5],[end,y,-12,.2]]),skin);
    }
    if(screen) {
      add(loft([[104,-41,30,29,23],[110,-52,34,30,24],[128,-76,49,32,26]]),cuff);
      add(loft([[110,-53,34,32,27],[121,-65,41,36,29],[137,-92,59,38,32],[178,-185,90,49,41]]),sleeve);
    } else add(loft([[102,-35,24,25,19],[116,-55,37,29,24],[125,-69,44,29,25]]),cuff);
    const pivot=side>0 ? thumb : new T.Group();
    hand.add(pivot);
    pivot.position.set(98,-26,21);
    part(loft([[10,-14,4,10,9],[2,-5,2,17,13],[-5,5,0,15,12],[-10,15,-1,11,10],
      [-14,23,-2,10,9],[-19,32,-4,9,8],[-21,36,-5,7,6],[-22,38,-5,4,4],[-22,39,-5,.1]]),skin,0,0,0,pivot);
    part(new T.SphereGeometry(1,14,10).scale(5.6,7.2,1.75).rotateZ(.46).rotateX(-.14),nail,-18,31,3.5,pivot);
  }
  // Batch fixed details, including mirrored palms, but keep the shutter joint free.
  root.updateMatrixWorld(true);
  const batches=new Map();
  for(const [parent,group] of staticParts) {
    const dest=parent===thumb ? thumb : objects;
    const m=dest.matrixWorld.clone().invert().multiply(parent.matrixWorld);
    for(const [mat,parts] of group) {
      if(!batches.has(dest)) batches.set(dest,new Map());
      const batch=batches.get(dest);
      if(!batch.has(mat)) batch.set(mat,[]);
      for(const g of parts) {
        g.applyMatrix4(m);
        if(m.determinant()<0) for(const attr of Object.values(g.attributes)) {
          for(let i=0;i<attr.count;i+=3) {
            const v=new T.Vector3().fromBufferAttribute(attr,i);
            attr.copyAt(i,attr,i+1);
            attr.setXYZ(i+1,v.x,v.y,v.z);
          }
        }
        batch.get(mat).push(g);
      }
    }
  }
  for(const [parent,group] of batches) for(const [mat,parts] of group) {
    parent.add(new T.Mesh(mergeGeometries(parts),mat));
    parts.forEach(g=>g.dispose());
  }
  return {
    root,
    pose(tap,recording) {
      led.color.set(recording ? 0xff3022 : 0x4c2926);
      thumb.rotation.z=.1*tap;
      thumb.rotation.x=-.15*tap;
    },
    dispose() {
      root.removeFromParent();
      badge?.dispose();
      const materials=new Set();
      root.traverse(o=>{if(o.isMesh){o.geometry.dispose(); if (o.material !== screen) materials.add(o.material);}});
      materials.forEach(m=>m.dispose());
    },
  };
}
