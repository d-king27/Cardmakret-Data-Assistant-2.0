import json
import os
import sqlite3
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


def compute_is_legendary_creature(type_line: str, oracle_text: str = "") -> int:
    """Return 1 if a card is a Legendary Creature or explicitly eligible as a Commander."""
    tl = (type_line or "").lower()
    ot = (oracle_text or "").lower()
    if "legendary" in tl and ("creature" in tl or "background" in tl):
        return 1
    if "can be your commander" in ot:
        return 1
    return 0


def init_db(db_path: str = DB_PATH) -> None:
    """Initialize all database tables, perform non-destructive schema migrations, and create indexes."""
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
                type_line TEXT DEFAULT '',
                color_identity TEXT DEFAULT '',    -- Comma-separated e.g. 'B,R,W'
                mana_cost TEXT DEFAULT '',
                cmc REAL DEFAULT 0,
                oracle_text TEXT DEFAULT '',
                is_legendary_creature BOOLEAN DEFAULT 0,
                deck_id INTEGER,
                deck_role TEXT DEFAULT '',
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

            -- 4. Commander / Constructed Decks (drafts in Deck Review & active decks in In Decks)
            CREATE TABLE IF NOT EXISTS decks (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                commander_name TEXT DEFAULT '',
                commander_inventory_id INTEGER,
                commander_scryfall_id TEXT,
                commander_image_url TEXT,
                color_identity TEXT DEFAULT '',
                theme_notes TEXT DEFAULT '',
                status TEXT DEFAULT 'draft',       -- 'draft' (in Deck Review) | 'active' (in In Decks)
                ai_provider TEXT DEFAULT '',
                ai_model TEXT DEFAULT '',
                ai_summary TEXT DEFAULT '',
                suggested_lands_json TEXT DEFAULT '{}',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );

            -- 5. Draft Deck Card Recommendations (used during Deck Review before committing to In Decks)
            CREATE TABLE IF NOT EXISTS deck_draft_cards (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                deck_id INTEGER NOT NULL,
                inventory_id INTEGER NOT NULL,
                quantity INTEGER DEFAULT 1,
                role TEXT DEFAULT 'Synergy',
                reason TEXT DEFAULT '',
                included BOOLEAN DEFAULT 1,
                FOREIGN KEY (deck_id) REFERENCES decks(id) ON DELETE CASCADE,
                FOREIGN KEY (inventory_id) REFERENCES inventory(id) ON DELETE CASCADE
            );
            """
        )

        # Non-destructive column migration for existing inventory tables
        existing_cols = {
            row["name"] for row in conn.execute("PRAGMA table_info(inventory);").fetchall()
        }
        migrations = [
            ("type_line", "TEXT DEFAULT ''"),
            ("color_identity", "TEXT DEFAULT ''"),
            ("mana_cost", "TEXT DEFAULT ''"),
            ("cmc", "REAL DEFAULT 0"),
            ("oracle_text", "TEXT DEFAULT ''"),
            ("is_legendary_creature", "BOOLEAN DEFAULT 0"),
            ("deck_id", "INTEGER"),
            ("deck_role", "TEXT DEFAULT ''"),
        ]
        for col_name, col_def in migrations:
            if col_name not in existing_cols:
                conn.execute(f"ALTER TABLE inventory ADD COLUMN {col_name} {col_def};")

        conn.executescript(
            """
            CREATE INDEX IF NOT EXISTS idx_inventory_category ON inventory(category);
            CREATE INDEX IF NOT EXISTS idx_inventory_cm_id ON inventory(cardmarket_id);
            CREATE INDEX IF NOT EXISTS idx_inventory_name ON inventory(card_name);
            CREATE INDEX IF NOT EXISTS idx_inventory_legendary ON inventory(is_legendary_creature);
            CREATE INDEX IF NOT EXISTS idx_inventory_deck_id ON inventory(deck_id);
            CREATE INDEX IF NOT EXISTS idx_cm_prices_name ON cm_prices(name COLLATE NOCASE);
            CREATE INDEX IF NOT EXISTS idx_deck_draft_deck_id ON deck_draft_cards(deck_id);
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
    type_line: str = "",
    color_identity: str = "",
    mana_cost: str = "",
    cmc: Optional[float] = None,
    oracle_text: str = "",
    deck_id: Optional[int] = None,
    deck_role: str = "",
    additive_quantity: bool = False,
    db_path: str = DB_PATH,
) -> Tuple[int, str]:
    """
    Upsert a card into inventory without duplicating identical cards in the same category/deck.
    Matches on (card_name, set_code, collector_number, condition, is_foil, language, category, deck_id).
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
    is_leg = compute_is_legendary_creature(type_line, oracle_text) if type_line else None

    with get_connection(db_path) as conn:
        existing = conn.execute(
            """
            SELECT id, quantity, cardmarket_id, scryfall_id, image_url, set_name, rarity,
                   purchase_price, listed_price_eur, notes, type_line, color_identity,
                   mana_cost, cmc, oracle_text, is_legendary_creature
            FROM inventory
            WHERE LOWER(card_name) = LOWER(?)
              AND UPPER(COALESCE(set_code, '')) = ?
              AND COALESCE(collector_number, '') = ?
              AND UPPER(COALESCE(condition, 'NM')) = ?
              AND COALESCE(is_foil, 0) = ?
              AND UPPER(COALESCE(language, 'EN')) = ?
              AND COALESCE(category, 'backlog') = ?
              AND COALESCE(deck_id, 0) = COALESCE(?, 0)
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
                deck_id,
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
                    type_line = COALESCE(NULLIF(?, ''), type_line),
                    color_identity = CASE WHEN ? != '' THEN ? ELSE color_identity END,
                    mana_cost = COALESCE(NULLIF(?, ''), mana_cost),
                    cmc = COALESCE(?, cmc),
                    oracle_text = COALESCE(NULLIF(?, ''), oracle_text),
                    is_legendary_creature = COALESCE(?, is_legendary_creature),
                    deck_role = CASE WHEN ? != '' THEN ? ELSE deck_role END,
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
                    type_line,
                    color_identity,
                    color_identity,
                    mana_cost,
                    cmc,
                    oracle_text,
                    is_leg,
                    deck_role,
                    deck_role,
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
                    category, status, notes, type_line, color_identity,
                    mana_cost, cmc, oracle_text, is_legendary_creature,
                    deck_id, deck_role, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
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
                    (type_line or "").strip(),
                    (color_identity or "").strip(),
                    (mana_cost or "").strip(),
                    cmc if cmc is not None else 0.0,
                    (oracle_text or "").strip(),
                    is_leg if is_leg is not None else 0,
                    deck_id if category_clean == "in_decks" else None,
                    (deck_role or "").strip() if category_clean == "in_decks" else "",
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
    type_line: str = "",
    color_identity: str = "",
    mana_cost: str = "",
    cmc: Optional[float] = None,
    oracle_text: str = "",
    deck_id: Optional[int] = None,
    deck_role: str = "",
    db_path: str = DB_PATH,
) -> Tuple[int, str]:
    """Add a card manually (increments quantity if an identical card already exists in that category/deck)."""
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
        type_line=type_line,
        color_identity=color_identity,
        mana_cost=mana_cost,
        cmc=cmc,
        oracle_text=oracle_text,
        deck_id=deck_id,
        deck_role=deck_role,
        additive_quantity=True,
        db_path=db_path,
    )


