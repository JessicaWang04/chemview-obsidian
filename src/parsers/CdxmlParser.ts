// SPDX-License-Identifier: MPL-2.0
// CdxmlParser.ts - TypeScript CDXML parser
// Ported from Dart ChemView cdxml_parser.dart

import {
  ChemDocument, ChemFragment, ChemAtom, ChemBond, ChemText, TextRun,
  ChemArrow, ChemGraphic, ChemCurve, ChemColoredArea, ChemBracket,
  ChemReactionStep, DocumentSettings, Rect, Point, LineJoin, LineCap,
} from '../models/ChemDocument';
import { elementSymbol } from '../models/ElementData';

// ---------------------------------------------------------------------------
// Helper utilities
// ---------------------------------------------------------------------------

/** Get direct children of `el` that match a given tag name (case-insensitive). */
function childrenByTag(el: Element, tag: string): Element[] {
  const result: Element[] = [];
  const upperTag = tag.toUpperCase();
  for (let i = 0; i < el.children.length; i++) {
    const child = el.children[i];
    if (child.tagName.toUpperCase() === upperTag || child.localName === tag) {
      result.push(child);
    }
  }
  return result;
}

/** Recursively extract text content from an element and all its children. */
function textContent(el: Element): string {
  let buf = '';
  for (let i = 0; i < el.childNodes.length; i++) {
    const node = el.childNodes[i];
    if (node.nodeType === Node.TEXT_NODE) {
      buf += node.textContent ?? '';
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      buf += textContent(node as Element);
    }
  }
  return buf;
}

/** Parse a space-separated "left top right bottom" bounding-box string. */
function parseRect(attr: string | null): Rect | null {
  if (!attr || attr.trim().length === 0) return null;
  const parts = attr.trim().split(/\s+/).map(Number);
  if (parts.length < 4 || isNaN(parts[0])) return null;
  return { left: parts[0], top: parts[1], right: parts[2], bottom: parts[3] };
}

/** Parse a space-separated "x y" point string. */
function parsePoint2D(attr: string | null): Point | null {
  if (!attr || attr.trim().length === 0) return null;
  const parts = attr.trim().split(/\s+/).map(Number);
  if (parts.length < 2 || isNaN(parts[0]) || isNaN(parts[1])) return null;
  return { x: parts[0], y: parts[1] };
}

function isYes(value: string | null): boolean {
  return value?.trim().toLowerCase() === 'yes';
}

function parseLineJoin(value: string | null): LineJoin {
  switch (value?.toLowerCase()) {
    case 'round': return LineJoin.Round;
    case 'bevel': return LineJoin.Bevel;
    default:      return LineJoin.Miter;
  }
}

function parseLineCap(value: string | null): LineCap {
  switch (value?.toLowerCase()) {
    case 'round':  return LineCap.Round;
    case 'square': return LineCap.Square;
    default:       return LineCap.Butt;
  }
}

/** Utility: collect all descendant elements with a given local name. */
function findAllElements(root: Element, tag: string): Element[] {
  const results: Element[] = [];
  const walk = (el: Element) => {
    for (let i = 0; i < el.children.length; i++) {
      const child = el.children[i];
      if (child.localName === tag || child.tagName.toLowerCase() === tag.toLowerCase()) {
        results.push(child);
      }
      walk(child);
    }
  };
  walk(root);
  return results;
}

function minN(a: number, b: number): number { return a < b ? a : b; }
function maxN(a: number, b: number): number { return a > b ? a : b; }

// ---------------------------------------------------------------------------
// Atom parsing
// ---------------------------------------------------------------------------

export interface CdxmlAtom extends ChemAtom {
  sourceLabel?: { x: number; y: number; text: string; font: number; size: number };
}

