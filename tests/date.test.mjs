import test from 'node:test';
import assert from 'node:assert/strict';
import {realm} from './realm.mjs';

function compare(timeZone, expression) {
  // TZ is changed only in this Node test process. Chrome is never emulated.
  const previous = process.env.TZ;
  try {
    process.env.TZ = timeZone;
    const expected = structuredClone(realm(null)(expression));
    process.env.TZ = 'UTC';
    const actual = structuredClone(realm({timeZone})(expression));
    assert.deepEqual(actual, expected, timeZone);
  } finally {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  }
}

test('en-US local round trip does not add Tokyo minus Moscow a second time', () => {
  const previous = process.env.TZ;
  try {
    process.env.TZ = 'Europe/Moscow';
    const run = realm({timeZone:'Asia/Tokyo', languages:['en-US']});
    const values = run('(' + function () {
      const d = new Date('2026-12-26T09:51:38Z');
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const text = d.toLocaleString('en-US', {timeZone});
      const local = new Date(text);
      const minutes = -d.getTimezoneOffset() + Math.round((local - d) / 60000);
      return [minutes, local.toJSON(), Date.parse(text), local.getDate(), local.getHours(),
        new Date('12/26/2026, 6:51:38 PM GMT').toJSON(),
        new Date('12/26/2026, 12:00:00 AM').toJSON(),
        new Date('12/26/2026, 12:00:00 PM').toJSON()];
    } + ')()');
    assert.deepEqual([...values], [540,'2026-12-26T09:51:38.000Z',Date.UTC(2026,11,26,9,51,38),26,18,
      '2026-12-26T18:51:38.000Z','2026-12-25T15:00:00.000Z','2026-12-26T03:00:00.000Z']);
  } finally {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  }
});

test('Date ToPrimitive: read once, ordered calls, receiver, default hint and abrupt completion', () => {
  compare('UTC', `(() => {
    const trace=[], sentinel=new RangeError('sentinel');
    function check(value) {
      try { trace.push(['result', new Date(value).getTime()]); }
      catch(e) { trace.push(['throw',e.name,e===sentinel]); }
    }
    let reads=0;
    check({get valueOf(){trace.push('read');return ++reads===1 ? ()=>0 : 0}});
    const fallback={
      get valueOf(){trace.push('valueOf'); return function(){trace.push(this===fallback);return {}}},
      get toString(){trace.push('toString');return function(){trace.push(this===fallback);return '2026-01-01T12:00:00'}}
    };
    check(fallback);
    check({get valueOf(){throw sentinel},get toString(){trace.push('unexpected')}});
    check({valueOf:1,get toString(){throw sentinel}});
    for(const result of [0,'2026-01-01',null,undefined,false,{},123n,Symbol()]) {
      const value={get [Symbol.toPrimitive](){
        trace.push('exotic');return function(hint){trace.push(hint,this===value);return result}
      },get valueOf(){throw sentinel}};
      check(value);
    }
    check({[Symbol.toPrimitive]:null, valueOf(){return 5}});
    check({[Symbol.toPrimitive]:42});
    check({get [Symbol.toPrimitive](){throw sentinel}});
    check({[Symbol.toPrimitive](){throw sentinel}});
    check({valueOf(){return {}},toString(){return {}}});
    const clone=new Date(12345);
    Object.defineProperty(clone,Symbol.toPrimitive,{get(){throw sentinel}});
    check(clone);
    const arg=i=>({[Symbol.toPrimitive](hint){trace.push(i,hint);if(i===2)throw sentinel;return i}});
    try{new Date(arg(0),arg(1),arg(2),arg(3))}catch(e){trace.push(e===sentinel)}
    try{Date.prototype.setHours.call({},arg(4))}catch(e){trace.push(e.name)}
    return trace;
  })()`);
});

