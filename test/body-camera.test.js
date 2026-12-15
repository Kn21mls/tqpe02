import assert from 'node:assert/strict';
import test from 'node:test';
import {createBodyCamera, strideGain} from '../camera-stagger.js';

test('Body mount: identical time and corrected travel give the same response at 30/60/120 Hz',()=>{
  const poses=[30,60,120].map(hz=>{
    const view=createBodyCamera();
    view.update(1/hz,0,0,0,true,false,false,false,0);
    for(let frame=1;frame<=hz/2;frame++){
      view.update(1/hz,2.4/hz,1/hz,0,true,false,false,false,frame/hz);
      assert.ok(view.y<=0 && view.y>=-.052 && Math.abs(view.roll)<=.045);
    }
    const pose=[view.y,view.roll,view.yaw,view.pitch];
    assert.ok(pose[0]<0 && pose[1]!==0);
    let settled=false;
    for(let frame=0;frame<hz;frame++){
      const wasMoving=view.y!==0 || view.roll!==0;
      const dirty=view.update(1/hz,0,0,0,true,false,false,false,.5);
      if(wasMoving && !view.y && !view.roll){assert.equal(dirty,true);settled=true;}
    }
    assert.equal(settled,true);
    assert.equal(view.update(1/hz,0,0,0,true,false,false,false,.5),false);
    return pose;
  });
  for(const pose of poses.slice(1)) for(let i=0;i<4;i++) assert.ok(Math.abs(pose[i]-poses[0][i])<1e-9);
});

test('Body mount: bank takes the short arc, clears on reset and suppresses jumps, walls and air travel',()=>{
  const view=createBodyCamera();
  const face=yaw=>view.update(1/60,0,0,0,true,false,false,false,yaw);
  face(Math.PI-.01);face(-Math.PI+.01);
  assert.ok(view.roll>0 && view.roll<.001);
  assert.equal(view.reset(),true);
  face(1);face(-1);
  assert.equal(view.roll,0);
  for(let i=0;i<60;i++) view.update(1/60,.05,.05,0,false,false,true,false,-1);
  assert.equal(view.y,0);assert.equal(view.roll,0);
  view.update(1/60,.04,0,0,true,true,false,false,-1);
  assert.ok(view.y<-.03);
  view.update(1/60,2,2,0,true,false,false,false,-1);
  assert.equal(view.y,0);
  for(const dt of [0,NaN,.2]) view.update(dt,0,0,0,true,false,false,false,NaN);
  assert.equal(view.roll,0);assert.equal(view.y,0);
});

test('Body mount: sway alternates at the audible student sole contacts, not fallback stride distances',()=>{
  for(const [name,duration,marker] of [['walk',1,92/240],['grip_walk',1,92/240],['run',2/3,94/240]]){
    const view=createBodyCamera(), clip={name,duration};
    const action={getClip:()=>clip,getEffectiveWeight:()=>1,time:0};
    const rolls=[];
    for(let i=0;i<=180;i++){
      action.time=((marker+i/120)%1)*duration;
      view.update(1/120,.02,0,0,true,false,name==='run',false,0,action);
      if(i>=60 && i%30===0) rolls.push(view.roll);
    }
    assert.ok(rolls[0]<-.012 && rolls[2]>.012 && rolls[4]<-.012);
    assert.ok(Math.abs(rolls[1])+Math.abs(rolls[3])<1e-6);
  }
});

test('Body mount: a turn eases independently in yaw and pitch, then reaches exact rest',()=>{
  const view=createBodyCamera();
  const turn=(yaw,pitch)=>view.update(1/60,0,0,0,true,false,false,false,yaw,null,pitch);
  turn(0,0);turn(.19,-.09);
  assert.ok(view.yaw < -.025 && view.yaw >= -.043);
  assert.ok(view.pitch > .01 && view.pitch <= .028);
  assert.ok(view.roll>0);
  const first=view.yaw;
  turn(.19,-.09);
  assert.ok(view.yaw>first && view.yaw<0);
  for(let i=0;i<100;i++)turn(.19,-.09);
  assert.deepEqual([view.pitch,view.yaw,view.roll,view.y],[0,0,0,0]);
  assert.equal(turn(.19,-.09),false);
  turn(.4,-.15);
  assert.ok(view.reset());
  assert.deepEqual([view.pitch,view.yaw,view.roll,view.y],[0,0,0,0]);
});

