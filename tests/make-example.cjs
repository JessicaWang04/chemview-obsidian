// SPDX-License-Identifier: MPL-2.0
const fs=require('node:fs');
const es=require('esbuild');
const built=es.buildSync({entryPoints:['src/lab/model.ts'],bundle:true,format:'cjs',platform:'node',write:false});
const ctx={module:{exports:{}}};require('vm').runInNewContext(built.outputFiles[0].text,ctx);
const {fromText,encode,freeze,adjust}=ctx.module.exports;
const r=fromText('CC(=O)O.CCO>>CCOC(C)=O.O');
r.rows.forEach((x,i)=>x.name=['乙酸','乙醇','乙酸乙酯','水'][i]);
r.arrow='⇌';r.above='H^{+}';r.below='示例条件';r.notes=[{body:'A',x:12,y:11}];
adjust(r,r.rows[0],'mmol',2);
adjust(r,r.rows[1],'eq',1.5);
adjust(r,r.rows[2],'actual',88.106);
const text='# 反应与化学计量\n\n这是一份可修改的演示数据，不是实验操作规程。双击反应图，或点「编辑反应与计量」。\n\n'+encode(r)+'\n\n## 试着改一次投料\n\n1. 乙酸为基准。把乙酸的 2 mmol 改为 1 mmol，乙醇应随之变为 1.5 mmol。\n2. 将乙醇设为基准，实际用量不变，当量按新基准重新计算。\n3. 试填原液密度或溶液有效浓度，查看体积。清除其中一个字段后再输入另一种物性。\n4. 双击一个分子打开画板。用「周期表」选择元素，或先选连接点再用「＋ 基团」。结构改变后复核名称、当量与物性。\n5. 保存后，下方 Markdown 表格同步更新。不要直接覆盖表格。完成记录前可复制本页，再勾选「保存后冻结」。\n\n## 实验观察\n\n在这里输入自由笔记，保存反应时此段应保留。\n';
fs.writeFileSync('examples/反应与化学计量.md',text);
const sample=fromText('CC(=O)O.CCO>>CCOC(C)=O.O');
sample.rows=r.rows;sample.scale=r.scale;sample.arrow=r.arrow;freeze(sample);
fs.writeFileSync('examples/冻结记录示例.md','# 冻结记录示例\n\n这份演示记录在插件中只读，原始笔记仍由你控制。打开「反应与化学计量」示例可编辑另一份独立记录。\n\n'+encode(sample)+'\n');

