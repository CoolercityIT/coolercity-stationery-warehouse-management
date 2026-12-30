
import express from "express";
import { db } from "../firebaseAdmin.js";
import {
  verifyToken,
  requireWarehouseAdmin,
} from "../middleware/authMiddleware.js";

const router = express.Router();

router.use(verifyToken, requireWarehouseAdmin);

const outlets = [
  ["Shop 001", "Bambalapitiya"],
  ["Shop 002", "Ratnapura"],
  ["Shop 003", "Gampaha"],
  ["Shop 004", "N/A"],
  ["Shop 005", "N/A"],
  ["Shop 006", "Maharagama"],
  ["Shop 007", "Galle - 01"],
  ["Shop 008", "Nugegoda - 01"],
  ["Shop 009", "Green Gall Face"],
  ["Shop 010", "Horana"],
  ["Shop 011", "Jaffna - 01"],
  ["Shop 012", "Matara - 01"],
  ["Shop 013", "Galle 02"],
  ["Shop 014", "Nugegoda 02"],
  ["Shop 015", "Matara 02"],
  ["Shop 016", "Negombo 1"],
  ["Shop 017", "Kurunegala 1"],
  ["Shop 018", "Kurunegala 2"],
  ["Shop 019", "Eheliyagoda"],
  ["Shop 020", "Katunayaka 2"],
  ["Shop 021", "Jaffna 2"],
  ["Shop 022", "Wattala"],
  ["Shop 023", "Gampola"],
  ["Shop 024", "Galle 3"],
  ["Shop 025", "Malabe"],
  ["Shop 026", "Kandy"],
  ["Shop 027", "Maharagama 2"],
  ["Shop 028", "Matale"],
  ["Shop 029", "Jaffna 3"],
  ["Shop 030", "Kurunegala 3"],
  ["Shop 031", "Gothatuwa"],
  ["Shop 032", "Mount Lavinia"],
  ["Shop 033", "N/A"],
  ["Shop 034", "N/A"],
  ["Shop 035", "Kandy 2"],
  ["Shop 036", "Kaththankudy"],
  ["Shop 037", "Puttalam"],
  ["Shop 038", "N/A"],
  ["Shop 039", "N/A"],
  ["Shop 040", "N/A"],
];

// GET: Retrieve active warehouse outlets.
// Initialize missing default outlets without overwriting existing records.
router.get("/", async (req, res) => {
  try {
    const collection = db.collection("warehouseOutlets");

    const batch = db.batch();

    outlets.forEach(([outletCode, shopName]) => {
      const documentId = outletCode.replace(/\s/g, "");
      const outletRef = collection.doc(documentId);

      batch.set(
        outletRef,
        {
          outletCode,
          shopName,
          isActive: true,
          createdAt: new Date(),
        },
        { merge: true }
      );
    });

    await batch.commit();

    const snapshot = await collection
      .where("isActive", "==", true)
      .get();

    const result = snapshot.docs
      .map((doc) => ({
        id: doc.id,
        ...doc.data(),
      }))
      .sort((a, b) =>
        a.outletCode.localeCompare(b.outletCode)
      );

    return res.status(200).json({
      success: true,
      count: result.length,
      outlets: result,
    });
  } catch (error) {
    console.error("Warehouse outlets error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to load outlets",
    });
  }
});

export default router;