test('Body mount: collision stops gait; repeated sprint corners and landings stay bounded',()=>{
  for(const hz of [20,30,60,120]){
    const view=createBodyCamera();
    for(let i=0;i<2*hz;i++){
      view.update(1/hz,4.3/hz,3.1/hz,.16,true,i%10===0,true,false,6*i/hz,null,Math.sin(i/hz));
      assert.ok(view.y<=0 && view.y>=-.052);
      assert.ok(Math.abs(view.yaw)<=.048 && Math.abs(view.pitch)<=.056 && Math.abs(view.roll)<=.045);
    }
    for(let i=0;i<2*hz;i++) view.update(1/hz,0,0,0,true,false,true,false,12);
    assert.deepEqual([view.pitch,view.yaw,view.roll,view.y],[0,0,0,0]);
  }
});

test('Body mount: ease into a lower tread without lifting above the collision eye',()=>{
  const view=createBodyCamera();
  const cross=(rise,drop)=>view.update(1/60,.04,0,rise,true,false,false,false,0,null,0,drop);
  for(let i=0;i<4;i++)cross(0,.17);
  const before=view.y;
  assert.ok(before<-.032);
  cross(-.17,0);
  assert.ok(view.y<=0 && -.17+view.y-before>-.15);
  view.reset();cross(0,1);
  assert.ok(view.y>-.01, 'no anticipation over an unwalkable ledge');
});

test('Body mount: a fast pan through the yaw seam carries past the stop once at all frame rates',()=>{
  let reference;
  for(const hz of [20,30,60,120]){
    const view=createBodyCamera();
    const face=angle=>view.update(1/hz,0,0,0,true,false,false,false,
      Math.atan2(Math.sin(angle),Math.cos(angle)));
    for(let i=0;i<=hz/2;i++) face(2+6*i/hz);
    assert.ok(view.yaw<-.035 && view.yaw>=-.043);
    const samples=[view.yaw,view.roll];
    let peak=0;
    for(let i=1;i<=hz;i++){
      face(5);
      peak=Math.max(peak,view.yaw);
      if(i>=hz/10) assert.ok(view.yaw>=0,'no oscillation after crossing');
      if(i>=hz*.3) assert.ok(view.yaw<.001);
      if(i%(hz/10)===0) samples.push(view.yaw,view.roll);
    }
    assert.ok(peak>.003 && peak<.006);
    assert.equal(face(5),false);
    assert.deepEqual([view.yaw,view.pitch,view.roll,view.y],[0,0,0,0]);
    reference??=samples;
    samples.forEach((value,i)=>assert.ok(Math.abs(value-reference[i])<1e-9));
  }
});

test('Body mount: forward and reverse shift weight in opposite directions and brake at a wall',()=>{
  for(const hz of [20,30,60,120]){
    for(const sign of [-1,1]){
      const view=createBodyCamera();
      const move=d=>view.update(1/hz,d,0,0,true,false,false,false,0,null,0,0,sign*d);
      for(let i=1;i<=hz/2;i++){
        move(2.4/hz);
        if(i===hz/10) assert.ok(sign*view.pitch>.005);
      }
      for(let i=1;i<=hz;i++){
        move(0);
        if(i===hz/10) assert.ok(sign*view.pitch<-.005);
      }
      assert.deepEqual([view.yaw,view.pitch,view.roll,view.y],[0,0,0,0]);
      assert.equal(move(0),false);
    }
  }
});

test('Body mount: invalid clocks or travel cannot leave a stale impulse across a cut',()=>{
  const view=createBodyCamera();
  for(const [dt,forward] of [[Number.MIN_VALUE,0],[1/60,NaN]]){
    view.update(1/60,0,0,0,true,false,false,false,0);
    view.update(1/60,0,0,0,true,false,false,false,.1);
    assert.equal(view.update(dt,0,0,0,true,false,false,false,.2,null,0,0,forward),true);
    assert.deepEqual([view.yaw,view.pitch,view.roll,view.y],[0,0,0,0]);
    assert.equal(view.update(1/60,0,0,0,true,false,false,false,1),false);
  }
});

test('stride strength is visual only, bounded and backwards compatible with the master switch',()=>{
  const gain = value => strideGain({'stride-camera': true, 'stride-intensity': value});
  assert.equal(strideGain({'stride-camera': false, 'stride-intensity': 100}), 0);
  assert.equal(gain(undefined), .65);
  assert.equal(gain(NaN), .65);
  assert.equal(gain(-50), 0);
  assert.equal(gain(0), 0);
  assert.equal(gain(35), .35);
  assert.equal(gain(100), 1);
  assert.equal(gain(120), 1);
});
