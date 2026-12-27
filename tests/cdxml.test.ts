// SPDX-License-Identifier: MPL-2.0
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { listHalogens, replaceHalogen } from "../src/cdxml";
import { renderToSvg } from "../src/renderers/SvgRenderer";
import { DEFAULT_SETTINGS, ChemDocument } from "../src/models/ChemDocument";

const fixture = (name: string) => readFileSync("tests/fixtures/" + name + ".cdxml", "utf8");
const simple = fixture("simple");
for (const name of ["simple", "complex"]) {
  test("CDXML " + name + " changes exactly the atom number and authored label", () => {
    const src = fixture(name);
    assert.deepEqual(listHalogens(src), [{ id: "7", element: "F", x: 25, y: 90 }]);
    assert.equal(replaceHalogen(src, "7", "F"), src);
    const output = replaceHalogen(src, "7", "Cl");
    const expected = src.replace('Element="9"', 'Element="17"').replace(">F</s>", ">Cl</s>");
    assert.deepEqual(Buffer.from(output), Buffer.from(expected));
    assert.deepEqual(listHalogens(output), [{ id: "7", element: "Cl", x: 25, y: 90 }]);
    assert.equal(replaceHalogen(output, "7", "F"), src);
    if (name === "complex") {
      for (const marker of ['<fragment id="300"', '<step id="501"', 'Display="WedgeBegin"', '<bracketattachment']) {
        assert.ok(output.includes(marker));
      }
    }
  });
}

test("source offsets ignore comments, unrelated labels, a BOM, CRLF and single quotes", () => {
  const src = "\uFEFF" + simple.replace(/\r?\n/g, "\r\n")
    .replace("<CDXML ", '<!DOCTYPE CDXML SYSTEM "http://example.invalid/cdxml.dtd">\r\n<CDXML ')
    .replace('<n id="7"', '<!-- F ">" 中文 🧪 <n id="7" Element="9"/> --><n id="7"')
    .replace('Element="9"><t', "Element = '9'><t")
    .replace("</page>", '<t id="50" p="25 30"><s>F</s></t></page>');
  const edited = replaceHalogen(src, "7", "Br");
  assert.equal(edited, src.replace("Element = '9'", "Element = '35'").replace(">F</s>", ">Br</s>"));
  assert.equal(replaceHalogen(edited, "7", "F"), src);
});

test("unlabelled terminal atom changes only its numeric attribute", () => {
  const src = simple.replace(/<t [^>]+><s [^>]+>F<\/s><\/t>/, "");
  assert.equal(replaceHalogen(src, "7", "I"), src.replace('Element="9"', 'Element="53"'));
});

test("ambiguous, wrapped, charged, isotope, 3D, nonterminal and rich-label atoms are not patched", () => {
  for (const src of [
    simple.replace('id="1"', 'id="7"'),
    simple.replace('Element="9"', 'Element="9" Charge="-1"'),
    simple.replace('Element="9"', 'Element="9" Isotope="18"'),
    simple.replace('Element="9"', 'Element="9" xyz="25 90 0"'),
    simple.replace('Element="9"', 'Element="9" NodeType="Nickname"'),
    simple.replace('E="7" Order="1"', 'E="7" Order="2"'),
    simple.replace('</fragment>', '<b id="99" B="2" E="7"/></fragment>'),
    simple.replace(">F</s>", ">F</s><s>2</s>"),
    simple.replace("</t></n>", "</t>unknown</n>"),
    simple.replace("<t p=", '<t Visible="no" p='),
    simple.replace(">F</s>", ">Cl</s>"),
    simple.replace("</n>", '<fragment id="51"/></n>'),
    simple.replace("<fragment ", '<n NodeType="Fragment"><fragment ').replace("</fragment>", "</fragment></n>"),
  ]) {
    assert.deepEqual(listHalogens(src), []);
    assert.throws(() => replaceHalogen(src, "7", "Cl"));
  }
  assert.throws(() => replaceHalogen(simple, "7", "C"));
  assert.throws(() => replaceHalogen(simple, "8", "Cl"));
});

