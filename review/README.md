# Review decisions

Put the `decisions.csv` exported from the site's Review tab here
(columns `mention_id,decision`, decision = `accepted` or `rejected`) and
rerun `python3 pipeline/build_graph.py` (or `./run_all.sh`). Mentions are then
published with `pkd:reviewStatus pkd:accepted` or `pkd:rejected` instead of
`pkd:machine`, and Q1 leaves out rejected ones.
