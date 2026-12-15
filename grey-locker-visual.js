import {BufferGeometry, Float32BufferAttribute, FrontSide, Mesh, ShapeUtils, Vector2, Vector3} from 'three';

// Centres of the round clusters already visible in the three stock RC07 door
// textures. Coordinates are in their existing 256x1220 UV image space. Dark
// and glinting versions show the same punched holes; decals/locks are not cut.
const clusters = Object.freeze({
  locker_door: [
    [[98,61],[175,61],[78,74],[116,74],[155,74],[193,74],[59,87],[97,87],[174,87],[212,87],[40,100],[78,100],[193,100],[231,100],[59,112],[97,112],[174,112],[212,112],[78,125],[116,125],[155,125],[193,125],[97,138],[174,138]],
    [[89,1068],[166,1067],[70,1081],[108,1081],[147,1080],[185,1080],[50,1094],[89,1094],[166,1092],[204,1092],[31,1108],[70,1107],[185,1105],[223,1105],[50,1120],[88,1119],[166,1118],[204,1118],[69,1133],[107,1132],[147,1131],[185,1131],[88,1145],[166,1144]],
  ],
  locker_door_1: [
    [[77,64],[149,63],[60,77],[95,77],[131,77],[166,77],[42,92],[77,92],[149,90],[184,90],[24,106],[60,105],[167,103],[202,103],[43,118],[77,119],[149,116],[184,118],[60,131],[95,132],[131,131],[167,132],[78,144],[149,145]],
    [[84,1078],[152,1074],[67,1091],[101,1089],[135,1087],[169,1086],[50,1104],[84,1102],[152,1099],[185,1097],[34,1117],[67,1115],[169,1110],[202,1109],[50,1128],[84,1127],[152,1123],[186,1122],[67,1140],[101,1138],[135,1136],[169,1135],[84,1151],[152,1147]],
  ],
  locker_door_2: [
    [[86,66],[170,65],[65,80],[106,80],[149,79],[190,79],[45,93],[85,93],[169,93],[211,93],[24,107],[65,107],[190,107],[231,106],[45,121],[86,121],[169,121],[210,120],[66,135],[106,135],[148,134],[189,134],[85,148],[169,148]],
    [[84,1079],[162,1080],[65,1091],[103,1091],[143,1091],[181,1092],[46,1102],[84,1103],[162,1103],[200,1103],[27,1113],[65,1114],[182,1115],[219,1116],[46,1125],[84,1126],[162,1127],[200,1128],[65,1138],[103,1138],[142,1139],[181,1139],[84,1150],[162,1151]],
  ],
});

export function reviewedLockerFace(part, panel) {
  const pattern = clusters[part.mesh.material?.name];
  const {position, uv} = part.mesh.geometry.attributes;
  if (!pattern || !uv || panel.size.z > .015 || ![6,12].includes(part.triangles.length)) return null;
  const ids = [...new Set(part.triangles)];
  if (ids.length !== part.triangles.length / 3 + 2) return null;
  const us = ids.map(id => uv.getX(id)), vs = ids.map(id => uv.getY(id));
  const [minU,maxU,minV,maxV] = [Math.min(...us),Math.max(...us),Math.min(...vs),Math.max(...vs)];
  if (maxU - minU < .05 || maxV - minV < .05) return null;
  const columnMap = new Map();
  for (const [i,id] of ids.entries()) {
    const u = (us[i] - minU) / (maxU - minU), v = (vs[i] - minV) / (maxV - minV);
    if (Math.abs(v - Math.round(v)) > .001) return null;
    const row = v < .5 ? 'top' : 'bottom';
    const column = columnMap.get(u) ?? {u};
    if (column[row] !== undefined) return null;
    column[row] = id;
    columnMap.set(u,column);
  }
  const columns = [...columnMap.values()].sort((a,b)=>a.u-b.u);
  if (columns.length * 2 !== ids.length || columns.some(c=>c.top === undefined || c.bottom === undefined)) return null;
  const left = columns[0], right = columns.at(-1);
  const corners = [left.bottom,right.bottom,left.top,right.top];
  const pts = corners.map(id => new Vector3().fromBufferAttribute(position,id).applyMatrix4(part.mesh.matrixWorld));
  if (pts[2].y - pts[0].y < .40 || pts[3].y - pts[1].y < .40) return null;
  const faceX = pts[1].clone().sub(pts[0]), faceY = pts[2].clone().sub(pts[0]);
  const [a,b,c] = part.triangles.slice(0,3).map(id => new Vector3().fromBufferAttribute(position,id));
  const [r,s,t] = corners.slice(0,3).map(id => new Vector3().fromBufferAttribute(position,id));
  const winding = b.sub(a).cross(c.sub(a)).dot(s.sub(r).cross(t.sub(r)));
  if (Math.abs(winding) < 1e-12) return null;
  return {corners,columns,pattern,width:faceX.length(),height:faceY.length(),winding};
}

