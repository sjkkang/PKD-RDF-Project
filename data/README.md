# Source data (not published)

The novel and the critical sources are under copyright. Keep your own copies
outside the repository, or in `data/private/` (git-ignored), and point
`PKD_DATA_DIR` at that folder. The pipeline expects:

```
$PKD_DATA_DIR/
├── processed_novel.csv          one paragraph per row, with 'CHAPTER n' heading rows
├── processed/                   one plain-text file per critical source,
│   └── c-*.txt                  named as in config/sources.csv (column `file`)
├── glossary_terms/              positive training examples: one definition per file
└── glossary_terms_negative/     negative training examples: one sentence per file
```

`build/novel_passages.csv` and `build/criticism_segments.csv` list the SHA-1
hash of every unit, so you can check that your copies match the ones used
for the release (`python3 pipeline/attach_text.py` does this for the novel).

The `sample_*` files show the layout of the 2025 (v1) intermediate files and
are kept for reference.
