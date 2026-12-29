// Finds the panel places of all five nights once, for the published map.
import {writeFile} from 'node:fs/promises';
import {findSchoolPanelSites, packPanelSites} from '../hunt-layout.js';
import {huntNights} from '../hunt-nights.js';
import {soloHuntSchool} from './solo-hunt-school.mjs';

const v107 = process.argv.includes('--v107');
const {map, arena, cast, sweep} = await soloHuntSchool(!v107, v107);
const data = packPanelSites(map, arena, huntNights.map(night => night.grid), grid => findSchoolPanelSites(arena, cast, sweep, grid));
await writeFile(new URL(v107 ? '../hunt-panel-sites-v107.json' : '../hunt-panel-sites.json', import.meta.url), JSON.stringify(data) + '\n');
console.log(Object.entries(data.grids).map(([grid, {sites}]) => grid + ': ' + sites.length).join(', '));
