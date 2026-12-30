# Data handling in 0.6.0

The plugin works inside your Obsidian vault. It does not require a login or a companion app. No client telemetry, remote recognition, external API, self-update or runtime download is included. These statements cover the plugin, not Obsidian, sync providers or other extensions.

- Inline SMILES and fenced structures are stored as Markdown. Preserving a layout can create a MOL in your configured vault attachment folder. Note undo can remove a link without deleting the file. Check for unlinked copies before sharing.
- Accepting edits to a shared MOL or eligible CDXML rewrites the file, affecting every link. External programs can still modify the same document. Keep backups. SDF and pre-existing spatial coordinates use read-only display paths.
- The reaction block includes the entered names, structures, conditions and amounts as readable JSON. The table and frozen snapshot may duplicate those data. Freezing is a user-interface restriction with a consistency check. It does not encrypt or sign a record.
- Explicit copy controls put SMILES or a Markdown table on the system clipboard. Clipboard history or cross-device sync may retain it.
- Chemical drawing and 3D data are processed locally. Closing a view does not promise secure erasure of process memory.
- Development tools can contact npm and GitHub to install or audit dependencies. The browser test uses synthetic data and substitutes host and clipboard APIs. Do not submit private vaults, experimental records, screenshots or credentials in issue reports.


- Language selection and the opt-in live formatting preference are stored locally in the plugin configuration, which your vault sync provider may sync.
