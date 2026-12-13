# Cardmarket Assistant 2.0 — Handover & Architecture Summary (Ready for Playwright Phase)

## 1. Current Project State
The core data layer, Cardmarket daily price sync, Scryfall enrichment, AI Commander Deck Builder, and React + Material UI frontend are **complete and working** inside `c:\Users\Dan\Documents\mtg\Cardmakret-Data-Assistant-2.0`.

### Tech Stack (As Implemented)
- **Backend:** Python 3.12 + **FastAPI** (`api.py`) + **SQLite WAL** (`db.py` -> `inventory.db`)
- **Frontend:** **Vite + React 18 + Material UI (`@mui/material` & `@mui/x-data-grid`)** in `frontend/` (production bundle served directly by FastAPI from `frontend/dist` on `http://localhost:8000`)
- **External Data Integrations:**
  - **Cardmarket Daily S3 JSONs (`price_sync.py`):** Downloads & caches `products_singles_1.json` and `price_guide_1.json` in `./data/`, merges on `idProduct` into `cm_prices`.
  - **Scryfall REST API (`scryfall.py`):** Enriches `cardmarket_id` (`idProduct`), `image_url`, `type_line`, `color_identity`, `mana_cost`, `cmc`, `oracle_text`, and `is_legendary_creature`.
  - **AI Commander Deck Builder (`ai_deckbuilder.py` + `ai_config.json` + `.env`):** Multi-provider adapter (`anthropic`, `google`, `openai`) with automatic local synthetic synergy fallback when no API key is configured.

### How to Run the App
```powershell
cd c:\Users\Dan\Documents\mtg\Cardmakret-Data-Assistant-2.0
python -m uvicorn api:app --reload --port 8000
```
*(If editing React files in `frontend/src/`, run `npm --prefix frontend run build` to update `frontend/dist`, or run `npm --prefix frontend run dev` on port `5173`.)*

---

## 2. Repository File Map
```text
Cardmakret-Data-Assistant-2.0/
├── api.py                 # FastAPI backend + static mount for frontend/dist
├── db.py                  # SQLite (WAL mode) schema & CRUD for inventory, cm_prices, action_log, decks, deck_draft_cards
├── importer.py            # ManaBox / Mana Vault CSV parser & normalizer (near_mint -> NM, foil -> 0/1)
├── price_sync.py          # Cardmarket S3 daily JSON downloader, ./data/ cache, merger & matcher
├── scryfall.py            # Scryfall /cards/search and /cards/collection batch enrichment
├── ai_deckbuilder.py      # Commander color-identity filter + Anthropic/Google/OpenAI & Synthetic deck generator
├── ai_config.json         # Model & provider settings (Anthropic, Google, OpenAI)
├── .env.example           # Template for ANTHROPIC_API_KEY, GEMINI_API_KEY, OPENAI_API_KEY
├── requirements.txt       # fastapi, uvicorn, python-multipart, pandas, requests
├── sample_import.csv      # 14-card ManaBox test CSV
└── frontend/
    ├── package.json       # React 18, @mui/material v6, @mui/x-data-grid v7, Vite
    └── src/
        ├── App.jsx        # Main shell: Left Drawer, 4 Top Tabs, Collection & Categories view
        ├── api.js         # Frontend REST client for /api/*
        ├── theme.js       # Dark Material UI theme
        └── components/
            ├── AddCardsDrawer.jsx        # Right-side drawer (ManaBox CSV Import default | Manual/Scryfall)
            ├── UnmatchedCatalogView.jsx  # Tab 1: Unmatched Cards linker
            ├── PriceManagementView.jsx   # Tab 2: 4 EUR KPI cards, price tier filters, >10% diff filter & inline pricing
            ├── DeckBuilderReviewView.jsx # Tab 3: Minimalist Commander + Provider selector & Deck Review table
            ├── InDecksView.jsx           # Deck-organized 'In Decks' sub-view
            └── SplitMoveDialog.jsx       # Modal to move or split partial stack quantities between categories
```

---

## 3. Database Schema Summary (`inventory.db`)
All tables are already initialized in `db.py` with `PRAGMA journal_mode=WAL;`:
1. **`inventory`**:
   - Core columns: `id`, `card_name`, `set_code`, `set_name`, `collector_number`, `rarity`, `condition` (`NM`, `EX`, `GD`, `LP`, `PL`, `PO`, `MT`), `language` (`EN`, etc.), `is_foil` (`0`/`1`), `quantity`, `cardmarket_id` (Cardmarket `idProduct`), `scryfall_id`, `image_url`, `purchase_price`, `listed_price_eur`, `category` (`'backlog'` | `'listed'` | `'in_decks'`), `status` (`'unlisted'` | `'listed'` | `'in_decks'`), `notes`, `updated_at`.
   - Gameplay & Deck columns: `type_line`, `color_identity`, `mana_cost`, `cmc`, `oracle_text`, `is_legendary_creature`, `deck_id`, `deck_role`.
