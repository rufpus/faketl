import {execFileSync} from 'node:child_process';
import {strict as assert} from 'node:assert';
import {realm} from '../tests/realm.mjs';

const timeZone = 'America/New_York';
const base = process.argv[2];
const rounds = 5;
const cases = {
  numeric: 'new Date(2026,0,1,0,0,i).getHours()',
  repeated: 'new Date(1767225600123).getHours()',
  distinct: 'new Date(1767225600123+i*86400000).getHours()',
  millis: 'new Date(1767225600123+i).getMilliseconds()',
  setters: 'new Date(1767225600123+i*1000).setMinutes(i%60)%86400000',
  dst: 'new Date(2026,i%2?2:10,i%2?8:1,1,i%180).getTime()%86400000'
};
const versions = [['native', null]];
if (base) versions.push([base, execFileSync('git', ['show', base + ':main.js'], {encoding:'utf8'})]);
versions.push(['workspace', undefined]);
const sums = {};
console.log(JSON.stringify({node:process.version, v8:process.versions.v8, timeZone, rounds, iterations:20000}));
for (const [version, source] of versions) {
  process.env.TZ = source === null ? timeZone : 'UTC';
  for (const [name, expression] of Object.entries(cases)) {
    const run = realm(source === null ? null : {timeZone}, {}, source);
    const code = `(() => {let sum=0; for(let i=0;i<20000;i++) sum+=${expression}; return sum;})()`;
    const sum = run(code);
    if (version === 'native') sums[name] = sum;
    assert.equal(sum, sums[name], version+' '+name);
    const samples = [];
    for (let i=0;i<rounds;i++) {
      const start = performance.now();
      const result = run(code);
      samples.push(+(performance.now()-start).toFixed(2));
      assert.equal(result, sum);
    }
    samples.sort((a,b)=>a-b);
    console.log(JSON.stringify({version,name,medianMs:samples[2],samples,sum}));
  }
}
