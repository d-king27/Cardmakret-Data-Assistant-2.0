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
  Paper,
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
import AddIcon from "@mui/icons-material/Add";
import LinkOffIcon from "@mui/icons-material/LinkOff";
import AutoAwesomeIcon from "@mui/icons-material/AutoAwesome";
import EmojiEventsIcon from "@mui/icons-material/EmojiEvents";
import EuroIcon from "@mui/icons-material/Euro";
import SearchIcon from "@mui/icons-material/Search";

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
  searchCmCatalog,
} from "./api";
import SplitMoveDialog from "./components/SplitMoveDialog";
import AddCardsDrawer from "./components/AddCardsDrawer";
import UnmatchedCatalogView from "./components/UnmatchedCatalogView";
import PriceManagementView from "./components/PriceManagementView";
import DeckBuilderReviewView from "./components/DeckBuilderReviewView";
import InDecksView from "./components/InDecksView";

const DRAWER_WIDTH = 290;
const CONDITIONS = ["NM", "MT", "EX", "GD", "LP", "PL", "PO"];
const CARD_TYPES = [
  { value: "all", label: "All Types" },
  { value: "Legendary Creature", label: "Legendary Creatures" },
  { value: "Creature", label: "Creatures" },
  { value: "Instant", label: "Instants" },
  { value: "Sorcery", label: "Sorceries" },
  { value: "Artifact", label: "Artifacts" },
  { value: "Enchantment", label: "Enchantments" },
  { value: "Planeswalker", label: "Planeswalkers" },
  { value: "Land", label: "Lands" },
];
const COLOR_FILTERS = [
  { value: "all", label: "All Colors" },
  { value: "W", label: "W (White)" },
  { value: "U", label: "U (Blue)" },
  { value: "B", label: "B (Black)" },
  { value: "R", label: "R (Red)" },
  { value: "G", label: "G (Green)" },
  { value: "C", label: "C (Colorless)" },
];
const CATEGORY_META = {
  backlog: { label: "Core Backlog", color: "info" },
  listed: { label: "Listed in Cardmarket", color: "success" },
  in_decks: { label: "In Decks", color: "secondary" },
};

