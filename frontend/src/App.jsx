import React, { useState, useEffect, useMemo, useCallback } from "react";
import {
  Box,
  Drawer,
  AppBar,
  Toolbar,
  Typography,
  Card,
  CardContent,
  Stack,
  Button,
  Tabs,
  Tab,
  TextField,
  MenuItem,
  Chip,
  Switch,
  FormControlLabel,
  ToggleButton,
  ToggleButtonGroup,
  Snackbar,
  Alert,
  CircularProgress,
  Divider,
  Tooltip,
  IconButton,
  Badge,
} from "@mui/material";
import { DataGrid } from "@mui/x-data-grid";
import SyncIcon from "@mui/icons-material/Sync";
import AutoFixHighIcon from "@mui/icons-material/AutoFixHigh";
import DownloadIcon from "@mui/icons-material/Download";
import PlaylistAddIcon from "@mui/icons-material/PlaylistAdd";
import TableRowsIcon from "@mui/icons-material/TableRows";
import GridViewIcon from "@mui/icons-material/GridView";
import Inventory2Icon from "@mui/icons-material/Inventory2";
import StorefrontIcon from "@mui/icons-material/Storefront";
import StyleIcon from "@mui/icons-material/Style";
import CallSplitIcon from "@mui/icons-material/CallSplit";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import AddCircleOutlineIcon from "@mui/icons-material/AddCircleOutline";
import LinkOffIcon from "@mui/icons-material/LinkOff";

import {
  fetchMetrics,
  fetchInventory,
  updateCard,
  moveSingleCard,
  bulkMoveCards,
  bulkDeleteCards,
  syncCardmarketPrices,
  enrichInventoryViaScryfall,
  loadSampleCsv,
} from "./api";
import SplitMoveDialog from "./components/SplitMoveDialog";
import AddCardsView from "./components/AddCardsView";
import UnmatchedCatalogView from "./components/UnmatchedCatalogView";

const DRAWER_WIDTH = 285;
const CONDITIONS = ["NM", "MT", "EX", "GD", "LP", "PL", "PO"];
const LANGUAGES = ["EN", "DE", "FR", "IT", "ES", "PT", "JA", "KO", "RU", "ZHS", "ZHT"];
const CATEGORY_META = {
  backlog: { label: "Core Backlog", color: "info" },
  listed: { label: "Listed in Cardmarket", color: "success" },
  in_decks: { label: "In Decks", color: "secondary" },
};