def get_inventory_with_prices(
    category: Optional[str] = None,
    search: Optional[str] = None,
    min_price: Optional[float] = None,
    max_price: Optional[float] = None,
    legendary_only: bool = False,
    card_type: Optional[str] = None,
    color_filter: Optional[str] = None,
    deck_id: Optional[int] = None,
    db_path: str = DB_PATH,
) -> List[Dict[str, Any]]:
    """
    Fetch inventory joined with cm_prices and decks, supporting rich MTG filters
    (price range, legendary creatures only, card type, color identity, and deck_id).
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
            COALESCE(i.type_line, '') AS type_line,
            COALESCE(i.color_identity, '') AS color_identity,
            COALESCE(i.mana_cost, '') AS mana_cost,
            COALESCE(i.cmc, 0) AS cmc,
            COALESCE(i.oracle_text, '') AS oracle_text,
            COALESCE(i.is_legendary_creature, 0) AS is_legendary_creature,
            i.deck_id,
            COALESCE(i.deck_role, '') AS deck_role,
            d.name AS deck_name,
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
        LEFT JOIN decks d ON i.deck_id = d.id
        WHERE 1=1
    """
    params: List[Any] = []

    if category and category in VALID_CATEGORIES:
        query += " AND i.category = ?"
        params.append(category)

    if deck_id is not None:
        query += " AND i.deck_id = ?"
        params.append(deck_id)

    if search and search.strip():
        q = f"%{search.strip()}%"
        query += (
            " AND (i.card_name LIKE ? OR i.set_code LIKE ? OR i.set_name LIKE ?"
            " OR i.notes LIKE ? OR i.type_line LIKE ? OR i.oracle_text LIKE ?)"
        )
        params.extend([q, q, q, q, q, q])

    if legendary_only:
        query += " AND (i.is_legendary_creature = 1 OR (LOWER(i.type_line) LIKE '%legendary%' AND LOWER(i.type_line) LIKE '%creature%'))"

    if card_type and card_type.strip() and card_type.lower() != "all":
        ct = card_type.strip().lower()
        if ct == "legendary creature":
            query += " AND (i.is_legendary_creature = 1 OR (LOWER(i.type_line) LIKE '%legendary%' AND LOWER(i.type_line) LIKE '%creature%'))"
        else:
            query += " AND LOWER(i.type_line) LIKE ?"
            params.append(f"%{ct}%")

    query += " ORDER BY COALESCE(effective_trend_eur, 0) DESC, i.card_name ASC"

    with get_connection(db_path) as conn:
        rows = conn.execute(query, params).fetchall()

    result: List[Dict[str, Any]] = []
    for r in rows:
        item = dict(r)
        trend = item.get("effective_trend_eur")
        listed = item.get("listed_price_eur")
        qty = item.get("quantity") or 1

        # Apply price range filter on effective_trend_eur (falling back to listed_price_eur or purchase_price)
        ref_price = trend if trend is not None else (listed if listed is not None else 0.0)
        if min_price is not None and ref_price < min_price:
            continue
        if max_price is not None and ref_price > max_price:
            continue

        # Apply color identity filter if requested
        if color_filter and color_filter.strip() and color_filter.lower() != "all":
            cf = color_filter.strip().upper()
            card_colors = [c.strip() for c in (item.get("color_identity") or "").split(",") if c.strip()]
            if cf == "C":
                if card_colors:
                    continue
            else:
                if cf not in card_colors:
                    continue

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
    deck_id: Optional[int] = None,
    deck_role: str = "",
    db_path: str = DB_PATH,
) -> Optional[int]:
    """
    Move an inventory card (or a partial quantity `move_qty` of it) to `target_category`
    ('backlog', 'listed', or 'in_decks').
    If moving to 'in_decks', optionally assigns `deck_id` and `deck_role`.
    If moving out of 'in_decks', clears `deck_id` and `deck_role`.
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
        eff_deck_id = deck_id if target_category == "in_decks" else None
        eff_deck_role = (deck_role or row["deck_role"] or "Mainboard") if target_category == "in_decks" else ""

        # Check if an identical card already exists in target_category & same deck_id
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
              AND COALESCE(deck_id, 0) = COALESCE(?, 0)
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
                eff_deck_id,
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
                        deck_id = ?,
                        deck_role = CASE WHEN ? != '' THEN ? ELSE deck_role END,
                        updated_at = CURRENT_TIMESTAMP
                    WHERE id = ?
                    """,
                    (qty_to_move, new_price, eff_deck_id, eff_deck_role, eff_deck_role, target_id),
                )
            else:
                cur = conn.execute(
                    """
                    INSERT INTO inventory (
                        card_name, set_code, set_name, collector_number, rarity,
                        condition, language, is_foil, quantity, cardmarket_id,
                        scryfall_id, image_url, purchase_price, listed_price_eur,
                        category, status, notes, type_line, color_identity,
                        mana_cost, cmc, oracle_text, is_legendary_creature,
                        deck_id, deck_role, updated_at
                    )
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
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
                        row["type_line"],
                        row["color_identity"],
                        row["mana_cost"],
                        row["cmc"],
                        row["oracle_text"],
                        row["is_legendary_creature"],
                        eff_deck_id,
                        eff_deck_role,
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
                        deck_id = ?,
                        deck_role = CASE WHEN ? != '' THEN ? ELSE deck_role END,
                        updated_at = CURRENT_TIMESTAMP
                    WHERE id = ?
                    """,
                    (current_qty, new_price, eff_deck_id, eff_deck_role, eff_deck_role, target_id),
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
                        deck_id = ?,
                        deck_role = ?,
                        updated_at = CURRENT_TIMESTAMP
                    WHERE id = ?
                    """,
                    (target_category, target_status, new_price, eff_deck_id, eff_deck_role, inventory_id),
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
    deck_id: Optional[int] = None,
    deck_role: str = "",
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
            deck_id=deck_id,
            deck_role=deck_role,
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
    deck_id: Optional[int] = None,
    deck_role: Optional[str] = None,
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
        new_deck_id = deck_id if deck_id is not None else row["deck_id"]
        new_deck_role = deck_role if deck_role is not None else row["deck_role"]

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
                deck_id = ?,
                deck_role = ?,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
            """,
            (
                new_qty,
                new_cond,
                new_lang,
                new_foil,
                new_price,
                new_notes,
                new_cm_id,
                new_deck_id,
                new_deck_role,
                inventory_id,
            ),
        )


