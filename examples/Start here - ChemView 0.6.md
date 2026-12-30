# ChemView 0.6.0 · 从这里试用

## 从结构生成中英文名称

双击下方任一结构，点 **Names / 中英命名**。画布直接读取连接关系，不需要再输入化学式。

- 同分异构体　`chem:CCO`　与　`chem:COC`　分子式相同，名称不同。
- 芳环　`chem:Fc1ccccc1`　选 Cl 点 F，重新命名，再撤销试试。
- 酯　`chem:CCOC(C)=O`　和　`chem:CC(=O)OC`
- 对映体　`chem:N[C@@H](C)C(=O)O`　与　`chem:N[C@H](C)C(=O)O`
- 双键构型　`chem:F/C=C\F`　与　`chem:F/C=C/F`

**试试从零画一个。** 在下方空行点左侧六边形，绘制或输入 SMILES 后点 Draw。再点 Names，选择 **Insert structure with names**，把结构和中英文名称一起插入。后续改图时，已写入的名称是普通文字，需要手动更新。

试写区

　

> 本地规则覆盖部分常见有机结构。遇到复杂结构、未解析别名、同位素或无法判断的立体中心，会提示限制。请对照原图核对名称。

## 文字工具

按 Ctrl+P 搜索 ChemView，选择 **Chemistry tools / 化学工具**，可在面板底部打开实时排版。

- 输入 H2O、Fe^3+、;delta 后加空格。也可直接在 Symbols 中点选。
- 选中 CuSO4·5H2O，运行 Calculate molar mass。
- 将光标放在下一行，运行 Balance equation，查看配平预览。

Fe + O2 -> Fe2O3

## 试试 3D 和计量

双击环己烷，选择 3D cleanup，拖动后投影回画布。

```chemview
C1CCCCC1
```

[[ChemView 0.6/Chemistry tools|更多公式练习]]　·　[[ChemView 0.6/反应与化学计量|反应与计量表]]　·　[[ChemView 0.6/Reaction notebook|Reaction notebook]]　·　[[ChemView 0.6/冻结记录示例|冻结记录]]
