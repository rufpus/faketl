import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createState} from '../core/state.js';
import {DEFAULT_SETTINGS} from '../settings.js';
import {firefoxAdapter} from '../platform/firefox/adapter.js';
import {topHost, changeHeaders} from '../platform/firefox/network.js';

const source = readFileSync(new URL('../main.js',import.meta.url),'utf8');
const next = {...DEFAULT_SETTINGS,timeZone:'Asia/Tokyo',languages:['fr-FR','fr']};
const off = {...next,enabled:false};
const origins = ['http://*/*','https://*/*'];
const status = {type:'status'};
const save = settings => ({type:'save',settings});
const req = {
  type:'xmlhttprequest',tabId:1,frameId:7,url:'https://resource.invalid/private',
  documentUrl:'https://frame.invalid/secret',requestHeaders:[
    {name:'Accept-Language',value:'ru'}, {name:'X-Test',value:'keep'}, {name:'accept-language',value:'en'}
  ],frameAncestors:[{frameId:3,url:'https://other.test/'},{frameId:0,url:'https://www.example.org/'}]
};

function fixture(t, settings=DEFAULT_SETTINGS) {
  const s = {data:{schemaVersion:2,settings,uiLanguage:'ru'},events:[],allowed:true,fail:{},handlers:new Set(),live:new Set()};
  function check(key) {
    if (s.fail[key]) {
      s.fail[key]--;
      throw Error(key);
    }
  }
  t.mock.method(globalThis,'fetch', async url=>{
    assert.equal(url,'moz-extension://test/main.js');
    check('source');
    return {ok:true,text:async()=>source};
  });
  const api = {
    runtime:{getURL:file=>'moz-extension://test/'+file},
    storage:{local:{
      get:async()=>{check('read');return structuredClone(s.data);},
      set:async values=>{check('write');s.events.push('write');Object.assign(s.data,structuredClone(values));}
    }},
    permissions:{contains:async permissions=>{
      assert.deepEqual(permissions,{origins,permissions:['storage','webRequest','webRequestBlocking']});
      check('permissions');
      return s.allowed;
    }},
    contentScripts:{register:async options=>{
      check('register');
      assert.equal(s.live.size,0);
      assert.deepEqual(options.matches,origins);
      assert.deepEqual([options.world,options.runAt,options.allFrames,options.matchAboutBlank],
        ['MAIN','document_start',true,true]);
      assert.doesNotMatch(options.js[0].code,/faketl\/permit|__pocRuns/);
      s.events.push('register');
      s.live.add(options);
      return {async unregister(){
        check('unregister');
        assert.ok(s.live.delete(options));
        s.events.push('remove');
      }};
    }},
    webRequest:{onBeforeSendHeaders:{
      hasListener:fn=>s.handlers.has(fn),
      addListener(fn,filter,extra){
        check('attach');
        assert.deepEqual(filter,{urls:origins});
        assert.deepEqual(extra,['blocking','requestHeaders']);
        assert.equal(s.handlers.size,0);
        s.handlers.add(fn);
        s.events.push('attach');
      },
      removeListener(fn){
        check('detach');
        assert.ok(s.handlers.delete(fn));
        s.events.push('detach');
      }
    }},
    browserAction:{
      async setBadgeText({text}){s.badge=text;},
      async setBadgeBackgroundColor(){}
    }
  };
  s.api=api;
  s.dispatch=createState(firefoxAdapter(api));
  s.listener=()=>[...s.handlers][0];
  s.code=()=>[...s.live][0]?.js[0].code;
  return s;
}

