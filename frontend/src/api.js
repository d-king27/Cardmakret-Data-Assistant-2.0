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

export async function fetchInventory({ category = "all", search = "" } = {}) {
  const params = new URLSearchParams();
  if (category && category !== "all") params.set("category", category);
  if (search && search.trim()) params.set("search", search.trim());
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

export async function moveSingleCard(id, { target_category, move_qty, listed_price_eur }) {
  const res = await fetch(`${API_BASE}/inventory/${id}/move`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ target_category, move_qty, listed_price_eur }),
  });
  return handleJson(res);
}

export async function bulkMoveCards({
  inventory_ids,
  target_category,
  use_trend_as_listed_price = true,
  custom_listed_price = null,
}) {
  const res = await fetch(`${API_BASE}/inventory/bulk-move`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      inventory_ids,
      target_category,
      use_trend_as_listed_price,
      custom_listed_price,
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
