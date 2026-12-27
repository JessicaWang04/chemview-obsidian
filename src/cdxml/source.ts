// SPDX-License-Identifier: MPL-2.0
import {tr} from '../i18n';
// Surgical edits use original UTF-16 offsets, never an XML reserialization.
// The scanner accepts a deliberately restricted, namespace-free CDXML subset.
type Span = { from: number; to: number };
interface Tag {
  name: string;
  attrs: Map<string, Span>;
  parent?: Tag;
  children: Tag[];
  start: number;
  after: number;
  content: number;
  end: number;
}
const unsafeXml = () => new Error(tr("CDXML 格式无效，或含不支持的 XML 声明。"));
const tooLarge = () => new Error(tr("CDXML 超出本地预览限制，请在原编辑器中打开。"));
const nameToken = /[a-zA-Z_][a-zA-Z0-9_.:-]*/y;
const space = /[\t\r\n ]*/y;
const invalidCharacters = /[^\t\n\r\u0020-\uFFFD\u{10000}-\u{10FFFF}]/u;

function validXmlText(s: string) {
  if (/&(?!amp;|lt;|gt;|quot;|apos;|#(?:\d{1,7}|x[\da-fA-F]{1,6});)/.test(s)) throw unsafeXml();
  for (const match of s.matchAll(/&#(x?)([0-9a-fA-F]+);/g)) {
    const cp = parseInt(match[2], match[1] ? 16 : 10);
    if (!Number.isFinite(cp) || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff) ||
        invalidCharacters.test(String.fromCodePoint(cp))) throw unsafeXml();
  }
}

// In browsers, check well-formedness a second time using DOMParser. No DTD or
// external identifier is passed to a browser parser, even for normal files.
export function scanSource(text: string) {
  if (text.length > 5 * 1024 * 1024 || new TextEncoder().encode(text).length > 5 * 1024 * 1024) throw tooLarge();
  if (invalidCharacters.test(text) || /[\uD800-\uDFFF]/u.test(text)) throw unsafeXml();
  const tags: Tag[] = [];
  const stack: Tag[] = [];
  const read = (re: RegExp) => {
    re.lastIndex = pos;
    const match = re.exec(text);
    if (!match) throw unsafeXml();
    pos = re.lastIndex;
    return match[0];
  };
  let pos = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  let dtd: Span | undefined;
  if (text.startsWith("<?xml", pos)) {
    read(/<\?xml\s+version\s*=\s*(['"])1\.0\1(?:\s+encoding\s*=\s*(['"])[\w.-]+\2)?(?:\s+standalone\s*=\s*(['"])(?:yes|no)\3)?\s*\?>/y);
  }
  while (pos < text.length) {
    if (text[pos] !== "<") {
      const next = text.indexOf("<", pos);
      const data = text.slice(pos, next < 0 ? text.length : next);
      if ((!stack.length && data.trim()) || data.includes("]]>")) throw unsafeXml();
      validXmlText(data);
      pos += data.length;
      continue;
    }
    if (text.startsWith("<!--", pos)) {
      const close = text.indexOf("--", pos + 4);
      if (close < 0 || text[close + 2] !== ">") throw unsafeXml();
      pos = close + 3;
      continue;
    }
    if (text.startsWith("<![CDATA[", pos) && stack.length) {
      const close = text.indexOf("]]>", pos + 9);
      if (close < 0) throw unsafeXml();
      pos = close + 3;
      continue;
    }
    if (text.startsWith("<!DOCTYPE", pos) && !tags.length && !dtd) {
      const from = pos;
      read(/<!DOCTYPE\s+CDXML(?:\s+SYSTEM\s+(?:"[^"<>]*"|'[^'<>]*'))?\s*>/y);
      dtd = { from, to: pos };
      continue;
    }
    if (text.startsWith("</", pos)) {
      const tag = stack.pop();
      if (!tag) throw unsafeXml();
      tag.end = pos;
      pos += 2;
      if (read(nameToken) !== tag.name) throw unsafeXml();
      read(space);
      if (text[pos++] !== ">") throw unsafeXml();
      tag.after = pos;
      continue;
    }
    const parent = stack[stack.length - 1];
    if (!parent && tags.length) throw unsafeXml();
    pos++;
    const start = pos - 1;
    const tag: Tag = { name: read(nameToken), parent, children: [], attrs: new Map(), start, after: 0, content: 0, end: 0 };
    if (!parent && tag.name !== "CDXML") throw unsafeXml();
    if (stack.length >= 80 || tags.length >= 50000) throw tooLarge();
    parent?.children.push(tag);
    tags.push(tag);
    while (true) {
      const gap = read(space);
      if (text[pos] === ">" || text.startsWith("/>", pos)) break;
      if (!gap || tag.attrs.size >= 256) throw unsafeXml();
      const key = read(nameToken);
      if (tag.attrs.has(key) || key === "xmlns" || key.startsWith("xmlns:")) throw unsafeXml();
      read(space);
      if (text[pos++] !== "=") throw unsafeXml();
      read(space);
      const quote = text[pos++];
      if (quote !== '"' && quote !== "'") throw unsafeXml();
      const to = text.indexOf(quote, pos);
      if (to < 0) throw unsafeXml();
      const raw = text.slice(pos, to);
      if (raw.includes("<")) throw unsafeXml();
      validXmlText(raw);
      tag.attrs.set(key, { from: pos, to });
      pos = to + 1;
    }
    if (text[pos] === "/") { pos += 2; tag.after = pos; }
    else { stack.push(tag); pos++; }
    tag.content = tag.end = pos;
  }
  if (!tags.length || stack.length) throw unsafeXml();
  const source = dtd ? text.slice(0, dtd.from) + text.slice(dtd.to) : text;
  return { tags, source };
}

const elements = new Map([["9", "F"], ["17", "Cl"], ["35", "Br"], ["53", "I"]]);
const atomicNumbers = new Map([...elements].map(([n, symbol]) => [symbol, n]));
type Atom = { id: string; element: string; x: number; y: number };
type Target = Atom & { numberSpan: Span; label?: Span };
function candidates(text: string): Target[] {
  const { tags, source } = scanSource(text);
  if (typeof DOMParser !== "undefined") {
    const doc = new DOMParser().parseFromString(source, "application/xml");
    if (doc.querySelector("parsererror")) throw unsafeXml();
  }
  const attr = (tag: Tag, name: string) => {
    const span = tag.attrs.get(name);
    return span ? text.slice(span.from, span.to) : undefined;
  };
  const counts = new Map<string, number>();
  const bonds = new Map<string, Tag[]>();
  const nodes = new Map<string, Tag>();
  for (const tag of tags) {
    if (tag.name === "font") continue;
    const id = attr(tag, "id");
    if (id) {
      if (!/^[1-9]\d*$/.test(id)) return [];
      counts.set(id, (counts.get(id) ?? 0) + 1);
      if (tag.name === "n") nodes.set(id, tag);
    }
    if (tag.name === "b") {
      for (const key of ["B", "E"]) {
        const ref = attr(tag, key);
        if (!ref || !/^[1-9]\d*$/.test(ref)) return [];
        const found = bonds.get(ref) ?? [];
        found.push(tag);
        bonds.set(ref, found);
      }
    }
  }
  const result: Target[] = [];
  const onlyChild = (tag: Tag, child: Tag) =>
    !text.slice(tag.content, child.start).trim() && !text.slice(child.after, tag.end).trim();
  for (const [id, node] of nodes) {
    const element = elements.get(attr(node, "Element") ?? "");
    if (!element || counts.get(id) !== 1 || node.parent?.name !== "fragment") continue;
    if ((attr(node, "NodeType") ?? "Element") !== "Element") continue;
    const pos = (attr(node, "p") ?? "").trim().split(/\s+/).map(Number);
    if (pos.length !== 2 || pos.some(x => !Number.isFinite(x) || Math.abs(x) > 1e6)) continue;
    if (["Isotope", "Radical", "xyz", "AtomMap", "MapNumber", "GenericNickname", "QueryType"].some(k => node.attrs.has(k))) continue;
    if (["NumHydrogens", "Charge"].some(k => (attr(node, k) ?? "0") !== "0")) continue;
    // Never enter abbreviations, fragment wrappers, tables or hidden objects.
    let parent: Tag | undefined = node;
    let page = false, blocked = false;
    while (parent) {
      if (parent.name === "page") page = true;
      if ((parent !== node && !["CDXML", "page", "group", "fragment"].includes(parent.name)) ||
          attr(parent, "Visible") === "no" || attr(parent, "ShowPerspective") === "yes") blocked = true;
      parent = parent.parent;
    }
    if (blocked || !page) continue;
    const adjacent = bonds.get(id);
    if (!adjacent || adjacent.length !== 1) continue;
    const bond = adjacent[0];
    if (bond.parent !== node.parent || (attr(bond, "Order") ?? "1") !== "1") continue;
    const other = attr(bond, attr(bond, "B") === id ? "E" : "B")!;
    if (counts.get(other) !== 1 || nodes.get(other)?.parent !== node.parent) continue;
    const target: Target = { id, element, x: pos[0], y: pos[1], numberSpan: node.attrs.get("Element")! };
    if (node.children.length) {
      const [t] = node.children;
      if (node.children.length !== 1 || t.name !== "t" || t.children.length !== 1) continue;
      const [s] = t.children;
      if (s.name !== "s" || s.children.length || text.slice(s.content, s.end) !== element) continue;
      if (!onlyChild(node, t) || !onlyChild(t, s) || attr(t, "Visible") === "no") continue;
      target.label = { from: s.content, to: s.end };
    } else if (text.slice(node.content, node.end).trim()) continue;
    result.push(target);
  }
  return result;
}

export function listHalogens(text: string): Atom[] {
  return candidates(text).map(({ id, element, x, y }) => ({ id, element, x, y }));
}

export function replaceHalogen(text: string, id: string, element: string): string {
  const number = atomicNumbers.get(element);
  if (!number) throw new Error(tr("仅支持 F、Cl、Br 和 I。"));
  const atom = candidates(text).find(a => a.id === id);
  if (!atom) throw new Error(tr("无法安全替换该原子，请在原编辑器中处理。"));
  if (atom.element === element) return text;
  const replace = (s: string, span: Span, value: string) => s.slice(0, span.from) + value + s.slice(span.to);
  // Apply the later range first, so the earlier source offsets remain exact.
  const changed = replace(atom.label ? replace(text, atom.label, element) : text, atom.numberSpan, number);
  if (!candidates(changed).some(a => a.id === id && a.element === element && a.x === atom.x && a.y === atom.y)) {
    throw new Error(tr("替换后的 CDXML 复核失败，已取消。"));
  }
  return changed;
}