function parseNode(node: Element): CdxmlAtom | null {
  const id = node.getAttribute('id') ?? '';
  const p = node.getAttribute('p') ?? '';
  if (!p) return null;

  const coords = p.split(/\s+/).map(Number);
  if (coords.length < 2 || isNaN(coords[0]) || isNaN(coords[1])) return null;

  const nodeType = node.getAttribute('NodeType') ?? 'Element';
  let element = 'C';

  const elementAttr = node.getAttribute('Element');
  if (elementAttr != null) {
    element = elementSymbol(parseInt(elementAttr, 10) || 6);
  } else if (
    nodeType === 'Nickname' ||
    nodeType === 'GenericNickname' ||
    nodeType === 'Fragment' ||
    nodeType === 'Unspecified'
  ) {
    const tEls = childrenByTag(node, 't');
    if (tEls.length > 0) {
      const sEls = findAllElements(tEls[0], 's');
      const label = sEls.map(s => textContent(s)).join('').trim();
      if (label.length > 0) element = label;
    }
  } else {
    // For regular Element nodes, check if there is a label override
    const tEls = childrenByTag(node, 't');
    if (tEls.length > 0) {
      const sEls = findAllElements(tEls[0], 's');
      if (sEls.length > 0) {
        const t = textContent(sEls[0]).trim();
        if (/^[A-Z][a-z]?$/.test(t)) element = t;
      }
    }
  }

  const charge = parseInt(node.getAttribute('Charge') ?? '0', 10) || 0;
  const isotope = parseInt(node.getAttribute('Isotope') ?? '0', 10) || 0;
  const radical = parseInt(node.getAttribute('Radical') ?? '0', 10) || 0;
  const atomNumberStr = node.getAttribute('AtomNumber');
  const atomNumber = atomNumberStr != null ? (parseInt(atomNumberStr, 10) || undefined) : undefined;
  const mapNumberStr = node.getAttribute('MapNumber');
  const mapNumber = mapNumberStr != null ? (parseInt(mapNumberStr, 10) || undefined) : undefined;

  const hcStr = node.getAttribute('NumHydrogens');
  const hydrogenCount = hcStr != null ? (parseInt(hcStr, 10) ?? undefined) : undefined;

  const textEl = childrenByTag(node, 't')[0];
  const runs = textEl ? childrenByTag(textEl, 's') : [];
  const labelPoint = parsePoint2D(textEl?.getAttribute('p') ?? null);
  const colorAttr = runs[0]?.getAttribute('color') ?? node.getAttribute('color');
  const colorIndex = colorAttr != null ? parseInt(colorAttr, 10) : undefined;
  const plain = runs.length === 1 ? textContent(runs[0]).trim() : '';
  const sourceLabel = labelPoint && plain && !charge && !isotope && !radical &&
      (plain === element || plain === element + 'H' || plain === 'H' + element)
    ? { ...labelPoint, text: plain, font: Number(runs[0].getAttribute('font')), size: Number(runs[0].getAttribute('size')) }
    : undefined;

  const geometry = node.getAttribute('Geometry') ?? undefined;

  // LabelAlignment is on the child <t> element
  const tEls2 = childrenByTag(node, 't');
  const labelAlignment = tEls2.length > 0
    ? (tEls2[0].getAttribute('LabelAlignment') ?? undefined)
    : undefined;

  // Extract query label from nested <objecttag Name="query"><t><s>
  let queryLabel: string | undefined;
  const objTags = childrenByTag(node, 'objecttag');
  for (const ot of objTags) {
    if (ot.getAttribute('Name') === 'query') {
      const tEl = findAllElements(ot, 't')[0];
      if (tEl) {
        const sEl = findAllElements(tEl, 's')[0];
        if (sEl) {
          queryLabel = textContent(sEl).trim() || undefined;
        }
      }
    }
  }

  return {
    id,
    x: coords[0],
    y: coords[1],
    element,
    charge,
    isotope,
    radical,
    hydrogenCount: hydrogenCount != null && !isNaN(hydrogenCount) ? hydrogenCount : undefined,
    nodeType,
    sourceLabel,
    colorIndex: colorIndex != null && !isNaN(colorIndex) ? colorIndex : 1,
    geometry,
    labelAlignment,
    queryLabel,
    atomNumber,
    mapNumber,
  };
}

// ---------------------------------------------------------------------------
// Bond parsing
// ---------------------------------------------------------------------------

