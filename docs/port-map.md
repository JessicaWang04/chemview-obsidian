# ChemView 0.2.0 移植范围

本文对照原插件同一版本号下的两份不同实现，以及新工程的源码。原插件路径以 `chemview-obsidian/` 为根，新插件以 `chemview-obsidian-next/` 为根，MolFolio 路径相对于 `chemview-flutter/lib/`。矩阵说明职责覆盖范围，不能由代码行数推算移植比例。

## 版本边界

| 基线 | 可核实的入口 | 对用户的含义 |
|---|---|---|
| 0.1.0 原有构建产物 | `main.js:1758–1771,1796–1846` | 仅处理 CDXML，支持 cdxml、chemview 块和 .cdxml 嵌入。清单中的 MOL、SDF 在这个包里没有入口。 |
| 0.1.0 原有 TS | `src/main.ts:38–102,135–210,218–290`，`src/services/OcsrService.ts` | 另有 MOL、SDF 附件和图片识别命令。SDF 走单分子解析。图片识别依赖远端服务。此处不推定用户已安装该构建。 |
| 0.2.0 新工程 | `src/main.ts`、`src/live.ts`、`src/notation.ts`、`src/panels.ts` | Obsidian 内可手绘或输入 SMILES。保留二维布局时，行内写 MOL 附件链接，独立图写代码块。CDXML 走独立原稿流程。未接入旧图片上传命令。 |

## 核心职责矩阵

“已迁”表示沿用源码或已有行为。“重写”表示根据源工程规则独立实现 TS。“缺口”表示没有对应交付。“不可直接移植”表示原实现依赖不同宿主或运行环境。

| 分类 | 参照文件与职责 | 本版落点和范围 |
|---|---|---|
| 已迁 | 原插件 `src/models/ChemDocument.ts`、`ElementData.ts`，结构与文档显示模型 | 新版 `src/models/` 沿用。绘图及化学转换使用片段，CDXML 另保留输入原文。 |
| 已迁 | 原插件 `src/parsers/CdxmlParser.ts`、`src/renderers/SvgRenderer.ts`，CDXML 预览 | 同名模块修正色号、楔向、环内双键、条件位置、括号及箭头。`src/cdxml/index.ts` 增加分页与 SVG 白名单。 |
| 重写 | MolFolio `chem_engine/smiles_parser.dart`、`smiles_writer.dart`、`stereo_depiction.dart`、`coord_gen.dart`、`mol_formula.dart` | `src/chem/{smiles,stereo,layout,graph}.ts` 处理分子图、常见立体、二维布局和分子式。生成的 SMILES 不作为化合物唯一标识。 |
| 重写 | `chem_engine/molfile_parser.dart`、`molfile_writer.dart`、`parsers/rxn_parser.dart` | `src/chem/mol.ts` 与 `checked.ts` 取代旧 `src/parsers/MolParser.ts` 的入口。二维 MOL 写 V2000 并回读校验。SDF 可多记录浏览，RXN 可看反应组分，宿主均只读。 |
| 重写 | `editor/edit_commands.dart`、`edit_history.dart`、`hit_test.dart`、`chem_editor_widget.dart` | `src/draw/` 实现单片段绘制、改元素、环、键、命中、手势与撤销。`src/panels.ts` 负责手绘和 SMILES 草稿切换。 |
| 重写 | `editor/editor_controller.dart`、`parsers/cdxml_preserving_writer.dart`，按原对象局部变更 | `src/cdxml/source.ts` 只改合格末端卤素的元素号和明确标签。保留原子编号、反应步骤、未动对象与其余原文。不会将页面投影重新序列化成原稿。 |
| 缺口 | `parsers/cdx_parser.dart`、`cdxml_writer.dart`、`chem_engine/substructure.dart`、`fingerprint.dart` | 没有 CDX 二进制导入、任意 CDXML 对象编辑、全库结构索引或相似性检索。普通分子画板不能替代整页反应图编辑器。 |
| 不可直接移植 | `services/structure_clipboard_service.dart`、`painters/molecule_painter.dart`、`services/molecule_table_db.dart` | 原生剪贴板通道、Flutter 画布和本地数据库需要单独适配。当前插件用 DOM/SVG 与 Vault 读写，不要求安装 MolFolio。 |

## 验证入口

运行 `npm test`，分别查看 `tests/chem.test.ts`、`checked.test.ts`、`draw.test.ts`、`cdxml.test.ts` 与 `notation.test.ts`。模块测试不覆盖全部宿主交互或 ChemDraw 原生往返。详细边界见 [化学转换](chem-port.md)、[绘图](draw-port.md) 与 [CDXML](cdxml-port.md)。
