
import express from "express";
import { db } from "../firebaseAdmin.js";
import {
  verifyToken,
  requireWarehouseAdmin,
} from "../middleware/authMiddleware.js";

const router = express.Router();

router.use(verifyToken, requireWarehouseAdmin);

const MAX_RECEIVING_QUANTITY = 400;

const isValidDate = (value) => {
  if (typeof value !== "string") return false;

  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(`${value}T00:00:00.000Z`);

  return (
    !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
  );
};

const optionalText = (value, fieldName) => {
  if (value === undefined || value === null) {
    return "";
  }

  if (typeof value !== "string") {
    throw new Error(`${fieldName} must be text.`);
  }

  return value.trim();
};

const safeNumber = (value, fieldName) => {
  const number = Number(value);

  if (!Number.isFinite(number) || number < 0) {
    throw new Error(`${fieldName} contains invalid stock information.`);
  }

  return number;
};

// Create a receipt and generate sequential individual barcodes.
router.post("/", async (req, res) => {
  try {
    const {
      itemId,
      supplierId,
      quantity,
      receiptDate,
      receivedBy,
      grnReference,
      remarks,
    } = req.body || {};

    const receivedQuantity = Number(quantity);

    if (
      typeof itemId !== "string" ||
      !itemId.trim() ||
      typeof supplierId !== "string" ||
      !supplierId.trim()
    ) {
      return res.status(400).json({
        success: false,
        message: "Item and supplier are required.",
      });
    }

    const receivedByValue = optionalText(
      receivedBy,
      "Received By"
    );

    if (!receivedByValue) {
      return res.status(400).json({
        success: false,
        message: "Received By is required.",
      });
    }

    const grnReferenceValue = optionalText(
      grnReference,
      "GRN Reference"
    );

    const remarksValue = optionalText(
      remarks,
      "Remarks"
    );

    if (
      !Number.isInteger(receivedQuantity) ||
      receivedQuantity <= 0 ||
      receivedQuantity > MAX_RECEIVING_QUANTITY
    ) {
      return res.status(400).json({
        success: false,
        message: "Quantity must be a whole number between 1 and 400.",
      });
    }

    if (
      receiptDate !== undefined &&
      receiptDate !== "" &&
      !isValidDate(receiptDate)
    ) {
      return res.status(400).json({
        success: false,
        message: "Please provide a valid receipt date in YYYY-MM-DD format.",
      });
    }

    const itemRef = db
      .collection("warehouseItems")
      .doc(itemId.trim());

    const supplierRef = db
      .collection("warehouseSuppliers")
      .doc(supplierId.trim());

    const receiptRef = db
      .collection("warehouseReceipts")
      .doc();

    const transactionRef = db
      .collection("warehouseStockTransactions")
      .doc();

    const unitRefs = Array.from(
      { length: receivedQuantity },
      () => db.collection("warehouseUnits").doc()
    );

    const counterRef = db
      .collection("warehouseBarcodeCounters")
      .doc(itemId.trim());

    const receiptNumber = `WR-${Date.now()}-${receiptRef.id
      .slice(0, 6)
      .toUpperCase()}`;

    let barcodeRecords = [];

    await db.runTransaction(async (transaction) => {
      // Read all documents before performing writes.
      const itemSnapshot = await transaction.get(itemRef);
      const supplierSnapshot = await transaction.get(supplierRef);
      const counterSnapshot = await transaction.get(counterRef);

      if (
        !itemSnapshot.exists ||
        itemSnapshot.data().isDeleted === true ||
        itemSnapshot.data().isActive === false
      ) {
        throw new Error("Active warehouse item not found.");
      }

      if (
        !supplierSnapshot.exists ||
        supplierSnapshot.data().isDeleted === true ||
        supplierSnapshot.data().isActive !== true
      ) {
        throw new Error("Active warehouse supplier not found.");
      }

      const item = itemSnapshot.data();
      const supplier = supplierSnapshot.data();

      const currentStock = safeNumber(
        item.currentStock ?? 0,
        "Current stock"
      );

      const totalStockIn = safeNumber(
        item.totalStockIn ?? 0,
        "Total stock in"
      );

      if (
        !Number.isSafeInteger(currentStock) ||
        !Number.isSafeInteger(totalStockIn) ||
        !Number.isSafeInteger(currentStock + receivedQuantity) ||
        !Number.isSafeInteger(totalStockIn + receivedQuantity)
      ) {
        throw new Error("Stock quantities exceed the supported limits.");
      }

      // Build barcode prefix from item name and item code.
      const namePrefix = String(item.name || "")
        .trim()
        .replace(/[^a-zA-Z0-9]/g, "")
        .slice(0, 2)
        .toUpperCase();

      const codePrefix = String(item.itemCode || "")
        .trim()
        .replace(/[^a-zA-Z0-9]/g, "")
        .toUpperCase();

      if (!namePrefix || !codePrefix) {
        throw new Error(
          "Item name and item code are required for barcode generation."
        );
      }

      const barcodePrefix = `WH-${namePrefix}-${codePrefix}`;

      const lastNumber = counterSnapshot.exists
        ? Number(counterSnapshot.data().lastNumber)
        : 0;

      if (
        !Number.isSafeInteger(lastNumber) ||
        lastNumber < 0
      ) {
        throw new Error("Barcode counter information is invalid.");
      }

      const firstNumber = lastNumber + 1;
      const lastGeneratedNumber =
        lastNumber + receivedQuantity;

      if (!Number.isSafeInteger(lastGeneratedNumber)) {
        throw new Error("Barcode counter limit exceeded.");
      }

      barcodeRecords = unitRefs.map((unitRef, index) => {
        const runningNumber = firstNumber + index;

        const formattedNumber = String(
          runningNumber
        ).padStart(4, "0");

        return {
          unitId: unitRef.id,
          barcode: `${barcodePrefix}-${formattedNumber}`,
        };
      });

      const now = new Date();

      const finalReceiptDate =
        receiptDate || now.toISOString().slice(0, 10);

      // Save receipt header.
      transaction.create(receiptRef, {
        receiptNumber,
        itemId: itemRef.id,
        itemCode: item.itemCode,
        itemName: item.name,
        supplierId: supplierRef.id,
        supplierName: supplier.supplierName,
        quantity: receivedQuantity,
        receiptDate: finalReceiptDate,
        receivedBy: receivedByValue,
        grnReference: grnReferenceValue,
        remarks: remarksValue,
        createdAt: now,
        createdBy: req.user.uid,
      });

      // Save one barcode record for every physical unit.
      unitRefs.forEach((unitRef, index) => {
        transaction.create(unitRef, {
          barcode: barcodeRecords[index].barcode,
          itemId: itemRef.id,
          itemCode: item.itemCode,
          itemName: item.name,
          unit: item.unit || "",
          receiptId: receiptRef.id,
          receiptNumber,
          supplierId: supplierRef.id,
          supplierName: supplier.supplierName,
          status: "available",
          receivedAt: now,
          createdBy: req.user.uid,
        });
      });

      // Save the updated barcode counter.
      transaction.set(counterRef, {
        itemId: itemRef.id,
        itemCode: item.itemCode,
        itemName: item.name,
        lastNumber: lastGeneratedNumber,
        updatedAt: now,
      });

      // Update Head Office warehouse stock.
      transaction.update(itemRef, {
        currentStock: currentStock + receivedQuantity,
        totalStockIn: totalStockIn + receivedQuantity,
        updatedAt: now,
      });

      // Record stock movement.
      transaction.create(transactionRef, {
        type: "IN",
        itemId: itemRef.id,
        itemCode: item.itemCode,
        itemName: item.name,
        quantity: receivedQuantity,
        receiptId: receiptRef.id,
        receiptNumber,
        supplierId: supplierRef.id,
        supplierName: supplier.supplierName,
        date: now,
        createdBy: req.user.uid,
      });
    });

    return res.status(201).json({
      success: true,
      message: `${receivedQuantity} sequential barcodes generated successfully.`,
      receiptId: receiptRef.id,
      receiptNumber,
      barcodes: barcodeRecords,
    });
  } catch (error) {
    console.error("Warehouse receiving error:", error);

    const clientErrors = [
      "Active warehouse item not found.",
      "Active warehouse supplier not found.",
      "Received By is required.",
      "Received By must be text.",
      "GRN Reference must be text.",
      "Remarks must be text.",
      "Current stock contains invalid stock information.",
      "Total stock in contains invalid stock information.",
      "Barcode counter information is invalid.",
      "Barcode counter limit exceeded.",
      "Stock quantities exceed the supported limits.",
    ];

    const isClientError =
      clientErrors.includes(error.message) ||
      error.message.startsWith("Item name and item code");

    return res.status(isClientError ? 400 : 500).json({
      success: false,
      message: isClientError
        ? error.message
        : "Failed to record warehouse receipt.",
    });
  }
});

// Get warehouse receiving history.
router.get("/", async (req, res) => {
  try {
    const snapshot = await db
      .collection("warehouseReceipts")
      .orderBy("createdAt", "desc")
      .get();

    const receipts = snapshot.docs.map((doc) => ({
      id: doc.id,
      ...doc.data(),
    }));

    return res.status(200).json({
      success: true,
      count: receipts.length,
      receipts,
    });
  } catch (error) {
    console.error("Warehouse receipt history error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to load warehouse receiving history.",
    });
  }
});

export default router;
