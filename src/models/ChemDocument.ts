// SPDX-License-Identifier: MPL-2.0
// ChemDocument.ts - TypeScript data models for parsed chemical documents
// Ported from Dart ChemView models

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface Point {
  x: number;
  y: number;
}

export enum LineJoin { Miter = 'miter', Round = 'round', Bevel = 'bevel' }
export enum LineCap { Butt = 'butt', Round = 'round', Square = 'square' }

export interface DocumentSettings {
  labelFontName: string;
  labelSize: number;
  labelFace: number; // bitmask: 1=bold, 2=italic, 32=subscript, 64=superscript, 96=formula
  captionFontName: string;
  captionSize: number;
  captionFace: number;
  lineWidth: number;
  boldWidth: number;
  hashSpacing: number;
  marginWidth: number;
  bondSpacing: number; // percentage
  chainAngle: number;
  fontTable: Map<number, string>;
  showTerminalCarbonLabels: boolean;
  showNonTerminalCarbonLabels: boolean;
  hideImplicitHydrogens: boolean;
  lineJoin: LineJoin;
  lineCap: LineCap;
}

export const DEFAULT_SETTINGS: DocumentSettings = {
  labelFontName: 'Arial',
  labelSize: 10,
  labelFace: 96,
  captionFontName: 'Times New Roman',
  captionSize: 12,
  captionFace: 0,
  lineWidth: 1.0,
  boldWidth: 4.0,
  hashSpacing: 2.7,
  marginWidth: 2.0,
  bondSpacing: 12,
  chainAngle: 120,
  fontTable: new Map(),
  showTerminalCarbonLabels: false,
  showNonTerminalCarbonLabels: false,
  hideImplicitHydrogens: false,
  lineJoin: LineJoin.Miter,
  lineCap: LineCap.Butt,
};

export interface ChemAtom {
  id: string;
  x: number;
  y: number;
  z?: number;
  element: string;
  charge: number;
  isotope: number;
  radical: number;
  hydrogenCount?: number;
  nodeType: string; // 'Element' | 'Unspecified' | 'Nickname' | 'GenericNickname' | 'Fragment'
  colorIndex?: number;
  geometry?: string;
  labelAlignment?: string; // 'Left' | 'Right' | 'Above' | 'Below'
  queryLabel?: string;
  atomNumber?: number;
  mapNumber?: number;
}

export interface QueryLabel {
  text: string;
  x?: number;
  y?: number;
  boundingBox?: Rect;
  fontName: string;
  fontSize: number;
  colorIndex: number;
}

export interface ChemBond {
  id: string;
  from: string;
  to: string;
  order: number;
  display: string; // '' | 'Wedge' | 'WedgedHashBegin' | 'Hash' | 'Bold' | 'Wavy' | 'Dash' | 'Dot'
  bondOrder: string; // '1' | '1.5' | '2' | '3'
  doublePosition?: string; // 'Left' | 'Right' | 'Auto'
  crossingBonds?: string;
  zOrder: number;
  colorIndex?: number;
  display2: string;
  topology?: string; // 'Ring' | 'Chain'
  rxnParticipation?: string;
  queryLabel?: string;
  queryLabelInfo?: QueryLabel;
}

export interface ChemFragment {
  atoms: ChemAtom[];
  bonds: ChemBond[];
  showPerspective: boolean;
}

export interface TextRun {
  text: string;
  fontName?: string;
  fontSize?: number;
  colorIndex?: number;
  face: number; // bitmask: 1=bold, 2=italic, 32=subscript, 64=superscript, 96=formula
}

export interface ChemText {
  x: number;
  y: number;
  content: string;
  fontSize?: number;
  bold: boolean;
  color?: string;
  boundingBox?: Rect;
  runs: TextRun[];
  id?: string;
}

export interface ChemArrow {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  type: string;
  colorIndex?: number;
  lineWidth?: number;
  headSize?: number;
  isCurved: boolean;
  controlX?: number;
  controlY?: number;
  headType: string; // 'full' | 'half'
}

export interface ChemGraphic {
  type: string;
  boundingBox?: Rect;
  symbolType?: string;
  ovalType?: string;
  rectangleType?: string;
  colorIndex?: number;
  cornerRadius?: number;
  lineType?: string;
  bracketType?: string;
  representedChargeObjectId?: string;
  id?: string;
}

export interface ChemCurve {
  nodes: Point[]; // triplets: controlBefore, knot, controlAfter
  closed: boolean;
  colorIndex?: number;
  filled: boolean;
  shaded: boolean;
  lineWidth?: number;
  arrowheadHead: string;
  arrowheadTail: string;
  id?: string;
}

export interface ChemColoredArea {
  bgColorIndex?: number;
  basisObjectIds: string[];
  fragmentId?: string;
}

export interface ChemBracket {
  usage: string;
  innerAtomIds: string[];
  boundingBox?: Rect;
  id?: string;
}

export interface ChemReactionStep {
  reactantFragmentIds: string[];
  productFragmentIds: string[];
  arrowId?: string;
  aboveArrowIds: string[];
  belowArrowIds: string[];
  conditionTexts: string[];
}

export interface ChemDocument {
  fragments: Map<string, ChemFragment>;
  texts: ChemText[];
  arrows: ChemArrow[];
  graphics: ChemGraphic[];
  curves: ChemCurve[];
  coloredAreas: ChemColoredArea[];
  brackets: ChemBracket[];
  reactionSteps: ChemReactionStep[];
  colorTable: string[];
  bondLength: number;
  boundingBox: Rect;
  settings: DocumentSettings;
}
