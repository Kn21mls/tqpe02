// Refresh the independent golden digest after a deliberate hunt-station.js change.
import {createHash} from 'node:crypto';
import {stationTask} from '../../../hunt-station.js';

const rows = [];
for (const seed of [0,1,2,3,11,64500,1735263395,4294967295]) {
  for(let i=0;i<8;i++) {
    let stages = 1;
    for(let step=0;step<stages;step++) {
      const t = stationTask(seed,i,step,null,true);
      stages = t.stages;
      rows.push([t.kind,t.stages,t.sequence ?? t.initial ?? t.sample ?? t.order,t.choices ?? []]);
    }
  }
}
console.log(rows.length, createHash('sha256').update(JSON.stringify(rows)).digest('hex'));