test("invalid XML, duplicate attributes and internal DTDs fail closed", () => {
  for (const src of [simple.replace("</page>", "</fragment>"), simple.replace("Element=", 'Element="6" Element='),
    '<!DOCTYPE CDXML [<!ENTITY sample "F">]><CDXML/>', "<CDXML/> <CDXML/>",
    "<CDXML>" + "<g>".repeat(100) + "</g>".repeat(100) + "</CDXML>", "<CDXML>&unknown;</CDXML>"]) {
    assert.throws(() => listHalogens(src));
  }
});

function preview(display: string) {
  const doc: ChemDocument = {
    fragments: new Map([["1", {
      showPerspective: false,
      atoms: [0, 1].map(i => ({ id: String(i), element: "C", nodeType: "Element", x: i * 20, y: 0,
        charge: 0, radical: 0, isotope: 0 })),
      bonds: [{ id: "b", from: "0", to: "1", order: 1, bondOrder: "1", zOrder: 0, display, display2: "", colorIndex: 4 }]
    }]]),
    texts: [], arrows: [], graphics: [], curves: [], coloredAreas: [], brackets: [], reactionSteps: [],
    colorTable: ["#ffffff", "#000000", "#ffffff", "#000000", "#ff0000"], bondLength: 20,
    boundingBox: { left: 0, top: -10, right: 20, bottom: 10 }, settings: { ...DEFAULT_SETTINGS }
  };
  return renderToSvg(doc, { padding: 0, scale: 1 }).split('class="chemview-bonds">')[1].split("</g>")[0];
}

test("forward, reverse, hollow and hashed wedges retain colour and orientation", () => {
  assert.match(preview("WedgeBegin"), /<polygon points="0,10 20,[\d.]+ 20,[\d.]+" fill="#ff0000"/);
  assert.match(preview("WedgeEnd"), /<polygon points="20,10 0,[\d.]+ 0,[\d.]+"/);
  assert.match(preview("HollowWedgeBegin"), /fill="none" stroke="#ff0000"/);
  const hash = preview("WedgedHashBegin");
  assert.ok((hash.match(/<line /g) ?? []).length > 2);
  assert.doesNotMatch(hash, /<polygon/);
  assert.match(preview("WedgedHashEnd"), /<line x1="20"/);
});

test("script baselines are restored and single-sided bracket graphics stay independent", () => {
  const doc: ChemDocument = {
    fragments: new Map(), arrows: [], curves: [], coloredAreas: [], brackets: [], reactionSteps: [],
    colorTable: ["#ffffff", "#000000"], bondLength: 20,
    boundingBox: { left: 0, top: 0, right: 70, bottom: 50 }, settings: { ...DEFAULT_SETTINGS },
    graphics: [
      { type: "Bracket", boundingBox: { left: 10, right: 10, top: 40, bottom: 10 } },
      { type: "Bracket", boundingBox: { left: 60, right: 60, top: 10, bottom: 40 } },
    ],
    texts: [{ x: 20, y: 10, content: "H2O", bold: false,
      runs: [{ text: "H", face: 0 }, { text: "2", face: 32, fontSize: 10 },
        { text: "O", face: 0, fontName: "Times New Roman" }] }],
  };
  const svg = renderToSvg(doc, { scale: 1, padding: 0 });
  assert.match(svg, /dy="1\.5">2<\/tspan>/);
  assert.match(svg, /font-family="Times New Roman, serif"[^>]+dy="-1\.5">O<\/tspan>/);
  assert.match(svg, /M 14 10 H 10 V 40 H 14/);
  assert.match(svg, /M 56 10 H 60 V 40 H 56/);
  assert.equal(svg.match(/<path /g)?.length, 2);
});
