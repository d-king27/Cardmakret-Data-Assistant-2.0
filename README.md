# Cardmarket Data Assistant 2.0

Local Magic: The Gathering inventory manager and daily Cardmarket price tracker built with a **React + Material UI (`@mui/material` & `@mui/x-data-grid`)** frontend and a **FastAPI + SQLite (WAL mode)** backend.

## Features
- **Material UI Component Architecture**:
  - Unified dark theme (`#0b0f19` / `#111827`), normalized KPI cards, permanent action drawer, and `@mui/x-data-grid` inventory table.
- **3 Category Workspaces**:
  - **Core Backlog**: All newly imported or added cards start here.
  - **Listed in Cardmarket**: Track your listed EUR price against live Cardmarket Trend & Low prices (`% Diff`).
  - **In Decks**: Separate cards allocated to personal decks.
  - Supports **bulk category moves**, **double-click inline DataGrid editing**, and **partial quantity stack splitting** (via the Move / Split dialog).
- **DataGrid Table & Visual Card Grid Views**: Toggle between the Material UI DataGrid and a responsive visual card artwork gallery.
- **Scryfall Visual Card Adder**: Search any MTG card, pick the exact set/printing with live artwork preview, and add it directly with its Cardmarket `idProduct`.
- **ManaBox / Mana Vault CSV Importer**: Normalizes condition (`near_mint` → `NM`), foil status, and language, and auto-enriches card artwork and Cardmarket IDs via Scryfall.
- **Cardmarket Daily S3 JSON Sync**: Downloads and caches Cardmarket's official daily `products_singles_1.json` and `price_guide_1.json` in `./data/`.

## How to Run

### Option 1: Single Command (FastAPI serves both API + built Material UI frontend)
```powershell
cd c:\Users\Dan\Documents\mtg\Cardmakret-Data-Assistant-2.0
python -m uvicorn api:app --reload --port 8000
```
Then open **http://localhost:8000** in your browser.

### Option 2: Vite Hot-Reload Dev Mode (if editing React components)
Terminal 1 (Backend):
```powershell
cd c:\Users\Dan\Documents\mtg\Cardmakret-Data-Assistant-2.0
python -m uvicorn api:app --reload --port 8000
```
Terminal 2 (Vite Frontend):
```powershell
cd c:\Users\Dan\Documents\mtg\Cardmakret-Data-Assistant-2.0\frontend
npm run dev
```
Then open **http://localhost:5173** in your browser.
