// server/src/routes/profile.js - self-service profile edits
import express from "express";
import { requireAuth } from "../authMiddleware.js";
import * as db from "../db.js";
import { rateLimit } from "../rateLimit.js";
import { publicUser, tokenFor } from "../userPayload.js";
import { validateDisplayName } from "../displayName.js";

const router = express.Router();

// Per authenticated user (falls back to IP bucket inside rateLimit if no userId)
const renameLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 20,
  key: (req) => `rename:${req.userId || req.ip}`,
});

router.patch("/display-name", requireAuth, renameLimiter, async (req, res) => {
  try {
    const check = validateDisplayName(req.body?.displayName);
    if (check.error) return res.status(400).json({ error: check.error });
    const displayName = check.name;

    const existing = await db.getUserById(req.userId);
    if (!existing) return res.status(404).json({ error: "User not found" });

    const user = await db.updateUser(req.userId, { displayName });
    if (!user) return res.status(404).json({ error: "User not found" });

    // Live propagation to connected sockets and any seat in a room
    const renamePlayer = req.app.get("renamePlayer");
    if (typeof renamePlayer === "function") {
      try {
        renamePlayer(user.id, user.display_name);
      } catch (err) {
        console.error("renamePlayer error:", err);
      }
    }

    res.json({ user: publicUser(user), token: tokenFor(user) });
  } catch (err) {
    console.error("Rename error:", err);
    res.status(500).json({ error: "Failed to update display name" });
  }
});

export default router;
