
import express from "express";
import { FieldValue } from "firebase-admin/firestore";
import { db } from "../firebaseAdmin.js";
import {
  verifyToken,
  requireWarehouseAdmin,
} from "../middleware/authMiddleware.js";

const router = express.Router();

router.use(verifyToken);

const warehouseItemsRef = db.collection("warehouseItems");
const ordersRef = db.collection("customerOrders");

// ======================================================
// HELPERS
// ======================================================

const getDateMilliseconds = (value) => {
  if (!value) return 0;

  if (typeof value.toMillis === "function") {
    return value.toMillis();
  }

  if (value instanceof Date) {
    return value.getTime();
  }

  if (typeof value._seconds === "number") {
    return value._seconds * 1000;
  }

  if (typeof value.seconds === "number") {
    return value.seconds * 1000;
  }

  const parsed = new Date(value).getTime();

  return Number.isNaN(parsed) ? 0 : parsed;
};

// ======================================================
// EXPIRE UNPAID ORDERS AND RESTORE WAREHOUSE STOCK
// ======================================================

const expirePendingOrders = async () => {
  const snapshot = await ordersRef
    .where("status", "==", "awaiting_payment")
    .get();

  for (const orderDoc of snapshot.docs) {
    const orderRef = ordersRef.doc(orderDoc.id);

    await db.runTransaction(async (transaction) => {
      const orderSnapshot = await transaction.get(orderRef);

      if (!orderSnapshot.exists) return;

      const order = orderSnapshot.data();

      // Only process orders awaiting payment.
      if (order.status !== "awaiting_payment") return;

      // Do not expire orders with submitted payment details.
      if (order.paymentSubmitted === true) return;

      // Prevent duplicate stock restoration.
      if (order.stockReturned === true) return;

      const deadline = getDateMilliseconds(
        order.paymentDeadline
      );

      // Payment deadline must have passed.
      if (!deadline || Date.now() <= deadline) return;

      const itemQuantities = new Map();

      // Collect quantities only if stock was deducted.
      if (order.stockDeducted === true) {
        const orderItems = Array.isArray(order.items)
          ? order.items
          : [];

        for (const orderItem of orderItems) {
          const itemId = String(
            orderItem.itemId || orderItem.id || ""
          ).trim();

          const quantity = Number(orderItem.quantity || 0);

          if (
            !itemId ||
            !Number.isInteger(quantity) ||
            quantity <= 0
          ) {
            throw new Error(
              `Invalid item in expired order: ${order.orderNumber || orderDoc.id}`
            );
          }

          itemQuantities.set(
            itemId,
            (itemQuantities.get(itemId) || 0) + quantity
          );
        }
      }

      // Read every warehouse item before writing.
      const itemUpdates = [];

      for (const [itemId, quantity] of itemQuantities) {
        const itemRef = warehouseItemsRef.doc(itemId);

        const itemSnapshot = await transaction.get(itemRef);

        if (!itemSnapshot.exists) {
          throw new Error(
            `Warehouse item not found: ${itemId}`
          );
        }

        itemUpdates.push({
          ref: itemRef,
          data: itemSnapshot.data(),
          quantity,
        });
      }

      // Restore stock.
      for (const entry of itemUpdates) {
        const item = entry.data;

        transaction.update(entry.ref, {
          currentStock:
            Number(item.currentStock || 0) + entry.quantity,

          totalStockOut: Math.max(
            0,
            Number(item.totalStockOut || 0) - entry.quantity
          ),

          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      // Mark the order expired in the same transaction.
      transaction.update(orderRef, {
        status: "expired",
        paymentStatus: "expired",

        stockDeducted: false,
        stockReturned: true,

        expiredAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      console.log(
        `Expired order ${order.orderNumber || orderDoc.id}: stock restored`
      );
    });
  }
};

// ======================================================
// VALIDATE WAREHOUSE ITEM DATA
// ======================================================

const validateItem = (data, isUpdate = false) => {
  const errors = [];

  // Item code
  if (!isUpdate || data.itemCode !== undefined) {
    if (
      typeof data.itemCode !== "string" ||
      !data.itemCode.trim()
    ) {
      errors.push("Item code is required");
    }
  }

  // Item name
  if (!isUpdate || data.name !== undefined) {
    if (
      typeof data.name !== "string" ||
      !data.name.trim()
    ) {
      errors.push("Item name is required");
    }
  }

  // Unit
  if (!isUpdate || data.unit !== undefined) {
    if (
      typeof data.unit !== "string" ||
      !data.unit.trim()
    ) {
      errors.push("Unit is required");
    }
  }

  // Reorder level
  if (data.reorderLevel !== undefined) {
    if (
      typeof data.reorderLevel !== "number" ||
      !Number.isFinite(data.reorderLevel) ||
      data.reorderLevel < 0
    ) {
      errors.push(
        "Reorder level must be a non-negative number"
      );
    }
  }

  // Opening stock
  if (data.openingStock !== undefined) {
    if (
      typeof data.openingStock !== "number" ||
      !Number.isFinite(data.openingStock) ||
      data.openingStock < 0
    ) {
      errors.push(
        "Opening stock must be a non-negative number"
      );
    }
  }

  // Purchase price
  if (!isUpdate || data.unitPrice !== undefined) {
    if (
      typeof data.unitPrice !== "number" ||
      !Number.isFinite(data.unitPrice) ||
      data.unitPrice < 0
    ) {
      errors.push(
        "Purchase price must be a non-negative number"
      );
    }
  }

  // Selling price
  if (!isUpdate || data.sellingPrice !== undefined) {
    if (
      typeof data.sellingPrice !== "number" ||
      !Number.isFinite(data.sellingPrice) ||
      data.sellingPrice < 0
    ) {
      errors.push(
        "Selling price must be a non-negative number"
      );
    }
  }

  return errors;
};

// ======================================================
// GET: RETRIEVE WAREHOUSE ITEMS
// Expired unpaid orders are processed before loading items.
// ======================================================

router.get("/", async (req, res) => {
  try {
    // Restore stock from expired unpaid orders.
    await expirePendingOrders();

    const snapshot = await warehouseItemsRef
      .orderBy("name")
      .get();

    const items = snapshot.docs
      .filter((doc) => {
        const item = doc.data();

        if (item.isDeleted === true) {
          return false;
        }

        if (req.user?.role === "customer") {
          return item.isActive === true;
        }

        return true;
      })
      .map((doc) => {
        const item = doc.data();

        return {
          id: doc.id,
          ...item,

          unitPrice: Number(item.unitPrice ?? 0),
          sellingPrice: Number(item.sellingPrice ?? 0),
        };
      });

    return res.status(200).json({
      success: true,
      count: items.length,
      items,
    });
  } catch (error) {
    console.error(
      "Error fetching warehouse items:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve warehouse items",
    });
  }
});

// ======================================================
// ALL REMAINING ROUTES REQUIRE WAREHOUSE ADMIN
// ======================================================

router.use(requireWarehouseAdmin);

// ======================================================
// POST: CREATE WAREHOUSE ITEM
// ======================================================

router.post("/", async (req, res) => {
  try {
    const {
      itemCode,
      name,
      unit,
      category = "",
      location = "",
      reorderLevel = 0,
      openingStock = 0,
      barcode = "",
      unitPrice = 0,
      sellingPrice = 0,
    } = req.body;

    const errors = validateItem({
      itemCode,
      name,
      unit,
      reorderLevel,
      openingStock,
      unitPrice,
      sellingPrice,
    });

    if (errors.length) {
      return res.status(400).json({
        success: false,
        message: errors.join(", "),
      });
    }

    const code = itemCode.trim();
    const trimmedName = name.trim();

    const snapshot = await warehouseItemsRef.get();

    const duplicate = snapshot.docs.some((doc) => {
      const item = doc.data();

      return (
        item.isDeleted !== true &&
        (
          (item.itemCode || "").toLowerCase() ===
            code.toLowerCase() ||
          (item.name || "").toLowerCase() ===
            trimmedName.toLowerCase()
        )
      );
    });

    if (duplicate) {
      return res.status(409).json({
        success: false,
        message:
          "An item with this code or name already exists",
      });
    }

    const initialStock = openingStock;

    const newItem = {
      itemCode: code,
      name: trimmedName,
      unit: unit.trim(),

      category: String(category).trim(),
      location: String(location).trim(),

      reorderLevel,

      unitPrice,
      sellingPrice,

      openingStock: initialStock,
      totalStockIn: 0,
      totalStockOut: 0,
      currentStock: initialStock,

      barcode: String(barcode).trim() || code,

      isActive: true,
      isDeleted: false,

      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const docRef = await warehouseItemsRef.add(newItem);

    return res.status(201).json({
      success: true,
      message: "Warehouse item created successfully",
      item: {
        id: docRef.id,
        ...newItem,
      },
    });
  } catch (error) {
    console.error(
      "Error creating warehouse item:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Failed to create warehouse item",
    });
  }
});

// ======================================================
// PUT: UPDATE WAREHOUSE ITEM
// ======================================================

router.put("/:id", async (req, res) => {
  try {
    const { id } = req.params;

    const allowedFields = [
      "itemCode",
      "name",
      "unit",
      "category",
      "location",
      "reorderLevel",
      "barcode",
      "unitPrice",
      "sellingPrice",
    ];

    const updates = {};

    for (const field of allowedFields) {
      if (req.body[field] !== undefined) {
        updates[field] = req.body[field];
      }
    }

    if (!Object.keys(updates).length) {
      return res.status(400).json({
        success: false,
        message: "No valid item details provided",
      });
    }

    const errors = validateItem(updates, true);

    if (errors.length) {
      return res.status(400).json({
        success: false,
        message: errors.join(", "),
      });
    }

    for (const field of [
      "itemCode",
      "name",
      "unit",
      "category",
      "location",
      "barcode",
    ]) {
      if (typeof updates[field] === "string") {
        updates[field] = updates[field].trim();
      }
    }

    const itemRef = warehouseItemsRef.doc(id);
    const itemDoc = await itemRef.get();

    if (
      !itemDoc.exists ||
      itemDoc.data().isDeleted === true
    ) {
      return res.status(404).json({
        success: false,
        message: "Warehouse item not found",
      });
    }

    if (updates.itemCode || updates.name) {
      const snapshot = await warehouseItemsRef.get();

      const duplicate = snapshot.docs.some((doc) => {
        if (
          doc.id === id ||
          doc.data().isDeleted === true
        ) {
          return false;
        }

        const other = doc.data();

        return (
          (
            updates.itemCode &&
            (other.itemCode || "").toLowerCase() ===
              updates.itemCode.toLowerCase()
          ) ||
          (
            updates.name &&
            (other.name || "").toLowerCase() ===
              updates.name.toLowerCase()
          )
        );
      });

      if (duplicate) {
        return res.status(409).json({
          success: false,
          message:
            "Another warehouse item already uses this code or name",
        });
      }
    }

    updates.updatedAt = new Date();

    await itemRef.update(updates);

    const updatedDoc = await itemRef.get();

    return res.status(200).json({
      success: true,
      message: "Warehouse item updated successfully",
      item: {
        id: updatedDoc.id,
        ...updatedDoc.data(),
      },
    });
  } catch (error) {
    console.error(
      "Error updating warehouse item:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Failed to update warehouse item",
    });
  }
});

// ======================================================
// PATCH: ACTIVATE OR DEACTIVATE ITEM
// ======================================================

router.patch("/:id/status", async (req, res) => {
  try {
    const { isActive } = req.body;

    if (typeof isActive !== "boolean") {
      return res.status(400).json({
        success: false,
        message: "isActive must be true or false",
      });
    }

    const itemRef = warehouseItemsRef.doc(req.params.id);
    const itemDoc = await itemRef.get();

    if (
      !itemDoc.exists ||
      itemDoc.data().isDeleted === true
    ) {
      return res.status(404).json({
        success: false,
        message: "Warehouse item not found",
      });
    }

    await itemRef.update({
      isActive,
      updatedAt: new Date(),
    });

    return res.status(200).json({
      success: true,
      message: "Warehouse item status updated",
    });
  } catch (error) {
    console.error(
      "Error changing warehouse item status:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Failed to update warehouse item status",
    });
  }
});

// ======================================================
// DELETE: SOFT-DELETE ITEM ONLY WHEN STOCK IS ZERO
// ======================================================

router.delete("/:id", async (req, res) => {
  try {
    const itemRef = warehouseItemsRef.doc(req.params.id);

    const result = await db.runTransaction(
      async (transaction) => {
        const itemDoc = await transaction.get(itemRef);

        if (
          !itemDoc.exists ||
          itemDoc.data().isDeleted === true
        ) {
          return {
            status: 404,
            message: "Warehouse item not found",
          };
        }

        if (
          Number(itemDoc.data().currentStock || 0) !== 0
        ) {
          return {
            status: 409,
            message:
              "Cannot delete an item while its warehouse stock is not zero",
          };
        }

        transaction.update(itemRef, {
          isDeleted: true,
          deletedAt: new Date(),
          updatedAt: new Date(),
        });

        return {
          status: 200,
          message: "Warehouse item deleted successfully",
        };
      }
    );

    return res.status(result.status).json({
      success: result.status === 200,
      message: result.message,
    });
  } catch (error) {
    console.error(
      "Error deleting warehouse item:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Failed to delete warehouse item",
    });
  }
});

export default router;
