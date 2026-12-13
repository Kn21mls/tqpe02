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
  return new T.ExtrudeGeometry(outline(w,h,r), {depth:d-2*bevel, curveSegments:5,
    bevelSize:bevel, bevelThickness:bevel, bevelSegments:2}).translate(0,0,-d/2+bevel);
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

export function createPhoneModel(screen) {
  const root=new T.Group(), objects=new T.Group();
  root.name='Operators • smartphone';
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
  part(slab(159,80,11,8),metal);
  part(slab(158,79,10,1),glass,0,0,4.1);
  part(slab(157,78,10,1),shell,0,0,-4.1);
  for(const x of [-47,-31,32]) part(slab(13,1.6,.75,2),metal,x,40,0);
  part(slab(42,27,7,2),metal,44,20,-5);
  for(const [x,y] of [[32,21],[48,21]]) {
    disc(7.7,x,y,-6.8,shell,2.6); disc(6.4,x,y,-8.3,metal);
    disc(5.6,x,y,-9,glass); disc(2.6,x,y,-9.6,finish(0x192741,95));
    disc(.85,x-1.1,y+1.1,-10.2,cuff);
  }
  disc(3.6,60,24,-6.7,cuff);
  disc(3.5,60,14,-6.7,led);
  {
    const g=new T.ShapeGeometry(outline(150,75,8),8);
    const {position,uv}=g.attributes;
    for(let i=0;i<uv.count;i++) uv.setXY(i,position.getX(i)/150+.5,position.getY(i)/75+.5);
    const panel=new T.Mesh(g,screen ?? worldScreen);
    panel.position.z=4.8;
    objects.add(panel);
    disc(2.55,-70,0,5,glass,.35);
    disc(1.3,-70,0,5.25,metal,.25);
    for(let i=-4;i<=4;i++) disc(.32,-77,i*1.1,4.7,shell,.35);
  }

  const thumb = new T.Group();
  for (const side of [-1,1]) {
    const hand=new T.Group();
    hand.scale.x=side;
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
      thumb.rotation.z=.54*tap;
      thumb.rotation.x=-.19*tap;
    },
    dispose() {
      root.removeFromParent();
      const materials=new Set();
      root.traverse(o=>{if(o.isMesh){o.geometry.dispose(); if (o.material !== screen) materials.add(o.material);}});
      materials.forEach(m=>m.dispose());
    },
  };
}
