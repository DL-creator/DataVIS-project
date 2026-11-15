# DataVIS-project

Phase 1 data understanding for the WikiSpeedia dataset.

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

Start Jupyter and open `notebooks/01_data_understanding.ipynb`:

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
