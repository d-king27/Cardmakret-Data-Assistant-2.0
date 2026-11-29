import io
import os
from typing import Any, Dict, List, Optional

import pandas as pd
from fastapi import FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

import db
import importer
import price_sync
import scryfall

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
SAMPLE_CSV_PATH = os.path.join(BASE_DIR, "sample_import.csv")

db.init_db()

app = FastAPI(title="Cardmarket Assistant 2.0 API", version="2.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class AddCardRequest(BaseModel):
    card_name: str
    set_code: str = ""
    set_name: str = ""
    collector_number: str = ""
    rarity: str = ""
    condition: str = "NM"
    language: str = "EN"
    is_foil: bool = False
    quantity: int = 1
    category: str = "backlog"
    cardmarket_id: Optional[int] = None
    scryfall_id: Optional[str] = None
    image_url: Optional[str] = None
    purchase_price: Optional[float] = None
    listed_price_eur: Optional[float] = None
    notes: str = ""


class UpdateCardRequest(BaseModel):
    quantity: Optional[int] = None
    condition: Optional[str] = None
    language: Optional[str] = None
    is_foil: Optional[bool] = None
    listed_price_eur: Optional[float] = None
    clear_listed_price: bool = False
    notes: Optional[str] = None
    cardmarket_id: Optional[int] = None
    category: Optional[str] = None


class MoveCategoryRequest(BaseModel):
    target_category: str
    move_qty: Optional[int] = None
    listed_price_eur: Optional[float] = None


class BulkMoveRequest(BaseModel):
    inventory_ids: List[int]
    target_category: str
    use_trend_as_listed_price: bool = True
    custom_listed_price: Optional[float] = None


class BulkDeleteRequest(BaseModel):
    inventory_ids: List[int]


class PriceSyncRequest(BaseModel):
    force_download: bool = False


@app.get("/api/metrics")
def get_metrics() -> Dict[str, Any]:
    return db.get_dashboard_metrics()


@app.get("/api/inventory")
def list_inventory(
    category: Optional[str] = Query(default=None),
    search: Optional[str] = Query(default=None),
) -> List[Dict[str, Any]]:
    cat = category if (category and category != "all") else None
    return db.get_inventory_with_prices(category=cat, search=search)


@app.post("/api/inventory")
def create_inventory_card(req: AddCardRequest) -> Dict[str, Any]:
    if not req.card_name.strip():
        raise HTTPException(status_code=400, detail="card_name is required")
    inv_id, action = db.add_card(
        card_name=req.card_name,
        set_code=req.set_code,
        set_name=req.set_name,
        collector_number=req.collector_number,
        rarity=req.rarity,
        condition=req.condition,
        language=req.language,
        is_foil=req.is_foil,
        quantity=req.quantity,
        category=req.category,
        cardmarket_id=req.cardmarket_id,
        scryfall_id=req.scryfall_id,
        image_url=req.image_url,
        purchase_price=req.purchase_price,
        listed_price_eur=req.listed_price_eur,
        notes=req.notes,
    )
    return {"id": inv_id, "action": action}


@app.patch("/api/inventory/{inventory_id}")
def update_inventory_card(inventory_id: int, req: UpdateCardRequest) -> Dict[str, Any]:
    db.update_card_details(
        inventory_id=inventory_id,
        quantity=req.quantity,
        condition=req.condition,
        language=req.language,
        is_foil=req.is_foil,
        listed_price_eur=req.listed_price_eur,
        clear_listed_price=req.clear_listed_price,
        notes=req.notes,
        cardmarket_id=req.cardmarket_id,
    )
    if req.category and req.category in db.VALID_CATEGORIES:
        db.move_card_category(
            inventory_id=inventory_id,
            target_category=req.category,
            listed_price_eur=req.listed_price_eur,
        )
    return {"status": "ok", "id": inventory_id}


@app.post("/api/inventory/{inventory_id}/move")
def move_single_card(inventory_id: int, req: MoveCategoryRequest) -> Dict[str, Any]:
    if req.target_category not in db.VALID_CATEGORIES:
        raise HTTPException(status_code=400, detail=f"Invalid category: {req.target_category}")
    target_id = db.move_card_category(
        inventory_id=inventory_id,
        target_category=req.target_category,
        move_qty=req.move_qty,
        listed_price_eur=req.listed_price_eur,
    )
    if target_id is None:
        raise HTTPException(status_code=404, detail="Inventory card not found")
    return {"status": "ok", "target_id": target_id}


@app.post("/api/inventory/bulk-move")
def bulk_move_inventory(req: BulkMoveRequest) -> Dict[str, Any]:
    if req.target_category not in db.VALID_CATEGORIES:
        raise HTTPException(status_code=400, detail=f"Invalid category: {req.target_category}")
    moved = db.bulk_move_category(
        inventory_ids=req.inventory_ids,
        target_category=req.target_category,
        use_trend_as_listed_price=req.use_trend_as_listed_price,
        custom_listed_price=req.custom_listed_price,
    )
    return {"status": "ok", "moved": moved}


@app.post("/api/inventory/bulk-delete")
def bulk_delete_inventory(req: BulkDeleteRequest) -> Dict[str, Any]:
    for inv_id in req.inventory_ids:
        db.delete_card(inv_id)
    return {"status": "ok", "deleted": len(req.inventory_ids)}


@app.delete("/api/inventory/{inventory_id}")
def delete_single_card(inventory_id: int) -> Dict[str, Any]:
    db.delete_card(inventory_id)
    return {"status": "ok", "deleted": inventory_id}


@app.get("/api/scryfall/search")
def search_scryfall_printings(
    q: str = Query(default=""),
    set_code: Optional[str] = Query(default=None),
    collector_number: Optional[str] = Query(default=None),
) -> List[Dict[str, Any]]:
    printings = scryfall.search_printings(
        query=q,
        set_code=set_code,
        collector_number=collector_number,
        limit=35,
    )
    # Attach live Cardmarket prices from cm_prices when available
    for p in printings:
        cm_id = p.get("cardmarket_id")
        if cm_id:
            matches = db.search_cm_prices(str(cm_id), limit=1)
            if matches:
                p["cm_trend_eur"] = matches[0].get("trend_eur")
                p["cm_low_eur"] = matches[0].get("low_eur")
                p["cm_foil_trend_eur"] = matches[0].get("foil_trend_eur")
                p["cm_foil_low_eur"] = matches[0].get("foil_low_eur")
    return printings


@app.post("/api/scryfall/enrich")
def enrich_inventory_from_scryfall() -> Dict[str, Any]:
    res = scryfall.enrich_inventory_via_scryfall()
    match_stats = price_sync.match_inventory_to_cm_prices(use_scryfall_bridge=False)
    return {**res, **match_stats}


@app.post("/api/import/csv")
async def import_uploaded_csv(
    file: UploadFile = File(...),
    target_category: str = Form("backlog"),
    additive_quantity: bool = Form(False),
    enrich_with_scryfall: bool = Form(True),
) -> Dict[str, Any]:
    raw_bytes = await file.read()
    try:
        df = pd.read_csv(io.BytesIO(raw_bytes), dtype=str)
        stats = importer.import_csv_to_db(
            df,
            target_category=target_category,
            additive_quantity=additive_quantity,
            enrich_with_scryfall=enrich_with_scryfall,
        )
        price_sync.match_inventory_to_cm_prices(use_scryfall_bridge=False)
        return stats
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/api/import/sample")
def import_sample_csv() -> Dict[str, Any]:
    if not os.path.exists(SAMPLE_CSV_PATH):
        raise HTTPException(status_code=404, detail="sample_import.csv not found")
    stats = importer.import_csv_to_db(
        SAMPLE_CSV_PATH,
        target_category="backlog",
        additive_quantity=False,
        enrich_with_scryfall=True,
    )
    price_sync.match_inventory_to_cm_prices(use_scryfall_bridge=False)
    return stats


@app.post("/api/prices/sync")
def sync_prices(req: PriceSyncRequest) -> Dict[str, Any]:
    try:
        stats = price_sync.sync_cardmarket_prices(force_download=req.force_download)
        return stats
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


@app.get("/api/unmatched")
def list_unmatched_cards() -> List[Dict[str, Any]]:
    return db.get_unmatched_inventory()


@app.get("/api/catalog/search")
def search_cm_catalog(q: str = Query(...), limit: int = Query(default=35)) -> List[Dict[str, Any]]:
    return db.search_cm_prices(q, limit=limit)


@app.get("/api/backup")
def download_db_backup() -> FileResponse:
    if not os.path.exists(db.DB_PATH):
        raise HTTPException(status_code=404, detail="inventory.db not found")
    return FileResponse(
        path=db.DB_PATH,
        filename="inventory_backup.db",
        media_type="application/octet-stream",
    )


FRONTEND_DIST = os.path.join(BASE_DIR, "frontend", "dist")
if os.path.isdir(FRONTEND_DIST):
    app.mount("/", StaticFiles(directory=FRONTEND_DIST, html=True), name="frontend")