def update_card_enrichment(
    inventory_id: int,
    cardmarket_id: Optional[int] = None,
    image_url: Optional[str] = None,
    scryfall_id: Optional[str] = None,
    set_name: Optional[str] = None,
    rarity: Optional[str] = None,
    type_line: Optional[str] = None,
    color_identity: Optional[str] = None,
    mana_cost: Optional[str] = None,
    cmc: Optional[float] = None,
    oracle_text: Optional[str] = None,
    db_path: str = DB_PATH,
) -> None:
    """Store Scryfall / Cardmarket enrichment and gameplay fields on an inventory row."""
    is_leg = (
        compute_is_legendary_creature(type_line or "", oracle_text or "")
        if type_line is not None
        else None
    )
    with get_connection(db_path) as conn:
        conn.execute(
            """
            UPDATE inventory
            SET cardmarket_id = COALESCE(?, cardmarket_id),
                image_url = COALESCE(NULLIF(?, ''), image_url),
                scryfall_id = COALESCE(NULLIF(?, ''), scryfall_id),
                set_name = COALESCE(NULLIF(?, ''), set_name),
                rarity = COALESCE(NULLIF(?, ''), rarity),
                type_line = COALESCE(NULLIF(?, ''), type_line),
                color_identity = CASE WHEN ? IS NOT NULL THEN ? ELSE color_identity END,
                mana_cost = COALESCE(NULLIF(?, ''), mana_cost),
                cmc = COALESCE(?, cmc),
                oracle_text = COALESCE(NULLIF(?, ''), oracle_text),
                is_legendary_creature = COALESCE(?, is_legendary_creature),
                updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
            """,
            (
                cardmarket_id,
                image_url,
                scryfall_id,
                set_name,
                rarity,
                type_line,
                color_identity,
                color_identity,
                mana_cost,
                cmc,
                oracle_text,
                is_leg,
                inventory_id,
            ),
        )


