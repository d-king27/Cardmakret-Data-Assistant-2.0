from typing import Any, Dict, List, Optional, Union
import pandas as pd

import db
import scryfall

DEFAULT_COLUMN_MAP: Dict[str, List[str]] = {
    "card_name": ["Name", "Card Name", "card_name", "Card", "name"],
    "set_code": ["Set code", "Set Code", "Set", "set_code", "Edition Code", "set"],
    "set_name": ["Set name", "Set Name", "set_name", "Edition", "Edition Name"],
    "collector_number": [
        "Collector number",
        "Collector Number",
        "collector_number",
        "Card Number",
        "Number",
        "CN",
    ],
    "is_foil": ["Foil", "is_foil", "Finish", "Printing", "foil"],
    "rarity": ["Rarity", "rarity"],
    "condition": ["Condition", "condition", "Grade"],
    "language": ["Language", "language", "Lang"],
    "quantity": ["Quantity", "Qty", "quantity", "Count", "Tradelist Count"],
    "scryfall_id": ["Scryfall ID", "scryfall_id", "Scryfall UUID"],
    "purchase_price": ["Purchase price", "Purchase Price", "purchase_price", "Price Bought"],
}

CONDITION_MAP: Dict[str, str] = {
    "mt": "MT",
    "mint": "MT",
    "nm": "NM",
    "near_mint": "NM",
    "near mint": "NM",
    "nearmint": "NM",
    "ex": "EX",
    "excellent": "EX",
    "slightly_played": "EX",
    "slightly played": "EX",
    "sp": "EX",
    "gd": "GD",
    "good": "GD",
    "moderately_played": "GD",
    "moderately played": "GD",
    "mp": "GD",
    "lp": "LP",
    "light_played": "LP",
    "lightly_played": "LP",
    "light played": "LP",
    "lightly played": "LP",
    "pl": "PL",
    "played": "PL",
    "heavily_played": "PL",
    "heavily played": "PL",
    "hp": "PL",
    "po": "PO",
    "poor": "PO",
    "damaged": "PO",
    "dmg": "PO",
}

LANGUAGE_MAP: Dict[str, str] = {
    "en": "EN",
    "eng": "EN",
    "english": "EN",
    "de": "DE",
    "ger": "DE",
    "german": "DE",
    "fr": "FR",
    "fre": "FR",
    "french": "FR",
    "it": "IT",
    "ita": "IT",
    "italian": "IT",
    "es": "ES",
    "spa": "ES",
    "spanish": "ES",
    "pt": "PT",
    "por": "PT",
    "portuguese": "PT",
    "ja": "JA",
    "jp": "JA",
    "jpn": "JA",
    "japanese": "JA",
    "ko": "KO",
    "kor": "KO",
    "korean": "KO",
    "ru": "RU",
    "rus": "RU",
    "russian": "RU",
    "zhs": "ZHS",
    "zh-cn": "ZHS",
    "zht": "ZHT",
    "zh-tw": "ZHT",
}


def normalize_condition(raw_val: Any) -> str:
    if raw_val is None or pd.isna(raw_val):
        return "NM"
    key = str(raw_val).strip().lower()
    return CONDITION_MAP.get(key, "NM")


def normalize_foil(raw_val: Any) -> bool:
    if raw_val is None or pd.isna(raw_val):
        return False
    if isinstance(raw_val, bool):
        return raw_val
    key = str(raw_val).strip().lower()
    if key in ("", "normal", "nonfoil", "non-foil", "false", "0", "no", "n", "regular"):
        return False
    if key in ("foil", "etched", "true", "1", "yes", "y", "surge", "halo", "textured", "gilded"):
        return True
    return "foil" in key or "etched" in key


def normalize_language(raw_val: Any) -> str:
    if raw_val is None or pd.isna(raw_val):
        return "EN"
    key = str(raw_val).strip().lower()
    if not key:
        return "EN"
    if key in LANGUAGE_MAP:
        return LANGUAGE_MAP[key]
    return key[:2].upper()


def resolve_columns(
    df_columns: List[str],
    custom_map: Optional[Dict[str, Union[str, List[str]]]] = None,
) -> Dict[str, Optional[str]]:
    """Resolve DataFrame column names against DEFAULT_COLUMN_MAP (case-insensitive fallback)."""
    mapping_spec = dict(DEFAULT_COLUMN_MAP)
    if custom_map:
        for k, v in custom_map.items():
            mapping_spec[k] = [v] if isinstance(v, str) else list(v)

    col_lookup_lower = {c.strip().lower(): c for c in df_columns}
    resolved: Dict[str, Optional[str]] = {}

    for target_field, candidates in mapping_spec.items():
        matched_col: Optional[str] = None
        for cand in candidates:
            if cand in df_columns:
                matched_col = cand
                break
            cand_lower = cand.strip().lower()
            if cand_lower in col_lookup_lower:
                matched_col = col_lookup_lower[cand_lower]
                break
        resolved[target_field] = matched_col

    return resolved


