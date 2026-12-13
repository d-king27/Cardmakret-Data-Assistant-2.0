import React, { useState, useEffect } from "react";
import {
  Card,
  CardContent,
  Typography,
  TextField,
  Button,
  Stack,
  MenuItem,
  Chip,
  Alert,
  Paper,
} from "@mui/material";
import LinkIcon from "@mui/icons-material/Link";
import SearchIcon from "@mui/icons-material/Search";
import { fetchUnmatchedCards, searchCmCatalog, updateCard } from "../api";

function UnmatchedCardRow({ item, onLinked, showNotice }) {
  const defaultQuery = (item.card_name || "").split("//")[0].trim();
  const [searchTerm, setSearchTerm] = useState(defaultQuery);
  const [candidates, setCandidates] = useState([]);
  const [selectedCmId, setSelectedCmId] = useState("");
  const [manualId, setManualId] = useState(item.cardmarket_id || "");

  const runSearch = async (q) => {
    if (!q.trim()) return;
    try {
      const res = await searchCmCatalog(q, 25);
      setCandidates(res);
      if (res.length > 0) {
        setSelectedCmId(res[0].cardmarket_id);
      }
    } catch {
      setCandidates([]);
    }
  };

  useEffect(() => {
    runSearch(defaultQuery);
  }, [defaultQuery]);

  const handleLinkCandidate = async () => {
    const idToSave = Number(selectedCmId || manualId);
    if (!idToSave) return;
    try {
      await updateCard(item.id, { cardmarket_id: idToSave });
      showNotice(`Linked ${item.card_name} to Cardmarket ID #${idToSave}!`, "success");
      onLinked();
    } catch (err) {
      showNotice(`Failed to link card: ${err.message}`, "error");
    }
  };

  return (
    <Paper
      variant="outlined"
      sx={{ p: 2, mb: 1.5, bgcolor: "rgba(15, 23, 42, 0.55)", borderRadius: 2 }}
    >
      <Stack spacing={1.5}>
        <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap">
          <Typography variant="subtitle1" fontWeight={700}>
            {item.card_name}
          </Typography>
          <Stack direction="row" spacing={1}>
            <Chip size="small" label={`${item.set_code} #${item.collector_number}`} />
            <Chip
              size="small"
              variant="outlined"
              label={`CM ID: ${item.cardmarket_id || "Unlinked"}`}
            />
          </Stack>
        </Stack>

        <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
          <TextField
            label="Search Cardmarket Product Name"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            size="small"
            fullWidth
          />
          <Button
            variant="outlined"
            startIcon={<SearchIcon />}
            onClick={() => runSearch(searchTerm)}
          >
            Search
          </Button>
        </Stack>

        {candidates.length > 0 ? (
          <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
            <TextField
              select
              label={`Matching Products (${candidates.length})`}
              value={selectedCmId}
              onChange={(e) => setSelectedCmId(e.target.value)}
              size="small"
              fullWidth
            >
              {candidates.map((c) => (
                <MenuItem key={c.cardmarket_id} value={c.cardmarket_id}>
                  [{c.cardmarket_id}] {c.name} — Trend: €{(c.trend_eur ?? 0).toFixed(2)} | Low: €
                  {(c.low_eur ?? 0).toFixed(2)}
                </MenuItem>
              ))}
            </TextField>
            <Button
              variant="contained"
              startIcon={<LinkIcon />}
              onClick={handleLinkCandidate}
              sx={{ minWidth: 140 }}
            >
              Link Product
            </Button>
          </Stack>
        ) : (
          <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
            <TextField
              type="number"
              label="Or enter Cardmarket idProduct manually"
              value={manualId}
              onChange={(e) => setManualId(e.target.value)}
              size="small"
              fullWidth
            />
            <Button
              variant="contained"
              startIcon={<LinkIcon />}
              onClick={handleLinkCandidate}
              sx={{ minWidth: 140 }}
            >
              Save ID
            </Button>
          </Stack>
        )}
      </Stack>
    </Paper>
  );
}

export default function UnmatchedCatalogView({ onInventoryChanged, showNotice }) {
  const [unmatched, setUnmatched] = useState([]);

  const loadUnmatched = async () => {
    try {
      const rows = await fetchUnmatchedCards();
      setUnmatched(rows);
    } catch (err) {
      showNotice(`Failed to load unmatched cards: ${err.message}`, "error");
    }
  };

  useEffect(() => {
    loadUnmatched();
  }, []);

  return (
    <Card sx={{ maxWidth: 920 }}>
      <CardContent sx={{ p: 3 }}>
        <Typography variant="h6" gutterBottom>
          Unmatched Cards Manager ({unmatched.length})
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          Link any card that could not be auto-matched to a Cardmarket product ID.
        </Typography>

        {unmatched.length === 0 ? (
          <Alert severity="success" variant="outlined">
            All cards in your inventory are matched to a Cardmarket product!
          </Alert>
        ) : (
          unmatched.map((item) => (
            <UnmatchedCardRow
              key={item.id}
              item={item}
              onLinked={() => {
                loadUnmatched();
                onInventoryChanged();
              }}
              showNotice={showNotice}
            />
          ))
        )}
      </CardContent>
    </Card>
  );
}