function parseBond(bEl: Element, fontTable: Map<number, string>): ChemBond | null {
  const id = bEl.getAttribute('id') ?? '';
  const from = bEl.getAttribute('B') ?? '';
  const to = bEl.getAttribute('E') ?? '';
  if (!from || !to) return null;

  const order = Number(bEl.getAttribute('Order')) || 1;
  const display = bEl.getAttribute('Display') ?? '';
  const bondOrder = bEl.getAttribute('Order') ?? '1';
  const doublePosition = bEl.getAttribute('DoublePosition') ?? undefined;
  const crossingBonds = bEl.getAttribute('CrossingBonds') ?? undefined;
  const zOrder = parseInt(bEl.getAttribute('Z') ?? '0', 10) || 0;

  const colorAttr = bEl.getAttribute('color');
  const colorIndex = colorAttr != null ? parseInt(colorAttr, 10) : undefined;
  const display2 = bEl.getAttribute('Display2') ?? '';
  const topology = bEl.getAttribute('Topology') ?? undefined;
  const rxnParticipation = bEl.getAttribute('RxnParticipation') ?? undefined;

  // Extract query label from nested <objecttag Name="query"><t><s>
  let queryLabel: string | undefined;
  const objTags = childrenByTag(bEl, 'objecttag');
  for (const ot of objTags) {
    if (ot.getAttribute('Name') === 'query') {
      const tEl = findAllElements(ot, 't')[0];
      if (tEl) {
        const sEl = findAllElements(tEl, 's')[0];
        if (sEl) {
          queryLabel = textContent(sEl).trim() || undefined;
        }
      }
    }
  }

  return {
    id,
    from,
    to,
    order,
    display,
    bondOrder,
    doublePosition,
    crossingBonds,
    zOrder,
    colorIndex: colorIndex != null && !isNaN(colorIndex) ? colorIndex : undefined,
    display2,
    topology,
    rxnParticipation,
    queryLabel,
  };
}

// ---------------------------------------------------------------------------
// Fragment parsing
// ---------------------------------------------------------------------------

function parseFragment(fragEl: Element, fontTable: Map<number, string>): ChemFragment {
  const atoms: ChemAtom[] = [];
  const bonds: ChemBond[] = [];
  let hasShowPerspectiveFlag = isYes(fragEl.getAttribute('ShowPerspective'));

  for (const node of childrenByTag(fragEl, 'n')) {
    hasShowPerspectiveFlag = hasShowPerspectiveFlag || isYes(node.getAttribute('ShowPerspective'));
    const atom = parseNode(node);
    if (atom) atoms.push(atom);
  }

  for (const bEl of childrenByTag(fragEl, 'b')) {
    hasShowPerspectiveFlag = hasShowPerspectiveFlag || isYes(bEl.getAttribute('ShowPerspective'));
    const bond = parseBond(bEl, fontTable);
    if (bond) bonds.push(bond);
  }

  // ShowPerspective: only enable for fragments with significant z-range
  let showPerspective = false;
  const zAtoms = atoms.filter(a => a.z != null);
  if (zAtoms.length > 0) {
    let zMin = Infinity, zMax = -Infinity;
    for (const a of zAtoms) {
      if (a.z! < zMin) zMin = a.z!;
      if (a.z! > zMax) zMax = a.z!;
    }
    showPerspective = hasShowPerspectiveFlag && (zMax - zMin) > 2.0;
  }

  return { atoms, bonds, showPerspective };
}

function parseGlobalNodesAndBonds(root: Element, fontTable: Map<number, string>): ChemFragment {
  const atoms: ChemAtom[] = [];
  const bonds: ChemBond[] = [];
  let hasShowPerspectiveFlag = isYes(root.getAttribute('ShowPerspective'));

  for (const node of findAllElements(root, 'n')) {
    hasShowPerspectiveFlag = hasShowPerspectiveFlag || isYes(node.getAttribute('ShowPerspective'));
    const atom = parseNode(node);
    if (atom) atoms.push(atom);
  }

  for (const bEl of findAllElements(root, 'b')) {
    hasShowPerspectiveFlag = hasShowPerspectiveFlag || isYes(bEl.getAttribute('ShowPerspective'));
    const bond = parseBond(bEl, fontTable);
    if (bond) bonds.push(bond);
  }

  let showPerspective = false;
  const zAtoms = atoms.filter(a => a.z != null);
  if (zAtoms.length > 0) {
    let zMin = Infinity, zMax = -Infinity;
    for (const a of zAtoms) {
      if (a.z! < zMin) zMin = a.z!;
      if (a.z! > zMax) zMax = a.z!;
    }
    showPerspective = hasShowPerspectiveFlag && (zMax - zMin) > 2.0;
  }

  return { atoms, bonds, showPerspective };
}

// ---------------------------------------------------------------------------
// Arrow parsing
// ---------------------------------------------------------------------------

export interface CdxmlArrow extends ChemArrow {
  head?: string;
  tail?: string;
}

