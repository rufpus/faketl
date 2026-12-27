import {createServer} from 'node:http';
import {createServer as createTLS} from 'node:https';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';

export async function fixture(diffPage, tls) {
  const token = '/'+randomUUID();
  const hits = [], reports = [];
  let pending, state, port;
  const origin = host => 'http://'+host+':'+port;
  function handler(req,res) {
    const url = new URL(req.url,origin('localhost'));
    const path = url.pathname;
    if(path===token && req.method==='POST') {
      let body='';
      req.on('data',chunk=>body+=chunk);
      req.on('end',()=>{ state=JSON.parse(body); pending=res; });
      return;
    }
    if(path==='/report') {
      let body='';
      req.on('data',chunk=>body+=chunk);
      req.on('end',()=>{reports.push(JSON.parse(body));res.end('ok')});
      return;
    }
    const values = [];
    for(let i=0;i<req.rawHeaders.length;i+=2)
      if(req.rawHeaders[i].toLowerCase()==='accept-language') values.push(req.rawHeaders[i+1]);
    hits.push({host:req.headers.host,url:req.url,values,at:Date.now()});
    res.setHeader('Cache-Control',path==='/cached'?'max-age=600':'no-store');
    if(path==='/redirect') {
      res.writeHead(302,{Location:origin('127.0.0.1')+'/final'});
      return res.end();
    }
    if(['/cached','/asset','/load','/favicon.ico'].includes(path)) return res.end('ok');
    res.setHeader('Content-Type','text/html');
    if(path==='/diff' && diffPage) return res.end(diffPage(url.search.slice(1)));
    if(path==='/strict') res.setHeader('Content-Security-Policy',"script-src 'nonce-test1234'; object-src 'none'");
    const snapshot = `function snapshot(w) {
      return {runs:w.__pocRuns||0,language:w.navigator.language,languages:Array.from(w.navigator.languages),
        zone:new w.Intl.DateTimeFormat().resolvedOptions().timeZone,
        offset:new w.Date(1704067200000).getTimezoneOffset()};
    }`;
    const first = `const result={...snapshot(window),path:location.pathname,at:Date.now(),
      ancestors:Array.from(location.ancestorOrigins || [])};${snapshot}
      document.documentElement.dataset.first=JSON.stringify(result);
      navigator.sendBeacon('/report',JSON.stringify(result));`;
    let body = '<!doctype html><script nonce="test1234">'+first+'</script>';
    if(path==='/strict') body+='<script>document.documentElement.dataset.leak="yes"</script>';
    if(path==='/frames'||path==='/hidden') {
      body+='<iframe '+(path==='/hidden'?'referrerpolicy="no-referrer"':'')+
        ' src="'+origin('127.0.0.2')+'/middle"></iframe>';
    }
    if(path==='/middle') body+='<iframe src="'+origin('127.0.0.1')+'/inner"></iframe>';
    if(['/frames','/middle','/inner','/hidden'].includes(path)) body+='<script>fetch("/asset?"+location.pathname)</script>';
    if(path==='/related') body+=`<iframe></iframe><iframe srcdoc="<script>document.documentElement.dataset.first=JSON.stringify(snapshot(window));${snapshot}</script>"></iframe>
      <script>onload=()=>document.documentElement.dataset.related=JSON.stringify([snapshot(frames[0]),JSON.parse(frames[1].document.documentElement.dataset.first)])</script>`;
    if(path==='/cache') body+='<script>fetch("/cached").then(r=>r.text()).then(()=>fetch("/cached")).then(()=>document.title="done")</script>';
    if(path==='/loadtest') body+=`<script>
      const start=performance.now();let next=0;
      async function worker(){while(next<300)await (await fetch('/load?'+next++)).text()}
      Promise.all(Array.from({length:8},worker)).then(()=>document.title=String(performance.now()-start))
    </script>`;
    res.end(body);
  }
  const servers = [];
  for(const ip of ['127.0.0.1','127.0.0.2','127.0.0.3']) {
    const server=createServer(handler).listen(port||0,ip);
    await once(server,'listening');
    servers.push(server);
    port=server.address().port;
  }
  async function wait() {
    for(let i=0;!pending && i<400;i++) await delay(50);
    if(!pending || state.error) throw Error(state?.error || 'Background timeout');
    return state;
  }
  let secure;
  if (tls) {
    const server = createTLS(tls,handler).listen(0,'127.0.0.1');
    await once(server,'listening');
    servers.push(server);
    secure = 'https://127.0.0.1:'+server.address().port;
  }
  return {origin,secure,hits,reports,endpoint:origin('127.0.0.1')+token,
    async control(name) {
      await wait();
      pending.end(name);pending=null;
      return wait();
    },
    reset(){pending=null;state=null},
    close(){for(const s of servers){s.close();s.closeAllConnections()}}
  };
}
