import React, { useState } from "react";
import {
  Box,
  Card,
  CardContent,
  Typography,
  TextField,
  Button,
  Stack,
  MenuItem,
  FormControlLabel,
  Switch,
  Chip,
  Divider,
  Alert,
  CircularProgress,
  Accordion,
  AccordionSummary,
  AccordionDetails,
} from "@mui/material";
import SearchIcon from "@mui/icons-material/Search";
import AddCircleOutlineIcon from "@mui/icons-material/AddCircleOutline";
import UploadFileIcon from "@mui/icons-material/UploadFile";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import { searchScryfallPrintings, addCard, uploadCsvFile } from "../api";

const CONDITIONS = ["NM", "MT", "EX", "GD", "LP", "PL", "PO"];
const LANGUAGES = ["EN", "DE", "FR", "IT", "ES", "PT", "JA", "KO", "RU", "ZHS", "ZHT"];
const CATEGORIES = [
  { value: "backlog", label: "Core Backlog" },
  { value: "in_decks", label: "In Decks" },
  { value: "listed", label: "Listed in Cardmarket" },
];

export default function AddCardsView({ onInventoryChanged, showNotice }) {
  // Scryfall search state
  const [query, setQuery] = useState("");
  const [setCode, setSetCode] = useState("");
  const [collectorNum, setCollectorNum] = useState("");
  const [searching, setSearching] = useState(false);
  const [printings, setPrintings] = useState([]);
  const [selectedIndex, setSelectedIndex] = useState(0);

  // Selected printing form state
  const [targetCategory, setTargetCategory] = useState("backlog");
  const [quantity, setQuantity] = useState(1);
  const [condition, setCondition] = useState("NM");
  const [language, setLanguage] = useState("EN");
  const [isFoil, setIsFoil] = useState(false);
  const [listedPrice, setListedPrice] = useState("");
  const [notes, setNotes] = useState("");

  // Offline manual entry state
  const [manualName, setManualName] = useState("");
  const [manualSet, setManualSet] = useState("");
  const [manualCn, setManualCn] = useState("");
  const [manualCat, setManualCat] = useState("backlog");
  const [manualQty, setManualQty] = useState(1);
  const [manualCond, setManualCond] = useState("NM");
  const [manualLang, setManualLang] = useState("EN");
  const [manualFoil, setManualFoil] = useState(false);

  // CSV upload state
  const [csvFile, setCsvFile] = useState(null);
  const [csvCategory, setCsvCategory] = useState("backlog");
  const [csvAdditive, setCsvAdditive] = useState(false);
  const [csvEnrich, setCsvEnrich] = useState(true);
  const [uploading, setUploading] = useState(false);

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

  const handleAddScryfallCard = async () => {
    if (!chosen) return;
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
        listed_price_eur:
          targetCategory === "listed" && listedPrice !== ""
            ? parseFloat(listedPrice)
            : null,
        notes,
      });
      showNotice(
        `Added ${quantity}x ${chosen.card_name} (${chosen.set_code}) to ${
          CATEGORIES.find((c) => c.value === targetCategory)?.label
        }!`,
        "success"
      );
      onInventoryChanged();
    } catch (err) {
      showNotice(`Could not add card: ${err.message}`, "error");
    }
  };

  const handleAddManualCard = async (e) => {
    e.preventDefault();
    if (!manualName.trim()) {
      showNotice("Card Name is required.", "warning");
      return;
    }
    try {
      await addCard({
        card_name: manualName.trim(),
        set_code: manualSet.trim().toUpperCase(),
        collector_number: manualCn.trim(),
        condition: manualCond,
        language: manualLang,
        is_foil: manualFoil,
        quantity: Math.max(1, Number(manualQty) || 1),
        category: manualCat,
      });
      showNotice(`Added ${manualQty}x ${manualName} manually!`, "success");
      setManualName("");
      setManualSet("");
      setManualCn("");
      onInventoryChanged();
    } catch (err) {
      showNotice(`Failed to add manual card: ${err.message}`, "error");
    }
  };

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
        `Imported ${res.total_rows} rows (${res.inserted} new stacks, ${res.updated} updated, ${res.enriched} enriched via Scryfall)!`,
        "success"
      );
      setCsvFile(null);
      onInventoryChanged();
    } catch (err) {
      showNotice(`CSV import failed: ${err.message}`, "error");
    } finally {
      setUploading(false);
    }
  };

  return (
    <Box
      sx={{
        display: "grid",
        gridTemplateColumns: { xs: "1fr", lg: "1.4fr 1fr" },
        gap: 3,
      }}
    >
      {/* Left: Scryfall Visual Card Search & Adder */}
      <Card>
        <CardContent sx={{ p: 3 }}>
          <Typography variant="h6" gutterBottom>
            Add Cards via Scryfall Visual Search
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2.5 }}>
            Search any Magic: The Gathering card (including specific basic lands, showcase frames, or
            promos). Scryfall automatically resolves the card artwork, set metadata, and Cardmarket
            idProduct.
          </Typography>

          <Box component="form" onSubmit={handleScryfallSearch}>
            <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} sx={{ mb: 2.5 }}>
              <TextField
                label="Card Name"
                placeholder="e.g. Lightning Helix, Ragost, Plains..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                size="small"
                fullWidth
              />
              <TextField
                label="Set Code"
                placeholder="e.g. RVR"
                value={setCode}
                onChange={(e) => setSetCode(e.target.value)}
                size="small"
                sx={{ minWidth: 115 }}
              />
              <TextField
                label="Collector #"
                placeholder="e.g. 197"
                value={collectorNum}
                onChange={(e) => setCollectorNum(e.target.value)}
                size="small"
                sx={{ minWidth: 115 }}
              />
              <Button
                type="submit"
                variant="contained"
                startIcon={searching ? <CircularProgress size={16} color="inherit" /> : <SearchIcon />}
                disabled={searching}
                sx={{ minWidth: 120 }}
              >
                Search
              </Button>
            </Stack>
          </Box>

          {printings.length > 0 && chosen && (
            <Box
              sx={{
                p: 2,
                borderRadius: 2,
                bgcolor: "rgba(15, 23, 42, 0.65)",
                border: "1px solid rgba(148, 163, 184, 0.18)",
                mb: 2.5,
              }}
            >
              <TextField
                select
                label={`Select Printing (${printings.length} found)`}
                value={selectedIndex}
                onChange={(e) => setSelectedIndex(Number(e.target.value))}
                fullWidth
                size="small"
                sx={{ mb: 2.5 }}
              >
                {printings.map((p, idx) => (
                  <MenuItem key={p.scryfall_id || idx} value={idx}>
                    {p.display_label}
                  </MenuItem>
                ))}
              </TextField>

              <Box
                sx={{
                  display: "grid",
                  gridTemplateColumns: { xs: "1fr", sm: "210px 1fr" },
                  gap: 2.5,
                  alignItems: "start",
                }}
              >
                <Box>
                  {chosen.image_url ? (
                    <Box
                      component="img"
                      src={chosen.image_url}
                      alt={chosen.card_name}
                      sx={{
                        width: "100%",
                        borderRadius: 2.5,
                        boxShadow: "0 8px 24px rgba(0,0,0,0.45)",
                      }}
                    />
                  ) : (
                    <Box
                      sx={{
                        height: 280,
                        borderRadius: 2,
                        bgcolor: "background.paper",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <Typography variant="caption" color="text.secondary">
                        No Image
                      </Typography>
                    </Box>
                  )}
                  <Stack direction="row" spacing={0.8} flexWrap="wrap" useFlexGap sx={{ mt: 1.2 }}>
                    <Chip
                      size="small"
                      color="primary"
                      variant="outlined"
                      label={`CM ID: ${chosen.cardmarket_id || "None"}`}
                    />
                    <Chip
                      size="small"
                      color="success"
                      label={`Trend: €${
                        chosen.cm_trend_eur ?? chosen.scryfall_eur ?? "—"
                      }`}
                    />
                    {(chosen.cm_foil_trend_eur || chosen.scryfall_eur_foil) && (
                      <Chip
                        size="small"
                        color="warning"
                        variant="outlined"
                        label={`Foil: €${
                          chosen.cm_foil_trend_eur ?? chosen.scryfall_eur_foil
                        }`}
                      />
                    )}
                  </Stack>
                </Box>

                <Stack spacing={2}>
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
                      sx={{ minWidth: 100 }}
                    />
                  </Stack>

                  {targetCategory === "listed" && (
                    <TextField
                      type="number"
                      label="Listed Price (€ EUR)"
                      value={listedPrice}
                      onChange={(e) => setListedPrice(e.target.value)}
                      inputProps={{ min: 0, step: 0.05 }}
                      size="small"
                      fullWidth
                    />
                  )}

                  <TextField
                    label="Notes (optional)"
                    placeholder="e.g. Commander deck / Binder page 2"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    size="small"
                    fullWidth
                  />

                  <Button
                    variant="contained"
                    size="large"
                    startIcon={<AddCircleOutlineIcon />}
                    onClick={handleAddScryfallCard}
                  >
                    Add Card to Inventory
                  </Button>
                </Stack>
              </Box>
            </Box>
          )}

          <Accordion
            disableGutters
            sx={{
              bgcolor: "transparent",
              border: "1px solid rgba(148, 163, 184, 0.16)",
              borderRadius: 2,
              "&:before": { display: "none" },
            }}
          >
            <AccordionSummary expandIcon={<ExpandMoreIcon />}>
              <Typography variant="subtitle2" sx={{ textTransform: "none" }}>
                Offline / Custom Manual Card Entry (Without Scryfall Search)
              </Typography>
            </AccordionSummary>
            <AccordionDetails>
              <Box component="form" onSubmit={handleAddManualCard}>
                <Stack spacing={2}>
                  <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
                    <TextField
                      label="Card Name *"
                      value={manualName}
                      onChange={(e) => setManualName(e.target.value)}
                      size="small"
                      fullWidth
                      required
                    />
                    <TextField
                      label="Set Code"
                      value={manualSet}
                      onChange={(e) => setManualSet(e.target.value)}
                      size="small"
                      sx={{ minWidth: 110 }}
                    />
                    <TextField
                      label="Collector #"
                      value={manualCn}
                      onChange={(e) => setManualCn(e.target.value)}
                      size="small"
                      sx={{ minWidth: 110 }}
                    />
                  </Stack>
                  <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} alignItems="center">
                    <TextField
                      select
                      label="Category"
                      value={manualCat}
                      onChange={(e) => setManualCat(e.target.value)}
                      size="small"
                      fullWidth
                    >
                      {CATEGORIES.map((c) => (
                        <MenuItem key={c.value} value={c.value}>
                          {c.label}
                        </MenuItem>
                      ))}
                    </TextField>
                    <TextField
                      type="number"
                      label="Qty"
                      value={manualQty}
                      onChange={(e) => setManualQty(e.target.value)}
                      size="small"
                      sx={{ minWidth: 90 }}
                    />
                    <TextField
                      select
                      label="Condition"
                      value={manualCond}
                      onChange={(e) => setManualCond(e.target.value)}
                      size="small"
                      sx={{ minWidth: 100 }}
                    >
                      {CONDITIONS.map((c) => (
                        <MenuItem key={c} value={c}>
                          {c}
                        </MenuItem>
                      ))}
                    </TextField>
                    <TextField
                      select
                      label="Lang"
                      value={manualLang}
                      onChange={(e) => setManualLang(e.target.value)}
                      size="small"
                      sx={{ minWidth: 95 }}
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
                          checked={manualFoil}
                          onChange={(e) => setManualFoil(e.target.checked)}
                          color="warning"
                        />
                      }
                      label="Foil"
                    />
                  </Stack>
                  <Button type="submit" variant="outlined" startIcon={<AddCircleOutlineIcon />}>
                    Add Manual Card
                  </Button>
                </Stack>
              </Box>
            </AccordionDetails>
          </Accordion>
        </CardContent>
      </Card>

      {/* Right: ManaBox / Mana Vault CSV Importer */}
      <Card>
        <CardContent sx={{ p: 3 }}>
          <Typography variant="h6" gutterBottom>
            Import ManaBox / Mana Vault CSV
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2.5 }}>
            Upload your collection CSV export. Conditions (e.g. <code>near_mint</code> →{" "}
            <code>NM</code>), foil flags, and language codes are normalized automatically.
          </Typography>

          <Stack spacing={2.2}>
            <Button
              variant="outlined"
              component="label"
              startIcon={<UploadFileIcon />}
              sx={{ py: 2, borderStyle: "dashed" }}
            >
              {csvFile ? `Selected: ${csvFile.name}` : "Choose ManaBox / CSV File"}
              <input
                type="file"
                accept=".csv"
                hidden
                onChange={(e) => setCsvFile(e.target.files?.[0] || null)}
              />
            </Button>

            <TextField
              select
              label="Import Target Category"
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
                  checked={csvAdditive}
                  onChange={(e) => setCsvAdditive(e.target.checked)}
                />
              }
              label={
                <Typography variant="body2">
                  Add to existing quantities (off = idempotent quantity sync)
                </Typography>
              }
            />

            <FormControlLabel
              control={
                <Switch
                  checked={csvEnrich}
                  onChange={(e) => setCsvEnrich(e.target.checked)}
                />
              }
              label={
                <Typography variant="body2">
                  Auto-enrich card artwork & Cardmarket IDs via Scryfall API
                </Typography>
              }
            />

            <Divider />

            <Button
              variant="contained"
              size="large"
              disabled={!csvFile || uploading}
              startIcon={uploading ? <CircularProgress size={18} color="inherit" /> : <UploadFileIcon />}
              onClick={handleCsvUpload}
            >
              {uploading ? "Importing & Enriching..." : "Import CSV into Inventory"}
            </Button>

            <Alert severity="info" variant="outlined">
              Tip: You can also use <strong>Load 14-Card Sample CSV</strong> in the left sidebar at
              any time to reload your attached test file.
            </Alert>
          </Stack>
        </CardContent>
      </Card>
    </Box>
  );
}
