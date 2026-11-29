import React, { useState, useEffect } from "react";
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  TextField,
  MenuItem,
  Stack,
  Typography,
  Chip,
  Box,
} from "@mui/material";

const CATEGORIES = [
  { value: "backlog", label: "Core Backlog" },
  { value: "listed", label: "Listed in Cardmarket" },
  { value: "in_decks", label: "In Decks" },
];

export default function SplitMoveDialog({ open, card, onClose, onConfirm }) {
  const [targetCategory, setTargetCategory] = useState("listed");
  const [moveQty, setMoveQty] = useState(1);
  const [listedPrice, setListedPrice] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (card) {
      const defaultDest = card.category === "backlog" ? "listed" : "in_decks";
      setTargetCategory(defaultDest);
      setMoveQty(card.quantity || 1);
      const defaultPrice =
        card.listed_price_eur ?? card.effective_trend_eur ?? "";
      setListedPrice(defaultPrice !== "" && defaultPrice !== null ? String(defaultPrice) : "");
    }
  }, [card]);

  if (!card) return null;

  const handleConfirm = async () => {
    setSubmitting(true);
    try {
      const parsedPrice =
        targetCategory === "listed" && listedPrice !== ""
          ? parseFloat(listedPrice)
          : null;
      await onConfirm(card.id, {
        target_category: targetCategory,
        move_qty: Math.min(Math.max(1, Number(moveQty) || 1), card.quantity),
        listed_price_eur: parsedPrice,
      });
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle>Move / Split Card Stack</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2.5}>
          <Box>
            <Typography variant="subtitle1" fontWeight={700}>
              {card.card_name}
            </Typography>
            <Stack direction="row" spacing={1} sx={{ mt: 0.5 }}>
              <Chip size="small" label={`${card.set_code} #${card.collector_number}`} />
              <Chip size="small" label={card.condition} />
              {card.is_foil ? <Chip size="small" color="warning" label="Foil" /> : null}
              <Chip size="small" variant="outlined" label={`Available: ${card.quantity}`} />
            </Stack>
          </Box>

          <TextField
            select
            label="Target Category"
            value={targetCategory}
            onChange={(e) => setTargetCategory(e.target.value)}
            fullWidth
            size="small"
          >
            {CATEGORIES.map((c) => (
              <MenuItem key={c.value} value={c.value}>
                {c.label}
              </MenuItem>
            ))}
          </TextField>

          <TextField
            type="number"
            label={`Quantity to Move (max ${card.quantity})`}
            value={moveQty}
            onChange={(e) => setMoveQty(e.target.value)}
            inputProps={{ min: 1, max: card.quantity }}
            fullWidth
            size="small"
            helperText={
              Number(moveQty) < card.quantity
                ? `Splits ${moveQty} copy/copies into ${
                    CATEGORIES.find((c) => c.value === targetCategory)?.label
                  } and leaves ${card.quantity - Number(moveQty)} here.`
                : "Moves the entire stack."
            }
          />

          {targetCategory === "listed" && (
            <TextField
              type="number"
              label="Listed Price (€ EUR)"
              value={listedPrice}
              onChange={(e) => setListedPrice(e.target.value)}
              inputProps={{ min: 0, step: 0.05 }}
              fullWidth
              size="small"
              helperText={
                card.effective_trend_eur != null
                  ? `Cardmarket Trend: €${Number(card.effective_trend_eur).toFixed(2)}`
                  : "Optional listed price in EUR"
              }
            />
          )}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 2 }}>
        <Button onClick={onClose} color="inherit">
          Cancel
        </Button>
        <Button onClick={handleConfirm} variant="contained" disabled={submitting}>
          Move Cards
        </Button>
      </DialogActions>
    </Dialog>
  );
}
