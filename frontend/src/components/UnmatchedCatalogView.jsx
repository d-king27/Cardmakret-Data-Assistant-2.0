import React, { useState, useEffect } from "react";
import {
  Box,
  Card,
  CardContent,
  Typography,
  TextField,
  Button,
  Stack,
  MenuItem,
  Chip,
  Alert,
  Table,
  TableHead,
  TableRow,
  TableCell,
  TableBody,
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
      sx={{ p: 2, mb: 2, bgcolor: "rgba(15, 23, 42, 0.55)", borderRadius: 2 }}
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
              label={`Current CM ID: ${item.cardmarket_id || "None"}`}
            />
          </Stack>
        </Stack>

        <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
          <TextField
            label="Search Cardmarket Catalog"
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
            Find
          </Button>
        </Stack>

        {candidates.length > 0 ? (
          <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
            <TextField
              select
              label={`Matching Cardmarket Products (${candidates.length})`}
              value={selectedCmId}
              onChange={(e) => setSelectedCmId(e.target.value)}
              size="small"
              fullWidth
            >
              {candidates.map((c) => (
                <MenuItem key={c.cardmarket_id} value={c.cardmarket_id}>
                  [{c.cardmarket_id}] {c.name} — Trend: €{(c.trend_eur ?? 0).toFixed(2)} | Low: €
                  {(c.low_eur ?? 0).toFixed(2)} | Foil Trend: €{(c.foil_trend_eur ?? 0).toFixed(2)}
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
              Save CM ID
            </Button>
          </Stack>
        )}
      </Stack>
    </Paper>
  );
}

export default function UnmatchedCatalogView({ onInventoryChanged, showNotice }) {
  const [unmatched, setUnmatched] = useState([]);
  const [catalogQuery, setCatalogQuery] = useState("");
  const [catalogResults, setCatalogResults] = useState([]);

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

  const handleCatalogSearch = async (e) => {
    if (e) e.preventDefault();
    if (!catalogQuery.trim()) return;
    try {
      const rows = await searchCmCatalog(catalogQuery, 40);
      setCatalogResults(rows);
    } catch (err) {
      showNotice(`Catalog search failed: ${err.message}`, "error");
    }
  };

  return (
    <Box
      sx={{
        display: "grid",
        gridTemplateColumns: { xs: "1fr", lg: "1.15fr 1fr" },
        gap: 3,
      }}
    >
      <Card>
        <CardContent sx={{ p: 3 }}>
          <Typography variant="h6" gutterBottom>
            Unmatched Inventory Cards ({unmatched.length})
          </Typography>
          {unmatched.length === 0 ? (
            <Alert severity="success" variant="outlined">
              Every card in your inventory is matched to a live Cardmarket product price!
            </Alert>
          ) : (
            <>
              <Alert severity="warning" variant="outlined" sx={{ mb: 2 }}>
                Make sure you have clicked <strong>Sync Cardmarket Prices</strong> in the left
                sidebar first. Any remaining unmatched or preview printings can be linked below:
              </Alert>
              {unmatched.map((item) => (
                <UnmatchedCardRow
                  key={item.id}
                  item={item}
                  onLinked={() => {
                    loadUnmatched();
                    onInventoryChanged();
                  }}
                  showNotice={showNotice}
                />
              ))}
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardContent sx={{ p: 3 }}>
          <Typography variant="h6" gutterBottom>
            Cardmarket Daily Catalog Explorer
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            Search across the synced <code>cm_prices</code> table by card name or{" "}
            <code>idProduct</code>.
          </Typography>

          <Box component="form" onSubmit={handleCatalogSearch} sx={{ mb: 2.5 }}>
            <Stack direction="row" spacing={1.5}>
              <TextField
                label="Search Cardmarket Catalog"
                placeholder="e.g. Lightning Helix, Sheoldred, or idProduct..."
                value={catalogQuery}
                onChange={(e) => setCatalogQuery(e.target.value)}
                size="small"
                fullWidth
              />
              <Button type="submit" variant="contained" startIcon={<SearchIcon />}>
                Search
              </Button>
            </Stack>
          </Box>

          {catalogResults.length > 0 && (
            <Box sx={{ maxHeight: 540, overflow: "auto" }}>
              <Table size="small" stickyHeader>
                <TableHead>
                  <TableRow>
                    <TableCell>CM ID</TableCell>
                    <TableCell>Product Name</TableCell>
                    <TableCell align="right">Trend (€)</TableCell>
                    <TableCell align="right">Low (€)</TableCell>
                    <TableCell align="right">Foil Trend (€)</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {catalogResults.map((r) => (
                    <TableRow key={r.cardmarket_id} hover>
                      <TableCell>{r.cardmarket_id}</TableCell>
                      <TableCell>{r.name}</TableCell>
                      <TableCell align="right">
                        {r.trend_eur != null ? `€${r.trend_eur.toFixed(2)}` : "—"}
                      </TableCell>
                      <TableCell align="right">
                        {r.low_eur != null ? `€${r.low_eur.toFixed(2)}` : "—"}
                      </TableCell>
                      <TableCell align="right">
                        {r.foil_trend_eur != null ? `€${r.foil_trend_eur.toFixed(2)}` : "—"}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Box>
          )}
        </CardContent>
      </Card>
    </Box>
  );
}