export function perforatedLockerFace(part, face) {
  // Six stock locations have a third UV column on an otherwise flat leaf.
  // Preserve its outer support positions and use piecewise source interpolation.
  const contour = [...face.columns.map(c=>new Vector2(c.u,0)),
    ...[...face.columns].reverse().map(c=>new Vector2(c.u,1))];
  const segments = 10, radius = .0045;
  const holes = face.pattern.flat().map(([px,py]) => Array.from({length:segments},(_,i) => {
    const a = i * 2 * Math.PI / segments;
    return new Vector2(px / 256 + Math.cos(a) * radius / face.width,
      1 - py / 1220 + Math.sin(a) * radius / face.height);
  }));
  const points = [...contour,...holes.flat()];
  const triangles = ShapeUtils.triangulateShape(contour, holes);
  const geometry = new BufferGeometry();
  for (const [name,attribute] of Object.entries(part.mesh.geometry.attributes)) {
    const values = [];
    for (const {x,y} of points) {
      const index = Math.max(1,face.columns.findIndex(c=>c.u>=x));
      const l = face.columns[index-1], r = face.columns[index];
      const u = (x-l.u)/(r.u-l.u);
      const weights = [(1-u)*(1-y), u*(1-y), (1-u)*y, u*y];
      const ids = [l.bottom,r.bottom,l.top,r.top];
      for (let n=0;n<attribute.itemSize;n++) {
        values.push(ids.reduce((sum,id,j)=>sum+weights[j]*attribute.getComponent(id,n),0));
      }
    }
    geometry.setAttribute(name,new Float32BufferAttribute(values,attribute.itemSize));
  }
  geometry.setIndex(triangles.flatMap(([a,b,c]) => {
    const ab = points[b].clone().sub(points[a]), ac = points[c].clone().sub(points[a]);
    return ab.cross(ac) * face.winding > 0 ? [a,b,c] : [a,c,b];
  }));
  return geometry;
}

// Interior-facing steel stops bridge the old replica-front margins. They
// stay fixed behind the leaf and aren't interactive collision geometry.
export function makeLockerSeamStops({scene,panel,shell}, spot) {
  const source = shell?.material;
  if (!source?.name?.startsWith('locker_steel')) return null;
  const material = source.clone();
  material.side = FrontSide;
  material.onBeforeCompile = source.onBeforeCompile.bind(source);
  material.customProgramCacheKey = source.customProgramCacheKey.bind(source);
  const vertices = [], uv = [], triangles = [];
  const origin = panel.center.clone().addScaledVector(spot.outward,-.012);
  const half = panel.size.x / 2;
  const front = new Vector3().crossVectors(panel.tangent,new Vector3(0,1,0)).dot(spot.outward) < 0;
  const low = panel.bounds.min.y - .075, high = panel.bounds.max.y + .075;
  const reach = half + .075, inner = half - .018;
  // The rectangular perimeter is visible only from inside. Side stops cover
  // the long seams; their top/bottom partners close the case returns when peeking.
  const parts = [[-reach,-inner,low,high],[inner,reach,low,high],
    [-inner,inner,low,panel.bounds.min.y+.018],
    [-inner,inner,panel.bounds.max.y-.018,high]];
  for (const [a,b,low,high] of parts) {
    const base = vertices.length / 3;
    for (const [x,y,u,v] of [[a,low,0,0],[b,low,1,0],[a,high,0,1],[b,high,1,1]]) {
      const p = scene.worldToLocal(origin.clone().addScaledVector(panel.tangent,x).setY(y));
      vertices.push(p.x,p.y,p.z);
      uv.push(u,v);
    }
    triangles.push(...(front ? [base,base+1,base+3,base,base+3,base+2]
      : [base,base+3,base+1,base,base+2,base+3]));
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position',new Float32BufferAttribute(vertices,3));
  geometry.setAttribute('uv',new Float32BufferAttribute(uv,2));
  geometry.setIndex(triangles);
  geometry.computeVertexNormals();
  const stops = new Mesh(geometry,material);
  stops.name = 'Reviewed grey locker · interior seam stops';
  return stops;
}