function parseArrow(el: Element): CdxmlArrow | null {
  const arrowId = el.getAttribute('id') ?? '';
  const head = el.getAttribute('ArrowheadHead') ?? 'Full';
  const tail = el.getAttribute('ArrowheadTail') ?? 'None';
  const head3D = el.getAttribute('Head3D') ?? '';
  const tail3D = el.getAttribute('Tail3D') ?? '';
  const arrowType = el.getAttribute('ArrowheadType') ?? el.getAttribute('FillType') ?? '';
  const colorStr = el.getAttribute('color');
  const colorIndex = colorStr != null ? parseInt(colorStr, 10) : undefined;
  const lwStr = el.getAttribute('LineWidth');
  const lineWidth = lwStr != null ? parseFloat(lwStr) : undefined;
  const hsStr = el.getAttribute('HeadSize');
  const headSize = hsStr != null ? (parseInt(hsStr, 10) || 0) / 100.0 : undefined;

  if (head3D && tail3D) {
    const hp = head3D.split(/\s+/).map(Number);
    const tp = tail3D.split(/\s+/).map(Number);
    if (hp.length >= 2 && tp.length >= 2 && !isNaN(hp[0]) && !isNaN(tp[0])) {
      return {
        id: arrowId, head, tail,
        x1: tp[0],
        y1: tp[1],
        x2: hp[0],
        y2: hp[1],
        type: arrowType,
        colorIndex: colorIndex != null && !isNaN(colorIndex) ? colorIndex : undefined,
        lineWidth: lineWidth != null && !isNaN(lineWidth) ? lineWidth : undefined,
        headSize: headSize != null && !isNaN(headSize) ? headSize : undefined,
        isCurved: false,
        headType: 'full',
      };
    }
  }

  // Fallback: BoundingBox
  const bb = el.getAttribute('BoundingBox') ?? '';
  if (bb) {
    const parts = bb.split(/\s+/).map(Number);
    if (parts.length >= 4 && !isNaN(parts[0])) {
      // Legacy BoundingBox stores the head before the tail.
      return {
        id: arrowId, head, tail,
        x1: parts[2],
        y1: parts[3],
        x2: parts[0],
        y2: parts[1],
        type: arrowType,
        colorIndex: colorIndex != null && !isNaN(colorIndex) ? colorIndex : undefined,
        lineWidth: lineWidth != null && !isNaN(lineWidth) ? lineWidth : undefined,
        headSize: headSize != null && !isNaN(headSize) ? headSize : undefined,
        isCurved: false,
        headType: 'full',
      };
    }
  }

  return null;
}

// ---------------------------------------------------------------------------
// Text parsing
// ---------------------------------------------------------------------------

function parseTextElement(tEl: Element, fontTable: Map<number, string>): ChemText | null {
  let x = NaN, y = NaN;
  const bbox = parseRect(tEl.getAttribute('BoundingBox'));

  const p = tEl.getAttribute('p') ?? '';
  if (p) {
    const parts = p.split(/\s+/).map(Number);
    if (parts.length >= 2) {
      x = parts[0];
      y = parts[1];
    }
  }
  if (isNaN(x) || isNaN(y)) {
    if (bbox) {
      x = bbox.left;
      y = (bbox.top + bbox.bottom) / 2;
    }
  }
  if (isNaN(x) || isNaN(y)) return null;

  const sEls = findAllElements(tEl, 's');
  const content = sEls.map(s => textContent(s)).join('');
  if (content.trim().length === 0) return null;

  // Build rich-text runs from <s> elements
  const runs: TextRun[] = [];
  for (const sEl of sEls) {
    const runText = textContent(sEl);
    if (runText.length === 0) continue;
    const fontId = sEl.getAttribute('font') != null
      ? parseInt(sEl.getAttribute('font')!, 10) : undefined;
    const fontName = fontId != null && !isNaN(fontId) ? fontTable.get(fontId) : undefined;
    const sizeStr = sEl.getAttribute('size');
    const fontSize = sizeStr != null ? parseFloat(sizeStr) : undefined;
    const colorIdxStr = sEl.getAttribute('color');
    const colorIdx = colorIdxStr != null ? parseInt(colorIdxStr, 10) : undefined;
    const face = parseInt(sEl.getAttribute('face') ?? '0', 10) || 0;
    runs.push({
      text: runText,
      fontName,
      fontSize: fontSize != null && !isNaN(fontSize) ? fontSize : undefined,
      colorIndex: colorIdx != null && !isNaN(colorIdx) ? colorIdx : undefined,
      face,
    });
  }

  const firstS = sEls.length > 0 ? sEls[0] : null;
  const fontSize = firstS
    ? (parseFloat(firstS.getAttribute('size') ?? '') || undefined)
    : undefined;
  const bold = firstS != null && (firstS.getAttribute('face') ?? '').includes('1');
  // Numeric CDXML colour indices are resolved from each run, never used as CSS.
  const color = undefined;

  return {
    x,
    y,
    content: content.trim(),
    fontSize,
    bold,
    color,
    boundingBox: bbox ?? undefined,
    runs,
    id: tEl.getAttribute('id') ?? undefined,
  };
}

