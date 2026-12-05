# DataVIS-project

Phase 1 data understanding, Phase 2 exploratory analysis, the Phase 4 Lost in Wikipedia baseline, and the Phase 5 interactive comparison prototype for the WikiSpeedia dataset.

Research notebooks, documentation, baselines, and analysis scripts are kept locally
for review but excluded from Git; see `.gitignore` for the complete list. The
notebook and validation commands below only apply while those local artifacts exist.

## Setup

Create and activate a virtual environment from the repository root, then install
the package with the notebook dependencies:

```powershell
python -m venv venv
.\venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
python -m pip install -e ".[notebook]"
```

This installs the local `wikispeedia` package, `matplotlib`, and Jupyter.

## Run

Start Jupyter and open `notebooks/01_data_understanding.ipynb` or
`notebooks/02_exploratory_analysis.ipynb`:

```powershell
python -m jupyter notebook
```

Run the validation scripts from the repository root:

```powershell
python scripts/check_records.py
python scripts/validation.py
python scripts/relationship_check.py
python scripts/check.py
python scripts/hyperlink.py
```

## Lost in Wikipedia prototype

The original Phase 4 prototype is preserved unchanged in `baseline/phase4-frontend/`.
The Phase 5 dashboard is preserved in `baseline/phase5-frontend/`; the active `frontend/`
now contains the three-page Explore / Compare / Patterns redesign foundation.

Regenerate the application data from the existing Python analysis modules, then
start the Vite prototype:

```powershell
python scripts/export_app_data.py
cd frontend
npm install
npm run dev
```

The exporter verifies its totals against the Phase 2 notebook and checks the
redesign export invariants before writing `frontend/public/data/app-data.json`.
The app fetches this file at runtime, so the production JavaScript bundle stays
small. Schema 4 includes counts for all observed pairs, detailed records with
stable `finished:<row>` / `unfinished:<row>` IDs for pairs with at least five
resolvable sessions, pair-level support summaries, one BFS shortest route per
detailed pair, and article-level context aligned with the article dictionary.
The browser payload omits the legacy detour cells and route records retained by
`build_app_data()` for pipeline regression tests.

The Explore node inspector compares observed forward/revisit clicks with the
available directed destinations from `links.tsv`, keeps browser-back actions
separate, and counts sessions ending at the selected occurrence rather than
treating them as missing choices. Choice bars are shares of graph-matching
hyperlink clicks at that occurrence; the inspector also reports how many
available destinations were used and the top-three share. The distinct
destination count comes from the original link list, not the filtered graph.

Article categories come from the dataset's documented hierarchical
`categories.tsv`. The optional text-volume context is a whitespace-token count
from the bundled plaintext files, whose headers attribute the material to the
2007 Schools Wikipedia Selection. It includes headings and extraction artifacts
and is only a rough snapshot-text measure, not a canonical article length.
Neither article context nor route length implies a cause of navigation choices.
The Patterns page keeps the existing shared selection state and receives typed
Explore/Compare handoff callbacks for future linked exploration; this phase does
not alter its visible design.

The preserved Phase 5 interface supports binned heatmap brushing, a linked
session list, two-session comparison with same start/target suggestions,
synchronized action timelines and remaining-distance trajectories, and
clickable step inspection.

See `docs/04_prototype_evaluation.md` for the baseline evaluation and the
weakness-to-change mapping that motivated this redesign.

## WikiSpeedia implementation plan

The active application has three complementary pages:

- **Explore:** step-column diagram of observed navigation routes between selected
  start and target articles, with support-weighted nodes and links, back-click
  arcs, zoomable SVG, and one shortest-route reference.
- **Compare:** side-by-side recorded sessions with coordinated highlighting and
  remaining-distance line charts.
- **Patterns:** interactive heatmap for statistical relationships across
  sessions, initially navigation steps versus back clicks.

The revised plan has seven iterations. Completed work is retained and reused
rather than restarted, and `baseline/phase4-frontend/` remains the unchanged
baseline for design evaluation.

1. **Data feasibility and requirements — complete.** `docs/05_redesign_requirements.md`
   and `docs/06_iteration1_feasibility.md` define requirements, pair counts,
   BFS verification, and limitations. Schema 3 export and invariants are tested.

   ```powershell
   python scripts/analyze_redesign_feasibility.py
   ```

2. **Three-page application foundation — complete.** Hash routes and navigation
   cover `#/explore`, `#/compare`, and `#/patterns`. Pair selectors, suggestions,
   explicit `SelectionState`, quality metadata, and viewport-bound dashboards are
   reused. The Patterns page reserves the heatmap workspace but is not yet the
   finished visualization.

3. **Explore visualization — pending.** Replace or extend the current
   sequence-support detail view with the primary node-link graph, preserving
   observed routes only and showing one verified BFS route as a distinct reference.

4. **Compare visualization — pending.** Keep the session pickers, metrics,
   overlap panel, and coordinated highlighting; replace provisional distance bars
   with remaining-distance line charts on shared axes.

5. **Patterns visualization — pending.** Implement labelled bins, a sequential
   colour scale, count/frequency switching, variable switching, filters,
   cell-to-session drilldown, and explicit missing/invalid handling.

6. **Cross-page interactions — pending.** Add one-action handoff from Patterns
   cell sessions to Explore or Compare while preserving pair, filters, focus, and
   step state.

7. **Evaluation and refinement — pending.** Compare the finished three-page
   application against the Phase 4 baseline using task-based usability,
   readability, responsiveness, and correctness criteria.

See `docs/05_redesign_requirements.md` for the updated three-page requirements
and implementation sequence. `docs/03_visualization_requirements.md` remains the
historical Phase 3 requirements.

## Tests

```powershell
python -m unittest discover -s tests -t . -v
```

Frontend logic tests and production build:

```powershell
cd frontend
npm test
npm run build
```

## Reusable modules

Notebooks and scripts can import loading, parsing, and validation helpers from
the installed package:

```python
from wikispeedia.io import iter_rows, load_articles
from wikispeedia.paths import tokenize_path, compute_transition_stats
from wikispeedia.validation import check_paths, check_transitions
from wikispeedia.shortest_paths import load_shortest_paths
from wikispeedia.shortest_routes import bfs_route, build_adjacency
from wikispeedia.analysis import summarize_sessions
from wikispeedia.app_data import build_app_data
```
