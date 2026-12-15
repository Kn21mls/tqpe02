import groundSpec from './structural-oral-ground.json' with {type:'json'};
import {CanvasTexture, SRGBColorSpace, TorusGeometry, BufferGeometry, Float32BufferAttribute, BoxGeometry, CylinderGeometry, ExtrudeGeometry, Shape, Group, Matrix4, Mesh, MeshStandardMaterial, SphereGeometry, Vector3} from 'three';
import {mergeGeometries, mergeVertices} from 'three/addons/utils/BufferGeometryUtils.js';

// RC07. Origin at the outer corner of the walnut Oral NIS panel.
// Local X is across the hall, -Z runs towards the seats. Dimensions in metres.
export const hallFrame = new Matrix4().makeRotationY(Math.PI/2 - .58).setPosition(65.13, 0, 25.46);
const groundReview = new WeakMap();
const tableParts = new Set(['Теннисный стол • индиго', 'Теннисная разметка', 'Рама • графитовая эмаль',
  'Резиновые колёса', 'Стальная фурнитура', 'Сетка • тёмный шнур'].map(n=>'77 · '+n));
function matchLobby(scene) {
  const inverse = hallFrame.clone().invert();
  const p = new Vector3(), transform = new Matrix4();
  const removed = [], refill=[];
  const seating = new Set(['78 · Мягкая кожа • лён','88 · Кант обивки','V77 • шкаф • анодированная кромка','78 · Тёмный цоколь']);
  scene.updateMatrixWorld(true);
  scene.traverse(m => {
    if(!m.isMesh) return;
    const n=m.material.name, g=m.geometry;
    if(n==='V77 • шкаф • графитовая столешница') {
      m.material.color.setHex(0xcbb4a2);
      m.material.roughness=.56;
    }
    if(n==='V77 • кашпо • внутренняя ёмкость') m.material.color.setHex(0x638876);
    if(n==='mission_green') {
      m.material.emissive.setHex(0x28df04); m.material.emissiveIntensity=.49;
    }
    const frame = inverse.clone().multiply(m.matrixWorld);
    if(n.startsWith('V77 • кашпо •')||n.startsWith('V77 • лист •')) {
      const rest=frame.clone().invert();
      // Keep the slot for the papers to the right of the viewing position.
      const shift = q=>{
        if(Math.abs(q.x+14.402)>.315 || Math.abs(q.z-16.729)>.344 || q.y<1.087 || q.y>1.57) return false;
        q.x+=.548*.591;
        q.z+=.836*.591;
        return true;
      };
      if(m.isInstancedMesh){
        g.computeBoundingBox();
        for(let i=0;i<m.count;i++){
          m.getMatrixAt(i,transform);
          g.boundingBox.getCenter(p).applyMatrix4(transform).applyMatrix4(frame);
          const prior=p.clone();
          if(!shift(p)) continue;
          const d=p.applyMatrix4(rest).sub(prior.applyMatrix4(rest));
          transform.premultiply(new Matrix4().makeTranslation(d.x,d.y,d.z));
          m.setMatrixAt(i,transform);
        }
        m.instanceMatrix.needsUpdate=true;
        m.computeBoundingBox();m.computeBoundingSphere();
      } else {
        const pos=g.attributes.position;
        for(let i=0;i<pos.count;i++){
          p.fromBufferAttribute(pos,i).applyMatrix4(frame);
          if(!shift(p))continue;
          p.applyMatrix4(rest);pos.setXYZ(i,p.x,p.y,p.z);
        }
        pos.needsUpdate=true;
        g.computeBoundingBox();g.computeBoundingSphere();
      }
      return;
    }
    if (m.isInstancedMesh) {
      if(!seating.has(n) && !n.startsWith('80 ·')) return;
      g.computeBoundingBox();
      let keep=0;
      for(let i=0;i<m.count;i++) {
        m.getMatrixAt(i,transform);
        g.boundingBox.getCenter(p).applyMatrix4(transform).applyMatrix4(frame);
        if(p.y<2 && p.y>0 && p.x>1.5 && p.x<4.6 && p.z<-2.9 && p.z>-7.5) continue;
        m.setMatrixAt(keep++,transform);
      }
      if(!keep) removed.push(m);
      else if(keep!==m.count) {
        m.count=keep;
        m.instanceMatrix.needsUpdate=true;
        m.computeBoundingBox(); m.computeBoundingSphere();
      }
      return;
    }
    // Packed meshes contain other banks of lockers too. Drop only triangles
    // behind the lounge seat, retaining the other wings and their UVs.
    if(n.startsWith('80 ·')) {
      const idx=g.index?.array, pos=g.attributes.position, keep=[];
      for(let i=0;i<(idx?.length??pos.count);i+=3){
        const a=idx?idx[i]:i, b=idx?idx[i+1]:i+1, c=idx?idx[i+2]:i+2;
        p.fromBufferAttribute(pos,a).applyMatrix4(frame);
        if(p.x>2.1&&p.x<4.7&&p.z<-6.22&&p.z>-7.6&&p.y<1.96&&p.y>-.02) continue;
        keep.push(a,b,c);
      }
      if(!keep.length) removed.push(m);
      else if(keep.length!==(idx?.length??pos.count)) g.setIndex(keep);
      return;
    }
    // These pieces fill actual cut-outs in the packed floor. Reuse their
    // triangles as plain tile instead of deleting them and leaving holes.
    if(n.startsWith('77 · Керамика •')) {
      const idx=g.index?.array, pos=g.attributes.position, keep=[];
      for(let i=0;i<(idx?.length??pos.count);i+=3){
        const ids=[idx?.[i]??i,idx?.[i+1]??i+1,idx?.[i+2]??i+2];
        p.fromBufferAttribute(pos,ids[0]).applyMatrix4(frame);
        if(p.x> -1.14 && p.x<.49 && p.z>3.32 && p.z<5.04 && Math.abs(p.y)<.01) {
          for (const id of ids) {
            p.fromBufferAttribute(pos,id).applyMatrix4(m.matrixWorld);
            refill.push(p.x,p.y,p.z);
          }
        } else keep.push(...ids);
      }
      if(!keep.length) removed.push(m);
      else if(keep.length!==(idx?.length??pos.count)) g.setIndex(keep);
      return;
    }
    if(n==='79 · Тёплое покрытие зоны отдыха') {
      m.material = new MeshStandardMaterial({color:0xc2af96,roughness:.52});
      m.material.name = 'Oral • Керамогранит';
    }
    if(n==='77 · Лицевая сталь букв'||n==='77 · Зелёный акрил') {
      const green=n.endsWith('акрил');
      const rest = frame.clone().invert();
      const pos = g.attributes.position;
      for(let i=0;i<pos.count;i++) {
        p.fromBufferAttribute(pos,i).applyMatrix4(frame);
        const du=.57-.105*(p.x+1.2);
        p.x+=du; p.z-=du*.071; p.y=1.79+(p.y-1.79)*.91;
        p.applyMatrix4(rest);
        pos.setXYZ(i,p.x,p.y,p.z);
      }
      m.material.emissive.setHex(green?0x05ffce:0xfffaff);
      m.material.emissiveIntensity=green?1.4:2.25;
    } else if(/^77 · (Драцена|Молочная глазурь|Субстрат)/.test(n)) {
      const rest = frame.clone().invert();
      const pos = g.attributes.position;
      for(let i=0;i<pos.count;i++) {
        p.fromBufferAttribute(pos,i).applyMatrix4(frame);
        if(p.x<-.96 || p.x>.24 || Math.abs(p.z)>.98 || p.y>1.24) continue;
        p.x-=.35; p.z+=.17;
        p.applyMatrix4(rest);
        pos.setXYZ(i,p.x,p.y,p.z);
      }
    } else return;
    g.attributes.position.needsUpdate=true;
    g.computeBoundingBox(); g.computeBoundingSphere();
  });
  for(const m of removed) m.removeFromParent();
  if(refill.length) {
    const tile = new BufferGeometry();
    tile.setAttribute('position', new Float32BufferAttribute(refill,3));
    tile.computeVertexNormals();
    const ceramic = new MeshStandardMaterial({color:0xd7cabe,roughness:.46});
    ceramic.name='Oral • Керамогранит';
    const patch = new Mesh(tile,ceramic);
    patch.name='Oral • Плитка у стола';
    scene.add(patch);
  }
}

