# Contributing to ChemView

Use a disposable vault with synthetic notes and attachments. For a bug, include the smallest example that reproduces it, the expected result and what actually happened. Read [Security](./SECURITY.md) before sharing sensitive details.

## Checks

- Use Node.js 24 with npm 11. Run `npm ci --ignore-scripts` and `npm run verify`. The production build command is `npm run build`.
- To cross-check chemical graphs, use a local Python installation with RDKit and set `CHEMVIEW_TEST_RDKIT=1` before running the tests. Record the RDKit version.
- To test the editor outside Obsidian, install Playwright separately. Set `PLAYWRIGHT_PATH` to the Playwright module directory and `CHROME_BIN` to your Chromium executable. Run `npm run test:browser`. The harness substitutes the host and clipboard APIs.
- For UI changes, verify Live Preview, Reading view, dark mode, narrow windows, larger text and both plugin languages in a real desktop vault. Check save, undo, reopen and the result of disabling the plugin.
- For document changes, compare the input and output graphs, check stereochemistry and confirm that unrelated content survives. Include a regression test for the failure you fixed.

Submit only work you can license under [MPL-2.0](./LICENSE). Document the origin and license of third-party material. Keep generated release assets, test vaults and private data out of contributions.

