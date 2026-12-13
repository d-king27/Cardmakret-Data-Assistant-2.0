import io
import os
from typing import Any, Dict, List, Optional

import pandas as pd
from fastapi import FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

import ai_deckbuilder
import db
import importer
import price_sync
import scryfall

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
SAMPLE_CSV_PATH = os.path.join(BASE_DIR, "sample_import.csv")

db.init_db()
scryfall.apply_local_metadata_fallback()

app = FastAPI(title="Cardmarket Assistant 2.0 API", version="2.1.0")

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
    type_line: str = ""
    color_identity: str = ""
    mana_cost: str = ""
    cmc: Optional[float] = None
    oracle_text: str = ""
    deck_id: Optional[int] = None
    deck_role: str = ""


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
    deck_id: Optional[int] = None
    deck_role: Optional[str] = None


class MoveCategoryRequest(BaseModel):
    target_category: str
    move_qty: Optional[int] = None
    listed_price_eur: Optional[float] = None
    deck_id: Optional[int] = None
    deck_role: str = ""


class BulkMoveRequest(BaseModel):
    inventory_ids: List[int]
    target_category: str
    use_trend_as_listed_price: bool = True
    custom_listed_price: Optional[float] = None
    deck_id: Optional[int] = None
    deck_role: str = ""


class BulkDeleteRequest(BaseModel):
    inventory_ids: List[int]


class PriceSyncRequest(BaseModel):
    force_download: bool = False


class SaveApiKeysRequest(BaseModel):
    anthropic: Optional[str] = None
    gemini: Optional[str] = None
    openai: Optional[str] = None


class GenerateDeckRequest(BaseModel):
    commander_inventory_id: Optional[int] = None
    commander_custom: Optional[Dict[str, Any]] = None
    provider: str = "synthetic"
    model: str = "synthetic-commander-v1"
    theme_notes: str = ""
    include_listed_cards: bool = False


class UpdateDraftCardRequest(BaseModel):
    included: Optional[bool] = None
    quantity: Optional[int] = None
    role: Optional[str] = None


class AddDraftCardRequest(BaseModel):
    inventory_id: int
    quantity: int = 1
    role: str = "Synergy"
    reason: str = "Manually added during Deck Review"


class CommitDeckRequest(BaseModel):
    custom_name: Optional[str] = None


class CreateManualDeckRequest(BaseModel):
    name: str
    commander_name: str = ""
    commander_inventory_id: Optional[int] = None
    commander_image_url: Optional[str] = None
    color_identity: str = ""
    theme_notes: str = ""
    initial_inventory_ids: Optional[List[int]] = None


@app.get("/api/metrics")
def get_metrics() -> Dict[str, Any]:
    return db.get_dashboard_metrics()