def parse_csv_dataframe(
    df: pd.DataFrame,
    custom_map: Optional[Dict[str, Union[str, List[str]]]] = None,
) -> List[Dict[str, Any]]:
    """Parse a pandas DataFrame from a ManaBox / Mana Vault CSV into normalized card records."""
    col_map = resolve_columns(list(df.columns), custom_map=custom_map)
    name_col = col_map.get("card_name")
    if not name_col:
        raise ValueError(
            f"Could not find a Card Name column in CSV headers: {list(df.columns)}"
        )

    records: List[Dict[str, Any]] = []
    for _, row in df.iterrows():
        raw_name = row.get(name_col)
        if raw_name is None or pd.isna(raw_name) or not str(raw_name).strip():
            continue

        card_name = str(raw_name).strip()

        def _get_str(field_key: str, default: str = "") -> str:
            c = col_map.get(field_key)
            if not c:
                return default
            val = row.get(c)
            if val is None or pd.isna(val):
                return default
            return str(val).strip()

        set_code = _get_str("set_code").upper()
        set_name = _get_str("set_name")
        collector_number = _get_str("collector_number")
        if collector_number.endswith(".0"):
            collector_number = collector_number[:-2]

        rarity = _get_str("rarity").lower()
        scryfall_id = _get_str("scryfall_id")

        cond_col = col_map.get("condition")
        condition = normalize_condition(row.get(cond_col) if cond_col else "NM")

        foil_col = col_map.get("is_foil")
        is_foil = normalize_foil(row.get(foil_col) if foil_col else False)

        lang_col = col_map.get("language")
        language = normalize_language(row.get(lang_col) if lang_col else "EN")

        qty_col = col_map.get("quantity")
        raw_qty = row.get(qty_col) if qty_col else 1
        try:
            quantity = max(1, int(float(raw_qty))) if (raw_qty is not None and not pd.isna(raw_qty)) else 1
        except (ValueError, TypeError):
            quantity = 1

        price_col = col_map.get("purchase_price")
        raw_price = row.get(price_col) if price_col else None
        try:
            purchase_price = (
                round(float(raw_price), 2)
                if (raw_price is not None and not pd.isna(raw_price) and str(raw_price).strip() != "")
                else None
            )
        except (ValueError, TypeError):
            purchase_price = None

        records.append(
            {
                "card_name": card_name,
                "set_code": set_code,
                "set_name": set_name,
                "collector_number": collector_number,
                "rarity": rarity,
                "condition": condition,
                "language": language,
                "is_foil": is_foil,
                "quantity": quantity,
                "scryfall_id": scryfall_id or None,
                "purchase_price": purchase_price,
            }
        )

    return records


def import_csv_to_db(
    csv_source: Union[str, Any, pd.DataFrame],
    target_category: str = "backlog",
    additive_quantity: bool = False,
    enrich_with_scryfall: bool = True,
    custom_map: Optional[Dict[str, Union[str, List[str]]]] = None,
    db_path: str = db.DB_PATH,
) -> Dict[str, int]:
    """
    Import a CSV file path, file-like object, or DataFrame into `inventory`.
    All imported cards default to `target_category` ('backlog' = Core Backlog).
    """
    db.init_db(db_path)

    if isinstance(csv_source, pd.DataFrame):
        df = csv_source
    else:
        df = pd.read_csv(csv_source, dtype=str)

    parsed_rows = parse_csv_dataframe(df, custom_map=custom_map)

    inserted = 0
    updated = 0
    for item in parsed_rows:
        _, action = db.upsert_card(
            card_name=item["card_name"],
            set_code=item["set_code"],
            set_name=item["set_name"],
            collector_number=item["collector_number"],
            rarity=item["rarity"],
            condition=item["condition"],
            language=item["language"],
            is_foil=item["is_foil"],
            quantity=item["quantity"],
            category=target_category,
            scryfall_id=item["scryfall_id"],
            purchase_price=item["purchase_price"],
            additive_quantity=additive_quantity,
            db_path=db_path,
        )
        if action == "inserted":
            inserted += 1
        else:
            updated += 1

    enriched_count = 0
    if enrich_with_scryfall and parsed_rows:
        enrich_stats = scryfall.enrich_inventory_via_scryfall(db_path=db_path)
        enriched_count = enrich_stats.get("enriched", 0)

    return {
        "total_rows": len(parsed_rows),
        "inserted": inserted,
        "updated": updated,
        "enriched": enriched_count,
    }