// ---------------------------------------------------------------------------
// Graphic parsing
// ---------------------------------------------------------------------------

function parseGraphicElement(gEl: Element): ChemGraphic | null {
  const type = gEl.getAttribute('GraphicType')
    ?? gEl.getAttribute('SymbolType')
    ?? 'Unknown';
  const bb = parseRect(gEl.getAttribute('BoundingBox'));
  const colorStr = gEl.getAttribute('color');
  const colorIndex = colorStr != null ? parseInt(colorStr, 10) : undefined;
  const cornerStr = gEl.getAttribute('CornerRadius');
  const cornerRadius = cornerStr != null ? (parseInt(cornerStr, 10) || 0) / 100.0 : undefined;

  // Parse <represent attribute="Charge" object="atomId"/>
  let representedChargeObjectId: string | undefined;
  const represents = childrenByTag(gEl, 'represent');
  for (const rep of represents) {
    if (rep.getAttribute('attribute') === 'Charge') {
      representedChargeObjectId = rep.getAttribute('object') ?? undefined;
      break;
    }
  }

  return {
    type,
    boundingBox: bb ?? undefined,
    symbolType: gEl.getAttribute('SymbolType') ?? undefined,
    ovalType: gEl.getAttribute('OvalType') ?? undefined,
    rectangleType: gEl.getAttribute('RectangleType') ?? undefined,
    colorIndex: colorIndex != null && !isNaN(colorIndex) ? colorIndex : undefined,
    cornerRadius,
    lineType: gEl.getAttribute('LineType') ?? undefined,
    bracketType: gEl.getAttribute('BracketType') ?? undefined,
    representedChargeObjectId,
    id: gEl.getAttribute('id') ?? undefined,
  };
}

// ---------------------------------------------------------------------------
// Curve parsing
// ---------------------------------------------------------------------------

function parseCurveElement(cEl: Element): ChemCurve | null {
  // Accept both 2D CurvePoints (x y x y ...) and 3D CurvePoints3D (x y z ...)
  let pointsStr = cEl.getAttribute('CurvePoints');
  let stride = 2;
  if (!pointsStr) {
    pointsStr = cEl.getAttribute('CurvePoints3D');
    stride = 3;
  }
  if (!pointsStr) return null;

  const parts = pointsStr.trim().split(/\s+/);
  if (parts.length < 6) return null; // need at least 1 triplet (3 points = 6 coords)

  const nodes: Point[] = [];
  for (let i = 0; i + 1 < parts.length; i += stride) {
    const px = parseFloat(parts[i]);
    const py = parseFloat(parts[i + 1]);
    if (isNaN(px) || isNaN(py)) continue;
    nodes.push({ x: px, y: py });
  }
  if (nodes.length < 3) return null;

  const colorStr = cEl.getAttribute('color');
  const colorIndex = colorStr != null ? parseInt(colorStr, 10) : undefined;
  const fillType = cEl.getAttribute('FillType') ?? '';
  const closed = isYes(cEl.getAttribute('Closed'));
  const lwStr = cEl.getAttribute('LineWidth');
  const lineWidth = lwStr != null ? parseFloat(lwStr) : undefined;
  const isShaded = fillType.includes('Shaded');
  const arrowHead = cEl.getAttribute('ArrowheadHead')
    ?? cEl.getAttribute('ArrowheadType') ?? '';
  const arrowTail = cEl.getAttribute('ArrowheadTail') ?? '';

  return {
    nodes,
    closed,
    colorIndex: colorIndex != null && !isNaN(colorIndex) ? colorIndex : undefined,
    filled: isShaded || fillType.includes('Solid'),
    shaded: isShaded,
    lineWidth: lineWidth != null && !isNaN(lineWidth) ? lineWidth : undefined,
    arrowheadHead: arrowHead,
    arrowheadTail: arrowTail,
    id: cEl.getAttribute('id') ?? undefined,
  };
}

// ---------------------------------------------------------------------------
// Bracket parsing
// ---------------------------------------------------------------------------

function parseBracketElement(bEl: Element): ChemBracket | null {
  const usage = bEl.getAttribute('BracketUsage') ?? 'SRU';
  const innerIdsStr = bEl.getAttribute('BracketedObjectIDs')
    ?? bEl.getAttribute('InnerAtomIDs') ?? '';
  const innerAtomIds = innerIdsStr.split(/\s+/).filter(s => s.length > 0);
  const bb = parseRect(bEl.getAttribute('BoundingBox'));

  return {
    usage,
    innerAtomIds,
    boundingBox: bb ?? undefined,
    id: bEl.getAttribute('id') ?? undefined,
  };
}