const zones = ['UTC','America/New_York','Australia/Lord_Howe','Pacific/Apia','Europe/Moscow','Asia/Kathmandu'];
for (const zone of zones) {
  test(zone+' constructors, getters, local setters, invalid dates and UTC invariants', () => {
    compare(zone, `(() => {
      const methods=['getFullYear','getYear','getMonth','getDate','getDay','getHours','getMinutes',
        'getSeconds','getMilliseconds','getTimezoneOffset','getTime','valueOf','getUTCHours','getUTCDate'];
      const read=d=>[...methods.map(name=>d[name]()),d.toJSON()];
      const rows=[];
      for(const args of [[0],[-1],[NaN],[Infinity],[123.9],[0,1],[99,12,-1],[2026,1,29,24,-10,61,999],
        [2026,2,8,2,30],[2026,10,1,1,30],[2026,9,4,2,15],[2026,3,5,1,45],[2011,11,30,12],
        [2026,2,undefined],[2026,1,1,0,0,0,1,Symbol()],[2026.7,2.5,2.3],['invalid'],
        ['2026-03-08'],['2026-03-08T02:30:00'],['2026-11-01T01:30:00'],['2026-03-08T01:30:00-05:00']]){
        const d=new Date(...args);
        rows.push(read(d));
        if(typeof args[0]==='string')rows.push(Date.parse(args[0]));
        for(const [method,values] of Object.entries({
          setHours:[2,30,0,9],setMinutes:[-1],setSeconds:[100,222],setMilliseconds:[-1],
          setDate:[0],setMonth:[13,5],setFullYear:[2026,1],setYear:[99],setUTCHours:[6],setTime:[-1]
        })){
          const x=new Date(d);
          rows.push([x[method](...values),read(x)]);
        }
      }
      class Custom extends Date {}
      const custom=new Custom(2026,2,8,2,30);
      rows.push(custom instanceof Custom,custom instanceof Date,custom.constructor===Custom,read(custom));
      const bad=new Date(NaN);
      rows.push(bad.toString(),bad.toTimeString(),bad.toDateString(),bad.toLocaleString('!'));
      for(const call of [()=>bad.toISOString(),()=>new Date(1n),()=>new Date(Symbol()),()=>bad.setDate(Symbol()),
          ()=>new Date(0).setHours(),()=>new Date(0).setMinutes(undefined),()=>Date.parse(Symbol())]){
        try{rows.push(call())} catch(e){rows.push(e.name)}
      }
      return rows;
    })()`);
  });
}

test('compatible disambiguation for gaps, overlaps, half-hour and day jumps', () => {
  for (const [timeZone,local,utc] of [
    ['America/New_York','2026-03-08T02:30','2026-03-08T07:30:00.000Z'],
    ['America/New_York','2026-11-01T01:30','2026-11-01T05:30:00.000Z'],
    ['Australia/Lord_Howe','2026-10-04T02:15','2026-10-03T15:45:00.000Z'],
    ['Australia/Lord_Howe','2026-04-05T01:45','2026-04-04T14:45:00.000Z'],
    ['Pacific/Apia','2011-12-30T12:00','2011-12-30T22:00:00.000Z']
  ]) assert.equal(realm({timeZone})(`new Date('${local}').toISOString()`),utc);
});

test('local cache preserves both sides of non-hour transitions and date bounds', () => {
  for (const zone of zones) compare(zone,`(() => {
    const times = [-8640000000000000,8640000000000000];
    for(const stamp of ['2026-03-08T07:00Z','2026-11-01T06:00Z','2026-10-03T15:30Z',
      '2026-04-04T15:00Z','2011-12-30T10:00Z','1985-12-31T18:30Z']){
      for(const diff of [0,1,-1,-1800000,1800000,0])times.push(Date.parse(stamp)+diff);
    }
    return times.map(t=>{const d=new Date(t);return [d.getFullYear(),d.getMonth(),d.getDate(),d.getDay(),
      d.getHours(),d.getMinutes(),d.getSeconds(),d.getMilliseconds(),d.getTimezoneOffset()]});
  })()`);
});

test('deterministic Intl call budget for hot and cold Date paths', () => {
  const run = realm({timeZone:'America/New_York'}, {}, undefined, true);
  const count = (expr,n=20000) => run(`calls=0; for(let i=0;i<${n};i++) { ${expr}; } calls`);
  assert.equal(count('new Date(i-10000).getMilliseconds()'),0);
  assert.ok(count('new Date(2026,0,1,0,0,i).getHours()') <= 36);
  assert.ok(count('new Date(0).getFullYear()') <= 2);
  assert.ok(count('new Date(0).setMinutes(i%60)') <= 4);
  assert.ok(count('new Date(2026,2,8,1,i%180).getHours()') <= 24);
  assert.equal(count('new Date(1800000000000+i*86400000).getHours()',512),512);
  assert.equal(count('new Date(1800000000000+511*86400000).getHours()',1),0);
  // Inserting the 257th day must not discard the most recent 255 entries.
  assert.equal(count('new Date(1800000000000+(510-i)*86400000).getHours()',250),0);
  const utc = realm({timeZone:'UTC'}, {}, undefined, true);
  assert.equal(utc('new Date(2026,0,1).setHours(3); calls'),0);
});
