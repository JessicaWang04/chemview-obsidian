// SPDX-License-Identifier: MPL-2.0
import {build,context} from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const test=process.argv.includes('test');
const watch=process.argv.includes('watch');
const dest='dist/chemview';
function check(){
 const r=spawnSync(process.execPath,[require.resolve('typescript/bin/tsc'),'--noEmit'],{stdio:'inherit'});
 if (r.status!==0) process.exit(1);
}
if (test) {
 const names=fs.readdirSync('tests').filter(s=>s.endsWith('.test.ts')).map(n=>'tests/'+n);
 await build({entryPoints:names,outdir:'.test-out',bundle:true,platform:'node',target:'node20',outExtension:{'.js':'.cjs'}});
 const r=spawnSync(process.execPath,['--test',...names.map(f=>'.test-out/'+path.basename(f,'.ts')+'.cjs')],{stdio:'inherit'});
 process.exit(r.status??1);
}
if(!watch)check();
const manifest=JSON.parse(fs.readFileSync('manifest.json','utf8'));
if (manifest.version!==JSON.parse(fs.readFileSync('package.json','utf8')).version)throw Error('version mismatch');
const notices=fs.readFileSync('THIRD_PARTY_NOTICES.md','utf8');
if(notices.includes('*/'))throw Error('Unexpected comment end in notices');
const opts={entryPoints:['src/main.ts'],outfile:'main.js',bundle:true,platform:'browser',format:'cjs',target:'es2020',
 metafile:true,banner:{js:'/*! ChemView '+manifest.version+' | MPL-2.0 | Source and license: see the source archive for this GitHub release. https://mozilla.org/MPL/2.0/\n'+notices+'\n*/'},
 external:['obsidian','@codemirror/state','@codemirror/view','@codemirror/language'],
 logLevel:'info', plugins:[{name:'release',setup(b){
 b.onEnd(result=>{
   if(result.errors.length)return;
   fs.mkdirSync(dest,{recursive:true});
   fs.writeFileSync('dist/build-meta.json',JSON.stringify(result.metafile,null,2));
   fs.writeFileSync('styles.css',['base.css','draw.css','viewer.css','spatial.css','lab.css','text.css'].map(n=>fs.readFileSync(n,'utf8')).join('\n'));
   for(const n of ['main.js','manifest.json','styles.css'])fs.copyFileSync(n,dest+'/'+n);
 });
 }}]};
if(watch)await (await context(opts)).watch();
else await build(opts);