export default function App() {
  const [mainTab, setMainTab] = useState(0);
  const [categoryTab, setCategoryTab] = useState("backlog");
  const [viewMode, setViewMode] = useState("table");

  // Filters
  const [searchQuery, setSearchQuery] = useState("");
  const [foilFilter, setFoilFilter] = useState("all");
  const [condFilter, setCondFilter] = useState("all");
  const [repriceOnly, setRepriceOnly] = useState(false);

  // Data
  const [metrics, setMetrics] = useState(null);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [selectionModel, setSelectionModel] = useState([]);

  // Sidebar operations
  const [forceS3Download, setForceS3Download] = useState(false);
  const [syncingPrices, setSyncingPrices] = useState(false);
  const [enrichingScryfall, setEnrichingScryfall] = useState(false);
  const [loadingSample, setLoadingSample] = useState(false);

  // Split / Move dialog
  const [splitCard, setSplitCard] = useState(null);

  // Snackbar notification
  const [notice, setNotice] = useState({ open: false, message: "", severity: "info" });

  const showNotice = useCallback((message, severity = "info") => {
    setNotice({ open: true, message, severity });
  }, []);

  const refreshData = useCallback(async () => {
    setLoading(true);
    try {
      const [m, inv] = await Promise.all([
        fetchMetrics(),
        fetchInventory({ category: categoryTab, search: searchQuery }),
      ]);
      setMetrics(m);
      setItems(inv);
    } catch (err) {
      showNotice(`Failed to load data: ${err.message}`, "error");
    } finally {
      setLoading(false);
    }
  }, [categoryTab, searchQuery, showNotice]);

  useEffect(() => {
    refreshData();
  }, [refreshData]);

  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      if (foilFilter === "foil" && !item.is_foil) return false;
      if (foilFilter === "nonfoil" && item.is_foil) return false;
      if (condFilter !== "all" && item.condition !== condFilter) return false;
      if (repriceOnly) {
        if (item.price_diff_pct == null || Math.abs(item.price_diff_pct) < 10.0) {
          return false;
        }
      }
      return true;
    });
  }, [items, foilFilter, condFilter, repriceOnly]);

  // Sidebar handlers
  const handleSyncPrices = async () => {
    setSyncingPrices(true);
    try {
      const res = await syncCardmarketPrices(forceS3Download);
      showNotice(
        `Synced ${res.catalog_count.toLocaleString()} Cardmarket products! Matched ${res.total_matched}/${res.total_inventory} inventory rows.`,
        "success"
      );
      await refreshData();
    } catch (err) {
      showNotice(`Cardmarket price sync failed: ${err.message}`, "error");
    } finally {
      setSyncingPrices(false);
    }
  };

  const handleEnrichScryfall = async () => {
    setEnrichingScryfall(true);
    try {
      const res = await enrichInventoryViaScryfall();
      showNotice(
        `Scryfall checked ${res.checked} cards and enriched ${res.enriched} with artwork & Cardmarket IDs!`,
        "success"
      );
      await refreshData();
    } catch (err) {
      showNotice(`Scryfall enrichment failed: ${err.message}`, "error");
    } finally {
      setEnrichingScryfall(false);
    }
  };

  const handleLoadSample = async () => {
    setLoadingSample(true);
    try {
      const res = await loadSampleCsv();
      showNotice(
        `Loaded ${res.total_rows} sample cards (${res.inserted} inserted, ${res.updated} updated, ${res.enriched} enriched)!`,
        "success"
      );
      await refreshData();
    } catch (err) {
      showNotice(`Sample import failed: ${err.message}`, "error");
    } finally {
      setLoadingSample(false);
    }
  };

  // Bulk category actions
  const handleBulkMove = async (targetCategory) => {
    if (!selectionModel.length) return;
    try {
      const res = await bulkMoveCards({
        inventory_ids: selectionModel.map(Number),
        target_category: targetCategory,
        use_trend_as_listed_price: true,
      });
      showNotice(
        `Moved ${res.moved} card stack(s) to ${CATEGORY_META[targetCategory]?.label}!`,
        "success"
      );
      setSelectionModel([]);
      await refreshData();
    } catch (err) {
      showNotice(`Bulk move failed: ${err.message}`, "error");
    }
  };

  const handleBulkDelete = async () => {
    if (!selectionModel.length) return;
    try {
      const res = await bulkDeleteCards(selectionModel.map(Number));
      showNotice(`Deleted ${res.deleted} card stack(s).`, "info");
      setSelectionModel([]);
      await refreshData();
    } catch (err) {
      showNotice(`Delete failed: ${err.message}`, "error");
    }
  };

  const handleSplitMoveConfirm = async (id, payload) => {
    try {
      await moveSingleCard(id, payload);
      showNotice(
        `Moved ${payload.move_qty} copy/copies to ${CATEGORY_META[payload.target_category]?.label}!`,
        "success"
      );
      await refreshData();
    } catch (err) {
      showNotice(`Move failed: ${err.message}`, "error");
    }
  };

  // Inline DataGrid row update handler
  const handleProcessRowUpdate = async (newRow, oldRow) => {
    const parsedListed =
      newRow.listed_price_eur === "" || newRow.listed_price_eur == null
        ? null
        : Number(newRow.listed_price_eur);

    await updateCard(newRow.id, {
      quantity: Math.max(1, Number(newRow.quantity) || 1),
      condition: newRow.condition,
      language: newRow.language,
      is_foil: Boolean(newRow.is_foil),
      listed_price_eur: parsedListed,
      clear_listed_price: parsedListed === null,
      notes: newRow.notes || "",
      category: newRow.category !== oldRow.category ? newRow.category : undefined,
    });

    showNotice(`Saved changes to ${newRow.card_name}`, "success");
    refreshData();
    return newRow;
  };

  const columns = useMemo(
    () => [
      {
        field: "image_url",
        headerName: "Art",
        width: 58,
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
                  sx={{ width: 220, borderRadius: 2, display: "block" }}
                />
              }
            >
              <Box
                component="img"
                src={params.value}
                alt={params.row.card_name}
                sx={{
                  width: 34,
                  height: 46,
                  objectFit: "cover",
                  borderRadius: 1,
                  my: 0.5,
                  border: "1px solid rgba(148,163,184,0.25)",
                }}
              />
            </Tooltip>
          ) : (
            <Typography variant="caption" color="text.disabled">
              —
            </Typography>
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
              {params.row.set_name || params.row.set_code}
            </Typography>
          </Box>
        ),
      },
      {
        field: "set_code",
        headerName: "Set",
        width: 100,
        renderCell: (params) => (
          <Chip
            size="small"
            variant="outlined"
            label={`${params.value || "?"} #${params.row.collector_number || ""}`}
          />
        ),
      },
      {
        field: "condition",
        headerName: "Cond",
        width: 82,
        editable: true,
        type: "singleSelect",
        valueOptions: CONDITIONS,
      },
      {
        field: "language",
        headerName: "Lang",
        width: 78,
        editable: true,
        type: "singleSelect",
        valueOptions: LANGUAGES,
      },
      {
        field: "is_foil",
        headerName: "Foil",
        width: 75,
        editable: true,
        type: "boolean",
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
        width: 75,
        type: "number",
        editable: true,
      },
      {
        field: "category",
        headerName: "Category",
        width: 170,
        editable: true,
        type: "singleSelect",
        valueOptions: [
          { value: "backlog", label: "Core Backlog" },
          { value: "listed", label: "Listed in Cardmarket" },
          { value: "in_decks", label: "In Decks" },
        ],
        renderCell: (params) => {
          const meta = CATEGORY_META[params.value] || CATEGORY_META.backlog;
          return <Chip size="small" color={meta.color} variant="outlined" label={meta.label} />;
        },
      },
      {
        field: "listed_price_eur",
        headerName: "Listed (€)",
        width: 105,
        type: "number",
        editable: true,
        renderCell: (params) =>
          params.value != null ? (
            <Typography variant="body2" fontWeight={600} color="success.main">
              €{Number(params.value).toFixed(2)}
            </Typography>
          ) : (
            <Typography variant="caption" color="text.disabled">
              —
            </Typography>
          ),
      },
      {
        field: "effective_trend_eur",
        headerName: "CM Trend",
        width: 105,
        type: "number",
        renderCell: (params) =>
          params.value != null ? (
            <Typography variant="body2" fontWeight={600}>
              €{Number(params.value).toFixed(2)}
            </Typography>
          ) : (
            <Typography variant="caption" color="text.disabled">
              —
            </Typography>
          ),
      },
      {
        field: "effective_low_eur",
        headerName: "CM Low",
        width: 95,
        type: "number",
        renderCell: (params) =>
          params.value != null ? (
            <Typography variant="body2" color="text.secondary">
              €{Number(params.value).toFixed(2)}
            </Typography>
          ) : (
            <Typography variant="caption" color="text.disabled">
              —
            </Typography>
          ),
      },
      {
        field: "price_diff_pct",
        headerName: "% Diff",
        width: 98,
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
      {
        field: "notes",
        headerName: "Notes",
        flex: 0.9,
        minWidth: 130,
        editable: true,
      },
      {
        field: "actions",
        headerName: "Move / Split",
        width: 115,
        sortable: false,
        filterable: false,
        renderCell: (params) => (
          <Button
            size="small"
            variant="outlined"
            startIcon={<CallSplitIcon fontSize="small" />}
            onClick={() => setSplitCard(params.row)}
          >
            Move
          </Button>
        ),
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
    <Box sx={{ display: "flex", minHeight: "100vh", bgcolor: "background.default" }}>
      {/* Top AppBar */}
      <AppBar
        position="fixed"
        elevation={0}
        sx={{
          width: { md: `calc(100% - ${DRAWER_WIDTH}px)` },
          ml: { md: `${DRAWER_WIDTH}px` },
          bgcolor: "rgba(17, 24, 39, 0.88)",
          backdropFilter: "blur(10px)",
          borderBottom: "1px solid rgba(148, 163, 184, 0.16)",
        }}
      >
        <Toolbar sx={{ justifyContent: "space-between" }}>
          <Tabs
            value={mainTab}
            onChange={(_, v) => setMainTab(v)}
            textColor="primary"
            indicatorColor="primary"
          >
            <Tab icon={<Inventory2Icon fontSize="small" />} iconPosition="start" label="Collection & Categories" />
            <Tab icon={<AddCircleOutlineIcon fontSize="small" />} iconPosition="start" label="Add Cards (Scryfall & CSV)" />
            <Tab
              icon={
                <Badge
                  color="warning"
                  badgeContent={metrics?.unmatched_count || 0}
                  max={999}
                >
                  <LinkOffIcon fontSize="small" />
                </Badge>
              }
              iconPosition="start"
              label="Unmatched & Catalog"
            />
          </Tabs>

          <Typography variant="caption" color="text.secondary" sx={{ display: { xs: "none", lg: "block" } }}>
            Double-click any table cell (Qty, Cond, Category, Listed €, Notes) to edit inline
          </Typography>
        </Toolbar>
      </AppBar>

      {/* Left Permanent Drawer Sidebar */}
      <Drawer
        variant="permanent"
        sx={{
          width: DRAWER_WIDTH,
          flexShrink: 0,
          display: { xs: "none", md: "block" },
          "& .MuiDrawer-paper": {
            width: DRAWER_WIDTH,
            boxSizing: "border-box",
            bgcolor: "#0f172a",
            borderRight: "1px solid rgba(148, 163, 184, 0.16)",
            p: 2.5,
          },
        }}
      >
        <Stack spacing={2.5} sx={{ height: "100%" }}>
          <Box>
            <Typography variant="h6" color="primary.main" fontWeight={800}>
              CM Assistant 2.0
            </Typography>
            <Typography variant="caption" color="text.secondary">
              Local MTG Inventory & Cardmarket Sync
            </Typography>
          </Box>

          <Divider />

          {/* Price Sync Box */}
          <Box>
            <Typography variant="subtitle2" color="text.secondary" gutterBottom>
              Cardmarket Price Sync
            </Typography>
            {metrics?.cm_catalog_count > 0 ? (
              <Alert severity="success" variant="outlined" sx={{ mb: 1.5, py: 0.5 }}>
                <Typography variant="caption" display="block" fontWeight={600}>
                  {metrics.cm_catalog_count.toLocaleString()} CM products loaded
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  Synced: {metrics.last_price_sync}
                </Typography>
              </Alert>
            ) : (
              <Alert severity="warning" variant="outlined" sx={{ mb: 1.5, py: 0.5 }}>
                <Typography variant="caption">
                  No Cardmarket price catalog synced yet.
                </Typography>
              </Alert>
            )}

            <FormControlLabel
              control={
                <Switch
                  size="small"
                  checked={forceS3Download}
                  onChange={(e) => setForceS3Download(e.target.checked)}
                />
              }
              label={<Typography variant="caption">Force fresh S3 download</Typography>}
              sx={{ mb: 1 }}
            />

            <Stack spacing={1.2}>
              <Button
                variant="contained"
                fullWidth
                startIcon={
                  syncingPrices ? <CircularProgress size={16} color="inherit" /> : <SyncIcon />
                }
                disabled={syncingPrices}
                onClick={handleSyncPrices}
              >
                {syncingPrices ? "Syncing S3 JSONs..." : "Sync Cardmarket Prices"}
              </Button>

              <Button
                variant="outlined"
                fullWidth
                startIcon={
                  enrichingScryfall ? (
                    <CircularProgress size={16} color="inherit" />
                  ) : (
                    <AutoFixHighIcon />
                  )
                }
                disabled={enrichingScryfall}
                onClick={handleEnrichScryfall}
              >
                {enrichingScryfall ? "Enriching..." : "Enrich Art & IDs (Scryfall)"}
              </Button>
            </Stack>
          </Box>

          <Divider />

          {/* Quick Sample Data */}
          <Box>
            <Typography variant="subtitle2" color="text.secondary" gutterBottom>
              Quick Test Data
            </Typography>
            <Button
              variant="outlined"
              color="secondary"
              fullWidth
              startIcon={
                loadingSample ? <CircularProgress size={16} color="inherit" /> : <PlaylistAddIcon />
              }
              disabled={loadingSample}
              onClick={handleLoadSample}
            >
              Load 14-Card Sample CSV
            </Button>
          </Box>

          <Box sx={{ flexGrow: 1 }} />

          <Divider />

          {/* DB Backup */}
          <Box>
            <Typography variant="subtitle2" color="text.secondary" gutterBottom>
              Database Backup
            </Typography>
            <Button
              variant="outlined"
              color="inherit"
              fullWidth
              startIcon={<DownloadIcon />}
              component="a"
              href="/api/backup"
              download="inventory_backup.db"
            >
              Download inventory.db
            </Button>
          </Box>
        </Stack>
      </Drawer>

      {/* Main Content Area */}
      <Box
        component="main"
        sx={{
          flexGrow: 1,
          p: 3,
          mt: 8,
          width: { md: `calc(100% - ${DRAWER_WIDTH}px)` },
        }}
      >
        {/* Top 4 Normalized Material UI KPI Cards */}
        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: {
              xs: "1fr",
              sm: "repeat(2, 1fr)",
              lg: "repeat(4, 1fr)",
            },
            gap: 2.2,
            mb: 3,
          }}
        >
          <Card>
            <CardContent sx={{ p: 2.2, "&:last-child": { pb: 2.2 } }}>
              <Typography variant="subtitle2" color="text.secondary">
                Total Collection
              </Typography>
              <Typography variant="h5" sx={{ my: 0.5 }}>
                €{(metrics?.total_trend_eur ?? 0).toFixed(2)}
              </Typography>
              <Typography variant="caption" color="primary.main" fontWeight={600}>
                {metrics?.total_cards ?? 0} cards ({metrics?.total_unique ?? 0} unique stacks)
              </Typography>
            </CardContent>
          </Card>

          <Card
            sx={{
              borderColor:
                categoryTab === "backlog" ? "primary.main" : "rgba(148, 163, 184, 0.16)",
              cursor: "pointer",
            }}
            onClick={() => {
              setMainTab(0);
              setCategoryTab("backlog");
            }}
          >
            <CardContent sx={{ p: 2.2, "&:last-child": { pb: 2.2 } }}>
              <Stack direction="row" justifyContent="space-between" alignItems="center">
                <Typography variant="subtitle2" color="info.main">
                  Core Backlog
                </Typography>
                <Inventory2Icon fontSize="small" color="info" />
              </Stack>
              <Typography variant="h5" sx={{ my: 0.5 }}>
                €{(catMetrics.backlog.trend_eur ?? 0).toFixed(2)}
              </Typography>
              <Typography variant="caption" color="text.secondary">
                {catMetrics.backlog.cards} cards ({catMetrics.backlog.unique} stacks) ready to sort
              </Typography>
            </CardContent>
          </Card>

          <Card
            sx={{
              borderColor:
                categoryTab === "listed" ? "success.main" : "rgba(148, 163, 184, 0.16)",
              cursor: "pointer",
            }}
            onClick={() => {
              setMainTab(0);
              setCategoryTab("listed");
            }}
          >
            <CardContent sx={{ p: 2.2, "&:last-child": { pb: 2.2 } }}>
              <Stack direction="row" justifyContent="space-between" alignItems="center">
                <Typography variant="subtitle2" color="success.main">
                  Listed in Cardmarket
                </Typography>
                <StorefrontIcon fontSize="small" color="success" />
              </Stack>
              <Stack direction="row" spacing={1} alignItems="baseline" sx={{ my: 0.5 }}>
                <Typography variant="h5">
                  €{(catMetrics.listed.listed_eur ?? 0).toFixed(2)}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  (Trend €{(catMetrics.listed.trend_eur ?? 0).toFixed(2)})
                </Typography>
              </Stack>
              <Typography variant="caption" color="text.secondary">
                {catMetrics.listed.cards} cards ({catMetrics.listed.unique} active listings)
              </Typography>
            </CardContent>
          </Card>

          <Card
            sx={{
              borderColor:
                categoryTab === "in_decks" ? "secondary.main" : "rgba(148, 163, 184, 0.16)",
              cursor: "pointer",
            }}
            onClick={() => {
              setMainTab(0);
              setCategoryTab("in_decks");
            }}
          >
            <CardContent sx={{ p: 2.2, "&:last-child": { pb: 2.2 } }}>
              <Stack direction="row" justifyContent="space-between" alignItems="center">
                <Typography variant="subtitle2" color="secondary.main">
                  In Decks
                </Typography>
                <StyleIcon fontSize="small" color="secondary" />
              </Stack>
              <Typography variant="h5" sx={{ my: 0.5 }}>
                €{(catMetrics.in_decks.trend_eur ?? 0).toFixed(2)}
              </Typography>
              <Typography variant="caption" color="text.secondary">
                {catMetrics.in_decks.cards} cards ({catMetrics.in_decks.unique} stacks) in personal decks
              </Typography>
            </CardContent>
          </Card>
        </Box>

        {/* Tab 0: Collection & Categories */}
        {mainTab === 0 && (
          <Card>
            <CardContent sx={{ p: 2.5 }}>
              {/* Category Selector Tabs + View Toggle */}
              <Stack
                direction={{ xs: "column", md: "row" }}
                justifyContent="space-between"
                alignItems={{ xs: "stretch", md: "center" }}
                spacing={2}
                sx={{ mb: 2.5, borderBottom: "1px solid rgba(148,163,184,0.16)", pb: 1.5 }}
              >
                <Tabs
                  value={categoryTab}
                  onChange={(_, v) => {
                    setCategoryTab(v);
                    setSelectionModel([]);
                  }}
                  textColor="primary"
                  indicatorColor="primary"
                >
                  <Tab
                    value="backlog"
                    label={`Core Backlog (${catMetrics.backlog.cards})`}
                  />
                  <Tab
                    value="listed"
                    label={`Listed in Cardmarket (${catMetrics.listed.cards})`}
                  />
                  <Tab
                    value="in_decks"
                    label={`In Decks (${catMetrics.in_decks.cards})`}
                  />
                  <Tab
                    value="all"
                    label={`All Cards (${metrics?.total_cards ?? 0})`}
                  />
                </Tabs>

                <ToggleButtonGroup
                  size="small"
                  value={viewMode}
                  exclusive
                  onChange={(_, val) => val && setViewMode(val)}
                >
                  <ToggleButton value="table">
                    <TableRowsIcon fontSize="small" sx={{ mr: 0.7 }} />
                    Table
                  </ToggleButton>
                  <ToggleButton value="grid">
                    <GridViewIcon fontSize="small" sx={{ mr: 0.7 }} />
                    Card Grid
                  </ToggleButton>
                </ToggleButtonGroup>
              </Stack>

              {/* Filter & Bulk Action Toolbar */}
              <Stack
                direction={{ xs: "column", lg: "row" }}
                spacing={1.5}
                justifyContent="space-between"
                alignItems={{ xs: "stretch", lg: "center" }}
                sx={{ mb: 2 }}
              >
                <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} sx={{ flexGrow: 1 }}>
                  <TextField
                    size="small"
                    placeholder="Filter by card name, set code (e.g. FDN, STX), set name, notes..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    sx={{ minWidth: { sm: 320 } }}
                  />
                  <TextField
                    select
                    size="small"
                    label="Finish"
                    value={foilFilter}
                    onChange={(e) => setFoilFilter(e.target.value)}
                    sx={{ minWidth: 140 }}
                  >
                    <MenuItem value="all">All Finishes</MenuItem>
                    <MenuItem value="nonfoil">Non-Foil Only</MenuItem>
                    <MenuItem value="foil">Foil Only</MenuItem>
                  </TextField>
                  <TextField
                    select
                    size="small"
                    label="Condition"
                    value={condFilter}
                    onChange={(e) => setCondFilter(e.target.value)}
                    sx={{ minWidth: 140 }}
                  >
                    <MenuItem value="all">All Conditions</MenuItem>
                    {CONDITIONS.map((c) => (
                      <MenuItem key={c} value={c}>
                        {c}
                      </MenuItem>
                    ))}
                  </TextField>
                  <FormControlLabel
                    control={
                      <Switch
                        size="small"
                        checked={repriceOnly}
                        onChange={(e) => setRepriceOnly(e.target.checked)}
                        color="warning"
                      />
                    }
                    label={<Typography variant="body2">&gt;10% Price Diff</Typography>}
                  />
                </Stack>

                {/* Bulk Selection Actions */}
                {selectionModel.length > 0 && (
                  <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                    <Chip
                      size="small"
                      color="primary"
                      label={`${selectionModel.length} selected`}
                    />
                    <Button
                      size="small"
                      variant="contained"
                      color="success"
                      onClick={() => handleBulkMove("listed")}
                    >
                      → Listed
                    </Button>
                    <Button
                      size="small"
                      variant="contained"
                      color="secondary"
                      onClick={() => handleBulkMove("in_decks")}
                    >
                      → In Decks
                    </Button>
                    <Button
                      size="small"
                      variant="outlined"
                      color="info"
                      onClick={() => handleBulkMove("backlog")}
                    >
                      → Backlog
                    </Button>
                    <IconButton size="small" color="error" onClick={handleBulkDelete}>
                      <DeleteOutlineIcon fontSize="small" />
                    </IconButton>
                  </Stack>
                )}
              </Stack>

              {/* View Mode 1: MUI X DataGrid */}
              {viewMode === "table" ? (
                <Box sx={{ width: "100%" }}>
                  <DataGrid
                    rows={filteredItems}
                    columns={columns}
                    loading={loading}
                    checkboxSelection
                    disableRowSelectionOnClick
                    rowHeight={56}
                    autoHeight
                    pageSizeOptions={[15, 25, 50, 100]}
                    initialState={{
                      pagination: { paginationModel: { pageSize: 25, page: 0 } },
                    }}
                    rowSelectionModel={selectionModel}
                    onRowSelectionModelChange={(newSel) => setSelectionModel(newSel)}
                    processRowUpdate={handleProcessRowUpdate}
                    onProcessRowUpdateError={(err) =>
                      showNotice(`Update error: ${err.message}`, "error")
                    }
                    sx={{
                      border: "1px solid rgba(148, 163, 184, 0.16)",
                      "& .MuiDataGrid-columnHeaders": {
                        bgcolor: "rgba(15, 23, 42, 0.8)",
                      },
                      "& .MuiDataGrid-cell:focus, & .MuiDataGrid-cell:focus-within": {
                        outline: "none",
                      },
                    }}
                  />
                </Box>
              ) : (
                /* View Mode 2: Visual Card Grid */
                <Box
                  sx={{
                    display: "grid",
                    gridTemplateColumns: {
                      xs: "1fr",
                      sm: "repeat(2, 1fr)",
                      md: "repeat(3, 1fr)",
                      xl: "repeat(4, 1fr)",
                    },
                    gap: 2.2,
                  }}
                >
                  {filteredItems.map((item) => {
                    const meta = CATEGORY_META[item.category] || CATEGORY_META.backlog;
                    return (
                      <Card
                        key={item.id}
                        variant="outlined"
                        sx={{
                          bgcolor: "rgba(15, 23, 42, 0.6)",
                          display: "flex",
                          flexDirection: "column",
                        }}
                      >
                        <Box sx={{ p: 1.5, pb: 0 }}>
                          {item.image_url ? (
                            <Box
                              component="img"
                              src={item.image_url}
                              alt={item.card_name}
                              sx={{
                                width: "100%",
                                borderRadius: 2,
                                display: "block",
                                boxShadow: "0 6px 18px rgba(0,0,0,0.4)",
                              }}
                            />
                          ) : (
                            <Box
                              sx={{
                                height: 250,
                                borderRadius: 2,
                                bgcolor: "rgba(30,41,59,0.5)",
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                px: 2,
                                textAlign: "center",
                              }}
                            >
                              <Typography variant="caption" color="text.secondary">
                                Click "Enrich Art & IDs (Scryfall)" in sidebar to load card art
                              </Typography>
                            </Box>
                          )}
                        </Box>

                        <CardContent sx={{ flexGrow: 1, pt: 1.5 }}>
                          <Typography variant="subtitle1" fontWeight={700} noWrap>
                            {item.card_name}
                          </Typography>
                          <Typography variant="caption" color="text.secondary" display="block" gutterBottom>
                            {item.set_name || item.set_code} ({item.set_code} #{item.collector_number})
                          </Typography>

                          <Stack direction="row" spacing={0.7} flexWrap="wrap" useFlexGap sx={{ my: 1 }}>
                            <Chip size="small" color={meta.color} label={meta.label} />
                            <Chip
                              size="small"
                              variant="outlined"
                              label={`${item.condition} · ${item.language} · Qty: ${item.quantity}`}
                            />
                            {item.is_foil ? <Chip size="small" color="warning" label="Foil" /> : null}
                          </Stack>

                          <Stack
                            direction="row"
                            justifyContent="space-between"
                            sx={{
                              mt: 1.5,
                              p: 1,
                              borderRadius: 1.5,
                              bgcolor: "rgba(17, 24, 39, 0.85)",
                            }}
                          >
                            <Box>
                              <Typography variant="caption" color="text.secondary" display="block">
                                CM Trend
                              </Typography>
                              <Typography variant="body2" fontWeight={700}>
                                {item.effective_trend_eur != null
                                  ? `€${Number(item.effective_trend_eur).toFixed(2)}`
                                  : "—"}
                              </Typography>
                            </Box>
                            <Box>
                              <Typography variant="caption" color="text.secondary" display="block">
                                {item.category === "listed" ? "Listed" : "CM Low"}
                              </Typography>
                              <Typography variant="body2" fontWeight={700} color="success.main">
                                {item.category === "listed" && item.listed_price_eur != null
                                  ? `€${Number(item.listed_price_eur).toFixed(2)}`
                                  : item.effective_low_eur != null
                                  ? `€${Number(item.effective_low_eur).toFixed(2)}`
                                  : "—"}
                              </Typography>
                            </Box>
                          </Stack>

                          <Button
                            fullWidth
                            size="small"
                            variant="outlined"
                            startIcon={<CallSplitIcon />}
                            onClick={() => setSplitCard(item)}
                            sx={{ mt: 1.5 }}
                          >
                            Move / Split Category
                          </Button>
                        </CardContent>
                      </Card>
                    );
                  })}
                </Box>
              )}
            </CardContent>
          </Card>
        )}

        {/* Tab 1: Add Cards (Scryfall & CSV) */}
        {mainTab === 1 && (
          <AddCardsView onInventoryChanged={refreshData} showNotice={showNotice} />
        )}

        {/* Tab 2: Unmatched & Catalog */}
        {mainTab === 2 && (
          <UnmatchedCatalogView onInventoryChanged={refreshData} showNotice={showNotice} />
        )}
      </Box>

      {/* Split / Move Stack Dialog */}
      <SplitMoveDialog
        open={Boolean(splitCard)}
        card={splitCard}
        onClose={() => setSplitCard(null)}
        onConfirm={handleSplitMoveConfirm}
      />

      {/* Global Notification Snackbar */}
      <Snackbar
        open={notice.open}
        autoHideDuration={4500}
        onClose={() => setNotice((n) => ({ ...n, open: false }))}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
      >
        <Alert
          onClose={() => setNotice((n) => ({ ...n, open: false }))}
          severity={notice.severity}
          variant="filled"
          sx={{ width: "100%" }}
        >
          {notice.message}
        </Alert>
      </Snackbar>
    </Box>
  );
}
