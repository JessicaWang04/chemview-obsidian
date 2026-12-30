// SPDX-License-Identifier: MPL-2.0
import {tr,english} from '../i18n';
import {App,Modal,Platform} from 'obsidian';
import {elements} from './elements';

function position(n:number){
  if(n>=57&&n<=71)return [n-54,9];
  if(n>=89&&n<=103)return [n-86,10];
  const period=[2,10,18,36,54,86,118].findIndex(limit=>n<=limit)+1;
  const before=[0,2,10,18,36,54,86][period-1];
  let column=n-before;
  if(n===2)column=18;
  if((period===2||period===3)&&column>2)column+=10;
  if(period>=6&&column>2)column-=14;
  return [column,period]
}
export class ElementPicker extends Modal{
  constructor(app:App,private pick:(symbol:string)=>void){super(app)}
  onOpen(){
    this.setTitle(tr('元素周期表'));this.modalEl.addClass('cv4-picker');
    const search=this.contentEl.createEl('input',{type:'search',placeholder:tr('元素符号、中文、英文或原子序数')});
    const line=this.contentEl.createDiv({cls:'cv4-detail',text:tr('选择元素后，点画布放置或点原子替换。')});
    const grid=this.contentEl.createDiv({cls:'cv4-periodic'});
    const buttons=elements.map(([symbol,zh,name,mass],i)=>{
      const n=i+1,[col,row]=position(n);
      const b=grid.createEl('button',{attr:{title:n+' · '+name+(english()?'':' · '+zh),'aria-label':symbol+' '+(english()?name:zh)+' '+n}});
      b.style.gridColumn=String(col);b.style.gridRow=String(row);
      b.dataset.family=row>7?'inner':col<=2?'left':col<=12?'metal':col===18?'noble':'right';
      b.createEl('small',{text:String(n)});b.createEl('strong',{text:symbol});
      b.onclick=()=>{this.close();this.pick(symbol)};
      b.onfocus=b.onmouseenter=()=>line.setText([n,symbol,...(english()?[]:[zh]),name,mass??tr('无标准原子量')].join('　'));
      return b
    });
    const filter=()=>{
      const term=search.value.trim().toLowerCase();
      grid.toggleClass('cv4-filtered',!!term);
      buttons.forEach((b,i)=>{
        const [s,c,n]=elements[i];
      b.hidden=!!term&&String(i+1)!==term&&![s,c,n].some(v=>v.toLowerCase().includes(term));
      if(b.parentElement&&term)b.title=(i+1)+' · '+s+' · '+(english()?'':c+' · ')+n;
      });
      const match=buttons.filter(b=>!b.hidden);
      const count=english()&&match.length===1?'Found 1 element':tr('匹配 ')+match.length+tr(' 个元素');
      line.setText(term?count:tr('选择元素后，点画布放置或点原子替换。'))
    };
    search.oninput=filter;
    search.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){
      const i=elements.findIndex(([s])=>s.toLowerCase()===search.value.trim().toLowerCase());
      const found=buttons.filter(b=>!b.hidden);
      if(i>=0)buttons[i].click();else if(found.length===1)found[0].click()
    }};
    if(!Platform.isMobile)search.focus()
  }
}

