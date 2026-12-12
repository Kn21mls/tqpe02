import {MathUtils,Quaternion,Vector3} from 'three';

// Pivot Lab's two-link solve, driven here by observed travel and yaw. Everything
// happens in rig space after the mixer, before hand IK. Never write the root.
const up = new Vector3(0,1,0), down = new Vector3(0,-1,0);
const clamp = MathUtils.clamp;
const wrap = v => Math.atan2(Math.sin(v),Math.cos(v));

export function createStudentContact(rig) {
  const joints=new Map();
  rig.traverse(o=>{if(o.isBone) joints.set(o.userData.name,o);});
  const hips=joints.get('hips'), chest=joints.get('chest');
  const legs=['L','R'].map(side=>['thigh','shin','foot'].map(k=>joints.get(k+'.'+side)));
  if(!hips || !chest || legs.some(([a,b,c],i)=>a?.parent!==hips || b?.parent!==a || c?.parent!==b ||
    Math.abs(a.position.x-(i ? -.095:.095))>.001 || Math.abs(b.position.y-.43)>.001 ||
    Math.abs(c.position.y-.41)>.001)) return null;
  rig.updateMatrixWorld(true);
  const bones=[hips,chest,...legs.flat()];
  const saved=bones.map(b=>b.quaternion.clone()), savedHip=hips.position.clone();
  const soles=legs.map(([a,b])=>({
    upper:a.getWorldQuaternion(new Quaternion()),lower:b.getWorldQuaternion(new Quaternion()),
    ankle:new Vector3(), rotation:new Quaternion(), yaw:0, height:0, target:0
  }));
  const hipAt=new Vector3(), dir=new Vector3(), pole=new Vector3(), aim=new Vector3();
  const parent=new Quaternion(), q1=new Quaternion(), q2=new Quaternion(), q=new Quaternion();
  let adjusted=false, settled=false, previousYaw, side=0, advance=1, swing=-1, phase=0, stairTime=0, poll=0, previousY;
  function restore(){
    if(!adjusted)return;
    bones.forEach((b,i)=>b.quaternion.copy(saved[i]));
    hips.position.copy(savedHip);
    adjusted=false;
  }
  function reset(){
    restore();
    settled=false;
    previousYaw=previousY=undefined;
    swing=-1; side=phase=stairTime=poll=0; advance=1;
    for(const s of soles)s.yaw=s.height=s.target=0;
  }
  function solve([thigh,shin,foot],s){
    hipAt.copy(thigh.position).applyQuaternion(hips.quaternion).add(hips.position);
    dir.subVectors(s.ankle,hipAt);
    const reach=clamp(dir.length(),.03,.83995);
    dir.normalize();
    pole.set(0,0,-1).applyAxisAngle(up,s.yaw-side*.3);
    pole.addScaledVector(dir,-dir.dot(pole)).normalize();
    const along=(.43*.43-.41*.41+reach*reach)/(2*reach);
    const lift=Math.sqrt(Math.max(0,.43*.43-along*along));
    q1.setFromUnitVectors(down,aim.copy(dir).multiplyScalar(along).addScaledVector(pole,lift).normalize()).multiply(s.upper);
    q2.setFromUnitVectors(down,aim.copy(dir).multiplyScalar(reach-along).addScaledVector(pole,-lift).normalize()).multiply(s.lower);
    thigh.quaternion.copy(parent.copy(hips.quaternion).invert().multiply(q1));
    shin.quaternion.copy(parent.copy(q1).invert().multiply(q2));
    foot.quaternion.copy(parent.copy(q2).invert().multiply(s.rotation));
  }
  return {reset,restore,
    get active(){return adjusted && !settled;},
    pose(dt,m){
      if (!Number.isFinite(m.yaw) || !dt) return reset();
      const turn=previousYaw===undefined ? 0 : wrap(m.yaw-previousYaw);
      previousYaw=m.yaw;
      const distance=Math.hypot(m.forward||0,m.right||0);
      const moving=distance>dt*.095;
      const follow=1-Math.exp(-dt*16);
      side+=((moving ? m.right/distance : 0)-side)*follow;
      advance+=((moving ? m.forward/distance : 1)-advance)*follow;
      const pivot=!moving && m.speed<.16 && Math.abs(turn)<.8;
      for(const s of soles)s.yaw=pivot ? clamp(s.yaw-turn,-.75,.75) : s.yaw*(1-follow);
      if(!pivot)swing=-1;
      if(pivot && swing===-1 && Math.max(Math.abs(soles[0].yaw),Math.abs(soles[1].yaw))>.115){
        const [l,r]=soles.map(s=>Math.abs(s.yaw));
        swing=Math.abs(l-r)<.01 ? (turn>0?0:1) : l>r?0:1;
        phase=0;
      }
      if(swing>=0){
        const old=phase;
        phase=Math.min(1,phase+dt/.18);
        // The other ankle remains fixed in world space until this shoe lands.
        soles[swing].yaw*=(1-MathUtils.smoothstep(phase,0,1))/Math.max(1e-6,1-MathUtils.smoothstep(old,0,1));
        if(phase===1){soles[swing].yaw=0;swing=-1;}
      }else if(Math.abs(turn)<.0001){
        for(const s of soles)s.yaw*=1-follow;
      }
      const rise=m.groundY-previousY;
      previousY=m.groundY;
      // A stopped foot must stay on its tread after probing goes to sleep.
      // Re-evaluate the support if the stance turns or moves away.
      const planted=soles.some(s=>s.target!==0);
      if(!m.groundAt || Math.abs(rise)>=.245)stairTime=0;
      else if(Math.abs(rise)>.03 || (planted && (moving || Math.abs(turn)>.001)))stairTime=.42;
      stairTime=Math.max(0,stairTime-dt);
      poll-=dt;
      const hold=m.groundAt && !moving && Math.abs(rise)<.001 && planted;
      settled=false;
      if(swing<0 && Math.abs(side)<.003 && advance>.997 && !stairTime &&
         !planted && soles.every(s=>Math.abs(s.yaw)<.003 && Math.abs(s.height)<.002))return;
      adjusted=true;
      bones.forEach((b,i)=>saved[i].copy(b.quaternion));
      savedHip.copy(hips.position);
      const transfer=swing<0 ? 0 : Math.sin(phase*Math.PI)**2;
      const sample=stairTime>0 && poll<=0 && m.groundAt;
      if(sample)poll=.085;
      legs.forEach(([thigh,shin,foot],i)=>{
        const s=soles[i], a=s.ankle;
        q1.multiplyQuaternions(hips.quaternion,thigh.quaternion);
        q2.multiplyQuaternions(q1,shin.quaternion);
        s.rotation.multiplyQuaternions(q2,foot.quaternion);
        a.copy(thigh.position).applyQuaternion(hips.quaternion).add(hips.position)
          .add(aim.copy(shin.position).applyQuaternion(q1)).add(aim.copy(foot.position).applyQuaternion(q2));
        // Redirect the actual animated stride around each hip. Limit medial
        // travel so a sideways step cannot cross through the support ankle.
        const sign=i?-1:1, travel=a.z;
        a.x=sign*clamp(sign*(a.x-travel*side*.75),.052,.35);
        a.z=travel*advance;
        a.applyAxisAngle(up,s.yaw);
        if(i===swing)a.y+=transfer*.048;
        s.rotation.premultiply(q.setFromAxisAngle(up,s.yaw-side*.28));
        if(sample){
          // The v2 sole extends 157 mm in front of the ankle, 67 mm behind.
          // Include the visual body setback, which is absent on network peers.
          const soleZ=a.z+(m.bodyRear ?? 0)-.045;
          const x=m.groundX+a.x*Math.cos(m.yaw)+soleZ*Math.sin(m.yaw);
          const z=m.groundZ+soleZ*Math.cos(m.yaw)-a.x*Math.sin(m.yaw);
          const delta=m.groundAt(x,m.groundY,z)-m.groundY;
          s.target=Math.abs(delta)<.215 ? delta : 0;
        }
        if(!stairTime && !hold)s.target=0;
        s.height+=(s.target-s.height)*(1-Math.exp(-dt*28));
        a.y+=s.height;
      });
      hips.position.x+=.018*transfer*(swing===0?-1:1);
      hips.position.y+=Math.min(0,soles[0].height,soles[1].height)-.019*transfer-.024*Math.abs(side);
      const twist=(soles[0].yaw+soles[1].yaw)*.32-side*.28;
      hips.quaternion.premultiply(q.setFromAxisAngle(up,twist));
      chest.quaternion.premultiply(q.setFromAxisAngle(up,-twist*.75));
      chest.rotation.z-=.045*side;
      legs.forEach((leg,i)=>solve(leg,soles[i]));
      settled=hold && !stairTime && swing<0 && Math.abs(side)<.003 && advance>.997 &&
        soles.every(s=>Math.abs(s.yaw)<.003 && Math.abs(s.height-s.target)<.001);
    }
  };
}
