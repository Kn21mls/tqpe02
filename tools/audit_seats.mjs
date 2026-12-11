// Read-only review of the released school map or an upcoming packed GLB export.
import {readFile} from 'node:fs/promises';
import {loadMapCollision, readPackedMapJSON} from './check_map_geometry.js';
import {auditChairSeatGeometry} from './chair-seat-geometry.js';
import {inventorySeats} from './seat-inventory.js';
import {scanSchoolProps} from '../school-props.js';

if (process.argv.length > 3) throw new Error('Usage: node tools/audit_seats.mjs [school.glb]');
const manifestURL = new URL('../dist/school-map.json', import.meta.url);
const file = process.argv[2] ?? new URL(JSON.parse(await readFile(manifestURL, 'utf8')).geometry.url, manifestURL);
const bytes = await readFile(file);
const {sourceMeshes, hit} = await loadMapCollision(bytes);
const scanner = scanSchoolProps(sourceMeshes);
const report = inventorySeats(readPackedMapJSON(bytes), sourceMeshes, scanner);
report.chairGeometry = auditChairSeatGeometry(scanner.entries, hit);
console.log(JSON.stringify(report, null, 2));
if (report.anchors.invalid.length) process.exitCode = 1;
