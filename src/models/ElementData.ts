// SPDX-License-Identifier: MPL-2.0
// ElementData.ts - Element colors, valence data, and utility functions
// Ported from Dart ChemView models

export const ELEMENT_COLORS: Record<string, string> = {
  'C': '#000000',
  'H': '#666666',
  'N': '#3050F8',
  'O': '#FF0D0D',
  'S': '#B8B800',
  'P': '#FF8000',
  'F': '#90E050',
  'Cl': '#1FF01F',
  'Br': '#A62929',
  'I': '#940094',
  'B': '#FFB5B5',
  'Si': '#F0C8A0',
  'Se': '#FFA100',
  'Te': '#D47A00',
  'Fe': '#E06633',
  'Cu': '#C88033',
  'Zn': '#7D80B0',
  'Na': '#AB5CF2',
  'K': '#8F40D4',
  'Ca': '#3DFF00',
  'Mg': '#8AFF00',
  'Li': '#CC80FF',
  'Al': '#BFA6A6',
  'Pd': '#006985',
  'Pt': '#D0D0E0',
  'Au': '#FFD123',
  'Ag': '#C0C0C0',
  'Ru': '#248F8F',
  'Rh': '#0A7D8C',
};

export const VALENCES: Record<string, number[]> = {
  'C': [4], 'N': [3, 5], 'O': [2], 'S': [2, 4, 6],
  'P': [3, 5], 'F': [1], 'Cl': [1, 3, 5, 7],
  'Br': [1, 3, 5, 7], 'I': [1, 3, 5, 7], 'B': [3],
  'Si': [4], 'Se': [2, 4, 6], 'Te': [2, 4, 6],
  'H': [1], 'Li': [1], 'Na': [1], 'K': [1],
  'Ca': [2], 'Mg': [2], 'Al': [3], 'Zn': [2],
  'Fe': [2, 3], 'Cu': [1, 2],
};

// Map atomic number to element symbol (first 118 elements)
const SYMBOLS: string[] = [
  '', // 0 placeholder
  'H','He','Li','Be','B','C','N','O','F','Ne',
  'Na','Mg','Al','Si','P','S','Cl','Ar',
  'K','Ca','Sc','Ti','V','Cr','Mn','Fe','Co','Ni','Cu','Zn',
  'Ga','Ge','As','Se','Br','Kr',
  'Rb','Sr','Y','Zr','Nb','Mo','Tc','Ru','Rh','Pd','Ag','Cd',
  'In','Sn','Sb','Te','I','Xe',
  'Cs','Ba','La','Ce','Pr','Nd','Pm','Sm','Eu','Gd','Tb','Dy',
  'Ho','Er','Tm','Yb','Lu','Hf','Ta','W','Re','Os','Ir','Pt',
  'Au','Hg','Tl','Pb','Bi','Po','At','Rn',
  'Fr','Ra','Ac','Th','Pa','U','Np','Pu','Am','Cm','Bk','Cf',
  'Es','Fm','Md','No','Lr','Rf','Db','Sg','Bh','Hs','Mt','Ds',
  'Rg','Cn','Nh','Fl','Mc','Lv','Ts','Og',
];

export function elementSymbol(atomicNumber: number): string {
  return SYMBOLS[atomicNumber] || 'C';
}

export function calcImplicitH(
  atom: { element: string; charge: number; hydrogenCount?: number; nodeType: string },
  bondOrderSum: number,
  hideImplicit: boolean = false
): number {
  if (hideImplicit && atom.hydrogenCount == null) return 0;
  if (atom.hydrogenCount != null) return atom.hydrogenCount;
  if (atom.nodeType === 'GenericNickname' || atom.nodeType === 'Nickname' || atom.nodeType === 'Fragment') return 0;
  const vals = VALENCES[atom.element];
  if (!vals) return 0;
  for (const v of vals) {
    const avail = v + atom.charge - Math.round(bondOrderSum);
    if (avail >= 0) return avail;
  }
  return 0;
}

export function shouldShowLabel(
  atom: { element: string; charge: number; isotope: number; radical: number; nodeType: string },
  settings?: { showTerminalCarbonLabels: boolean; showNonTerminalCarbonLabels: boolean },
  neighborCount: number = 2
): boolean {
  if (atom.nodeType === 'Unspecified') return atom.element !== 'C';
  if (atom.nodeType !== 'Element' && atom.nodeType !== 'GenericNickname' && atom.nodeType !== 'Nickname' && atom.nodeType !== 'Fragment') return false;
  if (atom.nodeType === 'GenericNickname' || atom.nodeType === 'Nickname' || atom.nodeType === 'Fragment') return true;
  if (atom.element !== 'C') return true;
  if (atom.charge !== 0) return true;
  if (atom.isotope !== 0) return true;
  if (atom.radical !== 0) return true;
  if (settings) {
    const isTerminal = neighborCount <= 1;
    if (isTerminal && settings.showTerminalCarbonLabels) return true;
    if (!isTerminal && settings.showNonTerminalCarbonLabels) return true;
  }
  return false;
}
