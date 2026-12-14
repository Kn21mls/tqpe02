import assert from 'node:assert/strict';
import test from 'node:test';
import {createBodyCamera} from '../camera-stagger.js';

test('RC07: identical time and corrected travel give the same response at 30/60/120 Hz',()=>{
  const poses=[30,60,120].map(hz=>{
    const view=createBodyCamera();
    view.update(1/hz,0,0,0,true,false,false,false,0);
    for(let frame=1;frame<=hz/2;frame++){
      view.update(1/hz,2.4/hz,1/hz,0,true,false,false,false,frame/hz);
      assert.ok(view.y<=0 && view.y>=-.052 && Math.abs(view.roll)<.007);
    }
    const pose=[view.y,view.roll];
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
  for(const pose of poses.slice(1)) for(let i=0;i<2;i++) assert.ok(Math.abs(pose[i]-poses[0][i])<1e-9);
});

test('RC07: bank takes the short arc, clears on reset and suppresses jumps, walls and air travel',()=>{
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

test('RC07: sway alternates at the audible student sole contacts, not fallback stride distances',()=>{
  for(const [name,duration,marker] of [['walk',1,92/240],['grip_walk',1,92/240],['run',2/3,94/240]]){
    const view=createBodyCamera(), clip={name,duration};
    const action={getClip:()=>clip,getEffectiveWeight:()=>1,time:0};
    const rolls=[];
    for(let i=0;i<=180;i++){
      action.time=((marker+i/120)%1)*duration;
      view.update(1/120,.02,0,0,true,false,name==='run',false,0,action);
      if(i>=60 && i%30===0) rolls.push(view.roll);
    }
    assert.ok(rolls[0]<-.002 && rolls[2]>.002 && rolls[4]<-.002);
    assert.ok(Math.abs(rolls[1])+Math.abs(rolls[3])<1e-6);
  }
});
