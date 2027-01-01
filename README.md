# ChemView for Obsidian

Draw a molecule in the middle of a sentence, then double-click it to keep editing. ChemView also lets you rotate a 3D model, project a view back onto the drawing, and calculate amounts for a reaction.

**0.6.0 · Desktop and mobile · Obsidian 1.15.0 or later · English and Chinese · [中文指南](./README.zh-CN.md)**

![An Obsidian note compares fluorobenzene with chlorobenzene inline, then shows cyclohexane and two pairs of stereoisomers.](./images/structure-notes.png)

## Chemistry tools

Open a note in editing mode. Select the sigma icon or run **ChemView: Chemistry tools**. On a phone, add that command to the mobile toolbar. Use the command palette or the editor selection menu to go straight to a tool. Try [Chemistry tools](./examples/Chemistry%20tools.md).

- **Molar mass** — Select `CuSO4·5H2O` or `Ca(OH)2`. View the atom counts and mass fractions, format the selection, or append the result. Values use the existing average atomic weights and exclude electron mass. Isotope labels and missing standard weights are not estimated.
- **Balance equation** — Put the caret on an equation or select it. Preview the result before replacing it. Example: `Fe + O2 -> Fe2O3` becomes `4Fe + 3O₂ → 2Fe₂O₃`. Counts include electric charge. Specify charges as `Fe^3+`, `SO4^2-`, and electrons as `e-`. Use `·` for hydrates. Independent reactions, unresolved symbols and equations without a unique positive ratio are rejected. The tool cannot supply missing species.
- **Symbols** — Tap a symbol to insert it without replacing selected text. Live shortcuts include `;delta`, `;eq`, `;mu`, `;deg`, `;pm` and `;to`. Finish with a space or another semicolon.
- **Format as you type** — Off by default. Switch it on in the tools dialog or with the toggle command. Use ordinary text for formulas. Keep identifiers and SMILES inside code spans. Formatting skips pasted text and recognized code, math, links and properties. It waits for an input method to commit a word before formatting it. Incomplete syntax and keyboard behavior vary. To format pasted text, select just the formula or equation and use **Format formula or equation**.

On mobile, tap an inline drawing to reopen it, swipe the tool strips for more tools, and use the button under a reaction to edit it. Switch between cards and the full table in the reaction editor. Mobile editing was tested in an Android 14 emulator with Obsidian 1.16.2. The naming feature was tested separately on desktop. iOS and physical devices have not been verified. During automated Android tests, rapid cursor changes followed by immediate text injection occasionally placed text at the wrong position. If your keyboard behaves unexpectedly, disable live formatting and format selected text instead.

## Name a drawing in English and Chinese

Choose **Names** in the drawing editor. The result is calculated offline from one connected molecule on the canvas. After changing a SMILES string, choose **Draw** first. You can copy either name or both. For a new structure, **Insert structure with names** adds a plain-text caption. Recalculate after an edit. Existing captions do not update automatically.

The rule set covers a subset of neutral organic compounds, including simple chains, linear alkyl substituents, common functional groups, selected benzene derivatives, cycloalkanes and a few heterocycles. Simple R/S and E/Z cases are supported when ligand priorities are distinguishable within two shells. More complex or unresolved cases can be refused. No database or web lookup is used. This is not a complete IUPAC or Chinese nomenclature implementation. Verify names before scholarly use.

## Draw your first molecule

1. Open a Markdown note in editing mode. Select the hexagon in the ribbon or run **ChemView: Insert or edit an inline structure**.
2. Choose the benzene tool and click the canvas. Use the single bond tool to extend one vertex, then choose **F** and click the new endpoint. If you already have a SMILES string, enter `Fc1ccccc1` and select **Draw**.
3. Choose **Inline** to keep the molecule in your sentence or **Block** to give it a line of its own. Select **Insert** or **Insert attachment**, then double-click the drawing in Live Preview or Reading view.
4. Choose **Cl** and click the fluorine. Try **Undo** and **Redo** before saving.

