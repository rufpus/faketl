import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_SETTINGS} from '../settings.js';
import {migrate, storageRecord} from '../core/migration.js';
import {createState} from '../core/state.js';

const profile = {...DEFAULT_SETTINGS,timeZone:'Asia/Tokyo',languages:['fr-FR','fr'],
  siteMode:'include',sites:['example.org','xn--e1afmkfd.xn--p1ai']};
const off = {...profile,enabled:false};
const status = {type:'status'};

function fixture(data) {
  const s = {data,writes:[],events:[],live:false};
  s.dispatch = createState({
    storage:{
      read:async()=>structuredClone(data),
      write:async values=>{
        s.events.push('write');
        if(s.full) throw Error('full');
        s.writes.push(values);
        Object.assign(data,structuredClone(values));
      }
    },
    page:{
      errorCode:'page',
      read:async()=>{if(s.denied) throw Error('permission');return s.live;},
      remove:async()=>{s.live=false;}
    },
    network:{remove:async()=>{}},
    begin:prior=>({
      apply:async()=>{s.live=true;s.events.push('apply');},
      rollback:async()=>{s.live=prior;s.events.push('rollback');}
    }),
    async inspect(settings){
      s.events.push('inspect');
      const state=s.live?'on':'off';
      return {applied:{script:state,network:state},errors:s.live===settings.enabled?[]:[{code:'mismatch'}]};
    },
    async badge(){}
  });
  return s;
}

test('unversioned and v1 profiles migrate once without replacing unrelated keys',async()=>{
  for(const schemaVersion of [undefined,1]) for(const enabled of [false,true]) {
    const s=fixture({schemaVersion,settings:{...profile,enabled,languages:['fr-fr','fr'],
      sites:['пример.рф','https://Example.org/path','example.org']},uiLanguage:'en',extra:42,applyError:'legacy'});
    assert.ok((await s.dispatch(status)).ok);
    assert.deepEqual(s.data,{...storageRecord({...profile,enabled}),uiLanguage:'en',extra:42});
    assert.equal(s.data.schemaVersion,2);
    assert.ok((await s.dispatch(status)).ok);
    assert.equal(s.writes.length,1);
    assert.equal(Object.hasOwn(s.writes[0],'uiLanguage'),false);
    assert.equal(migrate(s.data).mustSave,false);
  }
});

test('partial pending OFF retains committed fields, committed OFF beats pending ON',()=>{
  for(const [settings,pending] of [[profile,{enabled:false}],[off,DEFAULT_SETTINGS],[undefined,off]]) {
    const {desired,deferred}=migrate({settings,pending,deferred:true});
    assert.deepEqual(desired,off);
    assert.equal(deferred,false);
  }
  assert.deepEqual(migrate({settings:profile},off).desired,off);
});

test('new installs and legacy profiles missing site fields get the original defaults',()=>{
  assert.deepEqual(migrate({}).desired,DEFAULT_SETTINGS);
  assert.deepEqual(migrate({settings:{enabled:false}}).desired,{...DEFAULT_SETTINGS,enabled:false});
  assert.equal(migrate({settings:profile,deferred:true}).deferred,true);
});

test('invalid profiles are disabled while valid independent fields survive',async()=>{
  for(const settings of [null,[],{},'bad',{...profile,timeZone:'Invalid/Zone'},{...profile,enabled:1}]) {
    const s=fixture({settings,uiLanguage:'ru'});
    s.live=true;
    const reply=await s.dispatch(status);
    assert.equal(reply.ok,false);
    assert.equal(s.live,false);
    assert.equal(s.data.settings.enabled,false);
    assert.equal(s.data.uiLanguage,'ru');
    if(settings?.sites) assert.deepEqual(s.data.settings.sites,profile.sites);
    const repaired=await s.dispatch(status);
    assert.ok(repaired.ok);
    assert.equal(repaired.notice,'damagedProfile');
    assert.equal(s.writes.length,1);
    assert.equal((await s.dispatch({type:'save',settings:off})).notice,undefined);
  }
});

test('failed enabled migration rolls back and retries only after verification',async()=>{
  const s=fixture({settings:profile,uiLanguage:'en'});
  s.full=true;
  assert.ok((await s.dispatch(status)).error.causes.some(e=>e.code==='migrationFailed'));
  assert.deepEqual(s.events,['inspect','apply','inspect','write','rollback','inspect']);
  assert.equal(s.data.schemaVersion,undefined);
  assert.equal(s.live,false);
  s.full=false;
  assert.ok((await s.dispatch(status)).ok);
  assert.equal(s.data.schemaVersion,2);
});

test('failed pending OFF write still cleans up and can resume after restart',async()=>{
  const s=fixture({settings:profile,pending:{enabled:false},uiLanguage:'en'});
  s.full=s.live=true;
  assert.equal((await s.dispatch(status)).error.code,'partialDisable');
  assert.equal(s.live,false);
  assert.deepEqual(s.data.pending,{enabled:false});
  const restarted=fixture(s.data);
  assert.ok((await restarted.dispatch(status)).ok);
  assert.deepEqual(s.data,{...storageRecord(off),uiLanguage:'en'});
});

test('revoked access postpones enabled migration until restore',async()=>{
  const s=fixture({settings:profile});
  s.denied=true;
  assert.equal((await s.dispatch(status)).ok,false);
  assert.equal(s.writes.length,0);
  s.denied=false;
  assert.ok((await s.dispatch(status)).ok);
  assert.deepEqual(s.data,storageRecord(profile));
});

test('status does not downgrade unknown future schema',async()=>{
  const s=fixture({schemaVersion:99,settings:off});
  assert.equal((await s.dispatch(status)).error.code,'unsupportedSchema');
  assert.equal(s.writes.length,0);
});