def delete_card(inventory_id: int, db_path: str = DB_PATH) -> None:
    """Delete a card row from inventory."""
    with get_connection(db_path) as conn:
        conn.execute("DELETE FROM inventory WHERE id = ?", (inventory_id,))


def replace_cm_prices(price_rows: List[Tuple[Any, ...]], db_path: str = DB_PATH) -> int:
    """Atomically overwrite `cm_prices` with merged Cardmarket catalog + price guide records."""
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


# ---------------------------------------------------------------------------
# Decks & Draft Deck Review Helpers
# ---------------------------------------------------------------------------

def create_deck_record(
    name: str,
    commander_name: str = "",
    commander_inventory_id: Optional[int] = None,
    commander_scryfall_id: Optional[str] = None,
    commander_image_url: Optional[str] = None,
    color_identity: str = "",
    theme_notes: str = "",
    status: str = "draft",
    ai_provider: str = "",
    ai_model: str = "",
    ai_summary: str = "",
    suggested_lands: Optional[Dict[str, int]] = None,
    draft_cards: Optional[List[Dict[str, Any]]] = None,
    db_path: str = DB_PATH,
) -> int:
    """Create a deck (either 'draft' for Deck Review or 'active' for In Decks)."""
    lands_json = json.dumps(suggested_lands or {})
    with get_connection(db_path) as conn:
        cur = conn.execute(
            """
            INSERT INTO decks (
                name, commander_name, commander_inventory_id, commander_scryfall_id,
                commander_image_url, color_identity, theme_notes, status,
                ai_provider, ai_model, ai_summary, suggested_lands_json,
                created_at, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
            """,
            (
                name.strip() or f"{commander_name} Commander Deck",
                commander_name.strip(),
                commander_inventory_id,
                commander_scryfall_id,
                commander_image_url,
                color_identity,
                theme_notes,
                status,
                ai_provider,
                ai_model,
                ai_summary,
                lands_json,
            ),
        )
        deck_id = int(cur.lastrowid)

        if draft_cards:
            for dc in draft_cards:
                conn.execute(
                    """
                    INSERT INTO deck_draft_cards (
                        deck_id, inventory_id, quantity, role, reason, included
                    )
                    VALUES (?, ?, ?, ?, ?, ?)
                    """,
                    (
                        deck_id,
                        int(dc["inventory_id"]),
                        max(1, int(dc.get("quantity", 1))),
                        dc.get("role") or "Synergy",
                        dc.get("reason") or "",
                        1 if dc.get("included", True) else 0,
                    ),
                )
    return deck_id