export function restoreOralHall(scene) {
  if (scene.getObjectByName('Oral NIS • 1F')) return;
  const parts = [];
  scene.traverse(m => { if (m.isMesh && tableParts.has(m.material.name)) parts.push(m); });
  if (new Set(parts.map(m=>m.material.name)).size !== tableParts.size) return;
  matchLobby(scene);
  const place = hallFrame.clone().multiply(new Matrix4().makeTranslation(.786,0,3.39))
    .multiply(new Matrix4().makeRotationY(-.115));
  const move = place.clone().multiply(new Matrix4().makeRotationY(Math.atan2(1.64,.76)))
    .multiply(new Matrix4().makeTranslation(-66.328125,0,-20.6298828125));
  for (const m of parts) {
    m.geometry.applyMatrix4(move);
    m.geometry.computeBoundingBox();
    m.geometry.computeBoundingSphere();
  }
  const hall = new Group();
  hall.name = 'Oral NIS • 1F';
  scene.add(hall);
  const batches = new Map();
  const material = (name,color,roughness=.74,metalness=0) => {
    const mat = new MeshStandardMaterial({color, roughness, metalness});
    mat.name = 'Oral • '+name;
    batches.set(mat,[]);
    return mat;
  };
  const plaster = material('Гипс',0xe5d9bc);
  const oak = material('Медовый дуб',0x865232,.54);
  const trim = material('Шпон',0x533321);
  const anthracite = material('Графит',0x19191d,.42);
  const steel = material('Сатин',0xb6b6b1,.31,.55);
  const ivory = material('Фарфор',0xeeeae1,.43);
  const rubber = material('Каучук',0x101115,.29);
  const yellow = material('Сигнальный жёлтый',0xffbf0d,.46);
  const red = material('Эмаль',0xbd2028,.42);
  const glass = material('Экран',0x0a0d14,.17,.25);
  function add(mat,g,u,y,v,rx=0,ry=0,rz=0,frame=frameDefault) {
    g.rotateX(rx).rotateY(ry).rotateZ(rz).translate(u,y,-v).applyMatrix4(frame);
    batches.get(mat).push(g);
  }
  const box = (m,x,y,z,w,h,d,...r) => add(m,new BoxGeometry(w,h,d),x,y,z,...r);
  const cyl = (m,x,y,z,r,h,...a) => add(m,new CylinderGeometry(r,r,h,20),x,y,z,...a);
  // Preserve the walk-through at the end of the return wall.
  const sideWall = hallFrame.clone().multiply(new Matrix4().makeRotationY(-.168));
  let frameDefault = sideWall;
  box(plaster,-.106,1.45,1.76,.156,2.9,3.4);
  box(trim,-.021,.045,1.76,.016,.09,3.4);
  for (const v of [1.08,2.47]) {
    box(trim,-.011,1.067,v,.05,2.134,.99);
    box(oak,.017,1.042,v,.025,2.054,.88);
    for (const side of [-1,1]) box(trim,.019,1.069,v+.478*side,.048,2.138,.067);
    box(trim,.02,2.11,v,.047,.072,.94);
    box(steel,.043,1.024,v-.346,.029,.19,.039);
    cyl(steel,.078,1.064,v-.346,.016,.066,0,0,Math.PI/2);
    cyl(steel,.107,1.064,v-.289,.012,.13,Math.PI/2);
    box(steel,.004,1.61,v-.595,.022,.105,.213);
    for(let j=0;j<3;j++)box(anthracite,.016,1.637-j*.022,v-.595,.003,.009,.12-j*.019);
  }
  frameDefault = hallFrame;
  // Caution tent, two sloping, slotted sides.
  for (const s of [-1,1]) {
    box(yellow,.08,.242,-.257+.09*s,.285,.47,.022,s*.35);
    box(anthracite,.08,.396,-.257+.049*s,.12,.03,.023,s*.35);
    for(const a of [-1,1]) box(anthracite,.08+a*.038,.244,-.257+.104*s,.012,.159,.008,s*.35,0,a*.48);
    box(anthracite,.08,.178,-.257+.128*s,.15,.014,.009,s*.35);
    box(anthracite,.08,.239,-.257+.105*s,.013,.047,.009,s*.35);
  }
  cyl(red,.155,.269,.465,.082,.506);
  add(red,new SphereGeometry(.082,20,10),.155,.519,.465);
  cyl(anthracite,.155,.028,.465,.085,.044);
  cyl(steel,.155,.613,.465,.026,.058);
  box(anthracite,.155,.644,.45,.031,.025,.162);
  cyl(rubber,.155,.446,.566,.011,.36);
  box(ivory,.155,.33,.384,.08,.155,.006);
  for(let i=0;i<4;i++)box(red,.155,.37-i*.023,.38,.06,.01,.004);
  // Coffers, beam edges and small flush dome fittings.
  box(plaster,.62,2.876,-4.82,9.7,.248,.344);
  box(plaster,-.088,2.885,-2.35,.24,.23,4.61);
  for (const [u,v,h] of [[ .601,-6.68,3],[1.95,-2.04,3],[.42,-.32,3]]) {
    cyl(ivory,u,h-.024,v,.086,.048);
    cyl(steel,u,h-.05,v,.081,.008);
    cyl(ivory,u,h-.061,v,.072,.017);
    add(rubber,new SphereGeometry(.059,20,10,0,2*Math.PI,Math.PI/2,Math.PI/2),u,h-.069,v);
    cyl(glass,u,h-.112,v-.036,.018,.019,Math.PI*.71);
  }
  // Back display follows the existing angled partition.
  const a = -.273;
  const back = hallFrame.clone().multiply(new Matrix4().makeTranslation(0,0,-8.01))
    .multiply(new Matrix4().makeRotationY(a));
  frameDefault = back;
  box(anthracite,4.01,2,-.068,1.19,.715,.09);
  box(glass,4.01,2,-.12,1.15,.671,.017);
  box(steel,4.01,2,-.013,.46,.22,.053);
  box(trim,1.68,1.066,-.025,1.135,2.13,.048);
  box(oak,1.68,1.028,-.068,1.008,2.044,.04);
  box(steel,2.106,1,-.092,.042,.193,.034);
  cyl(steel,2.055,1.052,-.128,.014,.146,0,0,Math.PI/2);
  box(trim,4.66,1.55,-.04,.224,.115,.032);
  frameDefault = hallFrame;
  // Curved upholstered island. Bend the rounded profiles on a common arc.
  const fabric = material('Экокожа • овсяная',0xc4a073,.55);
  const welt = material('Кант',0x8a684b);
  // Save exact index ranges, not a spatial cut through unrelated fixtures.
  const starts=new Map(), ranges=new Map();
  const indexSize=items=>items.reduce((sum,g)=>sum+g.index.count,0);
  for(const mat of [fabric,welt,steel,anthracite,rubber]) starts.set(mat,indexSize(batches.get(mat)));
  function sweep(mat,r,w,y,h,arc) {
    // Sample the whole arc, including the middle of each long face.
    const shape = new Shape();
    const bevel = Math.min(.029,h*.24,w*.24), x=w/2-bevel, dy=h/2-bevel;
    shape.moveTo(-x,-dy);
    shape.lineTo(x,-dy); shape.lineTo(x,dy); shape.lineTo(-x,dy); shape.closePath();
    const g = new ExtrudeGeometry(shape, {
      depth:arc*r-2*bevel,steps:40,bevelThickness:bevel,bevelSize:bevel,bevelSegments:3
    });
    const pos = g.attributes.position;
    for(let i=0;i<pos.count;i++) {
      const t = arc/2-(pos.getZ(i)+bevel)/r;
      const radius = r+pos.getX(i);
      pos.setXYZ(i,3.77+Math.sin(t)*radius,pos.getY(i)+y,-4.96+Math.cos(t)*radius);
    }
    g.deleteAttribute('normal');
    const indexed = mergeVertices(g);
    indexed.computeVertexNormals();
    add(mat,indexed,0,0,0);
  }
  sweep(fabric,1.37,.79,.307,.372,1.95);
  sweep(fabric,1.666,.19,.60,.41,1.95);
  sweep(welt,1.752,.022,.749,.014,1.94);
  sweep(welt,1.756,.022,.174,.014,1.94);
  for(const t of [-.88,-.44,0,.44,.88]) for(const r of [1.08,1.65]) {
    const u=3.77+r*Math.sin(t),v=4.96-r*Math.cos(t);
    cyl(steel,u,.065,v,.019,.143,0,0,-.16);
    cyl(anthracite,u-.01,.008,v,.025,.016);
  }
  // Front stays, closed feet and charcoal aprons on the wheeled folding frame.
  for(const s of [-1,1]) {
    box(anthracite,0,.716,1.34*s,1.49,.047,.032,0,0,0,place);
    for(const t of [-1,1]) {
      box(anthracite,.581*t,.37,1.088*s,.04,.705,.04,0,0,0,place);
      box(rubber,.581*t,.015,1.088*s,.045,.03,.045,0,0,0,place);
    }
  }
  for(const [mat,start] of starts) ranges.set(mat,{start,end:indexSize(batches.get(mat))});
  // Two rows of inlaid tiles across the approach.
  const slate = material('Синий сланец',0x47516a,.38);
  const clay = material('Терракота',0xae7047,.4);
  const sand = material('Известняк',0xc4ae8c,.49);
  const border = hallFrame.clone().multiply(new Matrix4().makeTranslation(1.17,0,5.505))
    .multiply(new Matrix4().makeRotationY(.392));
  const pattern = [[sand,clay,slate,clay],[sand,slate,clay,sand]];
  for(let i=0;i<2;i++) for(let j=0;j<4;j++)
    box(pattern[i][j],(j-1.5)*.39,.0008,(i-.5)*.39,.387,.002,.387,0,0,0,border);
  // Entrance looking across the atrium. Use the actual column and desk axes,
  // not a projection of the wide angle photo onto the architecture.
  const at = (x,z,yaw) => hallFrame.clone().multiply(new Matrix4().makeTranslation(x,0,z))
    .multiply(new Matrix4().makeRotationY(yaw));
  const jade=material('Нефрит',0x12743c,.33);
  const lime=material('Самшит',0x3e763e,.49);
  const leaf=material('Листья',0x244127,.7);
  const gold=material('Золото',0xd6b15a,.38,.26);
  const parchment=material('Бумага',0xe5dac3);
  const balcony=at(-8.43,12.34,-1.777);
  frameDefault=balcony;
  const banner=material('SERPIN',0xfff2db);
  // Canvas is only used to typeset the printed sign once on the 3D mesh.
  if(typeof document!=='undefined') {
    const canvas=document.createElement('canvas');
    canvas.width=1920; canvas.height=256;
    const c=canvas.getContext('2d');
    c.fillStyle='#ffedcf';c.fillRect(0,0,1920,256);
    for(const [y,color] of [[204,'#99733e'],[223,'#974430']]){
      c.fillStyle=color;c.beginPath();c.moveTo(0,y);
      c.bezierCurveTo(650,290,1230,y-67,1920,y+7);
      c.lineTo(1920,256);c.lineTo(0,256);c.fill();
    }
    c.textAlign='center';
    c.fillStyle='#536143';c.font='bold 72px Georgia,serif';c.fillText('S E R P I N',960,76);
    c.fillStyle='#77372b';c.font='italic 48px Georgia,serif';c.fillText('құндылықтан-',960,135);
    c.font='bold 55px Georgia,serif';c.fillText('ӘРЕКЕТКЕ!',960,191);
    const marks=['✥','✦','❖','✧','⚖','❀','♥','✤'];
    marks.forEach((m,i)=>{
      const x=(i<4?94:1226)+(i%4)*200;
      c.fillStyle='#86603b';c.beginPath();c.arc(x,95,41,0,Math.PI*2);c.fill();
      c.fillStyle='#ffedcf';c.font='53px serif';c.fillText(m,x,113);
      c.fillStyle='#86603b';c.font='bold 24px serif';
      if(i===4)c.fillText('әділдік',x,171);
      if(i===6)c.fillText('денсаулық және',x,169);
      if(i===7)c.fillText('жаһандық',x,169);
    });
    banner.map = new CanvasTexture(canvas);
    banner.map.colorSpace=SRGBColorSpace;
    banner.map.anisotropy=4;
  }
  box(banner,2.98,3.414,-.071,5.32,.798,.021);
  for(const x of [.39,2.14,3.84,5.56]) box(steel,x,3.57,-.054,.025,.36,.033);
  frameDefault=at(-8.43,12.34,-.205);
  box(anthracite,-5.16,2.758,-.147,1.23,.475,.13);
  box(glass,-5.16,2.758,-.219,1.176,.429,.017);
  for(const x of [-5.58,-4.74])box(steel,x,2.954,-.107,.026,.107,.028);
  for(const [u,w,yaw,top,rig] of [[-11.915,10.39,-.99,2.08,1],[-8.435,12.342,-1.776,2.04,0],[-7.965,16.42,-.99,2.14,2]]) {
    frameDefault=at(u,w,yaw);
    if(rig) for(const s of rig===1?[-1,1]:[-1]){
      box(anthracite,s*.332,2.63,0,.12,.271,.225);
      box(anthracite,s*.449,2.53,-.023,.256,.07,.156);
      box(anthracite,s*.49,2.675,-.015,.31,.215,.25);
      cyl(rubber,s*.49,2.682,-.192,.13,.18,Math.PI/2);
      cyl(glass,s*.49,2.682,-.286,.105,.013,Math.PI/2);
    }
    box(jade,0,top,-.318,.059,.065,.077);
    for(let i=0;i<4;i++){
      const t=Math.PI*i/2;
      add(i%2?gold:jade,new SphereGeometry(.119,14,9).scale(1,.95,.92),
        .145*Math.cos(t),top+.143*Math.sin(t),-.402);
    }
    if (rig!==1) for(let j=-2;j<=2;j++){
      for(let k=0;k<9-Math.abs(j)*2;k++) {
        const x=.093*j+.027*Math.sin(k+j);
        add(k%2?jade:leaf,new SphereGeometry(.036,6,4).scale(.88,1.54,.45),
          x,top-.214-k*.069,-.348-.021*Math.cos(k*.8),0,0,k%2?.61:-.61);
      }
    }
  }
  // The phone storage cabinets stay where the entrance plan places them.
  const desk=at(-15.107,15.654,-.9906);
  frameDefault=desk;
  for(const s of [-1,1]) {
    const labelX=.39+s*.808;
    box(parchment,labelX,1.0888,.092,.205,.002,.253);
    for(let k=0;k<3;k++)box(trim,labelX,1.0901,.029+k*.052,.142-k*.012,.0005,.003);
  }
  add(steel,new TorusGeometry(.023,.002,7,22),.555,1.091,.051,Math.PI/2);
  for(const s of [-1,1]){
    box(gold,.576,1.091,.051+.011*s,.048,.004,.009,0,.31*s);
    box(s>0?yellow:jade,.543,1.092,.051+.02*s,.032,.006,.02,0,.35*s);
  }
  for(let i=0;i<22;i++){
    const t=i*2.4;
    const len=.085+.031*Math.sin(i*.715);
    add([jade,lime,leaf,leaf][i%4],new SphereGeometry(1,8,6).scale(.028,len,.009),
      .162*Math.sin(t),1.22+len*.56,.045*Math.cos(t),.36*Math.sin(i),t,.68*Math.cos(i*1.33));
  }
  frameDefault=hallFrame;
  for (const [mat,geometries] of batches) {
    const m = new Mesh(mergeGeometries(geometries),mat);
    m.name = mat.name;
    hall.add(m);
    if(ranges.has(mat)) {
      ranges.set(m,ranges.get(mat));
      ranges.delete(mat);
    }
    for (const g of geometries) g.dispose();
  }
  scene.updateMatrixWorld(true);
  groundReview.set(scene,{hall,parts,place,ranges});
}