test('Firefox startup, repeated status and lost listener repair are idempotent',async t=>{
  const s=fixture(t);
  const replies=await Promise.all([status,status,status].map(s.dispatch));
  assert.ok(replies.every(x=>x.ok));
  assert.deepEqual(replies[0].applied,{script:'registered',network:'on'});
  assert.deepEqual(s.events,['register','attach']);
  s.handlers.clear();
  await s.dispatch(status);
  assert.deepEqual(s.events,['register','attach','attach']);
  const fn=s.listener();
  await s.dispatch(save(next));
  await s.dispatch(save(next));
  assert.equal(fn,s.listener());
  assert.deepEqual(s.events.slice(3),['remove','register','write','write']);
  assert.match(s.code(),/Asia\/Tokyo/);
  assert.deepEqual(fn(req).requestHeaders,[req.requestHeaders[1],{name:'Accept-Language',value:'fr-FR,fr;q=0.9'}]);
});

test('Firefox permission loss suspends both resources, restores latest valid edit only',async t=>{
  const s=fixture(t);
  await s.dispatch(status);
  s.allowed=false;
  const reply=await s.dispatch(status);
  assert.equal(reply.ok,false);
  assert.ok(reply.error.causes.some(x=>x.code==='firefoxPermissions'));
  assert.deepEqual([s.live.size,s.handlers.size],[0,0]);
  assert.equal((await s.dispatch(save(next))).error.code,'partialApply');
  assert.equal(s.data.deferred,true);
  s.allowed=true;
  assert.ok((await s.dispatch(status)).ok);
  assert.match(s.code(),/Asia\/Tokyo/);
  assert.equal(s.data.deferred,false);
  s.allowed=false;
  assert.ok((await s.dispatch(save(off))).ok);
  assert.equal((await s.dispatch(save(next))).ok,false);
  s.allowed=true;
  assert.ok((await s.dispatch(status)).ok);
  assert.deepEqual(s.data.settings,off);
  assert.deepEqual([s.live.size,s.handlers.size],[0,0]);
});

for (const fault of ['source','register','attach']) {
  test('Firefox initial failure leaves neither component active: '+fault,async t=>{
    const s=fixture(t);
    s.fail[fault]=1;
    const reply=await s.dispatch(status);
    assert.equal(reply.ok,false);
    assert.equal(reply.error.code,'partialApply');
    assert.deepEqual([s.live.size,s.handlers.size,s.badge],[0,0,'!']);
    assert.ok((await s.dispatch(status)).ok);
    assert.deepEqual([s.live.size,s.handlers.size,s.badge],[1,1,'']);
  });
}

for (const fault of ['write','register','unregister']) {
  test('Firefox active edit rolls back to the previous profile: '+fault,async t=>{
    const s=fixture(t);
    await s.dispatch(status);
    const old=s.code();
    s.fail[fault]=1;
    const result=await s.dispatch(save(next));
    assert.equal(result.error.code,'rolledBack');
    assert.equal(s.code(),old);
    assert.deepEqual(s.data.settings,DEFAULT_SETTINGS);
    assert.equal(s.listener()(req).requestHeaders.at(-1).value,'en-US,en;q=0.9');
  });
}

test('Firefox unconfirmed cleanup stays visible and retries without duplicate registrations',async t=>{
  const s=fixture(t);
  await s.dispatch(status);
  s.fail.unregister=s.fail.detach=s.fail.write=s.fail.read=1;
  const result=await s.dispatch(save(off));
  assert.equal(result.error.code,'partialDisable');
  assert.deepEqual(result.applied,{script:'unknown',network:'unknown'});
  assert.equal(s.listener()(req),undefined);
  assert.equal(s.fail.read,1);
  s.fail.read=0;
  assert.ok((await s.dispatch(status)).ok);
  assert.deepEqual([s.live.size,s.handlers.size],[0,0]);
  assert.deepEqual(s.data.settings,off);
  assert.ok((await s.dispatch(save(next))).ok);
  assert.deepEqual([s.live.size,s.handlers.size],[1,1]);
});

test('Firefox failed rollback does not leave a live header without the saved script',async t=>{
  const s=fixture(t);
  await s.dispatch(status);
  s.fail.register=2;
  assert.equal((await s.dispatch(save(next))).error.code,'rollbackFailed');
  assert.deepEqual([s.live.size,s.handlers.size],[0,0]);
  assert.ok((await s.dispatch(status)).ok);
  assert.match(s.code(),/"timeZone":"UTC"/);
});

