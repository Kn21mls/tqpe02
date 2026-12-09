import {Group, Mesh, MeshStandardMaterial, SphereGeometry, CapsuleGeometry, Vector3,
  Sprite, SpriteMaterial, CanvasTexture, SRGBColorSpace} from 'three';

function nameTag(name) {
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 72;
  const ctx = canvas.getContext('2d');
  ctx.font = 'bold 36px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const width = Math.min(504, Math.ceil(ctx.measureText(name).width) + 34);
  ctx.fillStyle = '#10180eee'; ctx.fillRect((512-width)/2,4,width,64);
  ctx.fillStyle = '#e4ffc2'; ctx.fillText(name,256,36,470);
  const map = new CanvasTexture(canvas); map.colorSpace = SRGBColorSpace;
  const label = new Sprite(new SpriteMaterial({map, transparent:true, depthWrite:false}));
  label.position.y = 1.68; label.scale.set(1.9,.27,1);
  return label;
}

export function createMultiplayer(scene, camera, eyeHeight, heading, request, invalidate) {
  const button = document.getElementById('together'), avatars = new Map();
  const sphere = new SphereGeometry(1,12,10), capsule = new CapsuleGeometry(1,1,4,12);
  const surface = color => new MeshStandardMaterial({color});
  const jacket = surface(0x23534d), pants = surface(0x343f55), skin = surface(0xb78767), hair = surface(0x312b28);
  let session, timer, inFlight;
  function avatar(peer) {
    const root = new Group();
    function part(shape,mat,x,y,z,w,h,d) {
      const m = new Mesh(shape,mat); m.position.set(x,y,z); m.scale.set(w,h,d); root.add(m); return m;
    }
    part(capsule,jacket,0,.9,0,.18,.16,.10);
    part(sphere,skin,0,1.29,0,.12,.15,.12);
    part(sphere,hair,0,1.37,.014,.123,.09,.12);
    const limbs = [-1,1].map(s => [
      part(capsule,pants,.089*s,.35,0,.07,.23,.08),
      part(capsule,jacket,.20*s,.87,0,.055,.15,.055)
    ]);
    const tag = nameTag(peer.name); root.add(tag);
    root.position.set(peer.x,peer.y,peer.z);root.rotation.y=peer.yaw;
    scene.add(root);
    return {root,tag,name:peer.name,limbs,target:new Vector3(),yaw:peer.yaw,phase:0};
  }
  function remove(id,a) {
    scene.remove(a.root); a.tag.material.map.dispose(); a.tag.material.dispose(); avatars.delete(id);
  }
  function clear() {
    for (const [id,a] of avatars) remove(id,a);
    invalidate();
  }
  async function poll(key) {
    if (session !== key) return;
    let delay = 1000;
    try {
      const {x,y,z} = camera.position;
      inFlight = request({key,x,y:y-eyeHeight,z,yaw:heading()});
      const {peers} = await inFlight;
      if (session !== key) return;
      const ids = new Set();
      for (const peer of peers) {
        ids.add(peer.id);
        let a = avatars.get(peer.id);
        if (a && a.name !== peer.name) { remove(peer.id,a); a=null; }
        if (!a) { a=avatar(peer); avatars.set(peer.id,a); }
        a.target.set(peer.x,peer.y,peer.z); a.yaw=peer.yaw;
      }
      for (const [id,a] of avatars) if (!ids.has(id)) remove(id,a);
      button.textContent = 'Вместе · ' + (avatars.size+1);
      delay = avatars.size ? 650 : 1800;
      invalidate();
    } catch {
      if (session !== key) return;
      clear(); button.textContent = 'Нет связи · повторяем'; delay = 4000;
    } finally {
      if (session === key) timer=setTimeout(() => poll(key),delay);
    }
  }
  function stop() {
    if (!session) return;
    const key=session;
    session=null; clearTimeout(timer); clear();
    button.setAttribute('aria-pressed','false'); button.textContent='Играть вместе';
    Promise.resolve(inFlight).catch(()=>{}).then(()=>request({key,leave:true})).catch(()=>{});
  }
  button.onclick = () => {
    if (session) return stop();
    session=Array.from(crypto.getRandomValues(new Uint8Array(16)), b=>b.toString(16).padStart(2,'0')).join('');
    button.setAttribute('aria-pressed','true'); button.textContent='Подключение…'; poll(session);
  };
  function update(dt) {
    let changed=false;
    for (const a of avatars.values()) {
      const p=a.root.position, gap=p.distanceTo(a.target);
      const angle=Math.atan2(Math.sin(a.yaw-a.root.rotation.y),Math.cos(a.yaw-a.root.rotation.y));
      const blend=1-Math.exp(-dt*5);
      const near=Math.hypot(camera.position.x-p.x,camera.position.z-p.z)<.29 && Math.abs(camera.position.y-p.y-eyeHeight)<.55;
      if (a.root.visible===near) {a.root.visible=!near;changed=true;}
      if (gap<.004 && Math.abs(angle)<.003) continue;
      const stride=gap>6 ? 0 : Math.min(gap*blend,.25);
      if (gap>6) p.copy(a.target); else p.lerp(a.target,blend);
      a.root.rotation.y+=angle*blend;
      a.phase+=stride*5;
      const swing=Math.sin(a.phase)*Math.min(gap,.48);
      a.limbs.forEach(([leg,arm],i)=>{leg.rotation.x=i?swing:-swing;arm.rotation.x=-leg.rotation.x;});
      changed=true;
    }
    return changed;
  }
  return {stop,update};
}
