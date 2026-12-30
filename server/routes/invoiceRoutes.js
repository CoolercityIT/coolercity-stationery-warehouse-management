
import express from "express";
import { db } from "../firebaseAdmin.js";
import {
  verifyToken,
  requireReceiptingAdmin,
} from "../middleware/authMiddleware.js";

const router = express.Router();

const invoicesRef = db.collection("invoices");
const countersRef = db.collection("invoiceCounters");

// All invoice routes require receipting administrator access.
router.use(verifyToken, requireReceiptingAdmin);

// --------------------------------------------------
// HELPERS
// --------------------------------------------------

const clean = (value) =>
  typeof value === "string" ? value.trim() : "";

const getCurrentInvoicePrefix = () => {
  const now = new Date();

  const year = String(now.getFullYear()).slice(-2);

  const month = now
    .toLocaleString("en-US", {
      month: "short",
      timeZone: "Asia/Colombo",
    })
    .toUpperCase();

  return {
    year,
    month,
    counterId: `${year}${month}`,
    prefix: `${year}${month}_HO`,
  };
};

// Remove fields that must only be controlled by the backend.
const removeProtectedFields = (data) => {
  const cleanedData = { ...data };

  [
    "id",
    "invoiceNumber",
    "invoiceYearMonth",
    "invoiceSequence",
    "createdAt",
    "createdBy",
    "updatedAt",
    "updatedBy",
    "isDeleted",
    "deletedAt",
    "deletedBy",
  ].forEach((field) => {
    delete cleanedData[field];
  });

  return cleanedData;
};

// --------------------------------------------------
// GET: RETRIEVE ALL INVOICES
// --------------------------------------------------

router.get("/", async (req, res) => {
  try {
    const snapshot = await invoicesRef
      .orderBy("createdAt", "desc")
      .get();

    const invoices = snapshot.docs
      .filter((doc) => doc.data().isDeleted !== true)
      .map((doc) => ({
        id: doc.id,
        ...doc.data(),
      }));

    return res.status(200).json({
      success: true,
      count: invoices.length,
      invoices,
    });
  } catch (error) {
    console.error("Get invoices error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve invoices.",
    });
  }
});

// --------------------------------------------------
// GET: RETRIEVE ONE INVOICE
// --------------------------------------------------

router.get("/:id", async (req, res) => {
  try {
    const doc = await invoicesRef
      .doc(req.params.id)
      .get();

    if (
      !doc.exists ||
      doc.data().isDeleted === true
    ) {
      return res.status(404).json({
        success: false,
        message: "Invoice not found.",
      });
    }

    return res.status(200).json({
      success: true,
      invoice: {
        id: doc.id,
        ...doc.data(),
      },
    });
  } catch (error) {
    console.error("Get invoice error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve invoice.",
    });
  }
});

// --------------------------------------------------
// POST: CREATE INVOICE
// --------------------------------------------------

router.post("/", async (req, res) => {
  try {
    if (
      !req.body ||
      typeof req.body !== "object" ||
      Array.isArray(req.body)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid invoice information.",
      });
    }

    const data = removeProtectedFields(req.body);

    const {
      counterId,
      prefix,
    } = getCurrentInvoicePrefix();

    const counterRef = countersRef.doc(counterId);
    const invoiceRef = invoicesRef.doc();

    const invoice = await db.runTransaction(
      async (transaction) => {
        const counterDoc = await transaction.get(counterRef);

        const lastNumber = counterDoc.exists
          ? Number(counterDoc.data().lastNumber) || 0
          : 0;

        if (
          !Number.isSafeInteger(lastNumber) ||
          lastNumber < 0
        ) {
          throw new Error(
            "Invalid invoice counter. Please check invoice numbering."
          );
        }

        const nextNumber = lastNumber + 1;

        const invoiceNumber =
          `${prefix}_${String(nextNumber).padStart(3, "0")}`;

        const now = new Date();

        const newInvoice = {
          ...data,

          invoiceNumber,
          invoiceYearMonth: counterId,
          invoiceSequence: nextNumber,

          createdAt: now,
          updatedAt: now,

          createdBy: req.user.uid,
          updatedBy: req.user.uid,

          isDeleted: false,
        };

        transaction.set(counterRef, {
          lastNumber: nextNumber,
          updatedAt: now,
        });

        transaction.set(invoiceRef, newInvoice);

        return {
          id: invoiceRef.id,
          ...newInvoice,
        };
      }
    );

    return res.status(201).json({
      success: true,
      message: "Invoice created successfully.",
      invoice,
    });
  } catch (error) {
    console.error("Create invoice error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to create invoice.",
    });
  }
});

// --------------------------------------------------
// PUT: UPDATE EXISTING INVOICE
// Invoice number and creation details cannot be changed.
// --------------------------------------------------

router.put("/:id", async (req, res) => {
  try {
    if (
      !req.body ||
      typeof req.body !== "object" ||
      Array.isArray(req.body)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid invoice information.",
      });
    }

    const invoiceRef = invoicesRef.doc(req.params.id);

    const data = removeProtectedFields(req.body);

    const updatedInvoice = await db.runTransaction(
      async (transaction) => {
        const existingDoc = await transaction.get(invoiceRef);

        if (
          !existingDoc.exists ||
          existingDoc.data().isDeleted === true
        ) {
          return null;
        }

        const existingData = existingDoc.data();
        const now = new Date();

        const updatedData = {
          ...data,
          updatedAt: now,
          updatedBy: req.user.uid,
        };

        transaction.update(invoiceRef, updatedData);

        return {
          id: invoiceRef.id,
          ...existingData,
          ...updatedData,
        };
      }
    );

    if (!updatedInvoice) {
      return res.status(404).json({
        success: false,
        message: "Invoice not found.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Invoice updated successfully.",
      invoice: updatedInvoice,
    });
  } catch (error) {
    console.error("Update invoice error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update invoice.",
    });
  }
});

// --------------------------------------------------
// DELETE: SOFT DELETE INVOICE
// Preserve invoice history.
// --------------------------------------------------

router.delete("/:id", async (req, res) => {
  try {
    const invoiceRef = invoicesRef.doc(req.params.id);

    const result = await db.runTransaction(
      async (transaction) => {
        const doc = await transaction.get(invoiceRef);

        if (
          !doc.exists ||
          doc.data().isDeleted === true
        ) {
          return false;
        }

        const now = new Date();

        transaction.update(invoiceRef, {
          isDeleted: true,
          deletedAt: now,
          deletedBy: req.user.uid,
          updatedAt: now,
          updatedBy: req.user.uid,
        });

        return true;
      }
    );

    if (!result) {
      return res.status(404).json({
        success: false,
        message: "Invoice not found.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Invoice deleted successfully.",
    });
  } catch (error) {
    console.error("Delete invoice error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to delete invoice.",
    });
  }
});

export default router;
