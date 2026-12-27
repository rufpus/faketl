import {spawn} from 'node:child_process';
import {createConnection,createServer} from 'node:net';
import {once} from 'node:events';
import {writeFile,mkdtemp} from 'node:fs/promises';
import {resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';

export async function profile(esr) {
  const dir = await mkdtemp(resolve('dist/ff-profile-'));
  const server = createServer().listen(0,'127.0.0.1');
  await once(server,'listening');
  const port = server.address().port;
  server.close();
  const prefs = {
    'marionette.port':port,'browser.startup.page':3,'browser.sessionstore.interval':500,
    'browser.shell.checkDefaultBrowser':false,'browser.startup.homepage_override.mstone':'ignore',
    'browser.aboutwelcome.enabled':false,'browser.tabs.warnOnClose':false,
    ...(esr ? {'xpinstall.signatures.required':false} : {})
  };
  await writeFile(dir+'/user.js',Object.entries(prefs).map(([k,v]) =>
    'user_pref('+JSON.stringify(k)+','+JSON.stringify(v)+');').join('\n'));
  return {dir,port};
}

// Firefox's built-in Marionette protocol, one outstanding command at a time.
export async function launch(binary,{dir,port},{popup=false}={}) {
  const child = spawn(binary,['-headless','-no-remote','-profile',dir,'-marionette',
    ...(popup ? ['--remote-allow-system-access'] : [])],
    {windowsHide:true,stdio:['ignore','ignore','inherit'],env:{...process.env,MOZ_NO_REMOTE:'1',
      ...(popup ? {MOZ_REMOTE_ALLOW_SYSTEM_ACCESS:'1'} : {})}});
  const exited = once(child,'exit');
  let socket;
  try {
    for(let i=0;i<150;i++) {
      socket = createConnection(port,'127.0.0.1');
      try { await once(socket,'connect'); break; }
      catch { await delay(200); }
    }
    socket.setTimeout(45000,()=>socket.destroy(Error('Marionette timeout')));
    const stream = socket[Symbol.asyncIterator]();
    let buf = Buffer.alloc(0), id = 0;
    async function read(){
      for(;;) {
        const pos = buf.indexOf(58);
        if(pos>0) {
          const end = pos+1+Number(buf.subarray(0,pos));
          if(buf.length>=end) {
            const value = JSON.parse(buf.subarray(pos+1,end));
            buf = buf.subarray(end);
            return value;
          }
        }
        const next = await stream.next();
        if(next.done) throw Error('Marionette disconnected');
        buf = Buffer.concat([buf,next.value]);
      }
    }
    await read();
    async function send(method,params={}) {
      const msg = JSON.stringify([0,++id,method,params]);
      socket.write(Buffer.byteLength(msg)+':'+msg);
      const [,reply,error,result] = await read();
      if(error || reply!==id) throw Error(method+' '+JSON.stringify(error));
      return result;
    }
    const {capabilities} = await send('WebDriver:NewSession',popup ? {acceptInsecureCerts:true} : {});
    console.log(capabilities.browserVersion,capabilities['moz:buildID']);
    const nav = url => send('WebDriver:Navigate',{url});
    const js = async script => (await send('WebDriver:ExecuteScript',{script,args:[]})).value;
    async function screenshot(path) {
      try {
        const {value}=await send('WebDriver:TakeScreenshot',{full:false});
        await writeFile(path,Buffer.from(value,'base64'));
      } catch { /* Browser may have exited. Preserve the original failure. */ }
    }
    return {send,nav,js,capabilities,screenshot,async close(){
      try { await send('Marionette:Quit',{flags:['eForceQuit']}); }
      finally { socket.destroy(); await Promise.race([exited,delay(5000,null,{ref:false}).then(()=>child.kill())]); }
    }};
  } catch(error) {socket?.destroy();child.kill();throw error;}
}