// Apply after the stock RC07 pass, only to local Solo scenes and before
// projection / BVHs. The online arena continues to use the stock geometry.
// The delta was exported from the editable Blender F1 collection. The three
// cushions share one authored profile; normals include its hard end caps.
export function applyGroundFloorReview(scene) {
  const context = groundReview.get(scene);
  if (!context) return false;
  if (context.done) return true;
  const {hall, parts, place, ranges} = context;
  const targets = new Map(hall.children.map(m=>[m.material.name,m]));
  const materials = new Map();
  const required = new Set(Object.values(groundSpec.materials));
  scene.traverse(m=>{
    if(m.isMesh && required.has(m.material.name)) materials.set(m.material.name,m.material);
  });
  if(materials.size!==required.size || parts.length!==tableParts.size ||
      ![...groundSpec.arc,...groundSpec.coffee].every(([name])=>targets.has(name))) return false;

  const added = new Map();
  const add = (name,g) => {
    if(!added.has(name)) added.set(name,[]);
    added.get(name).push(g);
  };
  const center = new Vector3(groundSpec.center[0],0,-groundSpec.center[1]).applyMatrix4(hallFrame);
  function authored([name,p,n,index],angle) {
    const g = new BufferGeometry();
    g.setAttribute('position',new Float32BufferAttribute(p.map(v=>v/10000),3));
    g.setAttribute('normal',new Float32BufferAttribute(n.map(v=>v/1000),3));
    g.setIndex(index);
    g.rotateY(angle).translate(center.x,center.y,center.z);
    const pos=g.attributes.position, uv=new Float32Array(pos.count*2);
    for(let i=0;i<pos.count;i++) {
      uv[2*i]=pos.getX(i);
      uv[2*i+1]=1-pos.getZ(i);
    }
    g.setAttribute('uv',new Float32BufferAttribute(uv,2));
    add(name,g);
  }
  for(let i=0;i<3;i++)for(const part of groundSpec.arc) authored(part,i*2*Math.PI/3);
  for(const part of groundSpec.coffee) authored(part,0);
  for(const [key,boxes] of Object.entries(groundSpec.batches)) {
    const name=groundSpec.materials[key];
    for(const [u,v,y,w,d,h,yaw] of boxes) {
      const g=new BoxGeometry(w,h,d).rotateY(yaw).translate(u,y,-v).applyMatrix4(hallFrame);
      // As for the packed walls, rc07.restore() projects shared texture UVs
      // in rest space once. Generated Oral materials already have box UVs.
      if(!targets.has(name))g.deleteAttribute('uv');
      add(name,g);
    }
  }
  // Retain only the submeshes outside the old single arc and tennis supports.
  // Compact all attributes so orphan vertices cannot inflate bounds or appear
  // as spurious disconnected parts in the physics and prop scanners.
  function retain(g,cut) {
    const old=g.index.array, remap=new Map(), ids=[];
    for(let i=0;i<old.length;i++) {
      if(i>=cut.start && i<cut.end) continue;
      const id=old[i];
      if(!remap.has(id)) remap.set(id,remap.size);
      ids.push(remap.get(id));
    }
    if(!ids.length) return null;
    const copy=new BufferGeometry();
    for(const [key,attr] of Object.entries(g.attributes)) {
      const size=attr.itemSize, data=new Float32Array(size*remap.size);
      for(const [from,to] of remap) data.set(attr.array.subarray(from*size,(from+1)*size),to*size);
      copy.setAttribute(key,new Float32BufferAttribute(data,size));
    }
    copy.setIndex(ids);
    return copy;
  }
  const changes=[],extra=[];
  for(const [name,items] of added) {
    const target=targets.get(name);
    if(target) {
      const keep=ranges.has(target) ? retain(target.geometry,ranges.get(target)) : target.geometry;
      if(keep)items.unshift(keep);
    }
    const geometry=mergeGeometries(items);
    if(!geometry) return false;
    geometry.computeBoundingBox(); geometry.computeBoundingSphere();
    if(target) changes.push([target,geometry]);
    else {
      const m=new Mesh(geometry,materials.get(name));
      m.name='F1 · hall joinery · '+name;
      extra.push(m);
    }
  }
  // All six source parts use the same rigid transform as the four feet.
  // Lower the assembly by the original wheel-to-floor gap, not the floor.
  const [u,v,yaw,height]=groundSpec.table;
  const move=hallFrame.clone().multiply(new Matrix4().makeTranslation(u,height,-v))
    .multiply(new Matrix4().makeRotationY(yaw)).multiply(place.clone().invert());
  for(const part of parts) {
    const g=part.geometry.clone().applyMatrix4(move);
    g.computeBoundingBox(); g.computeBoundingSphere();
    changes.push([part,g]);
  }
  for(const [mesh,g] of changes) mesh.geometry=g;
  hall.add(...extra);
  scene.updateMatrixWorld(true);
  context.done=true;
  return true;
}

