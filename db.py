import os
import sqlite3
from datetime import datetime
from typing import Any, Dict, List, Optional, Tuple

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(BASE_DIR, "inventory.db")

VALID_CATEGORIES = ("backlog", "listed", "in_decks")
CATEGORY_LABELS = {
    "backlog": "Core Backlog",
    "listed": "Listed in Cardmarket",
    "in_decks": "In Decks",
}


def get_connection(db_path: str = DB_PATH) -> sqlite3.Connection:
    """Create a SQLite connection with WAL journal mode and dict-like row access."""
    conn = sqlite3.connect(db_path, timeout=30.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA synchronous=NORMAL;")
    conn.execute("PRAGMA foreign_keys=ON;")
    return conn


def _category_to_status(category: str) -> str:
    if category == "listed":
        return "listed"
    if category == "in_decks":
        return "in_decks"
    return "unlisted"


def init_db(db_path: str = DB_PATH) -> None:
    """Initialize all database tables and indexes in WAL mode."""
    with get_connection(db_path) as conn:
        conn.executescript(
            """
            -- 1. Owned cards (from ManaBox / Mana Vault CSV + manual Scryfall additions)
            CREATE TABLE IF NOT EXISTS inventory (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                card_name TEXT NOT NULL,
                set_code TEXT DEFAULT '',
                set_name TEXT DEFAULT '',
                collector_number TEXT DEFAULT '',
                rarity TEXT DEFAULT '',
                condition TEXT DEFAULT 'NM',       -- MT, NM, EX, GD, LP, PL, PO
                language TEXT DEFAULT 'EN',
                is_foil BOOLEAN DEFAULT 0,
                quantity INTEGER DEFAULT 1,
                cardmarket_id INTEGER,             -- Matched idProduct from Cardmarket JSON
                scryfall_id TEXT,                  -- Optional Scryfall UUID for exact printings & art
                image_url TEXT,                    -- Cached Scryfall image URL for visual card view
                purchase_price REAL,
                listed_price_eur REAL,             -- NULL if unlisted
                category TEXT DEFAULT 'backlog',   -- backlog, listed, in_decks
                status TEXT DEFAULT 'unlisted',    -- unlisted, listed, in_decks, sold
                notes TEXT DEFAULT '',
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );

            -- 2. Daily Cardmarket catalog + price guide snapshot (overwritten on each sync)
            CREATE TABLE IF NOT EXISTS cm_prices (
                cardmarket_id INTEGER PRIMARY KEY,
                name TEXT,
                set_name TEXT,
                id_expansion INTEGER,
                low_eur REAL,
                trend_eur REAL,
                avg7_eur REAL,
                foil_low_eur REAL,
                foil_trend_eur REAL,
                fetched_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );

            -- 3. Log of category moves and listing/repricing actions
            CREATE TABLE IF NOT EXISTS action_log (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                inventory_id INTEGER,
                action_type TEXT,                  -- list, reprice, delist, move_backlog, move_in_decks
                old_price REAL,
                new_price REAL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );

            CREATE INDEX IF NOT EXISTS idx_inventory_category ON inventory(category);
            CREATE INDEX IF NOT EXISTS idx_inventory_cm_id ON inventory(cardmarket_id);
            CREATE INDEX IF NOT EXISTS idx_inventory_name ON inventory(card_name);
            CREATE INDEX IF NOT EXISTS idx_cm_prices_name ON cm_prices(name COLLATE NOCASE);
            """
        )


def upsert_card(
    card_name: str,
    set_code: str = "",
    collector_number: str = "",
    condition: str = "NM",
    language: str = "EN",
    is_foil: bool = False,
    quantity: int = 1,
    category: str = "backlog",
    set_name: str = "",
    rarity: str = "",
    cardmarket_id: Optional[int] = None,
    scryfall_id: Optional[str] = None,
    image_url: Optional[str] = None,
    purchase_price: Optional[float] = None,
    listed_price_eur: Optional[float] = None,
    notes: str = "",
    additive_quantity: bool = False,
    db_path: str = DB_PATH,
) -> Tuple[int, str]:
    """
    Upsert a card into inventory without duplicating identical cards in the same category.
    Matches on (card_name, set_code, collector_number, condition, is_foil, language, category).
    Returns (inventory_id, 'inserted' | 'updated').
    """
    card_name_clean = (card_name or "").strip()
    set_code_clean = (set_code or "").strip().upper()
    collector_clean = str(collector_number or "").strip()
    condition_clean = (condition or "NM").strip().upper()
    language_clean = (language or "EN").strip().upper()
    foil_int = 1 if is_foil else 0
    category_clean = category if category in VALID_CATEGORIES else "backlog"
    status_clean = _category_to_status(category_clean)
    qty_clean = max(1, int(quantity or 1))

    with get_connection(db_path) as conn:
        existing = conn.execute(
            """
            SELECT id, quantity, cardmarket_id, scryfall_id, image_url, set_name, rarity,
                   purchase_price, listed_price_eur, notes
            FROM inventory
            WHERE LOWER(card_name) = LOWER(?)
              AND UPPER(COALESCE(set_code, '')) = ?
              AND COALESCE(collector_number, '') = ?
              AND UPPER(COALESCE(condition, 'NM')) = ?
              AND COALESCE(is_foil, 0) = ?
              AND UPPER(COALESCE(language, 'EN')) = ?
              AND COALESCE(category, 'backlog') = ?
            LIMIT 1
            """,
            (
                card_name_clean,
                set_code_clean,
                collector_clean,
                condition_clean,
                foil_int,
                language_clean,
                category_clean,
            ),
        ).fetchone()

        if existing:
            inv_id = existing["id"]
            new_qty = (existing["quantity"] + qty_clean) if additive_quantity else qty_clean
            conn.execute(
                """
                UPDATE inventory
                SET quantity = ?,
                    set_name = COALESCE(NULLIF(?, ''), set_name),
                    rarity = COALESCE(NULLIF(?, ''), rarity),
                    cardmarket_id = COALESCE(?, cardmarket_id),
                    scryfall_id = COALESCE(NULLIF(?, ''), scryfall_id),
                    image_url = COALESCE(NULLIF(?, ''), image_url),
                    purchase_price = COALESCE(?, purchase_price),
                    listed_price_eur = COALESCE(?, listed_price_eur),
                    notes = CASE WHEN ? != '' THEN ? ELSE notes END,
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
                """,
                (
                    new_qty,
                    set_name,
                    rarity,
                    cardmarket_id,
                    scryfall_id,
                    image_url,
                    purchase_price,
                    listed_price_eur,
                    notes,
                    notes,
                    inv_id,
                ),
            )
            return inv_id, "updated"
        else:
            cursor = conn.execute(
                """
                INSERT INTO inventory (
                    card_name, set_code, set_name, collector_number, rarity,
                    condition, language, is_foil, quantity, cardmarket_id,
                    scryfall_id, image_url, purchase_price, listed_price_eur,
                    category, status, notes, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
                """,
                (
                    card_name_clean,
                    set_code_clean,
                    (set_name or "").strip(),
                    collector_clean,
                    (rarity or "").strip().lower(),
                    condition_clean,
                    language_clean,
                    foil_int,
                    qty_clean,
                    cardmarket_id,
                    (scryfall_id or "").strip() or None,
                    (image_url or "").strip() or None,
                    purchase_price,
                    listed_price_eur,
                    category_clean,
                    status_clean,
                    (notes or "").strip(),
                ),
            )
            return int(cursor.lastrowid), "inserted"


def add_card(
    card_name: str,
    set_code: str = "",
    collector_number: str = "",
    condition: str = "NM",
    language: str = "EN",
    is_foil: bool = False,
    quantity: int = 1,
    category: str = "backlog",
    set_name: str = "",
    rarity: str = "",
    cardmarket_id: Optional[int] = None,
    scryfall_id: Optional[str] = None,
    image_url: Optional[str] = None,
    purchase_price: Optional[float] = None,
    listed_price_eur: Optional[float] = None,
    notes: str = "",
    db_path: str = DB_PATH,
) -> Tuple[int, str]:
    """Add a card manually (increments quantity if an identical card already exists in that category)."""
    return upsert_card(
        card_name=card_name,
        set_code=set_code,
        collector_number=collector_number,
        condition=condition,
        language=language,
        is_foil=is_foil,
        quantity=quantity,
        category=category,
        set_name=set_name,
        rarity=rarity,
        cardmarket_id=cardmarket_id,
        scryfall_id=scryfall_id,
        image_url=image_url,
        purchase_price=purchase_price,
        listed_price_eur=listed_price_eur,
        notes=notes,
        additive_quantity=True,
        db_path=db_path,
    )


def get_inventory_with_prices(
    category: Optional[str] = None,
    search: Optional[str] = None,
    db_path: str = DB_PATH,
) -> List[Dict[str, Any]]:
    """
    Fetch inventory joined with cm_prices, computing effective foil/non-foil trend and low prices,
    total row trend value, and percentage difference for listed cards.
    """
    query = """
        SELECT
            i.id,
            i.card_name,
            i.set_code,
            COALESCE(NULLIF(i.set_name, ''), p.set_name, '') AS set_name,
            i.collector_number,
            i.rarity,
            i.condition,
            i.language,
            i.is_foil,
            i.quantity,
            i.cardmarket_id,
            i.scryfall_id,
            i.image_url,
            i.purchase_price,
            i.listed_price_eur,
            i.category,
            i.status,
            i.notes,
            i.updated_at,
            p.name AS cm_product_name,
            p.low_eur,
            p.trend_eur,
            p.avg7_eur,
            p.foil_low_eur,
            p.foil_trend_eur,
            p.fetched_at AS price_fetched_at,
            CASE
                WHEN i.is_foil = 1 THEN COALESCE(p.foil_trend_eur, p.trend_eur)
                ELSE p.trend_eur
            END AS effective_trend_eur,
            CASE
                WHEN i.is_foil = 1 THEN COALESCE(p.foil_low_eur, p.low_eur)
                ELSE p.low_eur
            END AS effective_low_eur
        FROM inventory i
        LEFT JOIN cm_prices p ON i.cardmarket_id = p.cardmarket_id
        WHERE 1=1
    """
    params: List[Any] = []

    if category and category in VALID_CATEGORIES:
        query += " AND i.category = ?"
        params.append(category)

    if search and search.strip():
        q = f"%{search.strip()}%"
        query += " AND (i.card_name LIKE ? OR i.set_code LIKE ? OR i.set_name LIKE ? OR i.notes LIKE ?)"
        params.extend([q, q, q, q])

    query += " ORDER BY COALESCE(effective_trend_eur, 0) DESC, i.card_name ASC"

    with get_connection(db_path) as conn:
        rows = conn.execute(query, params).fetchall()

    result: List[Dict[str, Any]] = []
    for r in rows:
        item = dict(r)
        trend = item.get("effective_trend_eur")
        listed = item.get("listed_price_eur")
        qty = item.get("quantity") or 1
        item["total_trend_eur"] = round(trend * qty, 2) if trend is not None else None
        if listed is not None and trend and trend > 0:
            item["price_diff_pct"] = round(((listed - trend) / trend) * 100.0, 1)
        else:
            item["price_diff_pct"] = None
        result.append(item)

    return result


def log_action(
    inventory_id: int,
    action_type: str,
    old_price: Optional[float] = None,
    new_price: Optional[float] = None,
    db_path: str = DB_PATH,
) -> None:
    """Write an action record to action_log."""
    with get_connection(db_path) as conn:
        conn.execute(
            """
            INSERT INTO action_log (inventory_id, action_type, old_price, new_price, created_at)
            VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
            """,
            (inventory_id, action_type, old_price, new_price),
        )


def update_card_status(
    inventory_id: int,
    status: str,
    listed_price_eur: Optional[float] = None,
    db_path: str = DB_PATH,
) -> None:
    """Update status/category and listed price for an inventory item."""
    category_map = {
        "unlisted": "backlog",
        "backlog": "backlog",
        "listed": "listed",
        "in_decks": "in_decks",
        "sold": "backlog",
    }
    target_category = category_map.get(status, "backlog")
    move_card_category(
        inventory_id=inventory_id,
        target_category=target_category,
        listed_price_eur=listed_price_eur,
        db_path=db_path,
    )


def move_card_category(
    inventory_id: int,
    target_category: str,
    move_qty: Optional[int] = None,
    listed_price_eur: Optional[float] = None,
    db_path: str = DB_PATH,
) -> Optional[int]:
    """
    Move an inventory card (or a partial quantity `move_qty` of it) to `target_category`
    ('backlog', 'listed', or 'in_decks').
    If an identical printing/condition already exists in `target_category`, quantities are merged cleanly.
    """
    if target_category not in VALID_CATEGORIES:
        raise ValueError(f"Invalid category: {target_category}")

    target_status = _category_to_status(target_category)

    with get_connection(db_path) as conn:
        row = conn.execute("SELECT * FROM inventory WHERE id = ?", (inventory_id,)).fetchone()
        if not row:
            return None

        current_qty = int(row["quantity"] or 1)
        qty_to_move = current_qty if (move_qty is None or move_qty >= current_qty) else max(1, int(move_qty))
        old_price = row["listed_price_eur"]
        new_price = listed_price_eur if listed_price_eur is not None else (
            old_price if target_category == "listed" else None
        )

        # Check if an identical card already exists in target_category (excluding this row)
        duplicate_target = conn.execute(
            """
            SELECT id, quantity, listed_price_eur
            FROM inventory
            WHERE id != ?
              AND LOWER(card_name) = LOWER(?)
              AND UPPER(COALESCE(set_code, '')) = UPPER(COALESCE(?, ''))
              AND COALESCE(collector_number, '') = COALESCE(?, '')
              AND UPPER(COALESCE(condition, 'NM')) = UPPER(COALESCE(?, 'NM'))
              AND COALESCE(is_foil, 0) = COALESCE(?, 0)
              AND UPPER(COALESCE(language, 'EN')) = UPPER(COALESCE(?, 'EN'))
              AND category = ?
            LIMIT 1
            """,
            (
                inventory_id,
                row["card_name"],
                row["set_code"],
                row["collector_number"],
                row["condition"],
                row["is_foil"],
                row["language"],
                target_category,
            ),
        ).fetchone()

        if qty_to_move < current_qty:
            # Partial stack split: decrement source row
            conn.execute(
                "UPDATE inventory SET quantity = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
                (current_qty - qty_to_move, inventory_id),
            )
            if duplicate_target:
                target_id = duplicate_target["id"]
                conn.execute(
                    """
                    UPDATE inventory
                    SET quantity = quantity + ?,
                        listed_price_eur = COALESCE(?, listed_price_eur),
                        updated_at = CURRENT_TIMESTAMP
                    WHERE id = ?
                    """,
                    (qty_to_move, new_price, target_id),
                )
            else:
                cur = conn.execute(
                    """
                    INSERT INTO inventory (
                        card_name, set_code, set_name, collector_number, rarity,
                        condition, language, is_foil, quantity, cardmarket_id,
                        scryfall_id, image_url, purchase_price, listed_price_eur,
                        category, status, notes, updated_at
                    )
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
                    """,
                    (
                        row["card_name"],
                        row["set_code"],
                        row["set_name"],
                        row["collector_number"],
                        row["rarity"],
                        row["condition"],
                        row["language"],
                        row["is_foil"],
                        qty_to_move,
                        row["cardmarket_id"],
                        row["scryfall_id"],
                        row["image_url"],
                        row["purchase_price"],
                        new_price,
                        target_category,
                        target_status,
                        row["notes"],
                    ),
                )
                target_id = int(cur.lastrowid)
        else:
            # Move full stack
            if duplicate_target:
                target_id = duplicate_target["id"]
                conn.execute(
                    """
                    UPDATE inventory
                    SET quantity = quantity + ?,
                        listed_price_eur = COALESCE(?, listed_price_eur),
                        updated_at = CURRENT_TIMESTAMP
                    WHERE id = ?
                    """,
                    (current_qty, new_price, target_id),
                )
                conn.execute("DELETE FROM inventory WHERE id = ?", (inventory_id,))
            else:
                target_id = inventory_id
                conn.execute(
                    """
                    UPDATE inventory
                    SET category = ?,
                        status = ?,
                        listed_price_eur = ?,
                        updated_at = CURRENT_TIMESTAMP
                    WHERE id = ?
                    """,
                    (target_category, target_status, new_price, inventory_id),
                )

        conn.execute(
            """
            INSERT INTO action_log (inventory_id, action_type, old_price, new_price, created_at)
            VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
            """,
            (target_id, f"move_{target_category}", old_price, new_price),
        )
        return target_id


def bulk_move_category(
    inventory_ids: List[int],
    target_category: str,
    use_trend_as_listed_price: bool = True,
    custom_listed_price: Optional[float] = None,
    db_path: str = DB_PATH,
) -> int:
    """Move a list of inventory IDs to `target_category`. Returns count moved."""
    moved = 0
    for inv_id in inventory_ids:
        price_to_set = custom_listed_price
        if target_category == "listed" and price_to_set is None and use_trend_as_listed_price:
            with get_connection(db_path) as conn:
                r = conn.execute(
                    """
                    SELECT i.is_foil, i.listed_price_eur, p.trend_eur, p.foil_trend_eur
                    FROM inventory i
                    LEFT JOIN cm_prices p ON i.cardmarket_id = p.cardmarket_id
                    WHERE i.id = ?
                    """,
                    (inv_id,),
                ).fetchone()
                if r:
                    if r["listed_price_eur"] is not None:
                        price_to_set = r["listed_price_eur"]
                    elif r["is_foil"]:
                        price_to_set = r["foil_trend_eur"] or r["trend_eur"]
                    else:
                        price_to_set = r["trend_eur"]
        res = move_card_category(
            inventory_id=inv_id,
            target_category=target_category,
            listed_price_eur=price_to_set,
            db_path=db_path,
        )
        if res is not None:
            moved += 1
    return moved


def update_card_details(
    inventory_id: int,
    quantity: Optional[int] = None,
    condition: Optional[str] = None,
    language: Optional[str] = None,
    is_foil: Optional[bool] = None,
    listed_price_eur: Optional[float] = None,
    clear_listed_price: bool = False,
    notes: Optional[str] = None,
    cardmarket_id: Optional[int] = None,
    db_path: str = DB_PATH,
) -> None:
    """Update editable fields on an inventory card."""
    with get_connection(db_path) as conn:
        row = conn.execute("SELECT * FROM inventory WHERE id = ?", (inventory_id,)).fetchone()
        if not row:
            return
        new_qty = max(1, int(quantity)) if quantity is not None else row["quantity"]
        new_cond = condition.strip().upper() if condition is not None else row["condition"]
        new_lang = language.strip().upper() if language is not None else row["language"]
        new_foil = (1 if is_foil else 0) if is_foil is not None else row["is_foil"]
        if clear_listed_price:
            new_price = None
        else:
            new_price = listed_price_eur if listed_price_eur is not None else row["listed_price_eur"]
        new_notes = notes if notes is not None else row["notes"]
        new_cm_id = cardmarket_id if cardmarket_id is not None else row["cardmarket_id"]

        conn.execute(
            """
            UPDATE inventory
            SET quantity = ?,
                condition = ?,
                language = ?,
                is_foil = ?,
                listed_price_eur = ?,
                notes = ?,
                cardmarket_id = ?,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
            """,
            (new_qty, new_cond, new_lang, new_foil, new_price, new_notes, new_cm_id, inventory_id),
        )


def update_card_enrichment(
    inventory_id: int,
    cardmarket_id: Optional[int] = None,
    image_url: Optional[str] = None,
    scryfall_id: Optional[str] = None,
    set_name: Optional[str] = None,
    rarity: Optional[str] = None,
    db_path: str = DB_PATH,
) -> None:
    """Store Scryfall / Cardmarket enrichment fields on an inventory row."""
    with get_connection(db_path) as conn:
        conn.execute(
            """
            UPDATE inventory
            SET cardmarket_id = COALESCE(?, cardmarket_id),
                image_url = COALESCE(NULLIF(?, ''), image_url),
                scryfall_id = COALESCE(NULLIF(?, ''), scryfall_id),
                set_name = COALESCE(NULLIF(?, ''), set_name),
                rarity = COALESCE(NULLIF(?, ''), rarity),
                updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
            """,
            (cardmarket_id, image_url, scryfall_id, set_name, rarity, inventory_id),
        )


def delete_card(inventory_id: int, db_path: str = DB_PATH) -> None:
    """Delete a card row from inventory."""
    with get_connection(db_path) as conn:
        conn.execute("DELETE FROM inventory WHERE id = ?", (inventory_id,))


def replace_cm_prices(price_rows: List[Tuple[Any, ...]], db_path: str = DB_PATH) -> int:
    """
    Atomically overwrite `cm_prices` with merged Cardmarket catalog + price guide records.
    Expects tuples of:
      (cardmarket_id, name, set_name, id_expansion, low_eur, trend_eur, avg7_eur, foil_low_eur, foil_trend_eur)
    """
    with get_connection(db_path) as conn:
        conn.execute("DELETE FROM cm_prices;")
        conn.executemany(
            """
            INSERT OR REPLACE INTO cm_prices (
                cardmarket_id, name, set_name, id_expansion,
                low_eur, trend_eur, avg7_eur, foil_low_eur, foil_trend_eur, fetched_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
            """,
            price_rows,
        )
    return len(price_rows)


def search_cm_prices(query: str, limit: int = 35, db_path: str = DB_PATH) -> List[Dict[str, Any]]:
    """Search cm_prices by product name or cardmarket_id for manual card linking."""
    q = (query or "").strip()
    if not q:
        return []

    with get_connection(db_path) as conn:
        if q.isdigit():
            rows = conn.execute(
                "SELECT * FROM cm_prices WHERE cardmarket_id = ? LIMIT ?",
                (int(q), limit),
            ).fetchall()
            if rows:
                return [dict(r) for r in rows]

        rows = conn.execute(
            """
            SELECT *
            FROM cm_prices
            WHERE name LIKE ?
            ORDER BY
                CASE WHEN LOWER(name) = LOWER(?) THEN 0
                     WHEN LOWER(name) LIKE LOWER(?) THEN 1
                     ELSE 2
                END,
                COALESCE(trend_eur, 0) DESC
            LIMIT ?
            """,
            (f"%{q}%", q, f"{q}%", limit),
        ).fetchall()
    return [dict(r) for r in rows]


def get_unmatched_inventory(db_path: str = DB_PATH) -> List[Dict[str, Any]]:
    """Return inventory items whose cardmarket_id is NULL or not present in cm_prices."""
    with get_connection(db_path) as conn:
        rows = conn.execute(
            """
            SELECT i.*
            FROM inventory i
            LEFT JOIN cm_prices p ON i.cardmarket_id = p.cardmarket_id
            WHERE i.cardmarket_id IS NULL OR p.cardmarket_id IS NULL
            ORDER BY i.updated_at DESC, i.card_name ASC
            """
        ).fetchall()
    return [dict(r) for r in rows]


def get_dashboard_metrics(db_path: str = DB_PATH) -> Dict[str, Any]:
    """Return aggregated KPIs across categories and price sync status."""
    all_items = get_inventory_with_prices(db_path=db_path)

    metrics: Dict[str, Any] = {
        "total_unique": len(all_items),
        "total_cards": sum(i["quantity"] for i in all_items),
        "total_trend_eur": round(sum((i["total_trend_eur"] or 0.0) for i in all_items), 2),
        "unmatched_count": sum(1 for i in all_items if i.get("effective_trend_eur") is None),
        "categories": {
            cat: {"unique": 0, "cards": 0, "trend_eur": 0.0, "listed_eur": 0.0}
            for cat in VALID_CATEGORIES
        },
        "cm_catalog_count": 0,
        "last_price_sync": None,
    }

    for item in all_items:
        cat = item.get("category") if item.get("category") in VALID_CATEGORIES else "backlog"
        qty = item.get("quantity") or 1
        trend_total = item.get("total_trend_eur") or 0.0
        listed_total = ((item.get("listed_price_eur") or 0.0) * qty) if item.get("listed_price_eur") else 0.0

        metrics["categories"][cat]["unique"] += 1
        metrics["categories"][cat]["cards"] += qty
        metrics["categories"][cat]["trend_eur"] = round(
            metrics["categories"][cat]["trend_eur"] + trend_total, 2
        )
        metrics["categories"][cat]["listed_eur"] = round(
            metrics["categories"][cat]["listed_eur"] + listed_total, 2
        )

    with get_connection(db_path) as conn:
        cm_meta = conn.execute(
            "SELECT COUNT(*) AS cnt, MAX(fetched_at) AS last_sync FROM cm_prices"
        ).fetchone()
        if cm_meta:
            metrics["cm_catalog_count"] = cm_meta["cnt"] or 0
            metrics["last_price_sync"] = cm_meta["last_sync"]

    return metrics
