# ChemView for Obsidian

Draw a molecule in the middle of a sentence, then double-click it to keep editing. ChemView also lets you rotate a 3D model, project a view back onto the drawing, and calculate amounts for a reaction.

**Desktop · Obsidian 1.15.0 or later · English and Chinese · [中文指南](./README.zh-CN.md)**

![An Obsidian note compares fluorobenzene with chlorobenzene inline, then shows cyclohexane and two pairs of stereoisomers.](./images/structure-notes.png)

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

Select **Include Markdown table** to keep a readable table below the reaction. Put observations outside the generated table. ChemView does not balance reactions or validate experimental conditions. Verify units, molar masses, purity and ratios independently.

## What stays in your vault

| What you save | What remains when ChemView is disabled |
| --- | --- |
| Inline or block SMILES | Text in the note |
| A drawing with **Keep layout** | A linked MOL attachment for inline use or a MOL block in the note |
| A reaction | A `chemview-reaction` JSON block and an optional Markdown table |
| A frozen record | A snapshot that ChemView opens read-only. The underlying file can still be edited. |

Editing a shared attachment changes the source for every note that links to it. Make a copy for an independent record. SDF is for viewing. CDXML edits are limited to eligible terminal halogens. Back up originals before editing. Other plugins that register the same extensions or code blocks may conflict.

## Install from a GitHub release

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