// ---------------------------------------------------------------------------
// Reaction step parsing
// ---------------------------------------------------------------------------

function parseReactionStep(stepEl: Element): ChemReactionStep {
  function getIds(attr: string): string[] {
    return (stepEl.getAttribute(attr) ?? '')
      .split(/\s+/)
      .filter(s => s.length > 0);
  }

  const aboveIds = getIds('ReactionStepObjectsAboveArrow');
  const belowIds = getIds('ReactionStepObjectsBelowArrow');

  // Preserve placement and rich runs through their original page objects.
  // The step links those objects, it must never replace them with plain text.
  const conditionTexts: string[] = [];
  const arrowIds = getIds('ReactionStepArrows');
  return {
    reactantFragmentIds: getIds('ReactionStepReactants'),
    productFragmentIds: getIds('ReactionStepProducts'),
    arrowId: arrowIds.length > 0 ? arrowIds[0] : undefined,
    aboveArrowIds: aboveIds,
    belowArrowIds: belowIds,
    conditionTexts,
  };
}

// ---------------------------------------------------------------------------
// Main parse function
// ---------------------------------------------------------------------------

export function parseCdxml(xmlString: string): ChemDocument {
  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(xmlString, 'text/xml');

  // Check for parse errors
  const parseError = xmlDoc.querySelector('parsererror');
  if (parseError) {
    throw new Error('Failed to parse CDXML: ' + (parseError.textContent ?? 'unknown error'));
  }

  return parseCdxmlRoot(xmlDoc.documentElement);
}