def list_decks(status: Optional[str] = None, db_path: str = DB_PATH) -> List[Dict[str, Any]]:
    """List decks with aggregated card counts and EUR values."""
    with get_connection(db_path) as conn:
        if status:
            rows = conn.execute(
                "SELECT * FROM decks WHERE status = ? ORDER BY updated_at DESC",
                (status,),
            ).fetchall()
        else:
            rows = conn.execute("SELECT * FROM decks ORDER BY updated_at DESC").fetchall()

        decks_out: List[Dict[str, Any]] = []
        for r in rows:
            d = dict(r)
            d["suggested_lands"] = json.loads(d.get("suggested_lands_json") or "{}")
            deck_id = int(d["id"])

            if d["status"] == "draft":
                stat_row = conn.execute(
                    """
                    SELECT
                        COUNT(dc.id) AS unique_cards,
                        COALESCE(SUM(CASE WHEN dc.included = 1 THEN dc.quantity ELSE 0 END), 0) AS total_cards,
                        COALESCE(SUM(
                            CASE WHEN dc.included = 1 THEN
                                dc.quantity * COALESCE(
                                    CASE WHEN i.is_foil = 1 THEN COALESCE(p.foil_trend_eur, p.trend_eur) ELSE p.trend_eur END,
                                    0
                                )
                            ELSE 0 END
                        ), 0.0) AS total_trend_eur
                    FROM deck_draft_cards dc
                    INNER JOIN inventory i ON dc.inventory_id = i.id
                    LEFT JOIN cm_prices p ON i.cardmarket_id = p.cardmarket_id
                    WHERE dc.deck_id = ?
                    """,
                    (deck_id,),
                ).fetchone()
            else:
                stat_row = conn.execute(
                    """
                    SELECT
                        COUNT(i.id) AS unique_cards,
                        COALESCE(SUM(i.quantity), 0) AS total_cards,
                        COALESCE(SUM(
                            i.quantity * COALESCE(
                                CASE WHEN i.is_foil = 1 THEN COALESCE(p.foil_trend_eur, p.trend_eur) ELSE p.trend_eur END,
                                0
                            )
                        ), 0.0) AS total_trend_eur
                    FROM inventory i
                    LEFT JOIN cm_prices p ON i.cardmarket_id = p.cardmarket_id
                    WHERE i.deck_id = ? AND i.category = 'in_decks'
                    """,
                    (deck_id,),
                ).fetchone()

            d["unique_cards"] = int(stat_row["unique_cards"] or 0)
            d["total_cards"] = int(stat_row["total_cards"] or 0)
            d["total_trend_eur"] = round(float(stat_row["total_trend_eur"] or 0.0), 2)
            decks_out.append(d)

    return decks_out