// Diffuse return from the hall and two narrow reflected highlights on polished
// tile. Keep the response local even when a receiver spans multiple floors.
const spill = `
  {
    vec3 pos = cameraPosition - (vec4(vViewPosition,0.) * viewMatrix).xyz;
    vec2 dp = pos.xz - vec2(65.13,25.46);
    vec2 q = vec2(dot(dp,vec2(.548024,-.836463)), dot(dp,vec2(-.836463,-.548024)));
    if(pos.y >= -.035 && pos.y < 3.05 && q.x > -4.7 && q.x < 6. && q.y > -9. && q.y < 8.2) {
      float edge = smoothstep(-9.,-5.8,q.y) * (1.-smoothstep(6.8,8.2,q.y)) *
        smoothstep(-4.7,-2.6,q.x) * (1.-smoothstep(4.7,6.,q.x));
      float rear = smoothstep(.05,2.8,q.y);
      vec2 amber = (q-vec2(3.85,-1.1))*vec2(.37,.58);
      vec2 mint = (q-vec2(-2.45,-.65))*vec2(1.28,.49);
      float warm = exp(-dot(amber,amber)*.54);
      float cool = exp(-dot(mint,mint)*.73);
      float tile = 1.-smoothstep(.014,.026,pos.y);
      float under = 1.-smoothstep(.68,1.36,length((q-vec2(.786,-3.39))*vec2(.93,.591)));
      vec3 bounce = vec3(1.14,.386,.004)*warm + vec3(.01,.61,.491)*cool;
      vec3 lit = outgoingLight * mix(vec3(1.22,1.045,.92),vec3(.134,.068,.017),rear);
      lit += diffuseColor.rgb * (bounce * 1.53 + vec3(.31,.326,.34)*smoothstep(2.8,3.,pos.y)*smoothstep(3.,5.8,-q.y));
      if(pos.y<.83 && q.y>2.8 && q.x>2.1)
        lit += smoothstep(.05,.17,pos.y)*.58*diffuseColor.rgb*vec3(.84,.57,.224)*max(0.,1.-length((q-vec2(3.72,3.34))*vec2(.42,.55)));
      if(tile>.001) {
        vec2 seam = abs(fract((q + .12)/.61)-.5)*.61;
        float grout = 1.-smoothstep(.001,.004+min(.01,fwidth(q.y)),min(seam.x,seam.y));
        lit *= 1.-grout*.145;
        lit += vec3(.034,.021,.007) * (1.-rear) * smoothstep(.03,.2,diffuseColor.r);
        lit += vec3(.001,.46,.237)*exp(-pow(abs(q.x+1.29+.228*q.y)*3.7,2.)-pow(abs(q.y+2.34)*.50,2.));
        lit += vec3(.132,.121,.325)*exp(-pow(abs(q.x+.886+.234*q.y)*2.2,2.)-pow(abs(q.y+2.)*.31,2.));
        lit *= 1.-under*.64;
        lit *= 1.-.72*exp(-dot((q-vec2(3.77,3.78))*vec2(.63,1.27),(q-vec2(3.77,3.78))*vec2(.63,1.27)));
      }
      outgoingLight = mix(outgoingLight,lit,edge);
    }
  }
  #include <opaque_fragment>`;
export function lightOralHall(scene) {
  const receivers = new Set();
  scene.traverse(m=>{
    if(!m.isMesh) return;
    const mat = m.material;
    if(!mat.isMeshStandardMaterial || mat.transparent || receivers.has(mat)) return;
    if(!/^(Oral •|7[789] ·|80 ·|85 ·|88 ·|ceiling_diag$|wall_class$|floor_f1$)/.test(mat.name)) return;
    receivers.add(mat);
    const compile = mat.onBeforeCompile, key = mat.customProgramCacheKey;
    mat.customProgramCacheKey = () => key.call(mat) + '-oral-f1';
    mat.onBeforeCompile = (shader,renderer) => {
      compile.call(mat,shader,renderer);
      shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>',spill);
    };
    if(mat.name==='78 · Нейтральный рассеиватель') mat.emissiveIntensity=.012;
    if(mat.name==='77 · Зелёный акрил') mat.emissiveIntensity=1.15;
    if(mat.name==='77 · Лицевая сталь букв') mat.emissiveIntensity=1.65;
    mat.needsUpdate = true;
  });
}
