import {profile,launch} from './firefox/driver.mjs';
import {copyFile,mkdtemp,readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import {fixture} from './fixtures/server.mjs';
import {verify} from './firefox/verify.mjs';
import {setTimeout as delay} from 'node:timers/promises';

if (!['stable','esr'].includes(process.argv[2])) throw Error('Expected stable or esr');
await mkdir('dist',{recursive:true});
const esr = process.argv[2]==='esr';
const binary = resolve(process.argv.slice(3).find(arg=>arg && !arg.startsWith('--')) || (esr ? 'dist/esr/core/firefox.exe':'C:/Program Files/Mozilla Firefox/firefox.exe'));
const folder = await mkdtemp(resolve('dist/ff-addon-')); console.log(folder);

if (process.argv.includes('--adapter')) {
  const {integration} = await import('./firefox/integration.mjs');
  await integration({esr,binary,folder});
} else {
  await poc();
}

async function poc() {
  for(const file of ['manifest.json','background.html','background.js'])
    await copyFile('tests/firefox/'+file,folder+'/'+file);
  await mkdir(folder+'/platform/firefox',{recursive:true});
  await copyFile('platform/firefox/network.js',folder+'/platform/firefox/network.js');
  for(const file of ['main.js','settings.js','core/profile-source.js'])
    await copyFile(file,folder+'/'+file.split('/').pop());
  const diff = process.argv.includes('--diff') ? await import('./firefox/differential.mjs') : null;
  const server = await fixture(diff?.diffPage);
  let ff;
  try {
    const bg = folder+'/background.js';
    await writeFile(bg,(await readFile(bg,'utf8')).replace('__FIXTURE__',server.endpoint));
    const xpi = folder+'.xpi';
    execFileSync('python',['-c','import shutil,sys,os; os.replace(shutil.make_archive(sys.argv[1],"zip",sys.argv[1]),sys.argv[2])',folder,xpi]);
    const p = await profile(esr);
    ff = await launch(binary,p);
    console.log(await ff.send('Addon:Install',{path:xpi,temporary:!esr}));
    if (diff) await diff.compare(ff,server);
    else await runSuite(p,xpi);
  } catch (error) {
    await mkdir('dist/diagnostics',{recursive:true});
    await ff?.screenshot('dist/diagnostics/fixture.png');
    throw error;
  } finally {
    try {await ff?.close()} finally {server.close()}
  }

  async function runSuite(p,xpi) {
    const data = {version:ff.capabilities.browserVersion,build:ff.capabilities['moz:buildID'],runs:[]};
    const save = () => writeFile('dist/firefox-'+data.version+'.json',JSON.stringify(data,null,2));
    async function run(mode,path,host='localhost',count=1) {
      const before = await server.control(mode);
      const h = server.hits.length, r = server.reports.length;
      const pages = [];
      for(let i=0;i<count;i++) {
        await ff.nav(server.origin(host)+'/'+path+'?'+i);
        if(['loadtest','cache'].includes(path)) {
          for(let j=0;j<500 && !await ff.js('return document.title');j++) await delay(20);
        }
        pages.push(await ff.js('const d=document.documentElement.dataset; return {first:JSON.parse(d.first),related:JSON.parse(d.related||"null"),leak:d.leak||false,title:document.title}'));
      }
      await delay(120);
      const after = await server.control('status');
      const hits = server.hits.slice(h).filter(x=>x.url!=='/favicon.ico');
      const reports = server.reports.slice(r);
      data.runs.push({mode,path,host,before,pages,hits,reports,after});
      console.log(mode,path,host,hits.length,reports.length,pages[0].first.language,hits[0]?.values,pages[0].title);
      await save();
    }
    await run('off','native');
    await run('on','early','localhost',100);
    await run('status','strict');
    await run('status','related');
    for(const mode of ['include','exclude']) {
      for(const host of ['localhost','127.0.0.1']) await run(mode,'frames',host);
      await run(mode,'hidden');
    }
    await run('include','redirect');
    await run('on','cache');
    await run('status','denied','127.0.0.3');
    for(const mode of ['second','off','off','on']) await run(mode,'change');
    for(const mode of ['bare','on','on','bare','bare','on','on','bare','bare','on']) await run(mode,'loadtest');
    await run('second','restore');

    async function restart() {
      await delay(2000);
      await ff.close();
      ff=null;
      server.reset();
      const h=server.hits.length,r=server.reports.length;
      ff=await launch(binary,p);
      await delay(3000);
      const result={
        first:await ff.js('return document.documentElement.dataset.first || null'),
        url:(await ff.send('WebDriver:GetCurrentURL')).value,
        hits:server.hits.slice(h),reports:server.reports.slice(r)
      };
      if(!esr) await ff.send('Addon:Install',{path:xpi,temporary:true});
      result.status=await server.control('status');
      return result;
    }
    data.cold=await restart();
    await run('status','after-restart');
    await run('off','restore-off');
    data.disabled=await restart();
    await run('status','after-disabled');
    await save();
    verify(data);
  }
}