def get_deck_detail(deck_id: int, db_path: str = DB_PATH) -> Optional[Dict[str, Any]]:
    """Return full deck metadata plus draft cards (for Deck Review) and committed cards (for In Decks)."""
    with get_connection(db_path) as conn:
        row = conn.execute("SELECT * FROM decks WHERE id = ?", (deck_id,)).fetchone()
        if not row:
            return None

        deck = dict(row)
        deck["suggested_lands"] = json.loads(deck.get("suggested_lands_json") or "{}")

        draft_rows = conn.execute(
            """
            SELECT
                dc.id AS draft_card_id,
                dc.deck_id,
                dc.inventory_id,
                dc.quantity AS draft_quantity,
                dc.role,
                dc.reason,
                dc.included,
                i.card_name,
                i.set_code,
                i.set_name,
                i.collector_number,
                i.condition,
                i.language,
                i.is_foil,
                i.quantity AS available_quantity,
                i.image_url,
                i.type_line,
                i.color_identity,
                i.mana_cost,
                i.cmc,
                i.oracle_text,
                i.category AS current_category,
                CASE
                    WHEN i.is_foil = 1 THEN COALESCE(p.foil_trend_eur, p.trend_eur)
                    ELSE p.trend_eur
                END AS effective_trend_eur
            FROM deck_draft_cards dc
            INNER JOIN inventory i ON dc.inventory_id = i.id
            LEFT JOIN cm_prices p ON i.cardmarket_id = p.cardmarket_id
            WHERE dc.deck_id = ?
            ORDER BY
                CASE dc.role
                    WHEN 'Commander' THEN 0
                    WHEN 'Synergy' THEN 1
                    WHEN 'Ramp' THEN 2
                    WHEN 'Card Draw' THEN 3
                    WHEN 'Removal' THEN 4
                    WHEN 'Board Wipe' THEN 5
                    WHEN 'Protection' THEN 6
                    WHEN 'Finisher' THEN 7
                    WHEN 'Land' THEN 8
                    ELSE 9
                END,
                i.cmc ASC,
                i.card_name ASC
            """,
            (deck_id,),
        ).fetchall()

        deck["draft_cards"] = [dict(dr) for dr in draft_rows]

    deck["active_cards"] = get_inventory_with_prices(
        category="in_decks", deck_id=deck_id, db_path=db_path
    )
    return deck


def update_draft_card(
    draft_card_id: int,
    included: Optional[bool] = None,
    quantity: Optional[int] = None,
    role: Optional[str] = None,
    db_path: str = DB_PATH,
) -> None:
    """Toggle `included`, change `quantity`, or update `role` on a draft card in Deck Review."""
    with get_connection(db_path) as conn:
        row = conn.execute(
            "SELECT * FROM deck_draft_cards WHERE id = ?", (draft_card_id,)
        ).fetchone()
        if not row:
            return
        new_inc = (1 if included else 0) if included is not None else row["included"]
        new_qty = max(1, int(quantity)) if quantity is not None else row["quantity"]
        new_role = role if role is not None else row["role"]
        conn.execute(
            """
            UPDATE deck_draft_cards
            SET included = ?, quantity = ?, role = ?
            WHERE id = ?
            """,
            (new_inc, new_qty, new_role, draft_card_id),
        )
        conn.execute(
            "UPDATE decks SET updated_at = CURRENT_TIMESTAMP WHERE id = ?",
            (row["deck_id"],),
        )


def add_card_to_draft(
    deck_id: int,
    inventory_id: int,
    quantity: int = 1,
    role: str = "Synergy",
    reason: str = "Manually added during Deck Review",
    db_path: str = DB_PATH,
) -> int:
    """Add an inventory card to a draft deck in Deck Review."""
    with get_connection(db_path) as conn:
        existing = conn.execute(
            "SELECT id, quantity FROM deck_draft_cards WHERE deck_id = ? AND inventory_id = ?",
            (deck_id, inventory_id),
        ).fetchone()
        if existing:
            conn.execute(
                """
                UPDATE deck_draft_cards
                SET quantity = ?, included = 1, role = ?
                WHERE id = ?
                """,
                (max(1, int(quantity)), role, existing["id"]),
            )
            return int(existing["id"])
        cur = conn.execute(
            """
            INSERT INTO deck_draft_cards (deck_id, inventory_id, quantity, role, reason, included)
            VALUES (?, ?, ?, ?, ?, 1)
            """,
            (deck_id, inventory_id, max(1, int(quantity)), role, reason),
        )
        conn.execute("UPDATE decks SET updated_at = CURRENT_TIMESTAMP WHERE id = ?", (deck_id,))
        return int(cur.lastrowid)


