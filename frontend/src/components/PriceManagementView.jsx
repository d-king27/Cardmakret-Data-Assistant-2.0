import React, { useState, useMemo } from "react";
import {
  Box,
  Card,
  CardContent,
  Typography,
  Stack,
  TextField,
  MenuItem,
  Chip,
  Button,
  Switch,
  FormControlLabel,
  Tooltip,
} from "@mui/material";
import { DataGrid } from "@mui/x-data-grid";
import AutoFixHighIcon from "@mui/icons-material/AutoFixHigh";
import StorefrontIcon from "@mui/icons-material/Storefront";
import Inventory2Icon from "@mui/icons-material/Inventory2";
import StyleIcon from "@mui/icons-material/Style";
import { updateCard, bulkMoveCards } from "../api";

const CATEGORY_META = {
  backlog: { label: "Core Backlog", color: "info" },
  listed: { label: "Listed in Cardmarket", color: "success" },
  in_decks: { label: "In Decks", color: "secondary" },
};

export default function PriceManagementView({
  metrics,
  allInventory,
  loading,
  onInventoryChanged,
  showNotice,
}) {
  const [searchQuery, setSearchQuery] = useState("");
  const [catFilter, setCatFilter] = useState("all");
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [repriceOnly, setRepriceOnly] = useState(false);
  const [selectionModel, setSelectionModel] = useState([]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const minP = minPrice !== "" && !Number.isNaN(Number(minPrice)) ? Number(minPrice) : null;
    const maxP = maxPrice !== "" && !Number.isNaN(Number(maxPrice)) ? Number(maxPrice) : null;

    return allInventory.filter((item) => {
      if (catFilter !== "all" && item.category !== catFilter) return false;
      if (q) {
        const hay = `${item.card_name} ${item.set_code} ${item.set_name}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      const refPrice =
        item.effective_trend_eur ?? item.listed_price_eur ?? item.purchase_price ?? 0;
      if (minP !== null && refPrice < minP) return false;
      if (maxP !== null && refPrice > maxP) return false;
      if (repriceOnly) {
        if (item.price_diff_pct == null || Math.abs(item.price_diff_pct) < 10.0) {
          return false;
        }
      }
      return true;
    });
  }, [allInventory, catFilter, searchQuery, minPrice, maxPrice, repriceOnly]);

  const applyPricePreset = (minVal, maxVal) => {
    setMinPrice(minVal);
    setMaxPrice(maxVal);
  };

  const handleProcessRowUpdate = async (newRow) => {
    const parsedListed =
      newRow.listed_price_eur === "" || newRow.listed_price_eur == null
        ? null
        : Number(newRow.listed_price_eur);

    await updateCard(newRow.id, {
      listed_price_eur: parsedListed,
      clear_listed_price: parsedListed === null,
    });
    showNotice(`Updated listed price for ${newRow.card_name}`, "success");
    onInventoryChanged();
    return newRow;
  };

  const handleSyncSelectedToTrend = async () => {
    if (!selectionModel.length) return;
    try {
      const res = await bulkMoveCards({
        inventory_ids: selectionModel.map(Number),
        target_category: "listed",
        use_trend_as_listed_price: true,
      });
      showNotice(
        `Set ${res.moved} card(s) to Listed at their Cardmarket Trend price!`,
        "success"
      );
      setSelectionModel([]);
      onInventoryChanged();
    } catch (err) {
      showNotice(`Failed to update prices: ${err.message}`, "error");
    }
  };

  const columns = useMemo(
    () => [
      {
        field: "image_url",
        headerName: "Art",
        width: 56,
        sortable: false,
        filterable: false,
        renderCell: (params) =>
          params.value ? (
            <Tooltip
              placement="right"
              title={
                <Box
                  component="img"
                  src={params.value}
                  alt={params.row.card_name}
                  sx={{ width: 210, borderRadius: 2 }}
                />
              }
            >
              <Box
                component="img"
                src={params.value}
                alt={params.row.card_name}
                sx={{ width: 32, height: 44, objectFit: "cover", borderRadius: 1, my: 0.5 }}
              />
            </Tooltip>
          ) : (
            "—"
          ),
      },
      {
        field: "card_name",
        headerName: "Card Name",
        flex: 1.4,
        minWidth: 190,
        renderCell: (params) => (
          <Box sx={{ py: 0.5 }}>
            <Typography variant="body2" fontWeight={600} noWrap>
              {params.value}
            </Typography>
            <Typography variant="caption" color="text.secondary" noWrap sx={{ display: "block" }}>
              {params.row.set_name || params.row.set_code} ({params.row.set_code} #
              {params.row.collector_number})
            </Typography>
          </Box>
        ),
      },
      {
        field: "condition",
        headerName: "Cond",
        width: 75,
      },
      {
        field: "is_foil",
        headerName: "Finish",
        width: 82,
        renderCell: (params) =>
          params.value ? (
            <Chip size="small" color="warning" label="Foil" />
          ) : (
            <Typography variant="caption" color="text.secondary">
              Normal
            </Typography>
          ),
      },
      {
        field: "quantity",
        headerName: "Qty",
        width: 68,
        type: "number",
      },
      {
        field: "category",
        headerName: "Category",
        width: 155,
        renderCell: (params) => {
          const meta = CATEGORY_META[params.value] || CATEGORY_META.backlog;
          return <Chip size="small" color={meta.color} variant="outlined" label={meta.label} />;
        },
      },
      {
        field: "listed_price_eur",
        headerName: "Your Listed (€)",
        width: 125,
        type: "number",
        editable: true,
        renderCell: (params) =>
          params.value != null ? (
            <Typography variant="body2" fontWeight={700} color="success.main">
              €{Number(params.value).toFixed(2)}
            </Typography>
          ) : (
            <Typography variant="caption" color="text.disabled">
              Double-click
            </Typography>
          ),
      },
      {
        field: "effective_trend_eur",
        headerName: "CM Trend (€)",
        width: 115,
        type: "number",
        renderCell: (params) =>
          params.value != null ? (
            <Typography variant="body2" fontWeight={700}>
              €{Number(params.value).toFixed(2)}
            </Typography>
          ) : (
            "—"
          ),
      },
      {
        field: "effective_low_eur",
        headerName: "CM Low (€)",
        width: 105,
        type: "number",
        renderCell: (params) =>
          params.value != null ? (
            <Typography variant="body2" color="text.secondary">
              €{Number(params.value).toFixed(2)}
            </Typography>
          ) : (
            "—"
          ),
      },
      {
        field: "avg7_eur",
        headerName: "7d Avg (€)",
        width: 105,
        type: "number",
        renderCell: (params) =>
          params.value != null ? (
            <Typography variant="body2" color="text.secondary">
              €{Number(params.value).toFixed(2)}
            </Typography>
          ) : (
            "—"
          ),
      },
      {
        field: "total_trend_eur",
        headerName: "Stack Value",
        width: 110,
        type: "number",
        renderCell: (params) =>
          params.value != null ? (
            <Typography variant="body2" fontWeight={600} color="primary.main">
              €{Number(params.value).toFixed(2)}
            </Typography>
          ) : (
            "—"
          ),
      },
      {
        field: "price_diff_pct",
        headerName: "% Diff",
        width: 100,
        type: "number",
        renderCell: (params) => {
          if (params.value == null) {
            return (
              <Typography variant="caption" color="text.disabled">
                —
              </Typography>
            );
          }
          const val = Number(params.value);
          const color = Math.abs(val) >= 10 ? "warning" : "success";
          return (
            <Chip
              size="small"
              color={color}
              label={`${val >= 0 ? "+" : ""}${val.toFixed(1)}%`}
            />
          );
        },
      },
    ],
    []
  );

  const catMetrics = metrics?.categories || {
    backlog: { cards: 0, unique: 0, trend_eur: 0, listed_eur: 0 },
    listed: { cards: 0, unique: 0, trend_eur: 0, listed_eur: 0 },
    in_decks: { cards: 0, unique: 0, trend_eur: 0, listed_eur: 0 },
  };

  return (
    <Stack spacing={2.5}>
      {/* Top 4 Price KPI Cards (Exclusively in Price Management Tab) */}
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: {
            xs: "1fr",
            sm: "repeat(2, 1fr)",
            lg: "repeat(4, 1fr)",
          },
          gap: 2,
        }}
      >
        <Card
          sx={{
            cursor: "pointer",
            borderColor: catFilter === "all" ? "primary.main" : "rgba(148, 163, 184, 0.16)",
          }}
          onClick={() => setCatFilter("all")}
        >
          <CardContent sx={{ p: 2, "&:last-child": { pb: 2 } }}>
            <Typography variant="subtitle2" color="text.secondary">
              Total Collection Value
            </Typography>
            <Typography variant="h5" sx={{ my: 0.4 }}>
              €{(metrics?.total_trend_eur ?? 0).toFixed(2)}
            </Typography>
            <Typography variant="caption" color="primary.main" fontWeight={600}>
              {metrics?.total_cards ?? 0} cards ({metrics?.total_unique ?? 0} stacks)
            </Typography>
          </CardContent>
        </Card>

        <Card
          sx={{
            cursor: "pointer",
            borderColor: catFilter === "backlog" ? "info.main" : "rgba(148, 163, 184, 0.16)",
          }}
          onClick={() => setCatFilter("backlog")}
        >
          <CardContent sx={{ p: 2, "&:last-child": { pb: 2 } }}>
            <Stack direction="row" justifyContent="space-between" alignItems="center">
              <Typography variant="subtitle2" color="info.main">
                Core Backlog Value
              </Typography>
              <Inventory2Icon fontSize="small" color="info" />
            </Stack>
            <Typography variant="h5" sx={{ my: 0.4 }}>
              €{(catMetrics.backlog.trend_eur ?? 0).toFixed(2)}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {catMetrics.backlog.cards} cards ({catMetrics.backlog.unique} stacks)
            </Typography>
          </CardContent>
        </Card>

        <Card
          sx={{
            cursor: "pointer",
            borderColor: catFilter === "listed" ? "success.main" : "rgba(148, 163, 184, 0.16)",
          }}
          onClick={() => setCatFilter("listed")}
        >
          <CardContent sx={{ p: 2, "&:last-child": { pb: 2 } }}>
            <Stack direction="row" justifyContent="space-between" alignItems="center">
              <Typography variant="subtitle2" color="success.main">
                Listed in Cardmarket
              </Typography>
              <StorefrontIcon fontSize="small" color="success" />
            </Stack>
            <Typography variant="h5" sx={{ my: 0.4 }}>
              €{(catMetrics.listed.listed_eur ?? 0).toFixed(2)}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {catMetrics.listed.cards} cards (Trend €{(catMetrics.listed.trend_eur ?? 0).toFixed(2)})
            </Typography>
          </CardContent>
        </Card>

        <Card
          sx={{
            cursor: "pointer",
            borderColor: catFilter === "in_decks" ? "secondary.main" : "rgba(148, 163, 184, 0.16)",
          }}
          onClick={() => setCatFilter("in_decks")}
        >
          <CardContent sx={{ p: 2, "&:last-child": { pb: 2 } }}>
            <Stack direction="row" justifyContent="space-between" alignItems="center">
              <Typography variant="subtitle2" color="secondary.main">
                In Decks Value
              </Typography>
              <StyleIcon fontSize="small" color="secondary" />
            </Stack>
            <Typography variant="h5" sx={{ my: 0.4 }}>
              €{(catMetrics.in_decks.trend_eur ?? 0).toFixed(2)}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {catMetrics.in_decks.cards} cards across {metrics?.active_decks_count ?? 0} deck(s)
            </Typography>
          </CardContent>
        </Card>
      </Box>

      <Card>
        <CardContent sx={{ p: 2.5 }}>
        <Stack
          direction={{ xs: "column", md: "row" }}
          justifyContent="space-between"
          alignItems={{ xs: "flex-start", md: "center" }}
          spacing={2}
          sx={{ mb: 2.5 }}
        >
          <Box>
            <Typography variant="h6">Price Management</Typography>
            <Typography variant="body2" color="text.secondary">
              Filter your cards by Cardmarket value, spot listings that deviate by &gt;10% from
              CM Trend, or double-click <strong>Your Listed (€)</strong> to update prices inline.
            </Typography>
          </Box>

          {selectionModel.length > 0 && (
            <Button
              variant="contained"
              color="success"
              startIcon={<StorefrontIcon />}
              onClick={handleSyncSelectedToTrend}
            >
              List Selected ({selectionModel.length}) at CM Trend Price
            </Button>
          )}
        </Stack>

        {/* Price & Category Filter Bar */}
        <Stack
          direction={{ xs: "column", lg: "row" }}
          spacing={1.5}
          alignItems={{ xs: "stretch", lg: "center" }}
          sx={{
            mb: 2,
            p: 1.5,
            borderRadius: 2,
            bgcolor: "rgba(15, 23, 42, 0.55)",
            border: "1px solid rgba(148, 163, 184, 0.14)",
          }}
        >
          <TextField
            size="small"
            placeholder="Search card name or set..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            sx={{ flexGrow: 1, minWidth: 200 }}
          />

          <TextField
            select
            size="small"
            label="Category"
            value={catFilter}
            onChange={(e) => setCatFilter(e.target.value)}
            sx={{ minWidth: 165 }}
          >
            <MenuItem value="all">All Categories</MenuItem>
            <MenuItem value="backlog">Core Backlog</MenuItem>
            <MenuItem value="listed">Listed in Cardmarket</MenuItem>
            <MenuItem value="in_decks">In Decks</MenuItem>
          </TextField>

          <TextField
            type="number"
            size="small"
            label="Min (€)"
            value={minPrice}
            onChange={(e) => setMinPrice(e.target.value)}
            inputProps={{ min: 0, step: 0.5 }}
            sx={{ width: 105 }}
          />
          <TextField
            type="number"
            size="small"
            label="Max (€)"
            value={maxPrice}
            onChange={(e) => setMaxPrice(e.target.value)}
            inputProps={{ min: 0, step: 0.5 }}
            sx={{ width: 105 }}
          />

          <Stack direction="row" spacing={0.8} alignItems="center" flexWrap="wrap" useFlexGap>
            <Chip
              size="small"
              label="All"
              color={minPrice === "" && maxPrice === "" ? "primary" : "default"}
              variant={minPrice === "" && maxPrice === "" ? "filled" : "outlined"}
              onClick={() => applyPricePreset("", "")}
            />
            <Chip
              size="small"
              label="≥ €1"
              color={minPrice === "1" && maxPrice === "" ? "primary" : "default"}
              variant={minPrice === "1" && maxPrice === "" ? "filled" : "outlined"}
              onClick={() => applyPricePreset("1", "")}
            />
            <Chip
              size="small"
              label="≥ €5"
              color={minPrice === "5" && maxPrice === "" ? "primary" : "default"}
              variant={minPrice === "5" && maxPrice === "" ? "filled" : "outlined"}
              onClick={() => applyPricePreset("5", "")}
            />
            <Chip
              size="small"
              label="< €1 Bulk"
              color={minPrice === "" && maxPrice === "1" ? "primary" : "default"}
              variant={minPrice === "" && maxPrice === "1" ? "filled" : "outlined"}
              onClick={() => applyPricePreset("", "1")}
            />
          </Stack>

          <FormControlLabel
            control={
              <Switch
                size="small"
                checked={repriceOnly}
                onChange={(e) => setRepriceOnly(e.target.checked)}
                color="warning"
              />
            }
            label={<Typography variant="caption">&gt;10% Diff</Typography>}
          />
        </Stack>

        <DataGrid
          rows={filteredItems}
          columns={columns}
          loading={loading}
          checkboxSelection
          disableRowSelectionOnClick
          rowHeight={54}
          autoHeight
          pageSizeOptions={[15, 25, 50, 100]}
          initialState={{
            pagination: { paginationModel: { pageSize: 25, page: 0 } },
          }}
          rowSelectionModel={selectionModel}
          onRowSelectionModelChange={(newSel) => setSelectionModel(newSel)}
          processRowUpdate={handleProcessRowUpdate}
          onProcessRowUpdateError={(err) => showNotice(`Update error: ${err.message}`, "error")}
          sx={{
            border: "1px solid rgba(148, 163, 184, 0.16)",
            "& .MuiDataGrid-columnHeaders": {
              bgcolor: "rgba(15, 23, 42, 0.8)",
            },
          }}
        />
        </CardContent>
      </Card>
    </Stack>
  );
}