test('Firefox top host and unknown frames, tabless requests and both filter modes',()=>{
  assert.equal(topHost({...req,type:'main_frame'}),'resource.invalid');
  assert.equal(topHost({...req,frameId:0}),'frame.invalid');
  assert.equal(topHost(req),'www.example.org');
  for(const siteMode of ['exclude','include']){
    const profile={...next,siteMode,sites:['example.org']};
    assert.equal(!!changeHeaders(profile,'fr',req),siteMode==='include');
    for(const frameAncestors of [[],undefined,[{frameId:0,url:'null'}],[{frameId:7,url:'https://example.org/'}]]) {
      assert.equal(changeHeaders(profile,'fr',{...req,frameAncestors}),undefined);
    }
  }
  assert.equal(changeHeaders(next,'fr',{...req,tabId:-1}),undefined);
  assert.equal(changeHeaders({...next,siteMode:'include'},'fr',req),undefined);
});

test('Firefox request processing never touches storage or retains visited URLs in settings',async t=>{
  const s=fixture(t);
  await s.dispatch(save({...next,sites:['https://chosen.example/private?q=123']}));
  const saved=structuredClone(s.data);
  assert.deepEqual(saved,{schemaVersion:2,settings:{...next,sites:['chosen.example']},deferred:false,pending:null,applyError:null,uiLanguage:'ru'});
  s.fail.read=s.fail.write=1;
  for(let i=0;i<500;i++) s.listener()({...req,url:req.url+i});
  assert.deepEqual(s.fail,{read:1,write:1});
  assert.deepEqual(s.data,saved);
  assert.doesNotMatch(s.code(),/resource\.invalid|private\?q/);
});

test('Firefox entry point only accepts its popup and serializes lifecycle and permission events',async t=>{
  const s=fixture(t);
  const callbacks={};
  const event=name=>({addListener(fn){callbacks[name]=fn;}});
  Object.assign(s.api.runtime,{id:'faketl@rufpus.github.io',onMessage:event('message'),
    onStartup:event('startup'),onInstalled:event('install')});
  Object.assign(s.api.permissions,{onAdded:event('grant'),onRemoved:event('revoke')});
  globalThis.browser=s.api;
  t.after(()=>{delete globalThis.browser;});
  await import('../platform/firefox/background.js');
  const sender={id:s.api.runtime.id,url:s.api.runtime.getURL('popup.html')};
  assert.equal(callbacks.message(save(off),{...sender,id:'foreign'}),false);
  assert.equal(callbacks.message(save(off),{...sender,url:'https://example.org/'}),false);
  await Promise.all([callbacks.install(),callbacks.startup(),callbacks.message(status,sender)]);
  assert.deepEqual(s.events,['register','attach']);
  s.allowed=false;
  await callbacks.revoke();
  assert.deepEqual([s.live.size,s.handlers.size],[0,0]);
  s.allowed=true;
  await callbacks.grant();
  assert.deepEqual([s.live.size,s.handlers.size],[1,1]);
  assert.ok((await callbacks.message(save(off),sender)).ok);
  assert.deepEqual([s.live.size,s.handlers.size],[0,0]);
});

test('Firefox manifest pins identity, minimum version and required permissions',()=>{
  const manifest=JSON.parse(readFileSync(new URL('../platform/firefox/manifest.json',import.meta.url)));
  assert.equal(manifest.manifest_version,2);
  assert.deepEqual(manifest.browser_specific_settings.gecko,{
    id:'faketl@rufpus.github.io',strict_min_version:'153.0',data_collection_permissions:{required:['none']}
  });
  assert.deepEqual(manifest.permissions,['storage','webRequest','webRequestBlocking',...origins]);
  assert.deepEqual(manifest.background,{persistent:true,page:'platform/firefox/background.html'});
});
