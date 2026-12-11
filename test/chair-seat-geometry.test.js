import assert from 'node:assert/strict';
import test from 'node:test';
import {Box3, BoxGeometry, Matrix4} from 'three';
import {auditChairSeatGeometry} from '../tools/chair-seat-geometry.js';

function wood(w, h, d, x, y, z) {
  const geometry = new BoxGeometry(w, h, d);
  geometry.computeBoundingBox();
  const matrix = new Matrix4().makeTranslation(x, y, z);
  return {mesh: {material: {name: 'chair_beech.001'}, geometry},
    matrix, box: new Box3().copy(geometry.boundingBox).applyMatrix4(matrix),
    triangles: geometry.index.array};
}
const floor = () => ({point: {y: 0}});
const chair = (parts, id = 'stable-chair') => ({parts, id, family: 'chair'});

test('a stage-fit chair still requires orientation and stand-up clearance before any seat can exist', () => {
  const good = chair([wood(.40, .03, .40, 0, .44, 0), wood(.40, .30, .03, 0, .62, .18)]);
  const [report] = auditChairSeatGeometry([good], floor);
  assert.deepEqual(report, {id: good.id, supportArea: .16, height: .455, backRise: .315,
    issues: ['requires-orientation-and-egress-review']});
  assert.equal(Object.hasOwn(report, 'position'), false, 'diagnostics do not publish an actionable anchor');
});

test('an isolated backrest, high panel, unrelated prop and stacked platforms cannot become a chair', () => {
  const entries = [
    chair([wood(.40, .26, .027, 0, .44, 0)], 'back-only'),
    chair([wood(.40, .03, .40, 0, .75, 0)], 'high-panel'),
    chair([wood(.4, .03, .4, 0, .45, 0), wood(.4, .03, .4, 0, .75, 0)], 'stacked'),
    {family:'sofa', id:'unrelated', parts:[]},
  ];
  assert.deepEqual(auditChairSeatGeometry(entries, floor).map(({id, issues}) => [id, issues]), [
    ['back-only', ['no-seat-surface']],
    ['high-panel', ['missing-back-above-seat', 'height-outside-chair-range']],
    ['stacked', ['ambiguous-support']],
  ]);
});

test('a structural candidate without reliable floor rays is still rejected', () => {
  let ray = 0;
  const [report] = auditChairSeatGeometry([chair([
    wood(.4, .03, .4, 0, .44, 0), wood(.4, .30, .03, 0, .62, .18),
  ])], () => ++ray === 1 ? floor() : null);
  assert.equal(ray, 4);
  assert.equal(report.height, null);
  assert.deepEqual(report.issues, ['unverified-floor']);
});
