import assert from 'node:assert/strict';

export function verify({version,runs,cold,disabled}) {
  const native = runs[0].pages[0].first;
  const original = runs[0].hits[0].values;
  assert.equal(original.length,1);
  const fr = {language:'fr-FR',languages:['fr-FR','fr'],zone:'Asia/Tokyo',offset:-540};
  const de = {language:'de-DE',languages:['de-DE','de'],zone:'Europe/Berlin',offset:-60};
  const header = p => p===native ? original : [p.languages.join(',')+';q=0.9'];
  assert.notDeepEqual(original,header(fr));
  function check(value,p,count) {
    for(const key of ['language','languages','zone','offset']) assert.deepEqual(value[key],p[key]);
    assert.equal(value.runs,count);
  }
  assert.equal(runs.length,31);
  for(const {path,host,before,after,pages,hits,reports} of runs) {
    const mode = before.mode;
    const active = mode!=='off' && path!=='denied';
    const filtered = mode==='include' || mode==='exclude';
    const apply = active && (!filtered || (mode==='include')===(host==='localhost'));
    const expected = !apply || path==='redirect' ? native : mode==='second' ? de : fr;
    assert.equal(before.created-before.removed,Number(mode!=='off'));
    assert.equal(before.unknown,'');
    assert.equal(pages.length,path==='early'?100:1);
    for(const page of pages) {
      check(page.first,expected,Number(active));
      assert.equal(page.leak,false);
      if(path==='related') {
        assert.equal(page.related.length,2);
        for(const frame of page.related) check(frame,fr,1);
      }
    }
    const frames = path==='frames'||path==='hidden';
    assert.equal(hits.length,frames?6:path==='loadtest'?301:['cache','redirect'].includes(path)?2:pages.length);
    for(const hit of hits) {
      const want = mode==='bare'? native : hit.url.startsWith('/redirect?') ? fr : expected;
      assert.deepEqual(hit.values,header(want),hit.url);
    }
    if(path==='cache') {
      assert.equal(pages[0].title,'done');
      assert.equal(hits[1].url,'/cached');
    }
    if(frames) {
      assert.equal(reports.length,3);
      for(const child of ['/middle','/inner']) {
        const row = reports.find(r=>r.path===child);
        const masked = row.ancestors.at(-1)==='null';
        check(row,masked?native:expected,1);
        if(masked && apply) console.warn(version,'JS/native vs network/profile',child);
        if(path==='frames') assert.equal(new URL(row.ancestors.at(-1)).hostname,host);
      }
      const assets = after.trace.filter(t=>t.url.includes('/asset?'));
      assert.equal(assets.length,3);
      for(const t of assets) {
        assert.equal(t.host,host);
        assert.ok(t.documentUrl);
      }
      assert.deepEqual(assets.map(t=>t.frameAncestors.length).sort(),[0,1,2]);
    }
    if(path==='loadtest') {
      assert.ok(Number(pages[0].title)>0);
      assert.equal(after.costs.length,mode==='on'?300:0);
    }
  }
  assert.equal(disabled.status.mode,'off');
  assert.equal(disabled.status.created,0);
  assert.ok(disabled.url.includes('/restore-off?'));
  check(JSON.parse(disabled.first),native,0);
  assert.deepEqual(disabled.hits.find(h=>h.url.startsWith('/restore-off?')).values,original);
  assert.equal(runs.at(-3).before.mode,'second');
  assert.equal(runs.at(-1).before.mode,'off');
  assert.equal(cold.status.mode,'second');
  assert.ok(cold.url.includes('/restore?'));
  const restored = JSON.parse(cold.first);
  const hit = cold.hits.find(h=>h.url.startsWith('/restore?'));
  assert.ok(hit);
  check(restored,restored.runs?de:native,restored.runs?1:0);
  assert.ok([header(de),original].some(h=>JSON.stringify(h)===JSON.stringify(hit.values)));
  console.log(version,'restore request / inline / background / ready',
    [hit.at,restored.at,cold.status.started,cold.status.ready].map(t=>t-hit.at),hit.values,restored.language);
  for(const mode of ['bare','on']) {
    const batch = runs.filter(r=>r.path==='loadtest' && r.mode===mode);
    const times = batch.map(r=>Number(r.pages[0].title)).sort((a,b)=>a-b);
    assert.equal(times.length,5);
    console.log(version,mode,times,'max callback ms',Math.max(0,...batch.flatMap(r=>r.after.costs)));
  }
}
