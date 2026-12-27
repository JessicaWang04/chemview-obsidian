// SPDX-License-Identifier: MPL-2.0
import {tr} from '../i18n';
import { svg } from './render';
import type { Tool } from './graph';

export type Action = 'undo' | 'redo' | 'fit' | 'zoom-in' | 'zoom-out' | 'clean' | 'more';
export type Entry = [Tool | Action, string, string?];

export const primary: Entry[] = [
  ['undo','撤销 · Ctrl/⌘ Z','M3 10h11a6 6 0 0 1 0 12h-3 M9 4 3 10l6 6'],
  ['redo','重做 · Ctrl/⌘ Shift Z','M21 10H10a6 6 0 0 0 0 12h3 M15 4l6 6-6 6'],
  ['select','选择与移动 · 拖空白平移','M5 3 21 13l-8 1-5 7z M13 14l5 7'],
  ['single','单键 · 点击延伸，拖动定向','M4 18 20 6'],
  ['double','双键','M3 16 19 4 M6 20 22 8'],
  ['triple','三键','M2 15 18 3 M4 18 20 6 M6 21 22 9'],
  ['wedge','实楔键 · 再点翻转','M3 19 17 3l5 7z'],
  ['hash','虚楔键 · 再点翻转','M3 19l.4.5 M6 15.8l1.4 2 M9 12l2.8 3.8 M12 8.5l4.1 5.5 M15.5 4.6l5.6 7.4'],
  ['benzene','苯环 · 点键稠合，点原子外接'],
  ['ring6','六元环'], ['ring5','五元环'],
  ['atom-C','碳'], ['atom-N','氮'], ['atom-O','氧'], ['atom-F','氟'], ['atom-Cl','氯'],
  ['erase','删除原子或键 · Delete','M3 13 13 3q1-1 2 0l6 6q1 1 0 2L11 21H9L3 15q-1-1 0-2Z M7 9l8 8 M11 21h10'],
  ['fit','适合窗口 · 0','M3 9V4h5 M16 4h5v5 M3 15v5h5 M16 20h5v-5 M8 12h8'],
  ['more','更多元素、环、电荷、整理与缩放','M4 12h1 M11.5 12h1 M19 12h1'],
];
export const secondary: Entry[] = [
  ['plus','原子电荷 +1','M5 12h14 M12 5v14'],
  ['minus','原子电荷 −1','M5 12h14'],
  ['atom-Br','溴'], ['atom-I','碘'], ['atom-S','硫'], ['atom-P','磷'],
  ['atom-B','硼'], ['atom-Si','硅'], ['atom-H','氢'],
  ['ring3','三元环'], ['ring4','四元环'], ['ring7','七元环'], ['ring8','八元环'],
  ['clean','重新排列分子 · 可撤销','M3 19l12-12 3 3L6 22z M12 10l3 3 M6 3v6 M3 6h6 M20 14v6 M17 17h6 M19 2v4 M17 4h4'],
  ['pan','平移 · 也可按住空格拖动','M12 2v20 M2 12h20 M9 5l3-3 3 3 M9 19l3 3 3-3 M5 9l-3 3 3 3 M19 9l3 3-3 3'],
  ['zoom-in','放大 · 滚轮向上','M15 15l6 6 M16.5 10a6.5 6.5 0 1 1-13 0 6.5 6.5 0 1 1 13 0 M7 10h6 M10 7v6'],
  ['zoom-out','缩小 · 滚轮向下','M15 15l6 6 M16.5 10a6.5 6.5 0 1 1-13 0 6.5 6.5 0 1 1 13 0 M7 10h6'],
];

export function makeButton([id, name, d]: Entry): HTMLButtonElement {
  name=tr(name);
  const btn = createEl('button');
  btn.type = 'button';
  btn.className = 'cv-tool';
  btn.dataset.tool = id;
  btn.title = name;
  btn.setAttribute('aria-label',name);
  if (id.startsWith('atom-')) {
    btn.textContent = id.slice(5);
  } else {
    const icon = svg('svg',{viewBox:'0 0 24 24', width:21, height:21, 'aria-hidden':'true',stroke:'currentColor',
      'stroke-linecap':'round','stroke-linejoin':'round','stroke-width':id==='more' ? 3.4 : 1.85,fill:id==='wedge'?'currentColor':'none'});
    if (d) icon.append(svg('path',{d}));
    else {
      const n = id === 'benzene' ? 6 : Number(id.slice(4));
      const points = Array.from({length:n},(_,i) => {
        const a = Math.PI * (2*i/n - 0.5 + (n===4 ? 0.25 : 0));
        return `${12+Math.cos(a)*9.8},${12+Math.sin(a)*9.8}`;
      });
      icon.append(svg('polygon',{points:points.join(' ')}));
      if (id === 'benzene') icon.append(svg('circle',{cx:12,cy:12,r:4.75}));
    }
    btn.append(icon);
  }
  return btn;
}

