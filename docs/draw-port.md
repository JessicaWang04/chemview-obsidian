# ChemView 绘图面板的移植范围

本模块仅在内存中处理一个 ChemFragment。宿主提供一个有明确高度的 DOM 容器，使用 Sketchpad(host, initial, onChange) 安装。getGraph() 与 onChange 收到的都是独立副本，setGraph(f) 是一次可撤销替换。销毁时调用 destroy()，释放尺寸监听并移除面板。应用级文件、版本、SMILES 输入和剪贴板由宿主处理。

## 对照 MolFolio 的 Dart 实现

| 原工程相对路径 | 新实现 | 保留的行为与取舍 |
|---|---|---|
| lib/editor/edit_history.dart 的 EditHistory | src/draw/graph.ts 的 EditHistory | 最多 100 步，提交前保留快照，分叉后清重做。一个拖动只提交一次。这里保存片段和嵌套查询标签，不保存完整 ChemDocument、视口或选区 |
| lib/editor/edit_commands.dart 的 AddAtomCommand、AddBondCommand、ChangeElementCommand、DeleteAtomCommand、MoveAtomCommand、FlipStereoBondCommand 等及 lib/editor/intent_resolver.dart | graph.ts 的 applyTool | 将用户意图作用于临时副本，按指针松开完成操作。切元素清除旧同位素、氢计数、自由基、查询文字，保留形式电荷。换键时清理旧双键立体标记 |
| lib/editor/chem_editor_widget.dart 的 _snapBondEnd 和环工具分支 | graph.ts 的 snapEnd、nextAngle、ring | 30° 吸附、默认键长 40、Y 向下。空白插环、点原子外接、点键稠合。稠合保留实际共享边长，按周边原子方向选空侧。只做常见价态和坐标重叠的局部拦截 |
| lib/editor/edit_commands.dart 的 generateRingAtoms、generateFusedRing、generateBenzeneBonds | graph.ts 的 ring | 3–8 元正多边形，按边长与中心角生成顶点。独立苯环使用本工程的 1.5 阶芳香键，Dart 原生成器使用单双交替。未移植全部杂环与模板 |
| lib/editor/hit_test.dart 的 ChemHitTester、lib/editor/spatial_grid.dart | graph.ts 的 hitTest、index.ts 的 hit | 优先点击可见原子文字。端点附近优先原子，线段中央优先键。依视图倍率换算命中半径。按片段线性扫描，不复用 Dart 空间索引和多图层选择 |
| lib/editor/chem_editor_widget.dart 的视图和手势处理 | src/draw/index.ts | 鼠标、触控笔和单指可绘制。两指缩放中止未提交的笔画，滚轮围绕光标变焦。空格拖动和选择工具拖空白平移。Ctrl/⌘ Z、Ctrl/⌘ Shift Z、Ctrl/⌘ Y 只在画板内拦截 |
| 原子、键和文字的显示 | src/draw/render.ts | 独立 SVG 实现。键截短避让原子文字。芳香与环内双键用局部路径判断内侧。实楔和虚楔按窄端方向绘制。纯文本写入 DOM，颜色继承宿主。此预览不替代 CDXML 页面渲染器 |

## 行内与展开图

renderMolecule(f) 按原始二维坐标生成 SVG，适用于块和展开。renderInline(f) 为低高度重新选择整图方向，候选只包含平面刚性旋转，不翻转分子，不更改原图。按约 140 × 36 像素估算，在 5° 步长中选择更合适的方向，基于相邻原子空间限制标签放大。规则、独立的全芳香六环可画内圆，稠环和其他环仍保留逐键表达。超过 160 原子时不做旋转搜索和标签放大。极复杂结构仍需展开查看，文字度量和遮挡检查为估计值。

## 实测与边界

0.3.0 中，SMILES 行内缩略图仍按显示空间调整方向。对于保留坐标的 MOL 引用，缩略图与展开图均保留作者选择的方向，避免将三维投影再次转回横向。编辑历史用独立标记关联投影前后的布局选项与当前模型朝向，撤销可回到原来的文本存储选择。

- tests/draw.test.ts 使用 node:test。在本地 esbuild 打包后验证图、历史、键级与方向、环几何、原子替换、手性和行内转向。
- 补充运行了离线无界面 Chromium 的独立画板烟测，核对浅色和窄屏深色，实际点击 F 换 Cl、撤销重做、放苯环、拖出支链并替换为氧、撤销重做、工具栏缩放与销毁。该测试不等于真实移动设备或完整 Obsidian 的验收。
- 没有第三方化学引擎或竞品源码。只使用本工程的隐氢计算和二维重排。缺少完整价态判定、任意几何冲突解决、通用立体感知、复杂标记编辑、跨片段套索和持久化版本历史。小图的视觉优化不改变导出数据。
- 面板不读写 CDXML 原文，不能用它来重建多页、反应步骤、独立文字或任意图形对象。上述对象的修改须走专门的原稿处理路径。

