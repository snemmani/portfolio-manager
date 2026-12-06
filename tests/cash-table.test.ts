import assert from 'node:assert/strict';
import {cashRows} from '../components/dashboard/cash-table';

// Sorted by cash as a share of each portfolio's value, largest first.
const rows=cashRows([
 {name:'Sumedha',value:557852,cash:76883},
 {name:'Nandan',value:239626,cash:63377},
 {name:'Ishaan',value:320808,cash:50216},
 {name:'ShankarIndia',value:506086,cash:52715},
]);
assert.deepEqual(rows.map(r=>r.name),['Nandan','Ishaan','Sumedha','ShankarIndia']);
assert.ok(Math.abs(rows[0].share!-26.448)<0.01);

// A portfolio with no value has no share and sorts last; missing cash counts as zero.
const odd=cashRows([{name:'Empty',value:0,cash:0},{name:'A',value:100,cash:null},{name:'B',value:100,cash:5},{value:1,cash:1}]);
assert.deepEqual(odd.map(r=>r.name),['B','A','Empty']);
assert.equal(odd[2].share,null);
assert.equal(odd[1].cash,0);
assert.deepEqual(cashRows(undefined as any),[]);
console.log('cash table ok');
