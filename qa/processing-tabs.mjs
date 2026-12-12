// SPDX-License-Identifier: AGPL-3.0-or-later
// Native review of every processing section, retaining real configuration values.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const repo=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const root=await fs.mkdtemp('/tmp/vortice-processing-tabs-');
const project=path.join(root,'reference');await fs.mkdir(project);
for(const item of ['station.toml','processing','source'])await fs.cp(path.join(repo,'examples/cs120-reference',item),path.join(project,item),{recursive:true});
const sourceOriginal=await fs.readFile(path.join(project,'processing/default.toml'),'utf8');
let original=sourceOriginal,configurationFile=path.join(project,'processing/default.toml');
const canonical=(text)=>JSON.parse(execFileSync(path.join(repo,'engine/.venv/bin/python'),['-c','import json,sys,tomllib; from vortice.config.processing import Processing; print(json.dumps(Processing.model_validate(tomllib.loads(sys.stdin.read())).model_dump(mode="json",by_alias=True)))'],{input:text,encoding:'utf8'}));
const driver=process.env.QA_DRIVER??'http://127.0.0.1:4452';
const results=[];let session;
async function request(route,body,method=body?'POST':'GET'){
 const r=await fetch(driver+route,{method,headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(60000),...(body?{body:JSON.stringify(body)}:{})});
 const {value}=await r.json();if(value?.error)throw Error(`${value.error}: ${value.message}`);return value;
}
const wd=(route,body)=>request(`/session/${session}/${route}`,body);
const js=(script,...args)=>wd('execute/sync',{script,args});
async function wait(fn){const end=Date.now()+40000;while(Date.now()<end){if(await fn())return;await new Promise(r=>setTimeout(r,120));}throw Error(await js('return document.body.innerText'));}
async function el(script,...args){let value;await wait(async()=>{value=await js(script,...args);return !!value;});return value;}
async function clickElement(value){
 await js("if(!arguments[0].closest('.mantine-Popover-dropdown'))arguments[0].scrollIntoView({block:'center',inline:'nearest'})",value);
 await new Promise(r=>setTimeout(r,250));
 await wd(`element/${value['element-6066-11e4-a52e-4f735466cecf']}/click`,{});
}
async function click(label){await clickElement(await el("return [...document.querySelectorAll('button,[role=tab],[role=switch]')].find(e=>!e.disabled&&(e.textContent.trim()===arguments[0]||e.getAttribute('aria-label')===arguments[0]))",label));}
async function shot(name){await new Promise(r=>setTimeout(r,200));await fs.writeFile(path.join(root,name+'.png'),Buffer.from(await wd('screenshot'),'base64'));}
async function section(name){await click(name);await js("document.querySelector('.processing-layout').scrollIntoView({block:'start'})");await new Promise(r=>setTimeout(r,200));}
async function type(element,value){
 await clickElement(element);
 await wd('actions',{actions:[{type:'key',id:'keyboard',actions:[{type:'keyDown',value:'\uE009'},{type:'keyDown',value:'a'},{type:'keyUp',value:'a'},{type:'keyUp',value:'\uE009'}]}]});
 await wd(`element/${element['element-6066-11e4-a52e-4f735466cecf']}/value`,{text:`\uE003${value}`});
 assert.equal(await js('return arguments[0].value',element),value);
}
const spikeThreshold=()=>el("return [...document.querySelectorAll('input')].find(e=>e.dataset.testid==='qc.tests.spikes.max_consecutive')");
async function save(){await click('Save configuration');await wait(()=>js("return ![...document.querySelectorAll('button')].some(e=>e.textContent.trim()==='Save configuration') && !document.body.innerText.toLowerCase().includes('unsaved changes')"));}
try{
 for(let n=0;;n++){try{await request('/status');break;}catch(error){if(n>=50)throw error;await new Promise(r=>setTimeout(r,200));}}
 ({sessionId:session}=await request('/session',{capabilities:{alwaysMatch:{'webkitgtk:browserOptions':{binary:process.env.QA_BINARY??path.join(repo,'src-tauri/target/debug/vortice-ui')}}}}));
 await wait(()=>js("return document.body.innerText.includes('Engine 0.1.0')"));
 await js("localStorage.setItem('vortice-ui.sites',JSON.stringify([{root:arguments[0],name:'reference',site:'CS_120 processing review',opened:new Date().toISOString()}]))",project);
 await wd('refresh',{});await wait(()=>js("return !!document.querySelector('.site-actions')"));
 await js("window.__qaErrors=[];window.addEventListener('error',e=>window.__qaErrors.push(e.message));window.addEventListener('unhandledrejection',e=>window.__qaErrors.push(String(e.reason)))");
 await click('Open site');await wait(()=>js("return !!document.querySelector('[role=tab]')"));
 await click('Processing');await wait(()=>js("return !!document.querySelector('.processing-nav')"));
 if(process.argv.includes('--factory-defaults')){
  await click('New variant');
  await type(await el("const label=[...document.querySelectorAll('label')].find(e=>e.textContent==='Variant name');return label&&document.getElementById(label.htmlFor)"),'factory');
  await click('Create');await wait(()=>js("return !document.querySelector('.mantine-Modal-content') && !!document.querySelector('.processing-nav')"));
  configurationFile=path.join(project,'processing/factory.toml');
  original=await fs.readFile(configurationFile,'utf8');const values=canonical(original);
  assert.equal(values.processing.wpl,'point_by_point');assert.equal(values.processing.footprint.model,'kljun_04');
  assert.equal(values.processing.sonic.cross_wind,'auto');assert.equal(values.processing.random_uncertainty.method,'none');
  assert.equal(values.spectral.correct_ghg_block_average,false);assert.equal(values.spectral.correct_ghg_zero_order_hold,false);
  assert.deepEqual(Object.keys(values.qc.tests).filter(name=>values.qc.tests[name].enabled).sort(),['absolute_limits','amplitude_resolution','dropouts','skewness_kurtosis','spikes']);
  await section('Quality control');assert(await js("return document.body.innerText.includes('5 of 12 tests enabled')"));
  results.push({scenario:'New variant uses the factory methods',enabledTests:5});
 }
 for(const [i,name] of ['Periods and inputs','Flux calculations','Quality control','Site and ancillary','Low frequency data','Output','Advanced'].entries()){
  await section(name);assert(await js('return document.documentElement.scrollWidth<=innerWidth+1'),name);
  await shot(`${i+1}-${name.toLowerCase().replaceAll(' ','-')}`);results.push({section:name,browsing:true});
 }
 await section('Quality control');
 if(process.argv.includes('--capture-only')){
  const tests=await js("return [...document.querySelectorAll('details')].find(e=>e.dataset.testid==='qc.tests.section')?.querySelector('summary')");
  if(tests){await clickElement(tests);await shot('quality-expanded-before');}
 }else{
  await wait(()=>js("return document.querySelectorAll('[data-testid^=qc-test-]').length===12"));
  await click('Show Spikes settings');
  const threshold=await el("return [...document.querySelectorAll('input')].find(e=>e.dataset.testid==='qc.tests.spikes.max_consecutive')");
  const initial=await js('return arguments[0].value',threshold);
  await click('Enable Spikes');assert(await js("return arguments[0].matches(':disabled')",threshold));
  await click('Enable Spikes');assert.equal(await js('return arguments[0].value',threshold),initial);
  await shot('quality-spike-settings');
  await click('Record filters');await shot('quality-record-filters');
  await click('Uncertainty');await shot('quality-uncertainty');
  await wd('window/rect',{width:960,height:720});
  for(const name of ['Periods and inputs','Flux calculations','Quality control','Site and ancillary','Low frequency data','Output','Advanced']){
   await section(name);assert(await js('return document.documentElement.scrollWidth<=innerWidth+1'),name+' compact');
  }
  await section('Quality control');await shot('quality-compact');
  await wd('window/rect',{width:1280,height:900});
 }
 assert.equal(await fs.readFile(configurationFile,'utf8'),original);
 if(!process.argv.includes('--capture-only')){
  await section('Quality control');await click('Show Spikes settings');
  const before=canonical(original),expected=structuredClone(before);
  const next=before.qc.tests.spikes.max_consecutive+1;expected.qc.tests.spikes.max_consecutive=next;
  await type(await spikeThreshold(),String(next));await save();
  assert.deepEqual(canonical(await fs.readFile(configurationFile,'utf8')),expected);
  await click('Process data');await click('Processing');await wait(()=>js("return !!document.querySelector('.processing-nav')"));
  await section('Quality control');
  if(!await js("return !!document.querySelector('input[data-testid=\"qc.tests.spikes.max_consecutive\"]')"))await click('Show Spikes settings');
  assert.equal(await js('return arguments[0].value',await spikeThreshold()),String(next));
  await type(await spikeThreshold(),String(before.qc.tests.spikes.max_consecutive));await save();
  assert.deepEqual(canonical(await fs.readFile(configurationFile,'utf8')),before);
  await shot('quality-saved-and-restored');
  results.push({scenario:'QC threshold save, reload and restore',preservesAllOtherSettings:true});
 }
 if(process.argv.includes('--factory-defaults'))assert.equal(await fs.readFile(path.join(project,'processing/default.toml'),'utf8'),sourceOriginal);
 assert.equal(await fs.readFile(path.join(repo,'examples/cs120-reference/processing/default.toml'),'utf8'),sourceOriginal);
 assert.deepEqual(await js('return window.__qaErrors'),[]);
 await fs.writeFile(path.join(root,'results.json'),JSON.stringify({ok:true,results,sourceConfigurationUnchanged:true,binary:process.env.QA_BINARY??'debug'},null,2));
 console.log(`PASS processing tabs. Artifacts: ${root}`);
}catch(error){console.error(error);process.exitCode=1;if(session){await shot('failure').catch(()=>{});await fs.writeFile(path.join(root,'failure.txt'),await js('return document.body.innerText'));}}
finally{if(session)await request(`/session/${session}`,null,'DELETE').catch(()=>{});console.log(`Artifacts: ${root}`);}
