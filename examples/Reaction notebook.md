# Reaction notebook

Double-click the scheme to open the reaction editor. This is synthetic data for a calculation exercise.

```chemview-reaction
{
  "version": 1,
  "arrow": "⇌",
  "above": "H^{+}",
  "below": "Example",
  "notes": [],
  "rows": [
    {
      "id": 1,
      "role": "反应物",
      "name": "Acetic acid",
      "source": "\n  ChemView          2D\n\n  4  3  0  0  0  0  0  0  0  0999 V2000\n    0.0000    1.1250    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0\n    1.2990    0.3750    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0\n    2.5981    1.1250    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0\n    1.2990   -1.1250    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0\n  1  2  1  0  0  0  0\n  2  3  2  0  0  0  0\n  2  4  1  0  0  0  0\nM  END\n",
      "eq": 1,
      "purity": 100
    },
    {
      "id": 2,
      "role": "反应物",
      "name": "Ethanol",
      "source": "\n  ChemView          2D\n\n  3  2  0  0  0  0  0  0  0  0999 V2000\n    5.5981    0.3750    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0\n    6.8971   -0.3750    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0\n    8.1962    0.3750    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0\n  1  2  1  0  0  0  0\n  2  3  1  0  0  0  0\nM  END\n",
      "eq": 1.5,
      "purity": 100
    },
    {
      "id": 3,
      "role": "产物",
      "name": "Ethyl acetate",
      "source": "\n  ChemView          2D\n\n  6  5  0  0  0  0  0  0  0  0999 V2000\n    0.0000    1.1250    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0\n    1.2990    0.3750    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0\n    2.5981    1.1250    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0\n    3.8971    0.3750    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0\n    5.1962    1.1250    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0\n    3.8971   -1.1250    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0\n  1  2  1  0  0  0  0\n  2  3  1  0  0  0  0\n  3  4  1  0  0  0  0\n  4  5  1  0  0  0  0\n  4  6  2  0  0  0  0\nM  END\n",
      "eq": 1,
      "purity": 100,
      "actual": 88.106
    },
    {
      "id": 4,
      "role": "产物",
      "name": "Water",
      "source": "\n  ChemView          2D\n\n  1  0  0  0  0  0  0  0  0  0999 V2000\n    8.1962    0.0000    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0\nM  END\n",
      "eq": 1,
      "purity": 100
    }
  ],
  "base": 1,
  "scale": 2,
  "table": true
}
```

<!-- chemview-table 56aa5c4 -->
| Component | Role | Formula | MW (g/mol) | eq | mmol | Added / theoretical mg | mL | Purity % | M | g/mL | Isolated mg | Yield % |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Acetic acid | Reactant · reference | C2H4O2 | 60.052 | 1 | 2 | 120.104 | — | 100 | — | — | — | — |
| Ethanol | Reactant | C2H6O | 46.069 | 1.5 | 3 | 138.207 | — | 100 | — | — | — | — |
| Ethyl acetate | Product | C4H8O2 | 88.106 | 1 | 2 | 176.212 | — | 100 | — | — | 88.106 | 50 |
| Water | Product | H2O | 18.015 | 1 | 2 | 36.03 | — | 100 | — | — | — | — |
<!-- /chemview-table -->

## Try changing the scale

Change the first row from 2 mmol to 1 mmol. At 1.5 equivalents, ethanol should change from 3 mmol to 1.5 mmol. The isolated mass stays fixed. Confirm the reference and the product ratio before interpreting the yield.

## Observations

Keep free text outside the generated table.
