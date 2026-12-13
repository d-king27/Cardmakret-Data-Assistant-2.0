import React, { useState } from "react";
import {
  Drawer,
  Box,
  Typography,
  TextField,
  Button,
  Stack,
  MenuItem,
  FormControlLabel,
  Switch,
  Chip,
  Divider,
  CircularProgress,
  ToggleButton,
  ToggleButtonGroup,
  IconButton,
  Paper,
} from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import UploadFileIcon from "@mui/icons-material/UploadFile";
import SearchIcon from "@mui/icons-material/Search";
import AddCircleOutlineIcon from "@mui/icons-material/AddCircleOutline";
import { searchScryfallPrintings, addCard, uploadCsvFile } from "../api";

const CONDITIONS = ["NM", "MT", "EX", "GD", "LP", "PL", "PO"];
const LANGUAGES = ["EN", "DE", "FR", "IT", "ES", "PT", "JA", "KO", "RU", "ZHS", "ZHT"];
const CATEGORIES = [
  { value: "backlog", label: "Core Backlog" },
  { value: "in_decks", label: "In Decks" },
  { value: "listed", label: "Listed in Cardmarket" },
];

export default function AddCardsDrawer({ open, onClose, onInventoryChanged, showNotice }) {
  // Default method is ManaBox CSV Import ('csv'), toggleable to 'manual'
  const [method, setMethod] = useState("csv");

  // CSV upload state
  const [csvFile, setCsvFile] = useState(null);
  const [csvCategory, setCsvCategory] = useState("backlog");
  const [csvAdditive, setCsvAdditive] = useState(false);
  const [csvEnrich, setCsvEnrich] = useState(true);
  const [uploading, setUploading] = useState(false);

  // Manual / Scryfall search state
  const [query, setQuery] = useState("");
  const [setCode, setSetCode] = useState("");
  const [collectorNum, setCollectorNum] = useState("");
  const [searching, setSearching] = useState(false);
  const [printings, setPrintings] = useState([]);
  const [selectedIndex, setSelectedIndex] = useState(0);

  // Card details form
  const [targetCategory, setTargetCategory] = useState("backlog");
  const [quantity, setQuantity] = useState(1);
  const [condition, setCondition] = useState("NM");
  const [language, setLanguage] = useState("EN");
  const [isFoil, setIsFoil] = useState(false);
  const [notes, setNotes] = useState("");

  const handleCsvUpload = async () => {
    if (!csvFile) return;
    setUploading(true);
    try {
      const res = await uploadCsvFile({
        file: csvFile,
        target_category: csvCategory,
        additive_quantity: csvAdditive,
        enrich_with_scryfall: csvEnrich,
      });
      showNotice(
        `Imported ${res.total_rows} rows (${res.inserted} new stacks, ${res.updated} updated)!`,
        "success"
      );
      setCsvFile(null);
      onInventoryChanged();
      onClose();
    } catch (err) {
      showNotice(`CSV import failed: ${err.message}`, "error");
    } finally {
      setUploading(false);
    }
  };

  const handleScryfallSearch = async (e) => {
    if (e) e.preventDefault();
    if (!query.trim() && !setCode.trim()) return;
    setSearching(true);
    try {
      const results = await searchScryfallPrintings({
        q: query,
        set_code: setCode,
        collector_number: collectorNum,
      });
      setPrintings(results);
      setSelectedIndex(0);
    } catch (err) {
      showNotice(`Scryfall search failed: ${err.message}`, "error");
    } finally {
      setSearching(false);
    }
  };

  const chosen = printings[selectedIndex] || null;

  const handleAddCard = async () => {
    if (chosen) {
      try {
        await addCard({
          card_name: chosen.card_name,
          set_code: chosen.set_code,
          set_name: chosen.set_name,
          collector_number: chosen.collector_number,
          rarity: chosen.rarity,
          condition,
          language,
          is_foil: isFoil,
          quantity: Math.max(1, Number(quantity) || 1),
          category: targetCategory,
          cardmarket_id: chosen.cardmarket_id,
          scryfall_id: chosen.scryfall_id,
          image_url: chosen.image_url,
          type_line: chosen.type_line || "",
          color_identity: chosen.color_identity || "",
          mana_cost: chosen.mana_cost || "",
          cmc: chosen.cmc || 0,
          oracle_text: chosen.oracle_text || "",
          notes,
        });
        showNotice(`Added ${quantity}x ${chosen.card_name} (${chosen.set_code})!`, "success");
        onInventoryChanged();
      } catch (err) {
        showNotice(`Could not add card: ${err.message}`, "error");
      }
    } else if (query.trim()) {
      // Direct manual fallback if user didn't pick from Scryfall
      try {
        await addCard({
          card_name: query.trim(),
          set_code: setCode.trim().toUpperCase(),
          collector_number: collectorNum.trim(),
          condition,
          language,
          is_foil: isFoil,
          quantity: Math.max(1, Number(quantity) || 1),
          category: targetCategory,
          notes,
        });
        showNotice(`Added ${quantity}x ${query.trim()}!`, "success");
        onInventoryChanged();
      } catch (err) {
        showNotice(`Could not add card: ${err.message}`, "error");
      }
    }
  };

  return (
    <Drawer
      anchor="right"
      open={open}
      onClose={onClose}
      PaperProps={{
        sx: {
          width: { xs: "100%", sm: 460 },
          bgcolor: "#0f172a",
          borderLeft: "1px solid rgba(148, 163, 184, 0.2)",
          p: 3,
        },
      }}
    >
      <Stack spacing={2.5} sx={{ height: "100%" }}>
        {/* Drawer Header */}
        <Stack direction="row" justifyContent="space-between" alignItems="center">
          <Typography variant="h6" fontWeight={700}>
            Add Cards to Collection
          </Typography>
          <IconButton onClick={onClose} size="small">
            <CloseIcon />
          </IconButton>
        </Stack>

        {/* Method Selector (ManaBox CSV Import by Default | Manual Entry) */}
        <ToggleButtonGroup
          value={method}
          exclusive
          onChange={(_, val) => val && setMethod(val)}
          fullWidth
          size="small"
          color="primary"
        >
          <ToggleButton value="csv">
            <UploadFileIcon fontSize="small" sx={{ mr: 0.8 }} />
            ManaBox CSV Import
          </ToggleButton>
          <ToggleButton value="manual">
            <AddCircleOutlineIcon fontSize="small" sx={{ mr: 0.8 }} />
            Manual / Scryfall
          </ToggleButton>
        </ToggleButtonGroup>

        <Divider />

        {/* Method 1: ManaBox CSV Import (Default) */}
        {method === "csv" && (
          <Stack spacing={2.2}>
            <Typography variant="body2" color="text.secondary">
              Upload a ManaBox or Mana Vault CSV export. Conditions, foil flags, and language codes
              are normalized automatically.
            </Typography>

            <Button
              variant="outlined"
              component="label"
              startIcon={<UploadFileIcon />}
              sx={{ py: 2.5, borderStyle: "dashed" }}
            >
              {csvFile ? `Selected: ${csvFile.name}` : "Choose CSV File (.csv)"}
              <input
                type="file"
                accept=".csv"
                hidden
                onChange={(e) => setCsvFile(e.target.files?.[0] || null)}
              />
            </Button>

            <TextField
              select
              label="Target Category"
              value={csvCategory}
              onChange={(e) => setCsvCategory(e.target.value)}
              size="small"
              fullWidth
            >
              {CATEGORIES.map((c) => (
                <MenuItem key={c.value} value={c.value}>
                  {c.label}
                </MenuItem>
              ))}
            </TextField>

            <FormControlLabel
              control={
                <Switch
                  size="small"
                  checked={csvAdditive}
                  onChange={(e) => setCsvAdditive(e.target.checked)}
                />
              }
              label={
                <Typography variant="caption">
                  Add to existing quantities (off = overwrite existing stack quantity)
                </Typography>
              }
            />

            <FormControlLabel
              control={
                <Switch
                  size="small"
                  checked={csvEnrich}
                  onChange={(e) => setCsvEnrich(e.target.checked)}
                />
              }
              label={
                <Typography variant="caption">
                  Auto-enrich card artwork &amp; types via Scryfall
                </Typography>
              }
            />

            <Button
              variant="contained"
              size="large"
              disabled={!csvFile || uploading}
              startIcon={
                uploading ? <CircularProgress size={18} color="inherit" /> : <UploadFileIcon />
              }
              onClick={handleCsvUpload}
            >
              {uploading ? "Importing CSV..." : "Import CSV"}
            </Button>
          </Stack>
        )}

        {/* Method 2: Manual / Scryfall Entry */}
        {method === "manual" && (
          <Stack spacing={2} sx={{ overflowY: "auto", pr: 0.5 }}>
            <Typography variant="body2" color="text.secondary">
              Search Scryfall to pick an exact printing with artwork, or fill in the card details
              directly.
            </Typography>

            <Box component="form" onSubmit={handleScryfallSearch}>
              <Stack spacing={1.5}>
                <TextField
                  label="Card Name *"
                  placeholder="e.g. Lightning Helix, Plains..."
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  size="small"
                  fullWidth
                />
                <Stack direction="row" spacing={1.2}>
                  <TextField
                    label="Set Code"
                    placeholder="e.g. RVR"
                    value={setCode}
                    onChange={(e) => setSetCode(e.target.value)}
                    size="small"
                    fullWidth
                  />
                  <TextField
                    label="Collector #"
                    placeholder="e.g. 197"
                    value={collectorNum}
                    onChange={(e) => setCollectorNum(e.target.value)}
                    size="small"
                    fullWidth
                  />
                  <Button
                    type="submit"
                    variant="outlined"
                    startIcon={
                      searching ? <CircularProgress size={14} color="inherit" /> : <SearchIcon />
                    }
                    disabled={searching}
                    sx={{ minWidth: 110 }}
                  >
                    Lookup
                  </Button>
                </Stack>
              </Stack>
            </Box>

            {printings.length > 0 && chosen && (
              <Paper
                variant="outlined"
                sx={{ p: 1.5, bgcolor: "rgba(17, 24, 39, 0.75)", borderRadius: 2 }}
              >
                <TextField
                  select
                  label={`Printing (${printings.length} found)`}
                  value={selectedIndex}
                  onChange={(e) => setSelectedIndex(Number(e.target.value))}
                  fullWidth
                  size="small"
                  sx={{ mb: 1.5 }}
                >
                  {printings.map((p, idx) => (
                    <MenuItem key={p.scryfall_id || idx} value={idx}>
                      {p.display_label}
                    </MenuItem>
                  ))}
                </TextField>

                <Stack direction="row" spacing={1.5} alignItems="center">
                  {chosen.image_url && (
                    <Box
                      component="img"
                      src={chosen.image_url}
                      alt={chosen.card_name}
                      sx={{ width: 72, borderRadius: 1.5 }}
                    />
                  )}
                  <Box>
                    <Typography variant="subtitle2" sx={{ textTransform: "none" }}>
                      {chosen.card_name}
                    </Typography>
                    <Typography variant="caption" color="text.secondary" display="block">
                      {chosen.type_line}
                    </Typography>
                    <Stack direction="row" spacing={0.8} sx={{ mt: 0.8 }} flexWrap="wrap" useFlexGap>
                      <Chip
                        size="small"
                        color="success"
                        label={`Trend: €${chosen.cm_trend_eur ?? chosen.scryfall_eur ?? "—"}`}
                      />
                      <Chip
                        size="small"
                        variant="outlined"
                        label={`CM ID: ${chosen.cardmarket_id || "—"}`}
                      />
                    </Stack>
                  </Box>
                </Stack>
              </Paper>
            )}

            <Divider />

            <TextField
              select
              label="Target Category"
              value={targetCategory}
              onChange={(e) => setTargetCategory(e.target.value)}
              size="small"
              fullWidth
            >
              {CATEGORIES.map((c) => (
                <MenuItem key={c.value} value={c.value}>
                  {c.label}
                </MenuItem>
              ))}
            </TextField>

            <Stack direction="row" spacing={1.5}>
              <TextField
                type="number"
                label="Quantity"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                inputProps={{ min: 1, max: 999 }}
                size="small"
                fullWidth
              />
              <TextField
                select
                label="Condition"
                value={condition}
                onChange={(e) => setCondition(e.target.value)}
                size="small"
                fullWidth
              >
                {CONDITIONS.map((c) => (
                  <MenuItem key={c} value={c}>
                    {c}
                  </MenuItem>
                ))}
              </TextField>
            </Stack>

            <Stack direction="row" spacing={1.5} alignItems="center">
              <TextField
                select
                label="Language"
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                size="small"
                fullWidth
              >
                {LANGUAGES.map((l) => (
                  <MenuItem key={l} value={l}>
                    {l}
                  </MenuItem>
                ))}
              </TextField>
              <FormControlLabel
                control={
                  <Switch
                    checked={isFoil}
                    onChange={(e) => setIsFoil(e.target.checked)}
                    color="warning"
                  />
                }
                label="Foil"
              />
            </Stack>

            <TextField
              label="Notes (optional)"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              size="small"
              fullWidth
            />

            <Button
              variant="contained"
              size="large"
              startIcon={<AddCircleOutlineIcon />}
              disabled={!chosen && !query.trim()}
              onClick={handleAddCard}
            >
              Add Card
            </Button>
          </Stack>
        )}
      </Stack>
    </Drawer>
  );
}
