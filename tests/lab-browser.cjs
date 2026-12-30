// SPDX-License-Identifier: MPL-2.0
// Run from project root with Playwright installed or PLAYWRIGHT_PATH set.
const {chromium}=require(process.env.PLAYWRIGHT_PATH||'playwright');
const fs=require('fs'),assert=require('assert/strict');
const out=process.env.CV_OUTPUT||'dist/lab-test';fs.mkdirSync(out,{recursive:true});
(async()=>{
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||undefined});
try{
const page=await browser.newPage({viewport:{width:1420,height:920},offline:true});
const errors=[];page.setDefaultTimeout(4500);page.on('pageerror',e=>errors.push(e.message));
await page.setContent('<!doctype html><body><div id="read"></div></body>');
await page.addStyleTag({content:'*{box-sizing:border-box}body{--background-secondary:#f1f2f5;--background-primary:white;--background-modifier-border:#d6d8df;--text-normal:#202327;--interactive-accent:#6755c8;--text-accent:#5e46bb;--text-success:#0f785c;--text-warning:#a86b03;--text-error:#b03828;--text-muted:#636570;--text-faint:#767987;--font-ui-medium:15px;--font-ui-small:14px;--font-ui-large:20px;--radius-s:5px;--radius-m:9px;--background-modifier-hover:#f5f4fb;font:16px/1.5 "Microsoft YaHei",Arial;color:var(--text-normal);background:var(--background-secondary)}.modal-container{position:fixed;inset:0;background:#32354136;display:grid;place-items:center}.modal{width:710px;max-height:95vh;overflow:auto;padding:22px;border-radius:12px;background:var(--background-primary)}.modal-title{font-weight:bold;font-size:20px;margin-bottom:12px}button,input,select{color:inherit;font:var(--font-ui-medium) "Microsoft YaHei";min-height:32px;border:1px solid var(--background-modifier-border);border-radius:6px;background:white;padding:4px 8px}button:disabled{opacity:.5}button:hover{background:#f2f1fa}input[type=checkbox],input[type=radio]{min-height:0;accent-color:#6755c8}.mod-cta{background:#6755c8!important;color:white}#read{margin:50px auto;max-width:840px;background:white;padding:20px}'});
await page.addStyleTag({path:'styles.css'});
await page.evaluate(()=>{
 window.activeDocument=document;
 window.createDiv=()=>document.createElement('div');
 window.createEl=tag=>document.createElement(tag);
 window.createSvg=tag=>document.createElementNS('http://www.w3.org/2000/svg',tag);
 const proto=HTMLElement.prototype;
 proto.createEl=function(tag,opts={}){let e=document.createElement(tag);e.className=opts.cls||'';if(opts.text)e.textContent=opts.text;for(const k of ['type','value','placeholder'])if(k in opts)e[k]=opts[k];for(const k in opts.attr)e.setAttribute(k,opts.attr[k]);this.append(e);return e};
 for(const tag of ['Div','Span'])proto['create'+tag]=function(opts){return this.createEl(tag.toLowerCase(),opts)};
 proto.empty=function(){this.replaceChildren()};proto.addClass=function(c){this.classList.add(c)};proto.removeClass=function(c){this.classList.remove(c)};proto.toggleClass=function(c,b){this.classList.toggle(c,b)};proto.setText=function(t){this.textContent=t};
 class Modal{constructor(app){this.app=app;this.wrap=document.body.createDiv({cls:'modal-container'});this.modalEl=this.wrap.createDiv({cls:'modal'});this.titleEl=this.modalEl.createDiv({cls:'modal-title'});this.contentEl=this.modalEl.createDiv({cls:'modal-content'});this.scope={register(){}}}setTitle(t){this.titleEl.setText(t)}open(){this.onOpen()}close(){this.onClose?.();this.wrap.remove()}}
 class Plugin{constructor(app){this.app=app;this.commands={};this.blocks={}}addCommand(o){this.commands[o.id]=o}registerMarkdownCodeBlockProcessor(k,f){this.blocks[k]=f}addRibbonIcon(){}registerEvent(){}registerExtensions(){}registerMarkdownPostProcessor(){}registerEditorExtension(){}}
 class TFile{path='test.md';extension='md'}
 class MarkdownView{getMode(){return 'source'}}
 const file=new TFile();window.doc='';window.pos=0;window.msg=[];
 Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.copied=text}}});
 const editor={getValue:()=>doc,posToOffset:p=>p,offsetToPos:p=>p,getCursor:()=>pos,replaceRange:(s,a,b)=>{doc=doc.slice(0,a)+s+doc.slice(b)},setCursor:p=>pos=p,focus(){}};
 const view=Object.assign(new MarkdownView(),{file,editor});
 window.invokeText=(command,string,start,end)=>{
   window.doc=string;
   const range={from:start,to:end};
   editor.getCursor=which=>({line:0,ch:range[which]??end});
   editor.getLine=()=>doc;
   editor.posToOffset=p=>p.ch;
   plugin.commands[command].editorCallback(editor,view);
 };
 window.host={workspace:{on(){},getLeavesOfType:()=>[{view}]},vault:{on(){},getAbstractFileByPath:()=>file}};
 window.require=k=>k==='obsidian'?{Modal,Plugin,TFile,MarkdownView,Notice:class{constructor(t){msg.push(t)}},setIcon:(el,id)=>el.textContent='◇',Platform:{isMobile:false}}:{EditorState:{transactionFilter:{of:f=>f}},WidgetType:class{},ViewPlugin:{fromClass:()=>({})}};
 window.module={exports:{}};window.exports=window.module.exports;
 window.start=()=>plugin.commands.reaction.editorCallback(editor,view);
 window.read=()=>{let el=document.querySelector('#read');el.empty();plugin.blocks['chemview-reaction'](doc.split('\n')[1] ? doc.split('\n').slice(1,doc.split('\n').indexOf('\x60\x60\x60')).join('\n'):'',el,{sourcePath:'test.md',getSectionInfo:()=>({lineStart:0,lineEnd:doc.split('\n').length-1})})}
});
await page.evaluate(()=>document.documentElement.lang='zh');
await page.addScriptTag({path:'main.js'});
await page.evaluate(async()=>{window.plugin=new module.exports.default(host);await plugin.onload();start()});
const shot=async n=>page.screenshot({path:out+'/'+n+'.png'}), click=s=>page.locator(s).first().click(), value=s=>page.locator(s).first().inputValue();
const change=async(s,v)=>{let el=page.locator(s).first();await el.fill(v);await el.press('Tab')};
await page.fill('.cv4-import','CC(=O)O.CCO>>CCOC(C)=O');await click('.cv4-load');
assert.equal(await page.locator('.cv4-item').count(),3);
await change('[data-id="2"] [data-key="eq"]','1.5');
await change('[data-id="2"] [data-key="density"]','0.789');
assert.ok(Math.abs(Number(await value('[data-id="2"] [data-key="ml"]'))-1.5*46.069/789)<1e-6);
await change('[data-id="2"] [data-key="ml"]','0.2');
assert.ok(Math.abs(Number(await value('[data-id="1"] [data-key="mmol"]'))-0.2*789/(1.5*46.069))<0.00001);
await change('[data-id="1"] [data-key="concentration"]','2');
await page.locator('tr[data-id="2"] [type=radio]').check();
assert.equal(await page.locator('tr[data-id="2"] td').nth(4).innerText(),'1');
await page.locator('tr[data-id="1"] [type=radio]').check();
for(let i=0;i<4;i++)await page.locator('.cv4-modal .cv4-line select').first().selectOption({index:i});
await page.locator('.cv4-modal .cv4-line select').first().selectOption({index:2});
await change('[data-id="1"] [data-key="mmol"]','2');
assert.equal(await value('[data-id="2"] [data-key="mmol"]'),'3');
await change('[data-id="3"] [data-key="actual"]','88.106');
assert.equal(await page.locator('tr[data-id="3"] td').last().innerText(),'50');
await page.fill('[placeholder^="箭头上"]','H_{2}O');await page.fill('[placeholder^="箭头下"]','25 °C');
for(const [i,title] of ['乙酸','乙醇','乙酸乙酯'].entries())await page.fill('[placeholder="组分 '+(i+1)+'"]',title);
await page.getByText('＋ 文字',{exact:true}).click();await page.fill('[placeholder="自由文字"]','A^{+}');
assert.equal(await page.locator('.cv4-diagram sub').innerText(),'2');
await page.getByRole('button',{name:'复制表格'}).click();
assert.match(await page.evaluate(()=>window.copied),/\| 88.106 \| 50 \|/);
await shot('reaction');await click('.cv4-save');
await page.waitForSelector('.cv4-modal',{state:'detached'});
const doc=await page.evaluate(()=>window.doc);assert.ok(doc.includes('| 组分 |'));fs.writeFileSync(out+'/demo.md',doc);
await page.evaluate(()=>read());await shot('reading');await click('.cv4-edit');
await page.locator('.cv4-modal .cv4-item').first().dblclick();
await click('.cv4-elements');assert.equal(await page.locator('.cv4-periodic button').count(),118);await shot('periodic');
await page.fill('.cv4-picker input','钯');await click('.cv4-periodic button:visible');
assert.equal(await page.locator('.cv-sketch').getAttribute('data-active-tool'),'atom-Pd');
await page.locator('.cv4-aux select').selectOption('Me');await shot('draw');
await page.fill('.cv-input','CC(=O)Cl');await click('.cv-generate');await click('.cv-commit');
await page.locator('button:text-is("确认更新")').waitFor();await click('.cv4-save');
assert.equal(await value('[placeholder="组分 1"]'),'');
await page.fill('[placeholder="组分 1"]','乙酰氯');
assert.ok(await page.locator('.cv4-modal').count());await click('button:text-is("确认更新")');
await page.setViewportSize({width:390,height:844});await shot('narrow');
await page.evaluate(()=>{document.body.style.setProperty('--font-ui-small','23.8px');document.body.style.setProperty('--font-ui-medium','25.5px');document.body.style.setProperty('--font-ui-large','34px')});
await shot('large');await page.setViewportSize({width:844,height:390});await shot('landscape');
await page.locator('.cv4-table').scrollIntoViewIfNeeded();await shot('landscape-table');
await page.setViewportSize({width:1420,height:920});await page.evaluate(()=>document.body.removeAttribute('style'));
await page.locator('.cv4-foot input').check();await click('.cv4-save');await page.waitForSelector('.cv4-modal',{state:'detached'});
const locked=await page.evaluate(()=>window.doc);assert.ok(locked.includes('"frozen"'));assert.equal(locked.split('<!-- chemview-table ').length,2);
assert.equal(JSON.parse(locked.split('\n').slice(1,locked.split('\n').indexOf('\x60\x60\x60')).join('\n')).snapshot,locked.split(/<!-- chemview-table \w+ -->\n/)[1].split('\n<!-- /chemview-table -->')[0]);
await page.evaluate(()=>read());await click('.cv4-edit');assert.equal(await page.locator('.cv4-save').count(),0);await shot('locked');
await page.getByRole('button',{name:'关闭',exact:true}).click();
await page.evaluate(()=>{window.doc='';window.pos=0;start()});
await click('.cv4-add');await click('[data-tool="benzene"]');
const stage=page.locator('.cv-stage');await stage.click();assert.equal(await page.locator('.cv-stage [data-atom-id]').count(),6);
await click('.cv4-box');const rect=await stage.boundingBox();
await page.mouse.move(rect.x+5,rect.y+5);await page.mouse.down();await page.mouse.move(rect.x+rect.width-10,rect.y+rect.height-20,{steps:6});await page.mouse.up();
assert.match(await page.locator('.cv-draw-notice').innerText(),/选中 1/);
await click('.cv4-copy');assert.equal(await page.locator('.cv-stage [data-atom-id]').count(),12);
for(const k of ['rotate','mirror','align','distribute'])await click('.cv4-'+k);
await click('.cv-commit');assert.equal(await page.locator('tbody tr').count(),2);
await click('.cv4-product');await page.fill('.cv-input','CCO');await click('.cv-generate');await click('.cv-commit');
await page.locator('.cv4-actions button:text-is("上移")').click();
await click('.cv4-save');assert.equal(await page.locator('.cv4-modal').count(),0);
const rendered=await page.evaluate(()=>window.doc);assert.ok(rendered.includes('V2000')&&rendered.includes('"offsetY": -8'));
await page.evaluate(()=>{window.doc=window.doc.replace('基准','手动修改');read()});await click('.cv4-edit');
assert.ok((await page.evaluate(()=>window.msg)).some(x=>x.includes('手动改动')));
const samples=fs.readdirSync('examples').filter(n=>n.endsWith('.md')&&fs.readFileSync('examples/'+n,'utf8').includes('chemview-reaction'));
assert.ok(samples.length>=2);
for(const sample of samples){
 const raw=fs.readFileSync('examples/'+sample,'utf8');
 await page.evaluate(markdown=>{
  window.doc=markdown;const el=document.querySelector('#read');el.empty();
  const lines=doc.split('\n'),lineStart=lines.indexOf('\x60\x60\x60chemview-reaction'),lineEnd=lines.indexOf('\x60\x60\x60',lineStart+1);
  plugin.blocks['chemview-reaction'](lines.slice(lineStart+1,lineEnd).join('\n'),el,{sourcePath:'test.md',getSectionInfo:()=>({lineStart,lineEnd})});
 },raw);
 await click('.cv4-edit');
 if(sample.includes('冻结')){
   assert.equal(await page.locator('.cv4-save').count(),0);
   await page.getByRole('button',{name:'关闭',exact:true}).click();
 }else{
   await change('[data-id="1"] [data-key="mmol"]','1');
   await click('.cv4-save');await page.waitForSelector('.cv4-modal',{state:'detached'});
   const after=await page.evaluate(()=>window.doc);
   assert.ok(after.includes(sample==='Reaction notebook.md'?'Keep free text':'在这里输入自由笔记')&&after.includes('| 88.106 | 100 |'));
 }
}
await page.evaluate(async()=>{document.documentElement.lang='en';window.doc='';window.pos=0;window.plugin=new module.exports.default(host);await plugin.onload();start()});
assert.equal(await page.locator('.cv4-modal .modal-title').innerText(),'Reaction and stoichiometry');
await page.fill('.cv4-import','CC(=O)O.CCO>>CCOC(C)=O.O');await click('.cv4-load');
assert.doesNotMatch(await page.locator('.cv4-modal').innerText(),/\p{Script=Han}/u);
await page.locator('tr[data-id="2"] select').selectOption({label:'Reagent'});
await shot('en-lab');await click('.cv4-save');
await page.waitForSelector('.cv4-modal',{state:'detached'});
assert.ok(await page.evaluate(()=>window.doc.includes('| Component |')&&window.doc.includes('Reagent')));
await page.evaluate(()=>read());await click('.cv4-edit');
await page.locator('.cv4-modal .cv4-item').first().dblclick();
assert.doesNotMatch(await page.locator('.cv-modal').innerText(),/\p{Script=Han}/u);
await shot('en-editor');await click('.cv4-elements');
await page.fill('.cv4-picker input','palladium');
assert.equal(await page.locator('.cv4-periodic button:visible').count(),1);
assert.equal(await page.locator('.cv4-picker .cv4-detail').innerText(),'Found 1 element');
// The previous test leaves three nested dialogs open. Use an isolated editor for text commands.
await page.evaluate(()=>document.querySelectorAll('.modal-container').forEach(e=>e.remove()));
await page.setViewportSize({width:390,height:844});
await page.evaluate(()=>invokeText('insert-structure','CCO',0,3));
await click('.cv6-names');
assert.deepEqual(await page.locator('.cv6-name').allTextContents(),['乙醇','ethanol']);
await click('.cv6-copy-names');
assert.equal(await page.evaluate(()=>window.copied),'乙醇 (ethanol)');
await click('.cv6-return');
await page.fill('.cv-input','COC');
assert.ok(await page.locator('.cv6-names').isDisabled());
await click('.cv-generate');await click('.cv6-names');
assert.deepEqual(await page.locator('.cv6-name').allTextContents(),['甲氧基甲烷','methoxymethane']);
await shot('names-390');
await click('.cv6-insert-names');
assert.equal(await page.evaluate(()=>window.doc),'\x60chem:COC\x60 甲氧基甲烷 (methoxymethane)');
await page.evaluate(()=>invokeText('molar-mass','salt Ca(OH)2',5,12));
assert.match(await page.locator('.cv6-value').innerText(),/74\.09/);
await shot('mass-390');
await click('.cv6-apply');
assert.match(await page.evaluate(()=>window.doc),/^salt Ca\(OH\)2 \(M = 74\.09/);
await page.evaluate(()=>invokeText('balance-equation','Fe + O2 -> Fe2O3',1,1));
assert.equal(await page.locator('.cv6-value').innerText(),'4Fe + 3O₂ → 2Fe₂O₃');
await click('.cv6-apply');
assert.equal(await page.evaluate(()=>window.doc),'4Fe + 3O₂ → 2Fe₂O₃');
await page.evaluate(()=>invokeText('insert-symbol','A B',1,1));
await page.locator('[aria-label="⇌ ;eq"]').click();
assert.equal(await page.evaluate(()=>window.doc),'A⇌ B');
await page.evaluate(()=>invokeText('balance-equation','H2 -> H2O',2,2));
assert.equal(await page.locator('.cv6-apply').count(),0);
await page.fill('.cv6-input','H2 + O2 -> H2O');
await page.evaluate(()=>window.doc='Another revision');
await click('.cv6-apply');
assert.equal(await page.evaluate(()=>window.doc),'Another revision');
assert.ok(await page.locator('.cv6-body > .cv6-alert').innerText());
assert.deepEqual(errors,[]);console.log('PASS',doc.length,locked.length,rendered.length)
}catch(e){for(const page of browser.contexts().flatMap(c=>c.pages())){await page.screenshot({path:out+'/error.png'});console.log(await page.evaluate(()=>[window.msg,document.body.innerText.slice(-480)]))}throw e}
finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})


