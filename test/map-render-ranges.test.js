import assert from 'node:assert/strict';
import test from 'node:test';
import {BoxGeometry, BufferGeometry, Float32BufferAttribute, Frustum, Matrix4, Mesh,
  MeshBasicMaterial, PerspectiveCamera, Scene, Vector3} from 'three';
import {MeshBVH} from 'three-mesh-bvh';
import {createMapRenderRanges, indexChunkBounds, visibleIndexRange} from '../map-render-ranges.js';

test('every elided chunk has a frustum plane outside all indexed vertices', () => {
  const geometry = new BufferGeometry(), vertices = [], index = [];
  for (let i=0; i<4096; i++) {
    const x = ((i*73)%4096)*.048-98, y = (i%13)*.19;
    vertices.push(x,y,-10,x+.4,y,-10,x,y+.4,-10.1);
    index.push(i*3,i*3+1,i*3+2);
  }
  geometry.setAttribute('position', new Float32BufferAttribute(vertices,3)).setIndex(index);
  const tree = new MeshBVH(geometry);
  const chunks = indexChunkBounds(tree, 4096), range = {}, v=new Vector3();
  let rejected = 0;
  for (let yaw=-1.1; yaw<1.2; yaw+=.17) {
    const c = new PerspectiveCamera(72,1.5,.1,30);
    c.rotation.y = yaw; c.updateMatrixWorld(true);
    const transform = new Matrix4().makeRotationY(.29).scale(new Vector3(-1.8,.9,.65));
    const fr = new Frustum().setFromProjectionMatrix(new Matrix4()
      .multiplyMatrices(c.projectionMatrix,c.matrixWorldInverse).multiply(transform));
    visibleIndexRange(chunks, fr.planes, 4096, range);
    for(let i=0; i<geometry.index.count; i+=3) {
      if (i>=range.start && i<range.start+range.count) continue;
      rejected++;
      assert.ok(fr.planes.some(plane => [i,i+1,i+2].every(j =>
        plane.distanceToPoint(v.fromBufferAttribute(geometry.attributes.position, geometry.index.getX(j))) < -.00001)));
    }
  }
  assert.ok(rejected > 30000, 'test must exercise substantial exclusions');
  assert.equal(indexChunkBounds(new MeshBVH(geometry,{indirect:true}),4096),null);
});

test('the render-only proxy shares index/attributes, restores state and falls back after geometry changes', () => {
  const scene = new Scene();
  const g = new BoxGeometry(150,1,2,1600,1,1);
  g.clearGroups(); g.boundsTree = new MeshBVH(g);
  const source = new Mesh(g,new MeshBasicMaterial({name:'wall_int'}));
  source.position.z=-8;
  const excluded = new Mesh(g,new MeshBasicMaterial({name:'wall_int',transparent:true}));
  scene.add(source,excluded);scene.updateMatrixWorld(true);
  const original = [g.drawRange.start,g.drawRange.count,g.index];
  const ranges = createMapRenderRanges([source,excluded],new Map());
  assert.equal(scene.children.length,3, 'transparent material must not be proxied');
  const proxy=scene.children[2];
  const camera = new PerspectiveCamera(60,1,.1,150);
  ranges.begin(camera);
  assert.equal(source.visible,false);
  assert.equal(proxy.visible,true);
  assert.ok(proxy.geometry.drawRange.count < g.index.count);
  assert.equal(proxy.geometry.index,g.index);
  assert.equal(proxy.geometry.attributes.position,g.attributes.position);
  assert.deepEqual([g.drawRange.start,g.drawRange.count,g.index],original);
  ranges.end();
  assert.equal(source.visible,true);assert.equal(proxy.visible,false);

  g.index.needsUpdate=true; // A mutable source is never culled with old bounds.
  ranges.begin(camera);
  assert.equal(source.visible,true);assert.equal(proxy.visible,false);
  ranges.end();
});