export function parseCdxmlRoot(root: Element): ChemDocument {

  // ---- Step 1: Document settings ----
  const bondLength = parseFloat(root.getAttribute('BondLength') ?? '14.4') || 14.4;

  // Parse font table
  const fontTable = new Map<number, string>();
  const fontElements = findAllElements(root, 'font');
  for (const fEl of fontElements) {
    if (fEl.parentElement?.localName === 'fonttable' ||
        fEl.parentElement?.tagName?.toLowerCase() === 'fonttable') {
      const fId = parseInt(fEl.getAttribute('id') ?? '', 10);
      const fName = fEl.getAttribute('name');
      if (!isNaN(fId) && fName) {
        fontTable.set(fId, fName);
      }
    }
  }

  // Parse document settings from root attributes
  const labelFontId = parseInt(root.getAttribute('LabelFont') ?? '', 10);
  const captionFontId = parseInt(root.getAttribute('CaptionFont') ?? '', 10);
  const settings: DocumentSettings = {
    labelFontName: (!isNaN(labelFontId) ? fontTable.get(labelFontId) : undefined) ?? 'Arial',
    labelSize: parseFloat(root.getAttribute('LabelSize') ?? '') || 10,
    labelFace: parseInt(root.getAttribute('LabelFace') ?? '', 10) || 96,
    captionFontName: (!isNaN(captionFontId) ? fontTable.get(captionFontId) : undefined) ?? 'Arial',
    captionSize: parseFloat(root.getAttribute('CaptionSize') ?? '') || 10,
    captionFace: parseInt(root.getAttribute('CaptionFace') ?? '0', 10) || 0,
    lineWidth: parseFloat(root.getAttribute('LineWidth') ?? '') || 1.0,
    boldWidth: parseFloat(root.getAttribute('BoldWidth') ?? '') || 4.0,
    hashSpacing: parseFloat(root.getAttribute('HashSpacing') ?? '') || 2.7,
    marginWidth: parseFloat(root.getAttribute('MarginWidth') ?? '') || 2.0,
    bondSpacing: parseFloat(root.getAttribute('BondSpacing') ?? '') || 12,
    chainAngle: parseFloat(root.getAttribute('ChainAngle') ?? '') || 120,
    fontTable,
    showTerminalCarbonLabels: root.getAttribute('ShowTerminalCarbonLabels') === 'yes',
    showNonTerminalCarbonLabels: root.getAttribute('ShowNonTerminalCarbonLabels') === 'yes',
    hideImplicitHydrogens: root.getAttribute('HideImplicitHydrogens') === 'yes',
    lineJoin: parseLineJoin(root.getAttribute('LineJoin')),
    lineCap: parseLineCap(root.getAttribute('LineCap')),
  };

  // ---- Step 2: Color table ----
  const colorElements = findAllElements(root, 'color').filter(
    cEl => cEl.parentElement?.localName === 'colortable' ||
           cEl.parentElement?.tagName?.toLowerCase() === 'colortable',
  );
  // Indices 0 and 1 are reserved. The first authored colour is number 2.
  const colorTable = ['#ffffff', '#000000'];
  if (colorElements.length > 0) {
    for (const cEl of colorElements) {
      const r = (parseFloat(cEl.getAttribute('r') ?? '0') || 0) * 255;
      const g = (parseFloat(cEl.getAttribute('g') ?? '0') || 0) * 255;
      const b = (parseFloat(cEl.getAttribute('b') ?? '0') || 0) * 255;
      colorTable.push(`rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`);
    }
  }

  // ---- Step 3: Parse fragments ----
  const fragments = new Map<string, ChemFragment>();
  const allFragmentEls = findAllElements(root, 'fragment');

  for (const fragEl of allFragmentEls) {
    // Skip fragments nested inside Nickname/GenericNickname/Fragment nodes
    let skip = false;
    let parent: Element | null = fragEl.parentElement;
    while (parent != null) {
      if (parent.localName === 'n' || parent.tagName?.toLowerCase() === 'n') {
        const nt = parent.getAttribute('NodeType') ?? '';
        const hasDirectLabel = childrenByTag(parent, 't').some(
          t => textContent(t).trim().length > 0,
        );
        if (nt === 'Nickname' || nt === 'GenericNickname' || nt === 'Fragment' || hasDirectLabel) {
          skip = true;
          break;
        }
      }
      parent = parent.parentElement;
    }
    if (skip) continue;

    const sourceId = fragEl.getAttribute('id');
    const fragId = sourceId && !fragments.has(sourceId) ? sourceId : '@fragment-' + fragments.size;
    const fragment = parseFragment(fragEl, fontTable);
    if (fragment.atoms.length > 0) {
      fragments.set(fragId, fragment);
    }
  }

  // Fallback: scan global <n>/<b> if no fragments found
  if (fragments.size === 0) {
    const globalFrag = parseGlobalNodesAndBonds(root, fontTable);
    if (globalFrag.atoms.length > 0) {
      fragments.set('_global', globalFrag);
    }
  }

  // ---- Step 4: Parse arrows ----
  const arrows: ChemArrow[] = [];
  for (const el of findAllElements(root, 'arrow')) {
    const arrow = parseArrow(el);
    if (arrow) arrows.push(arrow);
  }

  // ---- Step 5: Parse reaction steps ----
  const reactionSteps: ChemReactionStep[] = [];
  for (const stepEl of findAllElements(root, 'step')) {
    reactionSteps.push(parseReactionStep(stepEl));
  }

  // ---- Step 6: Parse independent texts ----
  const texts: ChemText[] = [];
  for (const tEl of findAllElements(root, 't')) {
    if (tEl.getAttribute('Visible') === 'no') continue;
    let skipText = false;
    let parentEl: Element | null = tEl.parentElement;
    while (parentEl != null) {
      const pName = parentEl.localName || parentEl.tagName?.toLowerCase();
      if (pName === 'fragment' || pName === 'n') {
        skipText = true;
        break;
      }
      if (pName === 'stoichiometrygrid') {
        skipText = true;
        break;
      }
      if (parentEl.getAttribute('Visible') === 'no') {
        skipText = true;
        break;
      }
      parentEl = parentEl.parentElement;
    }
    if (skipText) continue;

    const txt = parseTextElement(tEl, fontTable);
    if (txt) texts.push(txt);
  }

  // ---- Step 7: Parse graphics ----
  const graphics: ChemGraphic[] = [];
  for (const gEl of findAllElements(root, 'graphic')) {
    const supersededBy = gEl.getAttribute('SupersededBy');
    if (supersededBy != null) continue;
    const graphic = parseGraphicElement(gEl);
    if (graphic) graphics.push(graphic);
  }

  // ---- Step 8: Parse curves ----
  const curves: ChemCurve[] = [];
  for (const cEl of findAllElements(root, 'curve')) {
    const curve = parseCurveElement(cEl);
    if (curve) curves.push(curve);
  }

  // ---- Step 9: Parse colored molecular areas ----
  const coloredAreas: ChemColoredArea[] = [];
  for (const caEl of findAllElements(root, 'ColoredMolecularArea')) {
    const bgColor = parseInt(caEl.getAttribute('bgcolor') ?? '', 10);
    const basisStr = caEl.getAttribute('BasisObjects') ?? '';
    const basisIds = basisStr.split(/\s+/).filter(s => s.length > 0);
    if (basisIds.length > 0) {
      // Find parent fragment id
      let fragId: string | undefined;
      let parentN: Element | null = caEl.parentElement;
      while (parentN != null) {
        if (parentN.localName === 'fragment' || parentN.tagName?.toLowerCase() === 'fragment') {
          fragId = parentN.getAttribute('id') ?? undefined;
          break;
        }
        parentN = parentN.parentElement;
      }
      coloredAreas.push({
        bgColorIndex: !isNaN(bgColor) ? bgColor : undefined,
        basisObjectIds: basisIds,
        fragmentId: fragId,
      });
    }
  }

  // ---- Step 10: Parse brackets ----
  const brackets: ChemBracket[] = [];
  for (const bEl of findAllElements(root, 'bracketedgroup')) {
    const bracket = parseBracketElement(bEl);
    if (bracket) brackets.push(bracket);
  }

  // ---- Step 11: Compute bounding box ----
  let bbMinX = Infinity, bbMinY = Infinity;
  let bbMaxX = -Infinity, bbMaxY = -Infinity;

  for (const frag of fragments.values()) {
    for (const a of frag.atoms) {
      if (a.x < bbMinX) bbMinX = a.x;
      if (a.y < bbMinY) bbMinY = a.y;
      if (a.x > bbMaxX) bbMaxX = a.x;
      if (a.y > bbMaxY) bbMaxY = a.y;
    }
  }

  for (const t of texts) {
    if (t.boundingBox) {
      bbMinX = minN(bbMinX, minN(t.boundingBox.left, t.boundingBox.right));
      bbMinY = minN(bbMinY, minN(t.boundingBox.top, t.boundingBox.bottom));
      bbMaxX = maxN(bbMaxX, maxN(t.boundingBox.left, t.boundingBox.right));
      bbMaxY = maxN(bbMaxY, maxN(t.boundingBox.top, t.boundingBox.bottom));
    } else {
      if (t.x < bbMinX) bbMinX = t.x;
      if (t.y < bbMinY) bbMinY = t.y;
      if (t.x > bbMaxX) bbMaxX = t.x;
      if (t.y > bbMaxY) bbMaxY = t.y;
    }
  }

  for (const a of arrows) {
    bbMinX = minN(bbMinX, minN(a.x1, a.x2));
    bbMinY = minN(bbMinY, minN(a.y1, a.y2));
    bbMaxX = maxN(bbMaxX, maxN(a.x1, a.x2));
    bbMaxY = maxN(bbMaxY, maxN(a.y1, a.y2));
  }

  for (const b of brackets) {
    if (b.boundingBox) {
      bbMinX = minN(bbMinX, b.boundingBox.left);
      bbMinY = minN(bbMinY, b.boundingBox.top);
      bbMaxX = maxN(bbMaxX, b.boundingBox.right);
      bbMaxY = maxN(bbMaxY, b.boundingBox.bottom);
    }
  }

  for (const g of graphics) {
    if (g.boundingBox) {
      bbMinX = minN(bbMinX, minN(g.boundingBox.left, g.boundingBox.right));
      bbMinY = minN(bbMinY, minN(g.boundingBox.top, g.boundingBox.bottom));
      bbMaxX = maxN(bbMaxX, maxN(g.boundingBox.left, g.boundingBox.right));
      bbMaxY = maxN(bbMaxY, maxN(g.boundingBox.top, g.boundingBox.bottom));
    }
  }

  for (const c of curves) {
    // Use every 3rd node (knot points) for bounding box
    for (let i = 0; i < c.nodes.length; i += 3) {
      const p = c.nodes[i];
      if (p.x < bbMinX) bbMinX = p.x;
      if (p.y < bbMinY) bbMinY = p.y;
      if (p.x > bbMaxX) bbMaxX = p.x;
      if (p.y > bbMaxY) bbMaxY = p.y;
    }
  }

  // Default bounding box if nothing was found
  if (!isFinite(bbMinX)) {
    bbMinX = 0;
    bbMinY = 0;
    bbMaxX = 400;
    bbMaxY = 300;
  }

  const boundingBox: Rect = {
    left: bbMinX - 20,
    top: bbMinY - 20,
    right: bbMaxX + 20,
    bottom: bbMaxY + 20,
  };

  return {
    fragments,
    texts,
    arrows,
    graphics,
    curves,
    coloredAreas,
    brackets,
    reactionSteps,
    colorTable,
    bondLength,
    boundingBox,
    settings,
  };
}
