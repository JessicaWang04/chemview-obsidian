// SPDX-License-Identifier: MPL-2.0
import {tr} from '../i18n';
import { parseCdxmlRoot } from "../parsers/CdxmlParser";
import { renderToSvg } from "../renderers/SvgRenderer";
import { scanSource } from "./source";
export { listHalogens, replaceHalogen } from "./source";

const SVG = "http://www.w3.org/2000/svg";
const shapes = new Set(["svg", "g", "defs", "marker", "polygon", "polyline", "line", "path", "rect",
  "circle", "ellipse", "text", "tspan"]);
const drawingAttrs = new Set([
  "xmlns", "viewBox", "width", "height", "class", "id", "markerWidth", "markerHeight",
  "refX", "refY", "orient", "markerUnits", "marker-start", "marker-end", "points", "d",
  "x", "y", "x1", "x2", "y1", "y2", "cx", "cy", "r", "rx", "ry", "dy", "dx",
  "fill", "fill-opacity", "stroke", "stroke-width", "stroke-dasharray", "stroke-linecap",
  "stroke-linejoin", "opacity", "font-family", "font-size", "font-weight", "font-style",
  "text-anchor", "dominant-baseline", "data-atom-id",
]);
let serial = 0;

// Import a bounded, allowlisted drawing from our SVG generator. Never append
// any node from the CDXML input or assign a string to a live HTML container.
function drawing(markup: string): SVGSVGElement {
  if (markup.length > 8 * 1024 * 1024) throw new Error(tr("页面过于复杂，无法安全预览。"));
  const svg = new DOMParser().parseFromString(markup, "image/svg+xml").documentElement;
  if (svg.localName !== "svg") throw new Error(tr("无法生成结构预览。"));
  const prefix = "cv-page-" + (++serial) + "-";
  for (const node of [svg, ...svg.querySelectorAll("*")]) {
    if (node.namespaceURI !== SVG || !shapes.has(node.localName)) throw new Error(tr("无法识别的绘图对象。"));
    for (const attr of Array.from(node.attributes)) {
      const { name, value } = attr;
      if (!drawingAttrs.has(name)) throw new Error(tr("无法识别的绘图属性。"));
      if (name === "id") node.setAttribute(name, prefix + value);
      if (name === "marker-start" || name === "marker-end") {
        if (!/^url\(#arrowhead(?:-rev)?\)$/.test(value)) throw new Error(tr("不支持外部引用。"));
        node.setAttribute(name, value.replace("#", "#" + prefix));
      } else if ((name === "fill" || name === "stroke") &&
                 !/^(?:none|transparent|#[\da-f]{3,8}|rgb\(\d+,\d+,\d+\))$/i.test(value)) {
        throw new Error(tr("CDXML 颜色无效。"));
      } else if (name !== "data-atom-id" && /(?:NaN|Infinity)/.test(value)) {
        throw new Error(tr("CDXML 数值无效。"));
      }
    }
  }
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", tr("CDXML 化学结构"));
  return activeDocument.importNode(svg, true) as unknown as SVGSVGElement;
}

function preparePage(page: Element, warnings: Set<string>) {
  // Remove hidden and unsupported subtrees from this detached projection only.
  for (const el of page.querySelectorAll('[Visible="no"],embeddedobject,table,stoichiometrygrid,spectrum,tlcplate,objecttag,page')) {
    if (el.getAttribute("Visible") !== "no") warnings.add(tr("部分表格、嵌入对象或附加标注未显示，原件保留。"));
    el.remove();
  }
  if (page.querySelector("n > fragment")) warnings.add(tr("嵌套基团按原标签显示，内部结构保留在原件中。"));
  if (page.querySelector("n > t > s + s")) warnings.add(tr("部分复合原子标签仅近似显示。"));
  if (page.querySelector("curve,arrow[AngularSize],arrow[Center3D],arrow[ArrowShaftSpacing]")) {
    warnings.add(tr("弧线和特殊箭头按近似形状显示。"));
  }
  for (const el of page.querySelectorAll("b")) {
    const order = el.getAttribute("Order") || "1";
    const display = el.getAttribute("Display") || "Solid";
    if (!["1", "1.5", "2", "3"].includes(order) ||
        !/^(?:Solid|Bold|Wavy|Hash|Dash|Dot|(?:HollowWedge|Wedge|WedgedHash)(?:Begin|End)?)$/.test(display) ||
        el.hasAttribute("Display2") || el.hasAttribute("CrossingBonds")) {
      warnings.add(tr("部分特殊键型或交叉键仅近似显示。"));
    }
  }
  for (const el of page.querySelectorAll('graphic[GraphicType="Line"]')) {
    // Older ChemDraw exports use a directed line and arrow type.
    if (el.hasAttribute("SupersededBy")) continue;
    const arrow = page.ownerDocument.createElement("arrow");
    for (const attr of ["BoundingBox", "color", "LineWidth", "id"]) {
      if (el.hasAttribute(attr)) arrow.setAttribute(attr, el.getAttribute(attr)!);
    }
    const type = el.getAttribute("ArrowType") ?? "NoHead";
    arrow.setAttribute("ArrowheadHead", type === "NoHead" ? "None" : "Full");
    arrow.setAttribute("ArrowheadTail", /double|equilibrium/i.test(type) ? "Full" : "None");
    el.replaceWith(arrow);
  }
}

export function renderCdxml(text: string): { pages: SVGSVGElement[]; warnings: string[] } {
  const { source, tags } = scanSource(text);
  const parsed = new DOMParser().parseFromString(source, "application/xml");
  if (parsed.querySelector("parsererror") || parsed.documentElement.tagName !== "CDXML") {
    throw new Error(tr("CDXML 无法解析，请核对原文件。"));
  }
  const root = parsed.documentElement;
  const warnings = new Set<string>();
  const pageNodes = Array.from(root.children).filter(el => el.tagName === "page");
  const tables = Array.from(root.children).filter(el => el.tagName === "fonttable" || el.tagName === "colortable");
  if (pageNodes.length && Array.from(root.children).some(el => !tables.includes(el) && el.tagName !== "page")) {
    warnings.add(tr("页外附加对象未显示，原件保留。"));
  }
  if (pageNodes.length > 100 || tags.filter(t => t.name === "b").length > 8000 ||
      tables.reduce((count, t) => count + t.children.length, 0) > 1024) {
    throw new Error(tr("CDXML 页数、色表或化学键数量超出预览限制。"));
  }
  const pages: SVGSVGElement[] = [];
  if (!pageNodes.length) pageNodes.push(root);
  for (const page of pageNodes) {
    const projection = root.cloneNode(false) as Element;
    const local = page.cloneNode(true) as Element;
    preparePage(local, warnings);
    if (page !== root) {
      for (const table of tables) projection.appendChild(table.cloneNode(true));
      projection.appendChild(local);
    }
    const doc = parseCdxmlRoot(page === root ? local : projection);
    for (const fragment of doc.fragments.values()) {
      const ids = new Set(fragment.atoms.map(a => a.id));
      if (ids.size !== fragment.atoms.length || fragment.bonds.some(b => !ids.has(b.from) || !ids.has(b.to))) {
        warnings.add(tr("存在重复原子编号或断开的引用，请核对原件。"));
      }
    }
    if (!doc.fragments.size && !doc.arrows.length && !doc.texts.length && !doc.graphics.length && !doc.curves.length) {
      warnings.add(tr("页面没有可显示的对象。"));
    }
    pages.push(drawing(renderToSvg(doc, { width: 960, height: 640, backgroundColor: "#ffffff" })));
  }
  return { pages, warnings: Array.from(warnings) };
}
