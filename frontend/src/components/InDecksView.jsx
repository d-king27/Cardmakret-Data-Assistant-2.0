import React, { useState, useEffect, useMemo } from "react";
import {
  Box,
  Card,
  CardContent,
  Typography,
  Button,
  Stack,
  Chip,
  TextField,
  MenuItem,
  Divider,
  Alert,
  Table,
  TableHead,
  TableRow,
  TableCell,
  TableBody,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Tooltip,
  Paper,
} from "@mui/material";
import StyleIcon from "@mui/icons-material/Style";
import AddCircleOutlineIcon from "@mui/icons-material/AddCircleOutline";
import UndoIcon from "@mui/icons-material/Undo";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import AutoAwesomeIcon from "@mui/icons-material/AutoAwesome";
import FolderOpenIcon from "@mui/icons-material/FolderOpen";

import {
  fetchDecks,
  fetchDeckDetail,
  createManualDeck,
  moveSingleCard,
  deleteOrDisbandDeck,
} from "../api";

const DECK_ROLES = [
  "Commander",
  "Synergy",
  "Ramp",
  "Card Draw",
  "Removal",
  "Board Wipe",
  "Protection",
  "Finisher",
  "Land",
  "Mainboard",
];

export default function InDecksView({
  allInventory,
  selectedDeckId,
  onSelectDeckId,
  onOpenAiBuilder,
  onInventoryChanged,
  showNotice,
}) {
  const [activeDecks, setActiveDecks] = useState([]);
  const [deckDetail, setDeckDetail] = useState(null);
  const [roleFilter, setRoleFilter] = useState("All");
  const [backlogCardToAdd, setBacklogCardToAdd] = useState("");
  const [backlogRoleToAdd, setBacklogRoleToAdd] = useState("Synergy");

  // Create Manual Deck Dialog
  const [createOpen, setCreateOpen] = useState(false);
  const [newDeckName, setNewDeckName] = useState("");
  const [newDeckCommanderId, setNewDeckCommanderId] = useState("");
  const [newDeckNotes, setNewDeckNotes] = useState("");

  // Export Decklist Text Dialog
  const [exportDeckText, setExportDeckText] = useState("");

  const loadDecks = async () => {
    try {
      const list = await fetchDecks("active");
      setActiveDecks(list);
      const targetId = selectedDeckId || (list.length > 0 ? list[0].id : null);
      if (targetId) {
        const detail = await fetchDeckDetail(targetId);
        setDeckDetail(detail);
      } else {
        setDeckDetail(null);
      }
    } catch (err) {
      showNotice(`Failed to load decks: ${err.message}`, "error");
    }
  };

  useEffect(() => {
    loadDecks();
  }, [selectedDeckId, allInventory]);

  // Any cards in 'in_decks' that don't have a deck_id assigned yet
  const unassignedDeckCards = useMemo(() => {
    return allInventory.filter((i) => i.category === "in_decks" && !i.deck_id);
  }, [allInventory]);

  const backlogCards = useMemo(() => {
    return allInventory.filter((i) => i.category === "backlog");
  }, [allInventory]);

  const legendaryCards = useMemo(() => {
    return allInventory.filter((i) => i.is_legendary_creature === 1);
  }, [allInventory]);

  const handleOpenDeck = async (deckId) => {
    if (onSelectDeckId) onSelectDeckId(deckId);
    try {
      const detail = await fetchDeckDetail(deckId);
      setDeckDetail(detail);
      setRoleFilter("All");
    } catch (err) {
      showNotice(`Could not open deck: ${err.message}`, "error");
    }
  };

  const handleReturnCardToBacklog = async (card) => {
    try {
      await moveSingleCard(card.id, {
        target_category: "backlog",
        move_qty: card.quantity,
      });
      showNotice(`Returned ${card.card_name} to Core Backlog.`, "info");
      onInventoryChanged();
    } catch (err) {
      showNotice(`Failed to return card: ${err.message}`, "error");
    }
  };

  const handleAddCardFromBacklog = async () => {
    if (!deckDetail || !backlogCardToAdd) return;
    try {
      await moveSingleCard(Number(backlogCardToAdd), {
        target_category: "in_decks",
        move_qty: 1,
        deck_id: deckDetail.id,
        deck_role: backlogRoleToAdd,
      });
      setBacklogCardToAdd("");
      showNotice(`Added card to "${deckDetail.name}"!`, "success");
      onInventoryChanged();
    } catch (err) {
      showNotice(`Could not add card to deck: ${err.message}`, "error");
    }
  };

  const handleAssignUnassignedCard = async (cardId, targetDeckId) => {
    if (!targetDeckId) return;
    try {
      await moveSingleCard(cardId, {
        target_category: "in_decks",
        deck_id: Number(targetDeckId),
        deck_role: "Mainboard",
      });
      showNotice("Assigned card to deck!", "success");
      onInventoryChanged();
    } catch (err) {
      showNotice(`Failed to assign card: ${err.message}`, "error");
    }
  };

  const handleDisbandDeck = async (deck) => {
    try {
      const res = await deleteOrDisbandDeck(deck.id);
      showNotice(
        `Disbanded "${deck.name}" and returned ${res.returned_to_backlog} cards to Core Backlog.`,
        "info"
      );
      if (onSelectDeckId) onSelectDeckId(null);
      setDeckDetail(null);
      onInventoryChanged();
    } catch (err) {
      showNotice(`Failed to disband deck: ${err.message}`, "error");
    }
  };

  const handleCreateManualDeck = async () => {
    if (!newDeckName.trim()) return;
    try {
      const created = await createManualDeck({
        name: newDeckName.trim(),
        commander_inventory_id: newDeckCommanderId ? Number(newDeckCommanderId) : null,
        theme_notes: newDeckNotes,
      });
      setCreateOpen(false);
      setNewDeckName("");
      setNewDeckCommanderId("");
      setNewDeckNotes("");
      if (onSelectDeckId) onSelectDeckId(created.id);
      showNotice(`Created deck "${created.name}"!`, "success");
      onInventoryChanged();
    } catch (err) {
      showNotice(`Failed to create deck: ${err.message}`, "error");
    }
  };

  const handleOpenExportModal = (detail) => {
    const cards = detail.active_cards || [];
    const lines = cards.map(
      (c) => `${c.quantity} ${c.card_name} (${c.set_code}) ${c.collector_number}`
    );
    if (detail.suggested_lands) {
      Object.entries(detail.suggested_lands).forEach(([land, count]) => {
        if (count > 0) lines.push(`${count} ${land}`);
      });
    }
    setExportDeckText(lines.join("\n"));
  };

  const activeDeckCards = deckDetail?.active_cards || [];
  const filteredDeckCards = useMemo(() => {
    if (roleFilter === "All") return activeDeckCards;
    return activeDeckCards.filter((c) => (c.deck_role || "Mainboard") === roleFilter);
  }, [activeDeckCards, roleFilter]);

  return (
    <Stack spacing={3}>
      {/* Header Toolbar */}
      <Stack
        direction={{ xs: "column", sm: "row" }}
        justifyContent="space-between"
        alignItems={{ xs: "flex-start", sm: "center" }}
        spacing={2}
      >
        <Box>
          <Typography variant="h6">
            In Decks — Organized by Deck ({activeDecks.length} Decks)
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Cards committed from the AI Deck Review (or added manually) are grouped into named decks
            below. Disbanding a deck returns all its cards to your Core Backlog.
          </Typography>
        </Box>
        <Stack direction="row" spacing={1.5}>
          <Button
            variant="outlined"
            startIcon={<AddCircleOutlineIcon />}
            onClick={() => setCreateOpen(true)}
          >
            New Manual Deck
          </Button>
          <Button
            variant="contained"
            color="secondary"
            startIcon={<AutoAwesomeIcon />}
            onClick={onOpenAiBuilder}
          >
            Build Deck with AI
          </Button>
        </Stack>
      </Stack>

      {/* Deck Cards Grid */}
      {activeDecks.length === 0 ? (
        <Alert severity="info" variant="outlined">
          You don&apos;t have any active decks yet. Click <strong>Build Deck with AI</strong> to
          assemble a Commander deck from your Core Backlog and export it here, or click{" "}
          <strong>New Manual Deck</strong>.
        </Alert>
      ) : (
        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: {
              xs: "1fr",
              sm: "repeat(2, 1fr)",
              lg: "repeat(3, 1fr)",
            },
            gap: 2.2,
          }}
        >
          {activeDecks.map((d) => {
            const isSelected = deckDetail?.id === d.id;
            return (
              <Card
                key={d.id}
                onClick={() => handleOpenDeck(d.id)}
                sx={{
                  cursor: "pointer",
                  borderColor: isSelected
                    ? "secondary.main"
                    : "rgba(148, 163, 184, 0.16)",
                  borderWidth: isSelected ? 2 : 1,
                }}
              >
                <CardContent sx={{ p: 2.2 }}>
                  <Stack direction="row" spacing={2} alignItems="center">
                    {d.commander_image_url ? (
                      <Box
                        component="img"
                        src={d.commander_image_url}
                        alt={d.commander_name}
                        sx={{
                          width: 56,
                          height: 78,
                          objectFit: "cover",
                          borderRadius: 1.5,
                          boxShadow: "0 4px 12px rgba(0,0,0,0.45)",
                        }}
                      />
                    ) : (
                      <Box
                        sx={{
                          width: 56,
                          height: 78,
                          borderRadius: 1.5,
                          bgcolor: "rgba(168, 85, 247, 0.15)",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        <StyleIcon color="secondary" />
                      </Box>
                    )}

                    <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                      <Typography variant="subtitle1" fontWeight={700} noWrap>
                        {d.name}
                      </Typography>
                      <Typography variant="caption" color="text.secondary" display="block" noWrap>
                        Commander: {d.commander_name || "Custom / None"}
                      </Typography>
                      <Stack direction="row" spacing={0.8} sx={{ mt: 1 }} flexWrap="wrap" useFlexGap>
                        <Chip
                          size="small"
                          color="secondary"
                          label={`${d.total_cards} cards`}
                        />
                        {d.color_identity && (
                          <Chip
                            size="small"
                            variant="outlined"
                            label={d.color_identity}
                          />
                        )}
                      </Stack>
                    </Box>
                  </Stack>
                </CardContent>
              </Card>
            );
          })}
        </Box>
      )}

      {/* Selected Deck Detail Workspace */}
      {deckDetail && (
        <Card sx={{ border: "1px solid rgba(168, 85, 247, 0.35)" }}>
          <CardContent sx={{ p: 3 }}>
            <Stack
              direction={{ xs: "column", md: "row" }}
              justifyContent="space-between"
              alignItems={{ xs: "flex-start", md: "center" }}
              spacing={2}
              sx={{ mb: 2 }}
            >
              <Stack direction="row" spacing={2} alignItems="center">
                <FolderOpenIcon color="secondary" fontSize="large" />
                <Box>
                  <Typography variant="h6">{deckDetail.name}</Typography>
                  <Typography variant="caption" color="text.secondary">
                    Commander: {deckDetail.commander_name || "None"} · Color Identity:{" "}
                    {deckDetail.color_identity || "Colorless"} ·{" "}
                    {activeDeckCards.reduce((acc, c) => acc + c.quantity, 0)} owned cards in deck
                  </Typography>
                </Box>
              </Stack>

              <Stack direction="row" spacing={1.5}>
                <Button
                  size="small"
                  variant="outlined"
                  startIcon={<ContentCopyIcon />}
                  onClick={() => handleOpenExportModal(deckDetail)}
                >
                  Export / Copy Decklist
                </Button>
                <Button
                  size="small"
                  variant="outlined"
                  color="error"
                  startIcon={<DeleteOutlineIcon />}
                  onClick={() => handleDisbandDeck(deckDetail)}
                >
                  Disband Deck to Backlog
                </Button>
              </Stack>
            </Stack>

            {deckDetail.ai_summary && (
              <Alert severity="info" variant="outlined" sx={{ mb: 2 }}>
                {deckDetail.ai_summary}
              </Alert>
            )}

            {/* Role Filter Bar */}
            <Stack direction="row" spacing={1} sx={{ mb: 2 }} flexWrap="wrap" useFlexGap>
              {["All", ...DECK_ROLES].map((r) => {
                const cnt =
                  r === "All"
                    ? activeDeckCards.length
                    : activeDeckCards.filter((c) => (c.deck_role || "Mainboard") === r).length;
                if (r !== "All" && cnt === 0) return null;
                return (
                  <Chip
                    key={r}
                    label={`${r} (${cnt})`}
                    color={roleFilter === r ? "secondary" : "default"}
                    variant={roleFilter === r ? "filled" : "outlined"}
                    onClick={() => setRoleFilter(r)}
                  />
                );
              })}
            </Stack>

            {/* Cards in Deck Table */}
            <Box sx={{ overflowX: "auto", mb: 2.5 }}>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Art</TableCell>
                    <TableCell>Card Name</TableCell>
                    <TableCell>Role</TableCell>
                    <TableCell>Type Line</TableCell>
                    <TableCell>Mana</TableCell>
                    <TableCell>Set</TableCell>
                    <TableCell>Qty</TableCell>
                    <TableCell align="right">Action</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {filteredDeckCards.map((c) => (
                    <TableRow key={c.id} hover>
                      <TableCell>
                        {c.image_url ? (
                          <Tooltip
                            placement="right"
                            title={
                              <Box
                                component="img"
                                src={c.image_url}
                                alt={c.card_name}
                                sx={{ width: 210, borderRadius: 2 }}
                              />
                            }
                          >
                            <Box
                              component="img"
                              src={c.image_url}
                              alt={c.card_name}
                              sx={{ width: 32, height: 44, objectFit: "cover", borderRadius: 1 }}
                            />
                          </Tooltip>
                        ) : (
                          "—"
                        )}
                      </TableCell>
                      <TableCell>
                        <Typography variant="body2" fontWeight={700}>
                          {c.card_name}
                        </Typography>
                      </TableCell>
                      <TableCell>
                        <Chip
                          size="small"
                          color={c.deck_role === "Commander" ? "warning" : "secondary"}
                          variant="outlined"
                          label={c.deck_role || "Mainboard"}
                        />
                      </TableCell>
                      <TableCell>
                        <Typography variant="caption" color="text.secondary">
                          {c.type_line || "—"}
                        </Typography>
                      </TableCell>
                      <TableCell>
                        <Typography variant="caption">{c.mana_cost || "—"}</Typography>
                      </TableCell>
                      <TableCell>
                        <Chip
                          size="small"
                          variant="outlined"
                          label={`${c.set_code} #${c.collector_number}`}
                        />
                      </TableCell>
                      <TableCell>{c.quantity}</TableCell>
                      <TableCell align="right">
                        <Button
                          size="small"
                          color="inherit"
                          startIcon={<UndoIcon fontSize="small" />}
                          onClick={() => handleReturnCardToBacklog(c)}
                        >
                          → Backlog
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Box>

            <Divider sx={{ my: 2 }} />

            {/* Pull Additional Cards from Core Backlog into this Deck */}
            <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
              <TextField
                select
                size="small"
                label={`Add Card from Core Backlog (${backlogCards.length} available)`}
                value={backlogCardToAdd}
                onChange={(e) => setBacklogCardToAdd(e.target.value)}
                fullWidth
              >
                {backlogCards.map((c) => (
                  <MenuItem key={c.id} value={String(c.id)}>
                    {c.card_name} [{c.color_identity || "C"}] — {c.type_line || c.set_code} (Qty:{" "}
                    {c.quantity})
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                select
                size="small"
                label="Role"
                value={backlogRoleToAdd}
                onChange={(e) => setBacklogRoleToAdd(e.target.value)}
                sx={{ minWidth: 145 }}
              >
                {DECK_ROLES.map((r) => (
                  <MenuItem key={r} value={r}>
                    {r}
                  </MenuItem>
                ))}
              </TextField>
              <Button
                variant="contained"
                color="secondary"
                startIcon={<AddCircleOutlineIcon />}
                disabled={!backlogCardToAdd}
                onClick={handleAddCardFromBacklog}
                sx={{ minWidth: 165 }}
              >
                Add to Deck
              </Button>
            </Stack>
          </CardContent>
        </Card>
      )}

      {/* Unassigned Deck Cards (if any cards were moved to In Decks without a deck_id) */}
      {unassignedDeckCards.length > 0 && (
        <Card>
          <CardContent sx={{ p: 2.5 }}>
            <Typography variant="subtitle1" fontWeight={700} gutterBottom>
              Unassigned Deck Cards ({unassignedDeckCards.length})
            </Typography>
            <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 2 }}>
              These cards were moved to &quot;In Decks&quot; without picking a specific deck folder.
              Assign them below or return them to Core Backlog:
            </Typography>
            <Stack spacing={1.2}>
              {unassignedDeckCards.map((c) => (
                <Paper
                  key={c.id}
                  variant="outlined"
                  sx={{
                    p: 1.5,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    flexWrap: "wrap",
                    gap: 1.5,
                  }}
                >
                  <Typography variant="body2" fontWeight={600}>
                    {c.quantity}x {c.card_name} ({c.set_code} #{c.collector_number})
                  </Typography>
                  <Stack direction="row" spacing={1.5}>
                    {activeDecks.length > 0 && (
                      <TextField
                        select
                        size="small"
                        label="Assign to Deck"
                        value=""
                        onChange={(e) => handleAssignUnassignedCard(c.id, e.target.value)}
                        sx={{ minWidth: 190 }}
                      >
                        {activeDecks.map((d) => (
                          <MenuItem key={d.id} value={d.id}>
                            {d.name}
                          </MenuItem>
                        ))}
                      </TextField>
                    )}
                    <Button
                      size="small"
                      variant="outlined"
                      startIcon={<UndoIcon />}
                      onClick={() => handleReturnCardToBacklog(c)}
                    >
                      Return to Backlog
                    </Button>
                  </Stack>
                </Paper>
              ))}
            </Stack>
          </CardContent>
        </Card>
      )}

      {/* Create Manual Deck Dialog */}
      <Dialog open={createOpen} onClose={() => setCreateOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle>Create New Deck</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2}>
            <TextField
              label="Deck Name *"
              placeholder="e.g. Jan Jansen Artifact Aristocrats"
              value={newDeckName}
              onChange={(e) => setNewDeckName(e.target.value)}
              size="small"
              fullWidth
            />
            <TextField
              select
              label="Commander (optional)"
              value={newDeckCommanderId}
              onChange={(e) => setNewDeckCommanderId(e.target.value)}
              size="small"
              fullWidth
            >
              <MenuItem value="">None / Non-Commander Deck</MenuItem>
              {legendaryCards.map((c) => (
                <MenuItem key={c.id} value={String(c.id)}>
                  {c.card_name} [{c.color_identity || "C"}]
                </MenuItem>
              ))}
            </TextField>
            <TextField
              label="Theme / Notes"
              value={newDeckNotes}
              onChange={(e) => setNewDeckNotes(e.target.value)}
              size="small"
              fullWidth
            />
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button onClick={() => setCreateOpen(false)} color="inherit">
            Cancel
          </Button>
          <Button
            onClick={handleCreateManualDeck}
            variant="contained"
            disabled={!newDeckName.trim()}
          >
            Create Deck
          </Button>
        </DialogActions>
      </Dialog>

      {/* Export Moxfield / Text Decklist Modal */}
      <Dialog
        open={Boolean(exportDeckText)}
        onClose={() => setExportDeckText("")}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle>Export Decklist (Moxfield / Archidekt Format)</DialogTitle>
        <DialogContent dividers>
          <TextField
            multiline
            minRows={12}
            maxRows={20}
            value={exportDeckText}
            fullWidth
            InputProps={{ readOnly: true }}
          />
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button onClick={() => setExportDeckText("")} color="inherit">
            Close
          </Button>
          <Button
            variant="contained"
            startIcon={<ContentCopyIcon />}
            onClick={() => {
              navigator.clipboard.writeText(exportDeckText);
              showNotice("Copied decklist to clipboard!", "success");
            }}
          >
            Copy to Clipboard
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}
