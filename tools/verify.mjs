// SPDX-License-Identifier: MPL-2.0
import {readFileSync as read, readdirSync as list,writeFileSync as save} from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const json=f=>JSON.parse(read(f,'utf8'));
const pkg=json('package.json'), manifest=json('manifest.json'), lock=json('package-lock.json');
for(const v of [pkg.version,lock.version,lock.packages[''].version])assert.equal(v,manifest.version);
assert.equal(pkg.license,lock.packages[''].license);
assert.match(manifest.version,/^\d+\.\d+\.\d+$/);
assert.ok(manifest.description.length<=250&&manifest.description.endsWith('.'));
assert.equal(manifest.id,'chemview');
assert.equal(pkg.private,true);
const meta=json('dist/build-meta.json');
const inputs=Object.keys(meta.inputs);
assert.ok(inputs.length>0&&inputs.every(f=>/^src\/[\w/-]+\.ts$/.test(f)));
const external=meta.outputs['main.js'].imports;
assert.ok(external.every(x=>x.external&&['obsidian','@codemirror/state','@codemirror/view','@codemirror/language'].includes(x.path)));
const raw=read('main.js','utf8');
assert.ok(raw.includes('BSD 3-Clause License')&&raw.includes('Rational Discovery LLC'));
assert.doesNotMatch(raw,/\b(fetch|eval|requestUrl|WebSocket|XMLHttpRequest|sendBeacon)\s*\(|\.innerHTML\s*=|sourceMappingURL|[a-z]:\\Users\\/i);
assert.doesNotMatch(read('styles.css','utf8'),/@import|url\s*\(/i);
const names=['main.js','manifest.json','styles.css'];
assert.deepEqual(list('dist/chemview').sort(),names);
const hash={};
for(const name of names){
 const bytes=read(name);assert.deepEqual(bytes,read('dist/chemview/'+name));
 hash[name]=createHash('sha256').update(bytes).digest('hex');
}
const deps=Object.entries(lock.packages).filter(([key])=>key).map(([key,v])=>{
 assert.ok(v.dev&&v.integrity&&v.resolved.startsWith('https://registry.npmjs.org/'),key);
 assert.ok(v.license,key);
 return [key,v.version,v.license,v.optional??false]
});
for(const rel of ['examples/反应与化学计量.md','examples/冻结记录示例.md']){
 const md=read(rel,'utf8');
 const r=JSON.parse(md.split('\x60\x60\x60chemview-reaction\n')[1].split('\n\x60\x60\x60')[0]);
 assert.equal(r.rows.length,4);
 if(r.frozen)assert.ok(md.includes(r.snapshot));
}
const status={version:pkg.version,hash,inputs,external,deps};
save('dist/checks.json',JSON.stringify(status,null,2));
console.log('Checked',inputs.length,'inputs,',deps.length,'locked development packages, imports:',external.map(x=>x.path).join(', '));