![The structure editor with fluorobenzene, the SMILES field, drawing tools and the Inline option selected.](./images/structure-editor.png)

### Try it with plain text

Paste this into a note in Source mode, then switch to Reading view. No drawing is required.

~~~markdown
Compare fluorobenzene `chem:Fc1ccccc1` with chlorobenzene `chem:Clc1ccccc1`.

```chemview
C1CCCCC1
```
~~~

### Turn a flat ring into a chair

Double-click the cyclohexane ring above. Choose **3D cleanup**, drag to rotate, then select **Apply to canvas**. You can undo the projection before saving. Use **3D preview** when you only want to inspect the model.

![Cyclohexane with hydrogens displayed in the 3D viewer and the corresponding chair projection on the right.](./images/3d-projection.png)

These models are estimates. ChemView checks specified stereocenters and double-bond geometry before accepting a projection. If a view would obscure the structure, rotate the model or choose **Best view**. Always verify stereochemistry against your source.

## Record a reaction

Select the flask in the ribbon. Draw each component or paste a reaction SMILES string, then choose **Add components**. Check the roles and reference compound, choose an arrow, and add conditions.

In the [example reaction](./examples/Reaction%20notebook.md), change acetic acid from 2 to 1 mmol. Ethanol at 1.5 equivalents drops from 3 to 1.5 mmol. The isolated mass stays at 88.106 mg, so the calculated yield changes from 50% to 100%. Check the measured mass before interpreting that result.

![Dark theme showing an esterification scheme, the reference compound, four rows of quantities and an unchanged isolated mass.](./images/reaction-table.png)

Select **Include Markdown table** to keep a readable table below the reaction. Put observations outside the generated table. Text equation balancing does not change reaction records, select a limiting reagent or validate experimental conditions. Verify units, molar masses, purity and ratios independently.

## What stays in your vault

| What you save | What remains when ChemView is disabled |
| --- | --- |
| Inline or block SMILES | Text in the note |
| A drawing with **Keep layout** | A linked MOL attachment for inline use or a MOL block in the note |
| A reaction | A `chemview-reaction` JSON block and an optional Markdown table |
| A frozen record | A snapshot that ChemView opens read-only. The underlying file can still be edited. |

Editing a shared attachment changes the source for every note that links to it. Make a copy for an independent record. SDF is for viewing. CDXML edits are limited to eligible terminal halogens. Back up originals before editing. Other plugins that register the same extensions or code blocks may conflict.

## Install or update

In **Settings → Community plugins**, search for [ChemView](https://community.obsidian.md/plugins/chemview) or check for updates if you already use it. Back up your vault before upgrading.

### Manual installation from a GitHub release

1. Download **main.js**, **manifest.json** and **styles.css** from the same release.
2. Copy the three files into `.obsidian/plugins/chemview/` inside your vault. Back up any existing plugin folder first.
3. Restart Obsidian and enable **ChemView** under **Settings → Community plugins**.

ChemView follows the app language by default. Run **ChemView: Language · English / 中文** and reload the plugin to switch. Existing names and frozen records keep their original text.

## Privacy and licensing

ChemView works offline. It requires no payment, account, external editor or companion app. It makes no network requests, collects no telemetry and uses vault files for storage. Copy commands use the system clipboard. See [Data handling](./PRIVACY.md).

The plugin is licensed under [MPL-2.0](./LICENSE). Element data includes material from RDKit under the BSD 3-Clause license. See [Third-party notices](./THIRD_PARTY_NOTICES.md). MolFolio is a separate application and is not bundled.

## Build and test

With Node.js 24 and npm 11, run the following from the repository root.

```sh
npm ci --ignore-scripts
npm run verify
```

The installable files are in `dist/chemview/`. See [Contributing](./CONTRIBUTING.md) for browser and optional RDKit checks. Try the [structure examples](./examples/Structure%20notes.md) in a disposable vault. Use synthetic examples when [reporting a problem](./SECURITY.md).