@app.get("/api/inventory")
def list_inventory(
    category: Optional[str] = Query(default=None),
    search: Optional[str] = Query(default=None),
    min_price: Optional[float] = Query(default=None),
    max_price: Optional[float] = Query(default=None),
    legendary_only: bool = Query(default=False),
    card_type: Optional[str] = Query(default=None),
    color_filter: Optional[str] = Query(default=None),
    deck_id: Optional[int] = Query(default=None),
) -> List[Dict[str, Any]]:
    cat = category if (category and category != "all") else None
    return db.get_inventory_with_prices(
        category=cat,
        search=search,
        min_price=min_price,
        max_price=max_price,
        legendary_only=legendary_only,
        card_type=card_type,
        color_filter=color_filter,
        deck_id=deck_id,
    )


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
        type_line=req.type_line,
        color_identity=req.color_identity,
        mana_cost=req.mana_cost,
        cmc=req.cmc,
        oracle_text=req.oracle_text,
        deck_id=req.deck_id,
        deck_role=req.deck_role,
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
        deck_id=req.deck_id,
        deck_role=req.deck_role,
    )
    if req.category and req.category in db.VALID_CATEGORIES:
        db.move_card_category(
            inventory_id=inventory_id,
            target_category=req.category,
            listed_price_eur=req.listed_price_eur,
            deck_id=req.deck_id,
            deck_role=req.deck_role or "",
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
        deck_id=req.deck_id,
        deck_role=req.deck_role,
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
        deck_id=req.deck_id,
        deck_role=req.deck_role,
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


# ---------------------------------------------------------------------------
# AI Deck Builder & Deck Management Endpoints
# ---------------------------------------------------------------------------

@app.get("/api/ai/providers")
def get_ai_providers() -> Dict[str, Any]:
    return ai_deckbuilder.get_ai_providers_status()


@app.post("/api/ai/keys")
def save_ai_keys(req: SaveApiKeysRequest) -> Dict[str, Any]:
    updates = {}
    if req.anthropic is not None:
        updates["anthropic"] = req.anthropic
    if req.gemini is not None:
        updates["gemini"] = req.gemini
    if req.openai is not None:
        updates["openai"] = req.openai
    return ai_deckbuilder.save_api_keys_to_env(updates)


@app.post("/api/ai/seed-synthetic")
def seed_synthetic_commander_pool() -> Dict[str, Any]:
    return ai_deckbuilder.seed_synthetic_commander_cards()


@app.post("/api/decks/generate")
def generate_ai_deck_draft(req: GenerateDeckRequest) -> Dict[str, Any]:
    try:
        return ai_deckbuilder.build_commander_deck_draft(
            commander_inventory_id=req.commander_inventory_id,
            commander_custom=req.commander_custom,
            provider=req.provider,
            model=req.model,
            theme_notes=req.theme_notes,
            include_listed_cards=req.include_listed_cards,
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.get("/api/decks")
def get_decks(status: Optional[str] = Query(default=None)) -> List[Dict[str, Any]]:
    return db.list_decks(status=status)


@app.get("/api/decks/{deck_id}")
def get_single_deck(deck_id: int) -> Dict[str, Any]:
    detail = db.get_deck_detail(deck_id)
    if not detail:
        raise HTTPException(status_code=404, detail="Deck not found")
    return detail


@app.post("/api/decks/manual")
def create_manual_deck(req: CreateManualDeckRequest) -> Dict[str, Any]:
    if not req.name.strip():
        raise HTTPException(status_code=400, detail="Deck name is required")

    cmd_img = req.commander_image_url
    cmd_ci = req.color_identity
    cmd_name = req.commander_name

    if req.commander_inventory_id:
        all_inv = db.get_inventory_with_prices()
        match = next((i for i in all_inv if int(i["id"]) == int(req.commander_inventory_id)), None)
        if match:
            cmd_name = cmd_name or match["card_name"]
            cmd_img = cmd_img or match.get("image_url")
            cmd_ci = cmd_ci or match.get("color_identity", "")

    deck_id = db.create_deck_record(
        name=req.name.strip(),
        commander_name=cmd_name,
        commander_inventory_id=req.commander_inventory_id,
        commander_image_url=cmd_img,
        color_identity=cmd_ci,
        theme_notes=req.theme_notes,
        status="active",
    )

    if req.commander_inventory_id:
        db.move_card_category(
            inventory_id=req.commander_inventory_id,
            target_category="in_decks",
            move_qty=1,
            deck_id=deck_id,
            deck_role="Commander",
        )

    if req.initial_inventory_ids:
        db.bulk_move_category(
            inventory_ids=req.initial_inventory_ids,
            target_category="in_decks",
            deck_id=deck_id,
            deck_role="Mainboard",
        )

    return db.get_deck_detail(deck_id)


@app.patch("/api/decks/draft-cards/{draft_card_id}")
def patch_draft_card(draft_card_id: int, req: UpdateDraftCardRequest) -> Dict[str, Any]:
    db.update_draft_card(
        draft_card_id=draft_card_id,
        included=req.included,
        quantity=req.quantity,
        role=req.role,
    )
    return {"status": "ok", "draft_card_id": draft_card_id}


@app.post("/api/decks/{deck_id}/draft-cards")
def add_card_to_deck_draft(deck_id: int, req: AddDraftCardRequest) -> Dict[str, Any]:
    draft_card_id = db.add_card_to_draft(
        deck_id=deck_id,
        inventory_id=req.inventory_id,
        quantity=req.quantity,
        role=req.role,
        reason=req.reason,
    )
    return {"status": "ok", "draft_card_id": draft_card_id}


@app.post("/api/decks/{deck_id}/commit")
def commit_deck_draft(deck_id: int, req: CommitDeckRequest) -> Dict[str, Any]:
    try:
        return db.commit_draft_deck_to_in_decks(
            deck_id=deck_id,
            custom_name=req.custom_name,
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.delete("/api/decks/{deck_id}")
def delete_or_disband_deck(deck_id: int) -> Dict[str, Any]:
    returned = db.disband_deck(deck_id, delete_record=True)
    return {"status": "ok", "returned_to_backlog": returned}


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
