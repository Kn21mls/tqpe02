// Isolated authored-pose experiment. Not imported by the game. Geometry is the
// validated v2 skeleton only; the caller owns yaw and foot-anchor movement.
import {Quaternion, Vector3, MathUtils} from 'three';
const up=new Vector3(0,1,0), down=new Vector3(0,-1,0), forward=new Vector3(0,0,-1);
const ease=p=>MathUtils.smoothstep(p,0,1);
const maxAngle=Math.PI/4;
const soleLift=.003; // compensate the measured standing clip's shallow sole overlap

export function createPupilPivotLab(rig) {
  const joints=new Map();
  rig.traverse(n=>{if(n.isBone)joints.set(n.userData.name,n);});
  const hips=joints.get('hips');
  const legs=['L','R'].map(side=>['thigh','shin','foot'].map(part=>joints.get(part+'.'+side)));
  if(!hips || legs.some(leg => leg.some(n=>!n)))return null;
  const qParent=new Quaternion(), bindHips=new Quaternion(), rigQ=new Quaternion();
  const ref=new Vector3(), pivotFeet=[new Vector3(),new Vector3()];
  // Read the bind transforms in rig coordinates, independently of parent yaw.
  rig.updateWorldMatrix(true,true);
  rig.getWorldQuaternion(rigQ).invert();
  hips.getWorldQuaternion(bindHips).premultiply(rigQ);
  if(rig.worldToLocal(hips.getWorldPosition(ref)).distanceTo(new Vector3(0,.95,0))>.001 ||
    bindHips.angleTo(new Quaternion())>.001 ||
    legs.some(([thigh,shin,foot],i) => thigh.parent!==hips || shin.parent!==thigh || foot.parent!==shin ||
      thigh.position.distanceTo(new Vector3(i ? -.095 : .095,-.02,0))>.001 ||
      shin.position.distanceTo(new Vector3(0,.43,0))>.001 ||
      foot.position.distanceTo(new Vector3(0,.41,0))>.001 ||
      rig.worldToLocal(foot.getWorldPosition(pivotFeet[i])).distanceTo(new Vector3(i ? -.095 : .095,.09,0))>.001)) return null;
  const bind=legs.map(leg=>leg.map(joint=>joint.getWorldQuaternion(new Quaternion()).premultiply(rigQ)));
  const hipTarget=new Vector3(), thighAt=new Vector3(), ankle=new Vector3(), direction=new Vector3(), pole=new Vector3(), knee=new Vector3();
  const aim=new Vector3(), thighQ=new Quaternion(), shinQ=new Quaternion(), footQ=new Quaternion();
  const baseHip=hips.position.clone(), baseRot=hips.quaternion.clone();
  const footRest=[new Quaternion(),new Quaternion()];
  let captured=false;
  const rest=legs.map(leg=>leg.map(joint=>joint.quaternion.clone()));
  return {
    captureIdle(){
      rig.updateWorldMatrix(true,true);
      rig.getWorldQuaternion(rigQ).invert();
      baseHip.copy(hips.position); baseRot.copy(hips.quaternion);
      legs.forEach((leg,i)=>{
        const foot=leg[2];
        rig.worldToLocal(foot.getWorldPosition(pivotFeet[i]));
        foot.getWorldQuaternion(footRest[i]).premultiply(rigQ);
        leg.forEach((joint,n)=>rest[i][n].copy(joint.quaternion));
      });
      captured=true;
    },
    reset(){
      hips.position.copy(baseHip); hips.quaternion.copy(baseRot);
      legs.forEach((leg,i)=>leg.forEach((joint,n)=>joint.quaternion.copy(rest[i][n])));
    },
    pose(progress, totalYaw){
      if(!captured||!Number.isFinite(progress)||!Number.isFinite(totalYaw)||Math.abs(totalYaw)>maxAngle||Math.abs(totalYaw)<.01) return false;
      const p=MathUtils.clamp(progress,0,1);
      if(p<=0||p>=1){this.reset(); return true;}
      const yaw=ease(p)*totalYaw;
      const firstSupport=totalYaw>0 ? 1:0;
      // First swing foot lands before the other lifts. Blends halt at the
      // planted endpoints; no translation of the real root, collider or lens.
      const weightShift=Math.sin(Math.PI*p);
      const supportBias=(1-2*ease((p-.42)/.18))*(firstSupport ? -1:1);
      hipTarget.copy(baseHip);
      hipTarget.x+=.018*weightShift*supportBias;
      hipTarget.y-=.026*weightShift*weightShift;
      hips.position.copy(hipTarget);
      const hipRotation=hips.quaternion;
      legs.forEach(([thigh,shin,foot],i)=>{
        const swing=i===firstSupport ? MathUtils.clamp((p-.58)/.42,0,1) : MathUtils.clamp(p/.48,0,1);
        const shoeYaw=ease(swing)*totalYaw-yaw;
        ankle.copy(pivotFeet[i]).applyAxisAngle(up,shoeYaw);
        ankle.y=pivotFeet[i].y + soleLift + .048*Math.sin(Math.PI*swing)**2;
        thighAt.copy(thigh.position).applyQuaternion(hipRotation).add(hipTarget);
        direction.subVectors(ankle,thighAt);
        const length=direction.length();
        direction.divideScalar(Math.max(.0001,length));
        const reach=MathUtils.clamp(length,.03,.8398);
        pole.copy(forward).addScaledVector(direction,-direction.dot(forward)).normalize();
        const a=.43,b=.41, along=(a*a-b*b+reach*reach)/(2*reach);
        knee.copy(thighAt).addScaledVector(direction,along).addScaledVector(pole,Math.sqrt(Math.max(0,a*a-along*along)));
        thighQ.setFromUnitVectors(down,aim.subVectors(knee,thighAt).normalize()).multiply(bind[i][0]);
        aim.copy(direction).multiplyScalar(reach-along).addScaledVector(pole,-Math.sqrt(Math.max(0,a*a-along*along)));
        shinQ.setFromUnitVectors(down,aim.normalize()).multiply(bind[i][1]);
        footQ.setFromAxisAngle(up,shoeYaw).multiply(footRest[i]);
        thigh.quaternion.copy(qParent.copy(hipRotation).invert().multiply(thighQ));
        shin.quaternion.copy(qParent.copy(thighQ).invert().multiply(shinQ));
        foot.quaternion.copy(qParent.copy(shinQ).invert().multiply(footQ));
      });
      return true;
    },
  };
}
