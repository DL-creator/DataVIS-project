# DataVIS-project (Group 16)

A simple visualization project based on the WikiSpeedia dataset.

## Setup

### 1. Python (data preprocessing)

From the repository root:

```powershell
python -m venv venv
.\venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
python -m pip install -e ".[notebook]"
```

This installs the local `preprocessing` package, `matplotlib`, and Jupyter.

### 2. Frontend (web app)

```powershell
cd frontend
npm install
```

## Run the project

### Start the frontend

```powershell
cd frontend
npm run dev
```

### (Optional) Rebuild the app data file

The frontend uses `frontend/public/data/app-data.json`. If you need to regenerate it:

```powershell
.\venv\Scripts\Activate.ps1
python scripts/export_app_data.py
```


