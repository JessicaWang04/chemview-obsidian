// SPDX-License-Identifier: MPL-2.0
// SvgRenderer.ts - Renders a ChemDocument to an SVG string
// Handles bonds, atom labels, arrows, texts, graphics, and curves

import {
  ChemDocument, ChemFragment, ChemAtom, ChemBond,
  Rect
} from '../models/ChemDocument';
import {
  ELEMENT_COLORS, calcImplicitH, shouldShowLabel
} from '../models/ElementData';

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export interface RenderOptions {
  width?: number;
  height?: number;
  padding?: number;
  darkMode?: boolean;
  scale?: number;
  backgroundColor?: string;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function svgFont(name: string): string {
  // CDXML font names are data. Prevent them from becoming CSS or XML markup.
  return /^[\p{L}\p{N} ._+-]{1,96}$/u.test(name) ? escapeXml(name) : 'Arial';
}

function getColor(
  colorIndex: number | undefined,
  colorTable: string[],
  darkMode: boolean,
  element?: string
): string {
  // If an explicit color index is given and valid, use it
  if (colorIndex !== undefined && colorIndex >= 0 && colorIndex < colorTable.length) {
    const c = colorTable[colorIndex];
    // If the resolved color is black and darkMode is on, return white
    if (darkMode && (c === '#000000' || c === '#000' || c === 'rgb(0,0,0)' || c.toLowerCase() === 'black')) {
      return '#ffffff';
    }
    return c;
  }
  // Element-specific color
  if (element && ELEMENT_COLORS[element]) {
    const c = ELEMENT_COLORS[element];
    if (darkMode && (c === '#000000' || c === '#000')) {
      return '#ffffff';
    }
    return c;
  }
  // Default to black (or white in dark mode for carbon/generic)
  return darkMode ? '#ffffff' : '#000000';
}

function transformX(x: number, bbox: Rect, scale: number, padding: number): number {
  return (x - bbox.left) * scale + padding;
}

function transformY(y: number, bbox: Rect, scale: number, padding: number): number {
  return (y - bbox.top) * scale + padding;
}

/** Perpendicular unit vector (rotated 90 degrees CCW) */
function perpendicular(dx: number, dy: number): { px: number; py: number } {
  const len = Math.sqrt(dx * dx + dy * dy);
  if (len === 0) return { px: 0, py: 0 };
  return { px: -dy / len, py: dx / len };
}

/** Distance between two points */
function dist(x1: number, y1: number, x2: number, y2: number): number {
  return Math.sqrt((x2 - x1) ** 2 + (y2 - y1) ** 2);
}

/** Unit vector from (x1,y1) to (x2,y2) */
function unitVec(x1: number, y1: number, x2: number, y2: number): { ux: number; uy: number } {
  const d = dist(x1, y1, x2, y2);
  if (d === 0) return { ux: 0, uy: 0 };
  return { ux: (x2 - x1) / d, uy: (y2 - y1) / d };
}

// ---------------------------------------------------------------------------
// Bond order sum per atom (used for implicit-H calculation)
// ---------------------------------------------------------------------------

function buildBondOrderMap(fragment: ChemFragment): Map<string, number> {
  const m = new Map<string, number>();
  for (const bond of fragment.bonds) {
    const order = bond.order || 1;
    m.set(bond.from, (m.get(bond.from) ?? 0) + order);
    m.set(bond.to, (m.get(bond.to) ?? 0) + order);
  }
  return m;
}

function buildNeighborCount(fragment: ChemFragment): Map<string, number> {
  const m = new Map<string, number>();
  for (const bond of fragment.bonds) {
    m.set(bond.from, (m.get(bond.from) ?? 0) + 1);
    m.set(bond.to, (m.get(bond.to) ?? 0) + 1);
  }
  return m;
}

function buildAtomMap(fragment: ChemFragment): Map<string, ChemAtom> {
  const m = new Map<string, ChemAtom>();
  for (const atom of fragment.atoms) {
    m.set(atom.id, atom);
  }
  return m;
}

/** Determine the in-ring side by walking the shortest alternate path.
 * Bound both depth and edge visits on malformed high-degree graphs. */
function doubleSide(bond: ChemBond, atoms: Map<string, ChemAtom>, adj: Map<string, string[]>): number {
  if (bond.doublePosition === 'Left') return -1;
  if (bond.doublePosition === 'Right') return 1;
  if (bond.doublePosition === 'Center') return 0;
  const a = atoms.get(bond.from)!, b = atoms.get(bond.to)!;
  const seen = new Set([a.id]);
  const queue = [{ atom: a, depth: 0, cross: 0 }];
  let visits = 0;
  for (let i = 0; i < queue.length; i++) {
    const { atom, depth, cross } = queue[i];
    if (depth > 8) continue;
    for (const id of adj.get(atom.id) ?? []) {
      if (++visits > 128) return 0;
      if (id === b.id && depth > 0) return Math.sign(cross);
      const next = atoms.get(id);
      if (!next || seen.has(id) || id === b.id) continue;
      seen.add(id);
      const side = (b.x - a.x) * (next.y - a.y) - (b.y - a.y) * (next.x - a.x);
      queue.push({ atom: next, depth: depth + 1, cross: cross + side });
    }
  }
  return 0;
}

// ---------------------------------------------------------------------------
// SVG rendering context - accumulates SVG elements as strings
// ---------------------------------------------------------------------------

interface RenderCtx {
  doc: ChemDocument;
  bbox: Rect;
  scale: number;
  padding: number;
  darkMode: boolean;
  width: number;
  height: number;
  bondLineWidth: number;
  fontSize: number;
}

// ---------------------------------------------------------------------------
// Bond rendering
// ---------------------------------------------------------------------------

function renderBonds(ctx: RenderCtx): string {
  const { doc, bbox, scale, padding, darkMode } = ctx;
  const lines: string[] = [];

  for (const [, fragment] of doc.fragments) {
    const atomMap = buildAtomMap(fragment);
    const neighborCount = buildNeighborCount(fragment);
    const adj = new Map(fragment.atoms.map(a => [a.id, [] as string[]]));
    for (const bond of fragment.bonds) {
      adj.get(bond.from)?.push(bond.to);
      adj.get(bond.to)?.push(bond.from);
    }

    for (const bond of fragment.bonds) {
      const fromAtom = atomMap.get(bond.from);
      const toAtom = atomMap.get(bond.to);
      if (!fromAtom || !toAtom) continue;

      let x1 = transformX(fromAtom.x, bbox, scale, padding);
      let y1 = transformY(fromAtom.y, bbox, scale, padding);
      let x2 = transformX(toAtom.x, bbox, scale, padding);
      let y2 = transformY(toAtom.y, bbox, scale, padding);

      const color = getColor(bond.colorIndex, doc.colorTable, darkMode);
      const lw = ctx.bondLineWidth;

      // Bond shortening: if an atom has a visible label, shorten on that end
      const fromVisible = shouldShowLabel(fromAtom, doc.settings,
        neighborCount.get(fromAtom.id) ?? 0);
      const toVisible = shouldShowLabel(toAtom, doc.settings,
        neighborCount.get(toAtom.id) ?? 0);

      const bondDist = dist(x1, y1, x2, y2);
      if (bondDist > 0) {
        const { ux, uy } = unitVec(x1, y1, x2, y2);
        const trim = (atom: ChemAtom, dx: number) => {
          const label = (atom as import('../parsers/CdxmlParser').CdxmlAtom).sourceLabel;
          let margin = 4;
          if (label && Math.abs(dx) > 0.7) {
            const width = estimateTextWidth(label.text, (label.size || doc.settings.labelSize) * 0.85, false);
            const extent = dx > 0 ? label.x + width - atom.x : atom.x - label.x;
            margin = Math.max(margin, extent + doc.settings.marginWidth);
          }
          return Math.min(margin * scale, bondDist * 0.45);
        };
        if (fromVisible) {
          const shortenAmount = trim(fromAtom, ux);
          x1 += ux * shortenAmount;
          y1 += uy * shortenAmount;
        }
        if (toVisible) {
          const shortenAmount = trim(toAtom, -ux);
          x2 -= ux * shortenAmount;
          y2 -= uy * shortenAmount;
        }
      }

      const display = bond.display || '';
      const order = bond.order || 1;

      if (/^(?:Wedge|HollowWedge|WedgedHash)(?:Begin|End)?$/.test(display)) {
        if (display.endsWith('End')) {
          [x1, x2] = [x2, x1];
          [y1, y2] = [y2, y1];
        }
        if (display.startsWith('WedgedHash')) {
          lines.push(renderHashBond(x1, y1, x2, y2, color, scale, lw, doc.settings.hashSpacing));
        } else {
          lines.push(renderWedgeBond(x1, y1, x2, y2, color, scale, display.startsWith('Hollow'), lw));
        }
      } else if (display === 'Hash') {
        lines.push(renderHashBond(x1, y1, x2, y2, color, scale, lw, doc.settings.hashSpacing, false));
      } else if (display === 'Bold') {
        const bw = scale * doc.settings.boldWidth * 0.15;
        lines.push(`<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" ` +
          `stroke="${color}" stroke-width="${f(bw)}" stroke-linecap="round"/>`);
      } else if (display === 'Wavy') {
        lines.push(renderWavyBond(x1, y1, x2, y2, color, lw, scale));
      } else if (display === 'Dash' || display === 'Dot') {
        const dashArray = display === 'Dash' ? `${f(4 * scale / 3)},${f(3 * scale / 3)}`
          : `${f(1)},${f(3 * scale / 3)}`;
        lines.push(`<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" ` +
          `stroke="${color}" stroke-width="${f(lw)}" stroke-dasharray="${dashArray}"/>`);
      } else if (order === 2 || bond.bondOrder === '2') {
        lines.push(renderDoubleBond(x1, y1, x2, y2, color, lw, scale, doc, doubleSide(bond, atomMap, adj)));
      } else if (order === 3 || bond.bondOrder === '3') {
        lines.push(renderTripleBond(x1, y1, x2, y2, color, lw, scale, doc));
      } else if (order === 1.5 || bond.bondOrder === '1.5') {
        lines.push(renderAromaticBond(x1, y1, x2, y2, color, lw, scale, doc));
      } else {
        // Single bond (default)
        lines.push(`<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" ` +
          `stroke="${color}" stroke-width="${f(lw)}" stroke-linecap="round"/>`);
      }
    }
  }

  return lines.join('\n    ');
}

/** Format number to 2 decimal places */
function f(n: number): string {
  return Number(n.toFixed(2)).toString();
}

function renderDoubleBond(
  x1: number, y1: number, x2: number, y2: number,
  color: string, lw: number, scale: number,
  doc: ChemDocument, side: number
): string {
  const offset = doc.bondLength * (doc.settings.bondSpacing / 100) * scale * 0.4;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const { px, py } = perpendicular(dx, dy);

  if (side) {
    const { ux, uy } = unitVec(x1, y1, x2, y2);
    const inset = Math.min(offset * 1.8, Math.hypot(dx, dy) * 0.2);
    const ox = px * offset * 2 * side, oy = py * offset * 2 * side;
    const stroke = `stroke="${color}" stroke-width="${f(lw)}" stroke-linecap="round"/>`;
    return `<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" ` + stroke +
      `<line x1="${f(x1 + ox + ux * inset)}" y1="${f(y1 + oy + uy * inset)}" ` +
      `x2="${f(x2 + ox - ux * inset)}" y2="${f(y2 + oy - uy * inset)}" ` + stroke;
  }
  const ox = px * offset;
  const oy = py * offset;

  return `<line x1="${f(x1 + ox)}" y1="${f(y1 + oy)}" x2="${f(x2 + ox)}" y2="${f(y2 + oy)}" ` +
    `stroke="${color}" stroke-width="${f(lw)}" stroke-linecap="round"/>` +
    '\n    ' +
    `<line x1="${f(x1 - ox)}" y1="${f(y1 - oy)}" x2="${f(x2 - ox)}" y2="${f(y2 - oy)}" ` +
    `stroke="${color}" stroke-width="${f(lw)}" stroke-linecap="round"/>`;
}

function renderTripleBond(
  x1: number, y1: number, x2: number, y2: number,
  color: string, lw: number, scale: number,
  doc: ChemDocument
): string {
  const offset = doc.bondLength * (doc.settings.bondSpacing / 100) * scale * 0.5;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const { px, py } = perpendicular(dx, dy);

  const ox = px * offset;
  const oy = py * offset;

  return (
    `<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" ` +
    `stroke="${color}" stroke-width="${f(lw)}" stroke-linecap="round"/>` +
    '\n    ' +
    `<line x1="${f(x1 + ox)}" y1="${f(y1 + oy)}" x2="${f(x2 + ox)}" y2="${f(y2 + oy)}" ` +
    `stroke="${color}" stroke-width="${f(lw)}" stroke-linecap="round"/>` +
    '\n    ' +
    `<line x1="${f(x1 - ox)}" y1="${f(y1 - oy)}" x2="${f(x2 - ox)}" y2="${f(y2 - oy)}" ` +
    `stroke="${color}" stroke-width="${f(lw)}" stroke-linecap="round"/>`
  );
}

function renderAromaticBond(
  x1: number, y1: number, x2: number, y2: number,
  color: string, lw: number, scale: number,
  doc: ChemDocument
): string {
  const offset = doc.bondLength * (doc.settings.bondSpacing / 100) * scale * 0.4;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const { px, py } = perpendicular(dx, dy);

  const ox = px * offset;
  const oy = py * offset;
  const dashLen = f(4 * scale / 3);
  const gapLen = f(3 * scale / 3);

  // Solid line on one side, dashed on the other
  return (
    `<line x1="${f(x1 + ox)}" y1="${f(y1 + oy)}" x2="${f(x2 + ox)}" y2="${f(y2 + oy)}" ` +
    `stroke="${color}" stroke-width="${f(lw)}" stroke-linecap="round"/>` +
    '\n    ' +
    `<line x1="${f(x1 - ox)}" y1="${f(y1 - oy)}" x2="${f(x2 - ox)}" y2="${f(y2 - oy)}" ` +
    `stroke="${color}" stroke-width="${f(lw)}" stroke-linecap="round" ` +
    `stroke-dasharray="${dashLen},${gapLen}"/>`
  );
}

function renderWedgeBond(
  x1: number, y1: number, x2: number, y2: number,
  color: string, scale: number, hollow: boolean, lw: number
): string {
  const halfWidth = scale * 3;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const { px, py } = perpendicular(dx, dy);

  // Triangle: narrow at (x1,y1), wide at (x2,y2)
  const ax = x2 + px * halfWidth;
  const ay = y2 + py * halfWidth;
  const bx = x2 - px * halfWidth;
  const by = y2 - py * halfWidth;

  return `<polygon points="${f(x1)},${f(y1)} ${f(ax)},${f(ay)} ${f(bx)},${f(by)}" ` +
    (hollow ? `fill="none" stroke="${color}" stroke-width="${f(lw)}"/>` : `fill="${color}" stroke="none"/>`);
}

function renderHashBond(
  x1: number, y1: number, x2: number, y2: number,
  color: string, scale: number, lw: number, hashSpacing: number, tapered = true
): string {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const bondLen = Math.sqrt(dx * dx + dy * dy);
  if (bondLen === 0) return '';

  const { px, py } = perpendicular(dx, dy);
  const maxHalfWidth = scale * 3;
  const spacing = hashSpacing * scale * 0.5;
  const numDashes = Math.min(120, Math.max(2, Math.floor(bondLen / spacing)));

  const lines: string[] = [];
  for (let i = 0; i <= numDashes; i++) {
    const t = i / numDashes;
    const cx = x1 + dx * t;
    const cy = y1 + dy * t;
    const hw = maxHalfWidth * (tapered ? t : 1);

    lines.push(
      `<line x1="${f(cx + px * hw)}" y1="${f(cy + py * hw)}" ` +
      `x2="${f(cx - px * hw)}" y2="${f(cy - py * hw)}" ` +
      `stroke="${color}" stroke-width="${f(lw)}" stroke-linecap="round"/>`
    );
  }
  return lines.join('\n    ');
}

function renderWavyBond(
  x1: number, y1: number, x2: number, y2: number,
  color: string, lw: number, scale: number
): string {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const bondLen = Math.sqrt(dx * dx + dy * dy);
  if (bondLen === 0) return '';

  const { px, py } = perpendicular(dx, dy);
  const amplitude = scale * 1.5;
  const numWaves = Math.min(120, Math.max(2, Math.round(bondLen / (scale * 3))));
  const segments = numWaves * 4;

  const points: string[] = [];
  points.push(`M ${f(x1)} ${f(y1)}`);

  for (let i = 1; i <= segments; i++) {
    const t = i / segments;
    const mx = x1 + dx * t;
    const my = y1 + dy * t;
    const wave = Math.sin(t * numWaves * 2 * Math.PI) * amplitude;
    const sx = mx + px * wave;
    const sy = my + py * wave;
    points.push(`L ${f(sx)} ${f(sy)}`);
  }

  return `<path d="${points.join(' ')}" fill="none" stroke="${color}" ` +
    `stroke-width="${f(lw)}" stroke-linecap="round"/>`;
}

// ---------------------------------------------------------------------------
// Atom label rendering
// ---------------------------------------------------------------------------

function renderLabels(ctx: RenderCtx): string {
  const { doc, bbox, scale, padding, darkMode } = ctx;
  const lines: string[] = [];

  for (const [, fragment] of doc.fragments) {
    const bondOrderMap = buildBondOrderMap(fragment);
    const neighborCount = buildNeighborCount(fragment);

    for (const atom of fragment.atoms) {
      const nbCount = neighborCount.get(atom.id) ?? 0;
      const source = (atom as import('../parsers/CdxmlParser').CdxmlAtom).sourceLabel;
      if (!source && !shouldShowLabel(atom, doc.settings, nbCount)) continue;

      const sx = transformX(atom.x, bbox, scale, padding);
      const sy = transformY(atom.y, bbox, scale, padding);
      const color = getColor(atom.colorIndex, doc.colorTable, darkMode, atom.element);
      const fontSize = ctx.fontSize;
      if (source) {
        const family = svgFont(doc.settings.fontTable.get(source.font) || doc.settings.labelFontName);
        const size = source.size > 0 ? source.size * scale * 0.85 : fontSize;
        lines.push(`<text x="${f(transformX(source.x, bbox, scale, padding))}" y="${f(transformY(source.y, bbox, scale, padding))}" ` +
          `data-atom-id="${escapeXml(atom.id)}" font-family="${family}, sans-serif" font-size="${f(size)}" fill="${color}">` +
          escapeXml(source.text) + '</text>');
        continue;
      }

      const bondSum = bondOrderMap.get(atom.id) ?? 0;
      const implicitH = calcImplicitH(atom, bondSum, doc.settings.hideImplicitHydrogens);

      // Determine label alignment (where to place H relative to symbol)
      const hLeft = atom.labelAlignment === 'Left';

      // Build label parts
      const parts = buildLabelParts(atom, implicitH, hLeft);

      // Measure approximate total width
      let totalWidth = 0;
      for (const part of parts) {
        totalWidth += estimateTextWidth(part.text, fontSize, part.isSuperscript || part.isSubscript);
      }

      // Background mask rect: white rect behind the label to hide bonds
      const bgPad = 1.5;
      const bgColor = darkMode ? '#1e1e1e' : '#ffffff';
      lines.push(
        `<rect x="${f(sx - totalWidth / 2 - bgPad)}" y="${f(sy - fontSize * 0.42 - bgPad)}" ` +
        `width="${f(totalWidth + bgPad * 2)}" height="${f(fontSize * 0.85 + bgPad * 2)}" ` +
        `fill="${bgColor}" stroke="none"/>`
      );

      // Render each part
      let curX = sx - totalWidth / 2;
      for (const part of parts) {
        const partFontSize = (part.isSuperscript || part.isSubscript)
          ? fontSize * 0.65 : fontSize;
        let partY = sy;
        if (part.isSuperscript) {
          partY = sy - fontSize * 0.3;
        } else if (part.isSubscript) {
          partY = sy + fontSize * 0.25;
        }

        lines.push(
          `<text x="${f(curX)}" y="${f(partY)}" ` +
          `data-atom-id="${escapeXml(atom.id)}" font-family="${svgFont(doc.settings.labelFontName)}, Arial, sans-serif" ` +
          `font-size="${f(partFontSize)}" fill="${color}" ` +
          `dominant-baseline="central" text-anchor="start">` +
          `${escapeXml(part.text)}</text>`
        );

        curX += estimateTextWidth(part.text, fontSize, part.isSuperscript || part.isSubscript);
      }

      // Radical dots
      if (atom.radical === 1) {
        // Single radical: one dot above
        lines.push(
          `<circle cx="${f(sx)}" cy="${f(sy - fontSize * 0.6)}" r="${f(fontSize * 0.08)}" fill="${color}"/>`
        );
      } else if (atom.radical === 2) {
        // Diradical: two dots above
        lines.push(
          `<circle cx="${f(sx - fontSize * 0.15)}" cy="${f(sy - fontSize * 0.6)}" r="${f(fontSize * 0.08)}" fill="${color}"/>` +
          `<circle cx="${f(sx + fontSize * 0.15)}" cy="${f(sy - fontSize * 0.6)}" r="${f(fontSize * 0.08)}" fill="${color}"/>`
        );
      } else if (atom.radical === 3) {
        // Triplet radical: three dots
        lines.push(
          `<circle cx="${f(sx - fontSize * 0.2)}" cy="${f(sy - fontSize * 0.6)}" r="${f(fontSize * 0.08)}" fill="${color}"/>` +
          `<circle cx="${f(sx)}" cy="${f(sy - fontSize * 0.6)}" r="${f(fontSize * 0.08)}" fill="${color}"/>` +
          `<circle cx="${f(sx + fontSize * 0.2)}" cy="${f(sy - fontSize * 0.6)}" r="${f(fontSize * 0.08)}" fill="${color}"/>`
        );
      }
    }
  }

  return lines.join('\n    ');
}

interface LabelPart {
  text: string;
  isSuperscript: boolean;
  isSubscript: boolean;
}

function buildLabelParts(atom: ChemAtom, implicitH: number, hLeft: boolean): LabelPart[] {
  const parts: LabelPart[] = [];

  // Isotope (superscript before symbol)
  if (atom.isotope && atom.isotope > 0) {
    parts.push({ text: atom.isotope.toString(), isSuperscript: true, isSubscript: false });
  }

  const symbol = atom.element || 'C';

  if (hLeft && implicitH > 0) {
    // H before the symbol
    parts.push({ text: 'H', isSuperscript: false, isSubscript: false });
    if (implicitH > 1) {
      parts.push({ text: implicitH.toString(), isSuperscript: false, isSubscript: true });
    }
    parts.push({ text: symbol, isSuperscript: false, isSubscript: false });
  } else {
    parts.push({ text: symbol, isSuperscript: false, isSubscript: false });
    if (implicitH > 0) {
      parts.push({ text: 'H', isSuperscript: false, isSubscript: false });
      if (implicitH > 1) {
        parts.push({ text: implicitH.toString(), isSuperscript: false, isSubscript: true });
      }
    }
  }

  // Charge (superscript after)
  if (atom.charge !== 0) {
    let chargeStr = '';
    const absCharge = Math.abs(atom.charge);
    if (absCharge > 1) chargeStr += absCharge.toString();
    chargeStr += atom.charge > 0 ? '+' : '−'; // use minus sign
    parts.push({ text: chargeStr, isSuperscript: true, isSubscript: false });
  }

  return parts;
}

function estimateTextWidth(text: string, fontSize: number, isSmall: boolean): number {
  const factor = isSmall ? 0.65 : 1;
  // Average character width as fraction of font size
  return text.length * fontSize * 0.6 * factor;
}

// ---------------------------------------------------------------------------
// Arrow rendering
// ---------------------------------------------------------------------------

function renderArrows(ctx: RenderCtx): string {
  const { doc, bbox, scale, padding, darkMode } = ctx;
  const lines: string[] = [];

  for (const arrow of doc.arrows) {
    const x1 = transformX(arrow.x1, bbox, scale, padding);
    const y1 = transformY(arrow.y1, bbox, scale, padding);
    const x2 = transformX(arrow.x2, bbox, scale, padding);
    const y2 = transformY(arrow.y2, bbox, scale, padding);
    const color = getColor(arrow.colorIndex, doc.colorTable, darkMode);
    const lw = (arrow.lineWidth ?? doc.settings.lineWidth) * scale * 0.5;
    const headSize = (arrow.headSize || doc.bondLength * 0.4) * scale;
    const { head = 'Full', tail = 'None' } = arrow as import('../parsers/CdxmlParser').CdxmlArrow;
    const drawHead = (kind: string, x: number, y: number, otherX: number, otherY: number) => {
      if (/^(None|0|NoHead)$/i.test(kind)) return;
      const length = Math.hypot(x - otherX, y - otherY);
      if (!length) return;
      const size = Math.min(headSize, length * 0.3);
      const dx = (x - otherX) * size / length;
      const dy = (y - otherY) * size / length;
      const side = /Right/i.test(kind) ? -0.36 : 0.36;
      const points = [f(x) + ',' + f(y), f(x - dx - dy * side) + ',' + f(y - dy + dx * side)];
      if (/Half/i.test(kind)) {
        lines.push(`<polyline points="${points.join(' ')}" fill="none" stroke="${color}" stroke-width="${f(lw)}"/>`);
      } else {
        points.push(f(x - dx + dy * side) + ',' + f(y - dy - dx * side));
        lines.push(`<polygon points="${points.join(' ')}" fill="${color}"/>`);
      }
    };
    lines.push(`<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" stroke="${color}" stroke-width="${f(lw)}"/>`);
    drawHead(head, x2, y2, x1, y1);
    drawHead(tail, x1, y1, x2, y2);
  }

  return lines.join('\n    ');
}

// ---------------------------------------------------------------------------
// Standalone text rendering
// ---------------------------------------------------------------------------

function renderTexts(ctx: RenderCtx): string {
  const { doc, bbox, scale, padding, darkMode } = ctx;
  const lines: string[] = [];

  for (const text of doc.texts) {
    const sx = transformX(text.x, bbox, scale, padding);
    const sy = transformY(text.y, bbox, scale, padding);
    const fontSize = (text.fontSize ?? doc.settings.captionSize) * scale * 0.5;
    const textColor = text.color
      ? text.color
      : (darkMode ? '#ffffff' : '#000000');

    if (text.runs && text.runs.length > 0) {
      // Render with formatted runs
      const tspans: string[] = [];
      let baseline = 0;
      for (const run of text.runs) {
        const runFontSize = (run.fontSize ?? text.fontSize ?? doc.settings.captionSize) * scale * 0.5;
        const runColor = run.colorIndex !== undefined
          ? getColor(run.colorIndex, doc.colorTable, darkMode)
          : textColor;
        const isBold = (run.face & 1) !== 0;
        const isItalic = (run.face & 2) !== 0;
        const isSub = (run.face & 32) !== 0 && (run.face & 64) === 0;
        const isSup = (run.face & 64) !== 0 && (run.face & 32) === 0;

        const shift = isSub ? runFontSize * 0.3 : isSup ? -runFontSize * 0.3 : 0;
        const dy = f(shift - baseline);
        baseline = shift;
        const rfs = isSub || isSup ? runFontSize * 0.7 : runFontSize;
        const family = svgFont(run.fontName || doc.settings.captionFontName);
        const fontWeight = isBold ? 'font-weight="bold" ' : '';
        const fontStyle = isItalic ? 'font-style="italic" ' : '';

        tspans.push(
          `<tspan ${fontWeight}${fontStyle}font-size="${f(rfs)}" ` +
          `font-family="${family}, serif" fill="${runColor}" dy="${dy}">${escapeXml(run.text)}</tspan>`
        );
      }

      lines.push(
        `<text x="${f(sx)}" y="${f(sy)}" ` +
        `font-family="${svgFont(doc.settings.captionFontName)}, serif" ` +
        `font-size="${f(fontSize)}" dominant-baseline="auto">` +
        tspans.join('') + `</text>`
      );
    } else {
      // Simple text
      const fontWeight = text.bold ? 'font-weight="bold" ' : '';
      lines.push(
        `<text x="${f(sx)}" y="${f(sy)}" ` +
        `font-family="${svgFont(doc.settings.captionFontName)}, serif" ` +
        `font-size="${f(fontSize)}" ${fontWeight}fill="${textColor}" ` +
        `dominant-baseline="auto">${escapeXml(text.content)}</text>`
      );
    }
  }

  return lines.join('\n    ');
}

// ---------------------------------------------------------------------------
// Graphic rendering
// ---------------------------------------------------------------------------

function renderGraphics(ctx: RenderCtx): string {
  const { doc, bbox, scale, padding, darkMode } = ctx;
  const lines: string[] = [];

  for (const graphic of doc.graphics) {
    const color = getColor(graphic.colorIndex, doc.colorTable, darkMode);
    const lw = ctx.bondLineWidth;

    if (graphic.type === 'Oval' || graphic.type === 'Circle') {
      if (graphic.boundingBox) {
        const bx1 = transformX(graphic.boundingBox.left, bbox, scale, padding);
        const by1 = transformY(graphic.boundingBox.top, bbox, scale, padding);
        const bx2 = transformX(graphic.boundingBox.right, bbox, scale, padding);
        const by2 = transformY(graphic.boundingBox.bottom, bbox, scale, padding);
        const cx = (bx1 + bx2) / 2;
        const cy = (by1 + by2) / 2;
        const rx = Math.abs(bx2 - bx1) / 2;
        const ry = Math.abs(by2 - by1) / 2;

        lines.push(
          `<ellipse cx="${f(cx)}" cy="${f(cy)}" rx="${f(rx)}" ry="${f(ry)}" ` +
          `fill="none" stroke="${color}" stroke-width="${f(lw)}"/>`
        );
      }
    } else if (graphic.type === 'Rectangle') {
      if (graphic.boundingBox) {
        const bx1 = transformX(graphic.boundingBox.left, bbox, scale, padding);
        const by1 = transformY(graphic.boundingBox.top, bbox, scale, padding);
        const bx2 = transformX(graphic.boundingBox.right, bbox, scale, padding);
        const by2 = transformY(graphic.boundingBox.bottom, bbox, scale, padding);
        const w = Math.abs(bx2 - bx1);
        const h = Math.abs(by2 - by1);
        const cr = (graphic.cornerRadius ?? (graphic.rectangleType?.includes('RoundEdge') ? 4 : 0)) * scale;

        lines.push(
          `<rect x="${f(Math.min(bx1, bx2))}" y="${f(Math.min(by1, by2))}" ` +
          `width="${f(w)}" height="${f(h)}" ` +
          (cr > 0 ? `rx="${f(cr)}" ry="${f(cr)}" ` : '') +
          `fill="none" stroke="${color}" stroke-width="${f(lw)}"/>`
        );
      }
    } else if (graphic.type === 'Symbol') {
      // CirclePlus, CircleMinus
      if (graphic.boundingBox) {
        const bx1 = transformX(graphic.boundingBox.left, bbox, scale, padding);
        const by1 = transformY(graphic.boundingBox.top, bbox, scale, padding);
        const bx2 = transformX(graphic.boundingBox.right, bbox, scale, padding);
        const by2 = transformY(graphic.boundingBox.bottom, bbox, scale, padding);
        const cx = (bx1 + bx2) / 2;
        const cy = (by1 + by2) / 2;
        const r = Math.min(Math.abs(bx2 - bx1), Math.abs(by2 - by1)) / 2;

        lines.push(
          `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r)}" ` +
          `fill="none" stroke="${color}" stroke-width="${f(lw)}"/>`
        );

        if (graphic.symbolType === 'CirclePlus') {
          // Horizontal bar
          lines.push(
            `<line x1="${f(cx - r * 0.5)}" y1="${f(cy)}" ` +
            `x2="${f(cx + r * 0.5)}" y2="${f(cy)}" ` +
            `stroke="${color}" stroke-width="${f(lw)}"/>`
          );
          // Vertical bar
          lines.push(
            `<line x1="${f(cx)}" y1="${f(cy - r * 0.5)}" ` +
            `x2="${f(cx)}" y2="${f(cy + r * 0.5)}" ` +
            `stroke="${color}" stroke-width="${f(lw)}"/>`
          );
        } else if (graphic.symbolType === 'CircleMinus') {
          lines.push(
            `<line x1="${f(cx - r * 0.5)}" y1="${f(cy)}" ` +
            `x2="${f(cx + r * 0.5)}" y2="${f(cy)}" ` +
            `stroke="${color}" stroke-width="${f(lw)}"/>`
          );
        }
      }
    } else if (graphic.type === 'Bracket') {
      if (graphic.boundingBox) {
        const bx1 = transformX(graphic.boundingBox.left, bbox, scale, padding);
        const by1 = transformY(graphic.boundingBox.top, bbox, scale, padding);
        const bx2 = transformX(graphic.boundingBox.right, bbox, scale, padding);
        const by2 = transformY(graphic.boundingBox.bottom, bbox, scale, padding);

        const bracketType = graphic.bracketType ?? 'Square';
        const w = Math.abs(bx2 - bx1);
        const h = Math.abs(by2 - by1);
        const x = Math.min(bx1, bx2);
        const y = Math.min(by1, by2);
        // ChemDraw usually emits one zero-width directed graphic per side.
        if (w < 0.01 && h > 0) {
          const hook = Math.min(h * 0.15, 4 * scale) * (by1 > by2 ? 1 : -1);
          const arm = f(x + hook);
          const shape = bracketType === 'Round' || bracketType === 'Parenthesis'
            ? `M ${arm} ${f(y)} Q ${f(x - hook)} ${f(y + h / 2)} ${arm} ${f(y + h)}`
            : `M ${arm} ${f(y)} H ${f(x)} V ${f(y + h)} H ${arm}`;
          lines.push(`<path d="${shape}" fill="none" stroke="${color}" stroke-width="${f(lw)}"/>`);
          continue;
        }
        const inset = Math.min(w * 0.15, 8 * scale);

        if (bracketType === 'Round' || bracketType === 'Parenthesis') {
          // Left bracket
          lines.push(
            `<path d="M ${f(x + inset)} ${f(y)} Q ${f(x)} ${f(y)} ${f(x)} ${f(y + h * 0.2)} ` +
            `L ${f(x)} ${f(y + h * 0.8)} Q ${f(x)} ${f(y + h)} ${f(x + inset)} ${f(y + h)}" ` +
            `fill="none" stroke="${color}" stroke-width="${f(lw)}"/>`
          );
          // Right bracket
          lines.push(
            `<path d="M ${f(x + w - inset)} ${f(y)} Q ${f(x + w)} ${f(y)} ${f(x + w)} ${f(y + h * 0.2)} ` +
            `L ${f(x + w)} ${f(y + h * 0.8)} Q ${f(x + w)} ${f(y + h)} ${f(x + w - inset)} ${f(y + h)}" ` +
            `fill="none" stroke="${color}" stroke-width="${f(lw)}"/>`
          );
        } else if (bracketType === 'Curly' || bracketType === 'Brace') {
          const midY = y + h / 2;
          // Left brace
          lines.push(
            `<path d="M ${f(x + inset)} ${f(y)} Q ${f(x)} ${f(y)} ${f(x)} ${f(y + h * 0.25)} ` +
            `L ${f(x)} ${f(midY - inset)} Q ${f(x)} ${f(midY)} ${f(x - inset * 0.5)} ${f(midY)} ` +
            `Q ${f(x)} ${f(midY)} ${f(x)} ${f(midY + inset)} ` +
            `L ${f(x)} ${f(y + h * 0.75)} Q ${f(x)} ${f(y + h)} ${f(x + inset)} ${f(y + h)}" ` +
            `fill="none" stroke="${color}" stroke-width="${f(lw)}"/>`
          );
          // Right brace
          lines.push(
            `<path d="M ${f(x + w - inset)} ${f(y)} Q ${f(x + w)} ${f(y)} ${f(x + w)} ${f(y + h * 0.25)} ` +
            `L ${f(x + w)} ${f(midY - inset)} Q ${f(x + w)} ${f(midY)} ${f(x + w + inset * 0.5)} ${f(midY)} ` +
            `Q ${f(x + w)} ${f(midY)} ${f(x + w)} ${f(midY + inset)} ` +
            `L ${f(x + w)} ${f(y + h * 0.75)} Q ${f(x + w)} ${f(y + h)} ${f(x + w - inset)} ${f(y + h)}" ` +
            `fill="none" stroke="${color}" stroke-width="${f(lw)}"/>`
          );
        } else {
          // Square brackets (default)
          // Left bracket
          lines.push(
            `<path d="M ${f(x + inset)} ${f(y)} L ${f(x)} ${f(y)} L ${f(x)} ${f(y + h)} L ${f(x + inset)} ${f(y + h)}" ` +
            `fill="none" stroke="${color}" stroke-width="${f(lw)}"/>`
          );
          // Right bracket
          lines.push(
            `<path d="M ${f(x + w - inset)} ${f(y)} L ${f(x + w)} ${f(y)} L ${f(x + w)} ${f(y + h)} L ${f(x + w - inset)} ${f(y + h)}" ` +
            `fill="none" stroke="${color}" stroke-width="${f(lw)}"/>`
          );
        }
      }
    }
  }

  return lines.join('\n    ');
}

// ---------------------------------------------------------------------------
// Curve rendering
// ---------------------------------------------------------------------------

function renderCurves(ctx: RenderCtx): string {
  const { doc, bbox, scale, padding, darkMode } = ctx;
  const lines: string[] = [];

  for (const curve of doc.curves) {
    if (curve.nodes.length < 2) continue;

    const color = getColor(curve.colorIndex, doc.colorTable, darkMode);
    const lw = (curve.lineWidth ?? doc.settings.lineWidth) * scale * 0.5;

    // Nodes come in triplets: controlBefore, knot, controlAfter
    // If not exact triplets, treat as plain points
    const isTriplet = curve.nodes.length >= 3 && curve.nodes.length % 3 === 0;

    if (isTriplet) {
      const pathParts: string[] = [];
      const numKnots = curve.nodes.length / 3;

      // First knot
      const firstKnot = curve.nodes[1];
      const fkx = transformX(firstKnot.x, bbox, scale, padding);
      const fky = transformY(firstKnot.y, bbox, scale, padding);
      pathParts.push(`M ${f(fkx)} ${f(fky)}`);

      // Subsequent knots connected by cubic Bezier
      for (let i = 1; i < numKnots; i++) {
        const prevControlAfterIdx = (i - 1) * 3 + 2;
        const curControlBeforeIdx = i * 3;
        const curKnotIdx = i * 3 + 1;

        const cp1 = curve.nodes[prevControlAfterIdx];
        const cp2 = curve.nodes[curControlBeforeIdx];
        const knot = curve.nodes[curKnotIdx];

        const cp1x = transformX(cp1.x, bbox, scale, padding);
        const cp1y = transformY(cp1.y, bbox, scale, padding);
        const cp2x = transformX(cp2.x, bbox, scale, padding);
        const cp2y = transformY(cp2.y, bbox, scale, padding);
        const kx = transformX(knot.x, bbox, scale, padding);
        const ky = transformY(knot.y, bbox, scale, padding);

        pathParts.push(`C ${f(cp1x)} ${f(cp1y)} ${f(cp2x)} ${f(cp2y)} ${f(kx)} ${f(ky)}`);
      }

      // Close path if needed
      if (curve.closed) {
        // Connect last knot back to first with cubic Bezier
        const lastControlAfterIdx = (numKnots - 1) * 3 + 2;
        const firstControlBeforeIdx = 0;

        const cp1 = curve.nodes[lastControlAfterIdx];
        const cp2 = curve.nodes[firstControlBeforeIdx];

        const cp1x = transformX(cp1.x, bbox, scale, padding);
        const cp1y = transformY(cp1.y, bbox, scale, padding);
        const cp2x = transformX(cp2.x, bbox, scale, padding);
        const cp2y = transformY(cp2.y, bbox, scale, padding);

        pathParts.push(`C ${f(cp1x)} ${f(cp1y)} ${f(cp2x)} ${f(cp2y)} ${f(fkx)} ${f(fky)}`);
        pathParts.push('Z');
      }

      const fill = curve.filled ? color : 'none';
      const opacity = curve.shaded ? ' opacity="0.3"' : '';

      let markerAttrs = '';
      if (curve.arrowheadHead === 'Full' || curve.arrowheadHead === 'Half') {
        markerAttrs += ' marker-end="url(#arrowhead)"';
      }
      if (curve.arrowheadTail === 'Full' || curve.arrowheadTail === 'Half') {
        markerAttrs += ' marker-start="url(#arrowhead-rev)"';
      }

      lines.push(
        `<path d="${pathParts.join(' ')}" fill="${fill}" stroke="${color}" ` +
        `stroke-width="${f(lw)}"${opacity}${markerAttrs}/>`
      );
    } else {
      // Fallback: polyline through all points
      const pts = curve.nodes.map(p => {
        const px = transformX(p.x, bbox, scale, padding);
        const py = transformY(p.y, bbox, scale, padding);
        return `${f(px)},${f(py)}`;
      }).join(' ');

      const fill = curve.filled ? color : 'none';
      const tag = curve.closed ? 'polygon' : 'polyline';

      lines.push(
        `<${tag} points="${pts}" fill="${fill}" stroke="${color}" stroke-width="${f(lw)}"/>`
      );
    }
  }

  return lines.join('\n    ');
}

// ---------------------------------------------------------------------------
// Main render function
// ---------------------------------------------------------------------------

export function renderToSvg(doc: ChemDocument, options?: RenderOptions): string {
  const maxWidth = options?.width ?? 600;
  const maxHeight = options?.height ?? 400;
  const padding = options?.padding ?? 20;
  const darkMode = options?.darkMode ?? false;
  const backgroundColor = options?.backgroundColor ?? 'transparent';

  const bbox = doc.boundingBox;
  const docWidth = bbox.right - bbox.left;
  const docHeight = bbox.bottom - bbox.top;

  // Calculate scale to fit within max dimensions while preserving aspect ratio
  let scale: number;
  if (options?.scale) {
    scale = options.scale;
  } else if (docWidth <= 0 || docHeight <= 0) {
    scale = 1;
  } else {
    const availW = maxWidth - 2 * padding;
    const availH = maxHeight - 2 * padding;
    scale = Math.min(availW / docWidth, availH / docHeight);
  }

  // Actual SVG dimensions
  const svgWidth = docWidth * scale + 2 * padding;
  const svgHeight = docHeight * scale + 2 * padding;

  // Clamp to max dimensions
  const finalWidth = Math.min(svgWidth, maxWidth);
  const finalHeight = Math.min(svgHeight, maxHeight);

  // Font size for atom labels
  const fontSize = doc.settings.labelSize * scale * 0.55;
  const bondLineWidth = doc.settings.lineWidth * scale * 0.5;

  const ctx: RenderCtx = {
    doc,
    bbox,
    scale,
    padding,
    darkMode,
    width: finalWidth,
    height: finalHeight,
    bondLineWidth: Math.max(bondLineWidth, 0.5),
    fontSize: Math.max(fontSize, 4),
  };

  // Build SVG layers
  const bondsContent = renderBonds(ctx);
  const labelsContent = renderLabels(ctx);
  const arrowsContent = renderArrows(ctx);
  const textsContent = renderTexts(ctx);
  const graphicsContent = renderGraphics(ctx);
  const curvesContent = renderCurves(ctx);

  // Arrowhead markers
  const arrowColor = darkMode ? '#ffffff' : '#000000';
  const arrowheadSize = Math.max(6 * scale * 0.5, 4);

  const bgRect = backgroundColor !== 'transparent'
    ? `\n  <rect width="100%" height="100%" fill="${backgroundColor}"/>`
    : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f(finalWidth)} ${f(finalHeight)}" width="${f(finalWidth)}" height="${f(finalHeight)}">
  <defs>
    <marker id="arrowhead" markerWidth="${f(arrowheadSize)}" markerHeight="${f(arrowheadSize * 0.7)}" refX="${f(arrowheadSize * 0.9)}" refY="${f(arrowheadSize * 0.35)}" orient="auto" markerUnits="userSpaceOnUse">
      <polygon points="0,0 ${f(arrowheadSize)},${f(arrowheadSize * 0.35)} 0,${f(arrowheadSize * 0.7)}" fill="${arrowColor}"/>
    </marker>
    <marker id="arrowhead-rev" markerWidth="${f(arrowheadSize)}" markerHeight="${f(arrowheadSize * 0.7)}" refX="${f(arrowheadSize * 0.1)}" refY="${f(arrowheadSize * 0.35)}" orient="auto-start-reverse" markerUnits="userSpaceOnUse">
      <polygon points="${f(arrowheadSize)},0 0,${f(arrowheadSize * 0.35)} ${f(arrowheadSize)},${f(arrowheadSize * 0.7)}" fill="${arrowColor}"/>
    </marker>
  </defs>${bgRect}
  <g class="chemview-bonds">
    ${bondsContent}
  </g>
  <g class="chemview-labels">
    ${labelsContent}
  </g>
  <g class="chemview-arrows">
    ${arrowsContent}
  </g>
  <g class="chemview-texts">
    ${textsContent}
  </g>
  <g class="chemview-graphics">
    ${graphicsContent}
  </g>
  <g class="chemview-curves">
    ${curvesContent}
  </g>
</svg>`;
}