def commit_draft_deck_to_in_decks(
    deck_id: int,
    custom_name: Optional[str] = None,
    db_path: str = DB_PATH,
) -> Dict[str, Any]:
    """
    Commit a draft deck from Deck Review into 'In Decks':
    - Moves/splits all `included = 1` draft cards from their source category into `category = 'in_decks'`,
      assigning `deck_id` and `deck_role`.
    - Transitions the deck status from `'draft'` to `'active'`.
    """
    detail = get_deck_detail(deck_id, db_path=db_path)
    if not detail:
        raise ValueError(f"Deck #{deck_id} not found")

    moved_cards = 0
    for dc in detail["draft_cards"]:
        if not dc.get("included"):
            continue
        inv_id = int(dc["inventory_id"])
        qty = min(int(dc["draft_quantity"] or 1), int(dc["available_quantity"] or 1))
        role = dc.get("role") or "Synergy"
        res = move_card_category(
            inventory_id=inv_id,
            target_category="in_decks",
            move_qty=qty,
            deck_id=deck_id,
            deck_role=role,
            db_path=db_path,
        )
        if res is not None:
            moved_cards += qty

    with get_connection(db_path) as conn:
        if custom_name and custom_name.strip():
            conn.execute(
                """
                UPDATE decks
                SET status = 'active', name = ?, updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
                """,
                (custom_name.strip(), deck_id),
            )
        else:
            conn.execute(
                "UPDATE decks SET status = 'active', updated_at = CURRENT_TIMESTAMP WHERE id = ?",
                (deck_id,),
            )
        conn.execute("DELETE FROM deck_draft_cards WHERE deck_id = ?", (deck_id,))

    return {"deck_id": deck_id, "moved_cards": moved_cards, "status": "active"}


def disband_deck(deck_id: int, delete_record: bool = True, db_path: str = DB_PATH) -> int:
    """Return all cards belonging to `deck_id` back to Core Backlog and optionally delete the deck."""
    cards_in_deck = get_inventory_with_prices(
        category="in_decks", deck_id=deck_id, db_path=db_path
    )
    returned_count = 0
    for item in cards_in_deck:
        move_card_category(
            inventory_id=int(item["id"]),
            target_category="backlog",
            db_path=db_path,
        )
        returned_count += int(item["quantity"] or 1)

    with get_connection(db_path) as conn:
        conn.execute("DELETE FROM deck_draft_cards WHERE deck_id = ?", (deck_id,))
        if delete_record:
            conn.execute("DELETE FROM decks WHERE id = ?", (deck_id,))

    return returned_count


def get_dashboard_metrics(db_path: str = DB_PATH) -> Dict[str, Any]:
    """Return aggregated KPIs across categories, legendary count, deck counts, and price sync status."""
    all_items = get_inventory_with_prices(db_path=db_path)

    metrics: Dict[str, Any] = {
        "total_unique": len(all_items),
        "total_cards": sum(i["quantity"] for i in all_items),
        "total_trend_eur": round(sum((i["total_trend_eur"] or 0.0) for i in all_items), 2),
        "unmatched_count": sum(1 for i in all_items if i.get("effective_trend_eur") is None),
        "legendary_count": sum(
            1 for i in all_items if i.get("is_legendary_creature") == 1
        ),
        "categories": {
            cat: {"unique": 0, "cards": 0, "trend_eur": 0.0, "listed_eur": 0.0}
            for cat in VALID_CATEGORIES
        },
        "active_decks_count": 0,
        "draft_decks_count": 0,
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

        deck_counts = conn.execute(
            """
            SELECT
                SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active_cnt,
                SUM(CASE WHEN status = 'draft' THEN 1 ELSE 0 END) AS draft_cnt
            FROM decks
            """
        ).fetchone()
        if deck_counts:
            metrics["active_decks_count"] = int(deck_counts["active_cnt"] or 0)
            metrics["draft_decks_count"] = int(deck_counts["draft_cnt"] or 0)

    return metrics
