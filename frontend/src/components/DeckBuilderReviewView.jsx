import React, { useState, useEffect, useMemo } from "react";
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
  Divider,
  Alert,
  CircularProgress,
  Checkbox,
  Table,
  TableHead,
  TableRow,
  TableCell,
  TableBody,
  Tooltip,
} from "@mui/material";
import AutoAwesomeIcon from "@mui/icons-material/AutoAwesome";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import AddCircleOutlineIcon from "@mui/icons-material/AddCircleOutline";

import {
  generateAiDeckDraft,
  fetchDecks,
  fetchDeckDetail,
  updateDraftCard,
  addCardToDraftDeck,
  commitDraftDeck,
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
];

export default function DeckBuilderReviewView({
  allInventory,
  preselectedCommanderId,
  onDeckCommitted,
  onInventoryChanged,
  showNotice,
}) {
  // Minimalist provider selector: Anthropic / Google / OpenAI (models configured in ai_config.json & .env)
  const [selectedProvider, setSelectedProvider] = useState("anthropic");
  const [commanderId, setCommanderId] = useState("");
  const [themeNotes, setThemeNotes] = useState("");
  const [generating, setGenerating] = useState(false);

  // Draft decks & active draft detail
  const [draftDecks, setDraftDecks] = useState([]);
  const [activeDraft, setActiveDraft] = useState(null);
  const [customDeckName, setCustomDeckName] = useState("");
  const [roleFilter, setRoleFilter] = useState("All");
  const [extraCardId, setExtraCardId] = useState("");
  const [extraCardRole, setExtraCardRole] = useState("Synergy");
  const [committing, setCommitting] = useState(false);

  const legendaryCandidates = useMemo(() => {
    return allInventory.filter(
      (i) =>
        i.is_legendary_creature === 1 ||
        ((i.type_line || "").toLowerCase().includes("legendary") &&
          (i.type_line || "").toLowerCase().includes("creature"))
    );
  }, [allInventory]);

  const loadDrafts = async () => {
    try {
      const drafts = await fetchDecks("draft");
      setDraftDecks(drafts);
      if (drafts.length > 0 && !activeDraft) {
        const detail = await fetchDeckDetail(drafts[0].id);
        setActiveDraft(detail);
        setCustomDeckName(detail.name || "");
      }
    } catch (err) {
      showNotice(`Failed to load drafts: ${err.message}`, "error");
    }
  };

  useEffect(() => {
    loadDrafts();
  }, []);

  useEffect(() => {
    if (preselectedCommanderId) {
      setCommanderId(String(preselectedCommanderId));
    } else if (!commanderId && legendaryCandidates.length > 0) {
      setCommanderId(String(legendaryCandidates[0].id));
    }
  }, [preselectedCommanderId, legendaryCandidates]);

  const handleGenerateDeck = async () => {
    if (!commanderId) {
      showNotice("Please select a Commander first.", "warning");
      return;
    }
    setGenerating(true);
    try {
      const detail = await generateAiDeckDraft({
        commander_inventory_id: Number(commanderId),
        provider: selectedProvider,
        model: "auto",
        theme_notes: themeNotes,
        include_listed_cards: false,
      });
      setActiveDraft(detail);
      setCustomDeckName(detail.name || "");
      const drafts = await fetchDecks("draft");
      setDraftDecks(drafts);
      showNotice(
        `Assembled "${detail.name}" (${detail.draft_cards?.length || 0} cards) for review!`,
        "success"
      );
      onInventoryChanged();
    } catch (err) {
      showNotice(`Deck generation failed: ${err.message}`, "error");
    } finally {
      setGenerating(false);
    }
  };

  const handleSelectDraft = async (deckId) => {
    try {
      const detail = await fetchDeckDetail(deckId);
      setActiveDraft(detail);
      setCustomDeckName(detail.name || "");
    } catch (err) {
      showNotice(`Could not load draft: ${err.message}`, "error");
    }
  };

  const handleToggleDraftCard = async (draftCard, checked) => {
    try {
      await updateDraftCard(draftCard.draft_card_id, { included: checked });
      const detail = await fetchDeckDetail(activeDraft.id);
      setActiveDraft(detail);
    } catch (err) {
      showNotice(`Failed to update card: ${err.message}`, "error");
    }
  };

  const handleChangeDraftRole = async (draftCard, newRole) => {
    try {
      await updateDraftCard(draftCard.draft_card_id, { role: newRole });
      const detail = await fetchDeckDetail(activeDraft.id);
      setActiveDraft(detail);
    } catch (err) {
      showNotice(`Failed to update role: ${err.message}`, "error");
    }
  };

  const handleAddExtraBacklogCard = async () => {
    if (!activeDraft || !extraCardId) return;
    try {
      await addCardToDraftDeck(activeDraft.id, {
        inventory_id: Number(extraCardId),
        quantity: 1,
        role: extraCardRole,
        reason: "Manually added during Deck Review",
      });
      setExtraCardId("");
      const detail = await fetchDeckDetail(activeDraft.id);
      setActiveDraft(detail);
      showNotice("Added card to draft!", "success");
    } catch (err) {
      showNotice(`Failed to add card: ${err.message}`, "error");
    }
  };

  const handleCommitDeck = async () => {
    if (!activeDraft) return;
    setCommitting(true);
    try {
      const res = await commitDraftDeck(activeDraft.id, customDeckName);
      showNotice(
        `Exported "${customDeckName || activeDraft.name}" (${res.moved_cards} cards) to In Decks!`,
        "success"
      );
      setActiveDraft(null);
      const drafts = await fetchDecks("draft");
      setDraftDecks(drafts);
      onInventoryChanged();
      if (onDeckCommitted) {
        onDeckCommitted(res.deck_id);
      }
    } catch (err) {
      showNotice(`Export failed: ${err.message}`, "error");
    } finally {
      setCommitting(false);
    }
  };

  const handleDiscardDraft = async (deckId) => {
    try {
      await deleteOrDisbandDeck(deckId);
      const drafts = await fetchDecks("draft");
      setDraftDecks(drafts);
      if (activeDraft?.id === deckId) {
        if (drafts.length > 0) {
          const detail = await fetchDeckDetail(drafts[0].id);
          setActiveDraft(detail);
          setCustomDeckName(detail.name || "");
        } else {
          setActiveDraft(null);
        }
      }
      showNotice("Discarded draft.", "info");
      onInventoryChanged();
    } catch (err) {
      showNotice(`Failed to discard draft: ${err.message}`, "error");
    }
  };

  const draftCards = activeDraft?.draft_cards || [];
  const filteredDraftCards = useMemo(() => {
    if (roleFilter === "All") return draftCards;
    return draftCards.filter((c) => c.role === roleFilter);
  }, [draftCards, roleFilter]);

  const includedCount = useMemo(() => {
    return draftCards
      .filter((c) => c.included)
      .reduce((acc, c) => acc + (c.draft_quantity || 1), 0);
  }, [draftCards]);

  const includedTrendTotal = useMemo(() => {
    return draftCards
      .filter((c) => c.included)
      .reduce(
        (acc, c) => acc + (c.effective_trend_eur || 0) * (c.draft_quantity || 1),
        0
      );
  }, [draftCards]);

  const remainingBacklogCards = useMemo(() => {
    if (!activeDraft) return [];
    const inDraftIds = new Set(draftCards.map((c) => Number(c.inventory_id)));
    return allInventory.filter(
      (i) => i.category === "backlog" && !inDraftIds.has(Number(i.id))
    );
  }, [allInventory, activeDraft, draftCards]);

  return (
    <Stack spacing={2.5}>
      {/* Minimalist Top Bar: Commander + Provider (Anthropic / Google / OpenAI) + Theme + Assemble */}
      <Card>
        <CardContent sx={{ p: 2.5 }}>
          <Typography variant="h6" gutterBottom>
            AI Commander Deck Builder
          </Typography>

          <Stack
            direction={{ xs: "column", md: "row" }}
            spacing={1.5}
            alignItems={{ xs: "stretch", md: "center" }}
          >
            <TextField
              select
              label={`Commander (${legendaryCandidates.length} available)`}
              value={commanderId}
              onChange={(e) => setCommanderId(e.target.value)}
              size="small"
              sx={{ flex: 1.5, minWidth: 240 }}
            >
              {legendaryCandidates.map((c) => (
                <MenuItem key={c.id} value={String(c.id)}>
                  {c.card_name} [{c.color_identity || "C"}] ({c.set_code})
                </MenuItem>
              ))}
            </TextField>

            <TextField
              select
              label="AI Provider"
              value={selectedProvider}
              onChange={(e) => setSelectedProvider(e.target.value)}
              size="small"
              sx={{ minWidth: 155 }}
            >
              <MenuItem value="anthropic">Anthropic</MenuItem>
              <MenuItem value="google">Google</MenuItem>
              <MenuItem value="openai">OpenAI</MenuItem>
            </TextField>

            <TextField
              label="Theme / Strategy (optional)"
              placeholder="e.g. Artifact tokens & sacrifice..."
              value={themeNotes}
              onChange={(e) => setThemeNotes(e.target.value)}
              size="small"
              sx={{ flex: 1.4, minWidth: 220 }}
            />

            <Button
              variant="contained"
              startIcon={
                generating ? <CircularProgress size={16} color="inherit" /> : <AutoAwesomeIcon />
              }
              disabled={generating || !commanderId}
              onClick={handleGenerateDeck}
              sx={{ minWidth: 170, py: 1 }}
            >
              {generating ? "Building..." : "Assemble Deck"}
            </Button>
          </Stack>
        </CardContent>
      </Card>

      {/* Deck Review Interface */}
      {draftDecks.length > 0 && activeDraft && (
        <Card>
          <CardContent sx={{ p: 2.5 }}>
            {draftDecks.length > 1 && (
              <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 2 }} flexWrap="wrap">
                <Typography variant="caption" color="text.secondary">
                  Drafts:
                </Typography>
                {draftDecks.map((d) => (
                  <Chip
                    key={d.id}
                    size="small"
                    label={`${d.name} (${d.total_cards})`}
                    color={d.id === activeDraft.id ? "primary" : "default"}
                    variant={d.id === activeDraft.id ? "filled" : "outlined"}
                    onClick={() => handleSelectDraft(d.id)}
                  />
                ))}
              </Stack>
            )}

            <Stack
              direction={{ xs: "column", md: "row" }}
              justifyContent="space-between"
              alignItems={{ xs: "stretch", md: "center" }}
              spacing={2}
              sx={{ mb: 2 }}
            >
              <Stack direction="row" spacing={1.5} alignItems="center">
                {activeDraft.commander_image_url && (
                  <Box
                    component="img"
                    src={activeDraft.commander_image_url}
                    alt={activeDraft.commander_name}
                    sx={{ width: 48, height: 66, objectFit: "cover", borderRadius: 1 }}
                  />
                )}
                <TextField
                  label="Deck Name"
                  value={customDeckName}
                  onChange={(e) => setCustomDeckName(e.target.value)}
                  size="small"
                  sx={{ minWidth: 280 }}
                />
                <Chip
                  size="small"
                  color="primary"
                  variant="outlined"
                  label={`${includedCount} cards selected`}
                />
              </Stack>

              <Stack direction="row" spacing={1.2}>
                <Button
                  size="small"
                  variant="outlined"
                  color="error"
                  startIcon={<DeleteOutlineIcon />}
                  onClick={() => handleDiscardDraft(activeDraft.id)}
                >
                  Discard
                </Button>
                <Button
                  variant="contained"
                  color="success"
                  startIcon={
                    committing ? (
                      <CircularProgress size={16} color="inherit" />
                    ) : (
                      <CheckCircleIcon />
                    )
                  }
                  disabled={committing || includedCount === 0}
                  onClick={handleCommitDeck}
                >
                  Export ({includedCount}) to In Decks
                </Button>
              </Stack>
            </Stack>

            {activeDraft.ai_summary && (
              <Alert severity="info" variant="outlined" sx={{ mb: 2, py: 0.5 }}>
                {activeDraft.ai_summary}
              </Alert>
            )}

            {/* Role Filter Chips */}
            <Stack direction="row" spacing={0.8} sx={{ mb: 1.5 }} flexWrap="wrap" useFlexGap>
              {["All", ...DECK_ROLES].map((role) => {
                const count =
                  role === "All"
                    ? draftCards.length
                    : draftCards.filter((c) => c.role === role).length;
                if (role !== "All" && count === 0) return null;
                return (
                  <Chip
                    key={role}
                    size="small"
                    label={`${role} (${count})`}
                    color={roleFilter === role ? "primary" : "default"}
                    variant={roleFilter === role ? "filled" : "outlined"}
                    onClick={() => setRoleFilter(role)}
                  />
                );
              })}
            </Stack>

            {/* Recommended Cards Table */}
            <Box sx={{ overflowX: "auto", mb: 2 }}>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell padding="checkbox">Include</TableCell>
                    <TableCell>Art</TableCell>
                    <TableCell>Card</TableCell>
                    <TableCell>Role</TableCell>
                    <TableCell>Notes / Reason</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {filteredDraftCards.map((dc) => (
                    <TableRow
                      key={dc.draft_card_id}
                      hover
                      sx={{ opacity: dc.included ? 1 : 0.45 }}
                    >
                      <TableCell padding="checkbox">
                        <Checkbox
                          size="small"
                          checked={Boolean(dc.included)}
                          onChange={(e) => handleToggleDraftCard(dc, e.target.checked)}
                        />
                      </TableCell>
                      <TableCell>
                        {dc.image_url ? (
                          <Tooltip
                            placement="right"
                            title={
                              <Box
                                component="img"
                                src={dc.image_url}
                                alt={dc.card_name}
                                sx={{ width: 200, borderRadius: 2 }}
                              />
                            }
                          >
                            <Box
                              component="img"
                              src={dc.image_url}
                              alt={dc.card_name}
                              sx={{ width: 28, height: 38, objectFit: "cover", borderRadius: 0.8 }}
                            />
                          </Tooltip>
                        ) : (
                          "—"
                        )}
                      </TableCell>
                      <TableCell>
                        <Typography variant="body2" fontWeight={600}>
                          {dc.card_name}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          {dc.type_line || dc.set_code}
                        </Typography>
                      </TableCell>
                      <TableCell>
                        <TextField
                          select
                          size="small"
                          value={dc.role || "Synergy"}
                          onChange={(e) => handleChangeDraftRole(dc, e.target.value)}
                          sx={{ minWidth: 120 }}
                        >
                          {DECK_ROLES.map((r) => (
                            <MenuItem key={r} value={r}>
                              {r}
                            </MenuItem>
                          ))}
                        </TextField>
                      </TableCell>
                      <TableCell sx={{ maxWidth: 420 }}>
                        <Typography variant="caption" color="text.secondary">
                          {dc.reason}
                        </Typography>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Box>

            <Divider sx={{ my: 1.5 }} />

            {/* Add Additional Cards from Backlog into Draft */}
            <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
              <TextField
                select
                size="small"
                label={`Add card from Backlog (${remainingBacklogCards.length} available)`}
                value={extraCardId}
                onChange={(e) => setExtraCardId(e.target.value)}
                fullWidth
              >
                {remainingBacklogCards.map((c) => (
                  <MenuItem key={c.id} value={String(c.id)}>
                    {c.card_name} [{c.color_identity || "C"}] — {c.type_line || c.set_code}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                select
                size="small"
                label="Role"
                value={extraCardRole}
                onChange={(e) => setExtraCardRole(e.target.value)}
                sx={{ minWidth: 135 }}
              >
                {DECK_ROLES.map((r) => (
                  <MenuItem key={r} value={r}>
                    {r}
                  </MenuItem>
                ))}
              </TextField>
              <Button
                variant="outlined"
                startIcon={<AddCircleOutlineIcon />}
                disabled={!extraCardId}
                onClick={handleAddExtraBacklogCard}
                sx={{ minWidth: 150 }}
              >
                Add to Draft
              </Button>
            </Stack>
          </CardContent>
        </Card>
      )}
    </Stack>
  );
}