export default function App() {
  // Streamlined Top Tabs:
  // 0 = Collection & Categories
  // 1 = Unmatched Manager
  // 2 = Price Management
  // 3 = AI Deck Builder
  const [mainTab, setMainTab] = useState(0);
  const [categoryTab, setCategoryTab] = useState("backlog");
  const [viewMode, setViewMode] = useState("table");

  // Right-side Add Cards Drawer
  const [addDrawerOpen, setAddDrawerOpen] = useState(false);

  // Filters for Collection & Categories
  const [searchQuery, setSearchQuery] = useState("");
  const [legendaryOnly, setLegendaryOnly] = useState(false);
  const [cardTypeFilter, setCardTypeFilter] = useState("all");
  const [colorFilter, setColorFilter] = useState("all");

  // Data
  const [metrics, setMetrics] = useState(null);
  const [allInventory, setAllInventory] = useState([]);
  const [loading, setLoading] = useState(false);
  const [selectionModel, setSelectionModel] = useState([]);

  // Deck Builder & In Decks navigation state
  const [preselectedCommanderId, setPreselectedCommanderId] = useState(null);
  const [selectedDeckId, setSelectedDeckId] = useState(null);

  // Sidebar operations
  const [forceS3Download, setForceS3Download] = useState(false);
  const [syncingPrices, setSyncingPrices] = useState(false);
  const [enrichingScryfall, setEnrichingScryfall] = useState(false);
  const [loadingSample, setLoadingSample] = useState(false);

  // Sidebar Cardmarket Check box
  const [cmCheckQuery, setCmCheckQuery] = useState("");
  const [cmCheckResults, setCmCheckResults] = useState([]);
  const [cmChecking, setCmChecking] = useState(false);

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
        fetchInventory({ category: "all" }),
      ]);
      setMetrics(m);
      setAllInventory(inv);
    } catch (err) {
      showNotice(`Failed to load data: ${err.message}`, "error");
    } finally {
      setLoading(false);
    }
  }, [showNotice]);

  useEffect(() => {
    refreshData();
  }, [refreshData]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    return allInventory.filter((item) => {
      if (categoryTab !== "all" && item.category !== categoryTab) return false;

      if (q) {
        const hay = `${item.card_name} ${item.set_code} ${item.set_name} ${item.type_line} ${item.oracle_text} ${item.notes}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }

      if (legendaryOnly) {
        const isLeg =
          item.is_legendary_creature === 1 ||
          ((item.type_line || "").toLowerCase().includes("legendary") &&
            (item.type_line || "").toLowerCase().includes("creature"));
        if (!isLeg) return false;
      }

      if (cardTypeFilter !== "all") {
        const tl = (item.type_line || "").toLowerCase();
        if (cardTypeFilter === "Legendary Creature") {
          if (
            !(
              item.is_legendary_creature === 1 ||
              (tl.includes("legendary") && tl.includes("creature"))
            )
          ) {
            return false;
          }
        } else if (!tl.includes(cardTypeFilter.toLowerCase())) {
          return false;
        }
      }

      if (colorFilter !== "all") {
        const colors = (item.color_identity || "")
          .split(",")
          .map((c) => c.trim().toUpperCase())
          .filter(Boolean);
        if (colorFilter === "C") {
          if (colors.length > 0) return false;
        } else if (!colors.includes(colorFilter)) {
          return false;
        }
      }

      return true;
    });
  }, [allInventory, categoryTab, searchQuery, legendaryOnly, cardTypeFilter, colorFilter]);

  const handleBuildAroundCommander = useCallback((cardId) => {
    setPreselectedCommanderId(cardId);
    setMainTab(3);
  }, []);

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
        `Scryfall checked ${res.checked} cards and enriched ${res.enriched} with artwork & types!`,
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
        `Loaded ${res.total_rows} sample cards (${res.inserted} inserted, ${res.updated} updated)!`,
        "success"
      );
      await refreshData();
    } catch (err) {
      showNotice(`Sample import failed: ${err.message}`, "error");
    } finally {
      setLoadingSample(false);
    }
  };

  const handleSidebarCmCheck = async (e) => {
    if (e) e.preventDefault();
    if (!cmCheckQuery.trim()) return;
    setCmChecking(true);
    try {
      const rows = await searchCmCatalog(cmCheckQuery, 8);
      setCmCheckResults(rows);
    } catch (err) {
      showNotice(`Catalog check failed: ${err.message}`, "error");
    } finally {
      setCmChecking(false);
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

  const handleProcessRowUpdate = async (newRow, oldRow) => {
    await updateCard(newRow.id, {
      quantity: Math.max(1, Number(newRow.quantity) || 1),
      condition: newRow.condition,
      is_foil: Boolean(newRow.is_foil),
      notes: newRow.notes || "",
      category: newRow.category !== oldRow.category ? newRow.category : undefined,
    });

    showNotice(`Saved changes to ${newRow.card_name}`, "success");
    refreshData();
    return newRow;
  };

  // Clean, streamlined columns for Collection & Categories (pricing specifics live in Price Management tab)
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
        headerName: "Card Name & Type",
        flex: 1.6,
        minWidth: 210,
        renderCell: (params) => (
          <Box sx={{ py: 0.5 }}>
            <Stack direction="row" spacing={0.8} alignItems="center">
              <Typography variant="body2" fontWeight={600} noWrap>
                {params.value}
              </Typography>
              {params.row.is_legendary_creature === 1 && (
                <Tooltip title="Legendary Creature (Commander)">
                  <EmojiEventsIcon sx={{ fontSize: 16, color: "warning.main" }} />
                </Tooltip>
              )}
            </Stack>
            <Typography variant="caption" color="text.secondary" noWrap sx={{ display: "block" }}>
              {params.row.type_line || params.row.set_name || params.row.set_code}
            </Typography>
          </Box>
        ),
      },
      {
        field: "color_identity",
        headerName: "Colors",
        width: 85,
        renderCell: (params) => (
          <Chip size="small" variant="outlined" label={params.value || "C"} />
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
        width: 80,
        editable: true,
        type: "singleSelect",
        valueOptions: CONDITIONS,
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
        width: 72,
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
        field: "notes",
        headerName: "Notes",
        flex: 0.9,
        minWidth: 120,
        editable: true,
      },
      {
        field: "actions",
        headerName: "Actions",
        width: 170,
        sortable: false,
        filterable: false,
        renderCell: (params) => (
          <Stack direction="row" spacing={0.8} sx={{ py: 0.8 }}>
            <Button
              size="small"
              variant="outlined"
              startIcon={<CallSplitIcon fontSize="small" />}
              onClick={() => setSplitCard(params.row)}
            >
              Move
            </Button>
            {params.row.is_legendary_creature === 1 && (
              <Tooltip title="Build Deck around this Commander">
                <Button
                  size="small"
                  variant="contained"
                  color="secondary"
                  onClick={() => handleBuildAroundCommander(params.row.id)}
                  sx={{ minWidth: 36, px: 1 }}
                >
                  <AutoAwesomeIcon fontSize="small" />
                </Button>
              </Tooltip>
            )}
          </Stack>
        ),
      },
    ],
    [handleBuildAroundCommander]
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
            variant="scrollable"
            scrollButtons="auto"
          >
            <Tab
              icon={<Inventory2Icon fontSize="small" />}
              iconPosition="start"
              label="Collection & Categories"
            />
            <Tab
              icon={
                <Badge color="warning" badgeContent={metrics?.unmatched_count || 0} max={999}>
                  <LinkOffIcon fontSize="small" />
                </Badge>
              }
              iconPosition="start"
              label="Unmatched Manager"
            />
            <Tab
              icon={<EuroIcon fontSize="small" />}
              iconPosition="start"
              label="Price Management"
            />
            <Tab
              icon={
                <Badge color="info" badgeContent={metrics?.draft_decks_count || 0} max={99}>
                  <AutoAwesomeIcon fontSize="small" />
                </Badge>
              }
              iconPosition="start"
              label="AI Deck Builder"
            />
          </Tabs>

          <Button
            variant="contained"
            size="small"
            startIcon={<AddIcon />}
            onClick={() => setAddDrawerOpen(true)}
          >
            Add Cards
          </Button>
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
            p: 2.2,
          },
        }}
      >
        <Stack spacing={2} sx={{ height: "100%" }}>
          <Box>
            <Typography variant="h6" color="primary.main" fontWeight={800}>
              CM Assistant 2.0
            </Typography>
            <Typography variant="caption" color="text.secondary">
              Local MTG Inventory &amp; Deck Manager
            </Typography>
          </Box>

          <Divider />

          {/* Price Sync Box */}
          <Box>
            <Typography variant="subtitle2" color="text.secondary" gutterBottom>
              Cardmarket Price Sync
            </Typography>
            {metrics?.cm_catalog_count > 0 ? (
              <Alert severity="success" variant="outlined" sx={{ mb: 1.2, py: 0.3 }}>
                <Typography variant="caption" display="block" fontWeight={600}>
                  {metrics.cm_catalog_count.toLocaleString()} CM products loaded
                </Typography>
              </Alert>
            ) : (
              <Alert severity="warning" variant="outlined" sx={{ mb: 1.2, py: 0.3 }}>
                <Typography variant="caption">No CM catalog synced yet.</Typography>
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
              sx={{ mb: 0.8 }}
            />

            <Stack spacing={1}>
              <Button
                variant="contained"
                size="small"
                fullWidth
                startIcon={
                  syncingPrices ? <CircularProgress size={14} color="inherit" /> : <SyncIcon />
                }
                disabled={syncingPrices}
                onClick={handleSyncPrices}
              >
                {syncingPrices ? "Syncing..." : "Sync Cardmarket Prices"}
              </Button>

              <Button
                variant="outlined"
                size="small"
                fullWidth
                startIcon={
                  enrichingScryfall ? (
                    <CircularProgress size={14} color="inherit" />
                  ) : (
                    <AutoFixHighIcon />
                  )
                }
                disabled={enrichingScryfall}
                onClick={handleEnrichScryfall}
              >
                {enrichingScryfall ? "Enriching..." : "Enrich Art & Types"}
              </Button>
            </Stack>
          </Box>

          <Divider />

          {/* Quick Test Box */}
          <Box>
            <Typography variant="subtitle2" color="text.secondary" gutterBottom>
              Quick Test Data
            </Typography>
            <Button
              variant="outlined"
              size="small"
              fullWidth
              startIcon={
                loadingSample ? <CircularProgress size={14} color="inherit" /> : <PlaylistAddIcon />
              }
              disabled={loadingSample}
              onClick={handleLoadSample}
            >
              Load 14-Card Sample CSV
            </Button>
          </Box>

          <Divider />

          {/* Cardmarket Price Check Box (Underneath Quick Test Box) */}
          <Box sx={{ flexGrow: 1, overflowY: "auto" }}>
            <Typography variant="subtitle2" color="text.secondary" gutterBottom>
              Cardmarket Price Check
            </Typography>
            <Box component="form" onSubmit={handleSidebarCmCheck} sx={{ mb: 1.2 }}>
              <Stack direction="row" spacing={0.8}>
                <TextField
                  size="small"
                  placeholder="Card name or CM ID..."
                  value={cmCheckQuery}
                  onChange={(e) => setCmCheckQuery(e.target.value)}
                  fullWidth
                />
                <IconButton
                  type="submit"
                  size="small"
                  color="primary"
                  disabled={cmChecking}
                  sx={{ border: "1px solid rgba(56,189,248,0.35)", borderRadius: 1.5 }}
                >
                  <SearchIcon fontSize="small" />
                </IconButton>
              </Stack>
            </Box>

            <Stack spacing={0.8}>
              {cmCheckResults.map((r) => (
                <Paper
                  key={r.cardmarket_id}
                  variant="outlined"
                  sx={{ p: 1, bgcolor: "rgba(17, 24, 39, 0.7)", borderRadius: 1.5 }}
                >
                  <Typography variant="caption" fontWeight={700} display="block" noWrap>
                    {r.name}
                  </Typography>
                  <Stack direction="row" justifyContent="space-between" alignItems="center">
                    <Typography variant="caption" color="text.secondary">
                      #{r.cardmarket_id}
                    </Typography>
                    <Typography variant="caption" color="success.main" fontWeight={700}>
                      Trend: €{(r.trend_eur ?? 0).toFixed(2)} | Low: €{(r.low_eur ?? 0).toFixed(2)}
                    </Typography>
                  </Stack>
                </Paper>
              ))}
            </Stack>
          </Box>

          <Divider />

          {/* DB Backup */}
          <Box>
            <Button
              variant="outlined"
              color="inherit"
              size="small"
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
        {/* Tab 0: Collection & Categories */}
        {mainTab === 0 && (
          <Card>
            <CardContent sx={{ p: 2.5 }}>
              {/* Category Selector Tabs + Add Cards Button + View Toggle */}
              <Stack
                direction={{ xs: "column", md: "row" }}
                justifyContent="space-between"
                alignItems={{ xs: "stretch", md: "center" }}
                spacing={2}
                sx={{ mb: 2, borderBottom: "1px solid rgba(148,163,184,0.16)", pb: 1.5 }}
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
                  <Tab value="backlog" label={`Core Backlog (${catMetrics.backlog.cards})`} />
                  <Tab value="listed" label={`Listed (${catMetrics.listed.cards})`} />
                  <Tab
                    value="in_decks"
                    label={`In Decks (${metrics?.active_decks_count ?? 0} Decks)`}
                  />
                  <Tab value="all" label={`All Cards (${metrics?.total_cards ?? 0})`} />
                </Tabs>

                <Stack direction="row" spacing={1.2} alignItems="center">
                  {categoryTab !== "in_decks" && (
                    <ToggleButtonGroup
                      size="small"
                      value={viewMode}
                      exclusive
                      onChange={(_, val) => val && setViewMode(val)}
                    >
                      <ToggleButton value="table">
                        <TableRowsIcon fontSize="small" sx={{ mr: 0.6 }} />
                        Table
                      </ToggleButton>
                      <ToggleButton value="grid">
                        <GridViewIcon fontSize="small" sx={{ mr: 0.6 }} />
                        Grid
                      </ToggleButton>
                    </ToggleButtonGroup>
                  )}
                  <Button
                    variant="contained"
                    size="small"
                    startIcon={<AddIcon />}
                    onClick={() => setAddDrawerOpen(true)}
                  >
                    Add Cards
                  </Button>
                </Stack>
              </Stack>

              {/* If viewing 'in_decks', render the Deck-Organized InDecksView */}
              {categoryTab === "in_decks" ? (
                <InDecksView
                  allInventory={allInventory}
                  selectedDeckId={selectedDeckId}
                  onSelectDeckId={setSelectedDeckId}
                  onOpenAiBuilder={() => setMainTab(3)}
                  onInventoryChanged={refreshData}
                  showNotice={showNotice}
                />
              ) : (
                <>
                  {/* Streamlined Single Filter Bar */}
                  <Stack
                    direction={{ xs: "column", lg: "row" }}
                    spacing={1.5}
                    justifyContent="space-between"
                    alignItems={{ xs: "stretch", lg: "center" }}
                    sx={{ mb: 2 }}
                  >
                    <Stack
                      direction={{ xs: "column", sm: "row" }}
                      spacing={1.5}
                      alignItems={{ xs: "stretch", sm: "center" }}
                      sx={{ flexGrow: 1 }}
                    >
                      <TextField
                        size="small"
                        placeholder="Search card name, set, type, or rules text..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        sx={{ flexGrow: 1, minWidth: 220 }}
                      />
                      <TextField
                        select
                        size="small"
                        label="Type"
                        value={cardTypeFilter}
                        onChange={(e) => setCardTypeFilter(e.target.value)}
                        sx={{ minWidth: 155 }}
                      >
                        {CARD_TYPES.map((t) => (
                          <MenuItem key={t.value} value={t.value}>
                            {t.label}
                          </MenuItem>
                        ))}
                      </TextField>
                      <TextField
                        select
                        size="small"
                        label="Colors"
                        value={colorFilter}
                        onChange={(e) => setColorFilter(e.target.value)}
                        sx={{ minWidth: 130 }}
                      >
                        {COLOR_FILTERS.map((c) => (
                          <MenuItem key={c.value} value={c.value}>
                            {c.label}
                          </MenuItem>
                        ))}
                      </TextField>
                      <Chip
                        icon={<EmojiEventsIcon />}
                        label={`Legendary Creatures (${metrics?.legendary_count ?? 0})`}
                        color={legendaryOnly ? "warning" : "default"}
                        variant={legendaryOnly ? "filled" : "outlined"}
                        onClick={() => setLegendaryOnly((v) => !v)}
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
                                    height: 240,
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
                                    No card image loaded
                                  </Typography>
                                </Box>
                              )}
                            </Box>

                            <CardContent sx={{ flexGrow: 1, pt: 1.5 }}>
                              <Stack direction="row" spacing={0.8} alignItems="center">
                                <Typography variant="subtitle1" fontWeight={700} noWrap>
                                  {item.card_name}
                                </Typography>
                                {item.is_legendary_creature === 1 && (
                                  <EmojiEventsIcon sx={{ fontSize: 16, color: "warning.main" }} />
                                )}
                              </Stack>
                              <Typography
                                variant="caption"
                                color="text.secondary"
                                display="block"
                                noWrap
                              >
                                {item.type_line || item.set_name || item.set_code}
                              </Typography>

                              <Stack
                                direction="row"
                                spacing={0.7}
                                flexWrap="wrap"
                                useFlexGap
                                sx={{ my: 1 }}
                              >
                                <Chip size="small" color={meta.color} label={meta.label} />
                                <Chip
                                  size="small"
                                  variant="outlined"
                                  label={`${item.condition} · Qty: ${item.quantity}`}
                                />
                                {item.color_identity && (
                                  <Chip size="small" variant="outlined" label={item.color_identity} />
                                )}
                              </Stack>

                              <Stack direction="row" spacing={1} sx={{ mt: 1.2 }}>
                                <Button
                                  fullWidth
                                  size="small"
                                  variant="outlined"
                                  startIcon={<CallSplitIcon />}
                                  onClick={() => setSplitCard(item)}
                                >
                                  Move
                                </Button>
                                {item.is_legendary_creature === 1 && (
                                  <Button
                                    fullWidth
                                    size="small"
                                    variant="contained"
                                    color="secondary"
                                    startIcon={<AutoAwesomeIcon />}
                                    onClick={() => handleBuildAroundCommander(item.id)}
                                  >
                                    Build
                                  </Button>
                                )}
                              </Stack>
                            </CardContent>
                          </Card>
                        );
                      })}
                    </Box>
                  )}
                </>
              )}
            </CardContent>
          </Card>
        )}

        {/* Tab 1: Unmatched Manager */}
        {mainTab === 1 && (
          <UnmatchedCatalogView onInventoryChanged={refreshData} showNotice={showNotice} />
        )}

        {/* Tab 2: Price Management */}
        {mainTab === 2 && (
          <PriceManagementView
            metrics={metrics}
            allInventory={allInventory}
            loading={loading}
            onInventoryChanged={refreshData}
            showNotice={showNotice}
          />
        )}

        {/* Tab 3: AI Deck Builder */}
        {mainTab === 3 && (
          <DeckBuilderReviewView
            allInventory={allInventory}
            preselectedCommanderId={preselectedCommanderId}
            onDeckCommitted={(committedDeckId) => {
              setSelectedDeckId(committedDeckId);
              setMainTab(0);
              setCategoryTab("in_decks");
            }}
            onInventoryChanged={refreshData}
            showNotice={showNotice}
          />
        )}
      </Box>

      {/* Right-Side Add Cards Drawer (ManaBox CSV Default | Manual Entry) */}
      <AddCardsDrawer
        open={addDrawerOpen}
        onClose={() => setAddDrawerOpen(false)}
        onInventoryChanged={refreshData}
        showNotice={showNotice}
      />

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