2. **`cm_prices`**:
   - `cardmarket_id` (`idProduct` PK), `name`, `set_name`, `id_expansion`, `low_eur`, `trend_eur`, `avg7_eur`, `foil_low_eur`, `foil_trend_eur`, `fetched_at`.
3. **`action_log`** *(Ready for Playwright logging)*:
   - `id`, `inventory_id`, `action_type` (`list`, `reprice`, `delist`, `move_*`), `old_price`, `new_price`, `created_at`.
4. **`decks` & `deck_draft_cards`**:
   - Manages draft decks in **Deck Review** and committed decks in **In Decks**.

---

## 4. Current UI Structure & Design Rules
- **Top Navigation Bar (4 Tabs + `+ Add Cards` right-drawer button)**:
  1. **`Collection & Categories`**: Sub-tabs for `Core Backlog`, `Listed`, `In Decks` (organized by deck folders), and `All Cards`. Single filter row (`Search`, `Type`, `Colors`, `Legendary Creatures` chip). **No prices are shown on this tab.**
  2. **`Unmatched Manager`**: Single-column linker for any inventory rows missing a `cardmarket_id`.
  3. **`Price Management`**: **All price displays live exclusively on this tab** (the 4 EUR Value KPI cards at the top, `Min/Max (€)` filters, price preset chips, `>10% Diff` filter, editable `Your Listed (€)`, `CM Trend (€)`, `CM Low (€)`, `7d Avg (€)`, `Stack Value`, and `% Diff`).
  4. **`AI Deck Builder`**: Minimalist top bar (`Commander` dropdown, `AI Provider` dropdown [`Anthropic` / `Google` / `OpenAI`], `Theme / Strategy` input, `Assemble Deck` button) + interactive **Deck Review** table below.
- **Left Sidebar Drawer**:
  - Cardmarket Price Sync (`Sync Cardmarket Prices`, `Enrich Art & Types`)
  - Quick Test Data (`Load 14-Card Sample CSV`)
  - Cardmarket Price Check (quick catalog search box)
  - Database Backup (`Download inventory.db`)

---

## 5. Next Session Scope: Playwright Cardmarket Assistant (`cm_browser.py`)

### Tickets to Implement Next
1. **`[CM-06]` Persistent Browser Setup (`cm_browser.py`)**:
   - Use Playwright Python (`playwright.sync_api` or thread-dispatched worker from FastAPI) with `launch_persistent_context(user_data_dir="./chrome_profile", channel="chrome", headless=False)`.
   - Add a **"Launch Login Browser"** button in the UI so the user can manually log into Cardmarket once in a visible Chrome window and persist session cookies / Cloudflare clearance in `./chrome_profile/`.
2. **`[CM-07]` Semi-Automated Listing Flow (`Core Backlog` → `Listed in Cardmarket`)**:
   - Allow selecting 1–5 `backlog` cards (that have a matched `cardmarket_id`) in the UI (e.g., from **Price Management** or **Collection & Categories**) and clicking **"Queue for Listing on Cardmarket"**.
   - Playwright opens each card's Cardmarket product page, pre-fills Condition, Language, Foil, Quantity, and Target Price (defaulting to `effective_trend_eur`), and **pauses for human-in-the-loop confirmation** before submitting.
   - Once confirmed, call `db.move_card_category(id, 'listed', listed_price_eur=...)` and `db.log_action(id, 'list', None, new_price)`.
3. **`[CM-08]` Reprice / Delist Queue (`Price Management` → `>10% Diff`)**:
   - From the **Price Management** tab (filtered by `Listed in Cardmarket` and `>10% Diff`), select cards and launch Playwright to open Cardmarket's *My Offers / Stock* view filtered to those cards so the user can rapidly update prices or delist.
   - Update `listed_price_eur` (or move back to `backlog` on delist) and write to `action_log`.

### Strict Guardrails for Playwright
- **Never run headless:** Always use `headless=False` and `channel="chrome"`.
- **Never scrape prices with Playwright:** Always rely on `cm_prices` from the daily S3 JSON sync.
- **Human-in-the-loop pacing:** Include randomized 3–6s delays between page navigations and pause for human confirmation before submitting listings.
