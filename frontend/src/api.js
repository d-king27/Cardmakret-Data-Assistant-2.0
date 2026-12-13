const API_BASE = "/api";

async function handleJson(res) {
  if (!res.ok) {
    let errText = `HTTP ${res.status}`;
    try {
      const body = await res.json();
      errText = body.detail || JSON.stringify(body);
    } catch {
      errText = await res.text();
    }
    throw new Error(errText);
  }
  return res.json();
}

export async function fetchMetrics() {
  const res = await fetch(`${API_BASE}/metrics`);
  return handleJson(res);
}

export async function fetchInventory({
  category = "all",
  search = "",
  min_price = null,
  max_price = null,
  legendary_only = false,
  card_type = "",
  color_filter = "",
  deck_id = null,
} = {}) {
  const params = new URLSearchParams();
  if (category && category !== "all") params.set("category", category);
  if (search && search.trim()) params.set("search", search.trim());
  if (min_price !== null && min_price !== "" && !Number.isNaN(Number(min_price))) {
    params.set("min_price", String(min_price));
  }
  if (max_price !== null && max_price !== "" && !Number.isNaN(Number(max_price))) {
    params.set("max_price", String(max_price));
  }
  if (legendary_only) params.set("legendary_only", "true");
  if (card_type && card_type !== "all") params.set("card_type", card_type);
  if (color_filter && color_filter !== "all") params.set("color_filter", color_filter);
  if (deck_id !== null && deck_id !== undefined) params.set("deck_id", String(deck_id));

  const res = await fetch(`${API_BASE}/inventory?${params.toString()}`);
  return handleJson(res);
}

export async function addCard(payload) {
  const res = await fetch(`${API_BASE}/inventory`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleJson(res);
}

export async function updateCard(id, payload) {
  const res = await fetch(`${API_BASE}/inventory/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleJson(res);
}

export async function moveSingleCard(
  id,
  { target_category, move_qty, listed_price_eur, deck_id = null, deck_role = "" }
) {
  const res = await fetch(`${API_BASE}/inventory/${id}/move`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      target_category,
      move_qty,
      listed_price_eur,
      deck_id,
      deck_role,
    }),
  });
  return handleJson(res);
}

export async function bulkMoveCards({
  inventory_ids,
  target_category,
  use_trend_as_listed_price = true,
  custom_listed_price = null,
  deck_id = null,
  deck_role = "",
}) {
  const res = await fetch(`${API_BASE}/inventory/bulk-move`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      inventory_ids,
      target_category,
      use_trend_as_listed_price,
      custom_listed_price,
      deck_id,
      deck_role,
    }),
  });
  return handleJson(res);
}

export async function bulkDeleteCards(inventory_ids) {
  const res = await fetch(`${API_BASE}/inventory/bulk-delete`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ inventory_ids }),
  });
  return handleJson(res);
}

export async function searchScryfallPrintings({ q, set_code = "", collector_number = "" }) {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (set_code) params.set("set_code", set_code);
  if (collector_number) params.set("collector_number", collector_number);
  const res = await fetch(`${API_BASE}/scryfall/search?${params.toString()}`);
  return handleJson(res);
}

export async function enrichInventoryViaScryfall() {
  const res = await fetch(`${API_BASE}/scryfall/enrich`, { method: "POST" });
  return handleJson(res);
}

export async function uploadCsvFile({
  file,
  target_category = "backlog",
  additive_quantity = false,
  enrich_with_scryfall = true,
}) {
  const form = new FormData();
  form.append("file", file);
  form.append("target_category", target_category);
  form.append("additive_quantity", String(additive_quantity));
  form.append("enrich_with_scryfall", String(enrich_with_scryfall));
  const res = await fetch(`${API_BASE}/import/csv`, {
    method: "POST",
    body: form,
  });
  return handleJson(res);
}

export async function loadSampleCsv() {
  const res = await fetch(`${API_BASE}/import/sample`, { method: "POST" });
  return handleJson(res);
}

export async function syncCardmarketPrices(force_download = false) {
  const res = await fetch(`${API_BASE}/prices/sync`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ force_download }),
  });
  return handleJson(res);
}

export async function fetchUnmatchedCards() {
  const res = await fetch(`${API_BASE}/unmatched`);
  return handleJson(res);
}

export async function searchCmCatalog(q, limit = 35) {
  const params = new URLSearchParams({ q, limit: String(limit) });
  const res = await fetch(`${API_BASE}/catalog/search?${params.toString()}`);
  return handleJson(res);
}

// AI Deck Builder & Deck Management API
export async function fetchAiProviders() {
  const res = await fetch(`${API_BASE}/ai/providers`);
  return handleJson(res);
}

export async function saveAiApiKeys(keys) {
  const res = await fetch(`${API_BASE}/ai/keys`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(keys),
  });
  return handleJson(res);
}

export async function seedSyntheticCommanderPool() {
  const res = await fetch(`${API_BASE}/ai/seed-synthetic`, { method: "POST" });
  return handleJson(res);
}

export async function generateAiDeckDraft(payload) {
  const res = await fetch(`${API_BASE}/decks/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleJson(res);
}

export async function fetchDecks(status = null) {
  const params = new URLSearchParams();
  if (status) params.set("status", status);
  const res = await fetch(`${API_BASE}/decks?${params.toString()}`);
  return handleJson(res);
}

export async function fetchDeckDetail(deckId) {
  const res = await fetch(`${API_BASE}/decks/${deckId}`);
  return handleJson(res);
}

export async function createManualDeck(payload) {
  const res = await fetch(`${API_BASE}/decks/manual`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleJson(res);
}

export async function updateDraftCard(draftCardId, payload) {
  const res = await fetch(`${API_BASE}/decks/draft-cards/${draftCardId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleJson(res);
}

export async function addCardToDraftDeck(deckId, payload) {
  const res = await fetch(`${API_BASE}/decks/${deckId}/draft-cards`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleJson(res);
}

export async function commitDraftDeck(deckId, customName = null) {
  const res = await fetch(`${API_BASE}/decks/${deckId}/commit`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ custom_name: customName }),
  });
  return handleJson(res);
}

export async function deleteOrDisbandDeck(deckId) {
  const res = await fetch(`${API_BASE}/decks/${deckId}`, {
    method: "DELETE",
  });
  return handleJson(res);
}
