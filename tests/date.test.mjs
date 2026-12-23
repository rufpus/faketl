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
