
import express from "express";
import { db } from "../firebaseAdmin.js";
import {
  verifyToken,
  requireStationeryAdmin,
} from "../middleware/authMiddleware.js";

const router = express.Router();

const itemsRef = db.collection("items");

// Only Stationery Admin and Super Admin can access reorder management.
router.use(verifyToken, requireStationeryAdmin);

// GET ALL ITEMS THAT NEED REORDERING
router.get("/", async (req, res) => {
  try {
    const snapshot = await itemsRef.get();

    const reorderItems = [];

    snapshot.docs.forEach((doc) => {
      const item = doc.data();

      // Exclude deleted and inactive items.
      if (
        item.isDeleted === true ||
        item.isActive !== true
      ) {
        return;
      }

      const openingStock = Number(item.openingStock ?? 0);
      const receivedIn = Number(item.receivedIn ?? 0);
      const issuedOut = Number(item.issuedOut ?? 0);

      // Validate stock values.
      if (
        !Number.isFinite(openingStock) ||
        !Number.isFinite(receivedIn) ||
        !Number.isFinite(issuedOut)
      ) {
        console.error(
          `Invalid stock values for item: ${doc.id}`
        );
        return;
      }

      const currentBalance =
        openingStock + receivedIn - issuedOut;

      const rawReorderLevel = item.reorderLevel;

      const reorderLevel =
        rawReorderLevel === null ||
        rawReorderLevel === undefined ||
        rawReorderLevel === ""
          ? null
          : Number(rawReorderLevel);

      if (
        reorderLevel !== null &&
        (
          !Number.isFinite(reorderLevel) ||
          reorderLevel < 0
        )
      ) {
        console.error(
          `Invalid reorder level for item: ${doc.id}`
        );
        return;
      }

      // Items without a reorder level are excluded.
      if (reorderLevel === null) {
        return;
      }

      // Include items at or below reorder level.
      if (currentBalance <= reorderLevel) {
        reorderItems.push({
          id: doc.id,
          name: item.name || "",
          unit: item.unit || "",
          currentBalance,
          reorderLevel,

          shortage: Math.max(
            0,
            reorderLevel - currentBalance
          ),

          status: "Reorder Required",
        });
      }
    });

    // Sort lowest stock first.
    reorderItems.sort(
      (a, b) => a.currentBalance - b.currentBalance
    );

    return res.status(200).json({
      success: true,
      totalReorderItems: reorderItems.length,
      items: reorderItems,
    });
  } catch (error) {
    console.error("Reorder management error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to load reorder items.",
    });
  }
});

export default router;
