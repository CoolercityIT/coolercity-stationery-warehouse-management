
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

const warehouseAdminRoles = [
  "admin",
  "superAdmin",
  "warehouseAdmin",
];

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

const isNonNegativeNumber = (value) =>
  typeof value === "number" &&
  Number.isFinite(value) &&
  value >= 0;

const isOptionalString = (value) =>
  value === undefined ||
  (typeof value === "string" && value.length <= 250);

// ======================================================
// EXPIRE UNPAID ORDERS AND RESTORE LEGACY STOCK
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

      if (order.status !== "awaiting_payment") return;
      if (order.paymentSubmitted === true) return;
      if (order.stockReturned === true) return;

      const deadline = getDateMilliseconds(
        order.paymentDeadline
      );

      if (!deadline || Date.now() <= deadline) return;

      const itemQuantities = new Map();

      // Restore stock only for legacy orders that actually
      // deducted stock. New orders should not deduct stock
      // while awaiting payment.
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
              `Invalid item in expired order: ${
                order.orderNumber || orderDoc.id
              }`
            );
          }

          itemQuantities.set(
            itemId,
            (itemQuantities.get(itemId) || 0) + quantity
          );
        }
      }

      const itemUpdates = [];

      // Read all documents before writing.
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

      transaction.update(orderRef, {
        status: "expired",
        paymentStatus: "expired",
        stockDeducted: false,
        stockReturned: true,
        expiredAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      console.log(
        `Expired order ${
          order.orderNumber || orderDoc.id
        }: stock restoration processed`
      );
    });
  }
};

// ======================================================
// VALIDATE WAREHOUSE ITEM DATA
// ======================================================

const validateItem = (data, isUpdate = false) => {
  const errors = [];

  if (!isUpdate || data.itemCode !== undefined) {
    if (
      typeof data.itemCode !== "string" ||
      !data.itemCode.trim() ||
      data.itemCode.length > 100
    ) {
      errors.push("Valid item code is required");
    }
  }

  if (!isUpdate || data.name !== undefined) {
    if (
      typeof data.name !== "string" ||
      !data.name.trim() ||
      data.name.length > 200
    ) {
      errors.push("Valid item name is required");
    }
  }

  if (!isUpdate || data.unit !== undefined) {
    if (
      typeof data.unit !== "string" ||
      !data.unit.trim() ||
      data.unit.length > 50
    ) {
      errors.push("Valid unit is required");
    }
  }

  if (
    data.reorderLevel !== undefined &&
    !isNonNegativeNumber(data.reorderLevel)
  ) {
    errors.push(
      "Reorder level must be a non-negative number"
    );
  }

  if (
    data.openingStock !== undefined &&
    !isNonNegativeNumber(data.openingStock)
  ) {
    errors.push(
      "Opening stock must be a non-negative number"
    );
  }

  if (
    (!isUpdate || data.unitPrice !== undefined) &&
    !isNonNegativeNumber(data.unitPrice)
  ) {
    errors.push(
      "Purchase price must be a non-negative number"
    );
  }

  if (
    (!isUpdate || data.sellingPrice !== undefined) &&
    !isNonNegativeNumber(data.sellingPrice)
  ) {
    errors.push(
      "Selling price must be a non-negative number"
    );
  }

  for (const field of ["category", "location", "barcode"]) {
    if (!isOptionalString(data[field])) {
      errors.push(`${field} must be a valid string`);
    }
  }

  return errors;
};

// ======================================================
// GET: RETRIEVE WAREHOUSE ITEMS
// ======================================================

router.get("/", async (req, res) => {
  try {
    const role = req.user?.role;

    const isWarehouseAdmin = warehouseAdminRoles.includes(role);
    const isCustomer = role === "customer";

    if (!isWarehouseAdmin && !isCustomer) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to view warehouse items",
      });
    }

    // Only authorized warehouse administrators can trigger
    // the legacy expired-order restoration process.
    if (isWarehouseAdmin) {
      await expirePendingOrders();
    }

    const snapshot = await warehouseItemsRef
      .orderBy("name")
      .get();

    const items = snapshot.docs
      .filter((doc) => {
        const item = doc.data();

        if (item.isDeleted === true) {
          return false;
        }

        if (isCustomer) {
          return item.isActive === true;
        }

        return true;
      })
      .map((doc) => {
        const item = doc.data();

        if (isCustomer) {
          // Customer-facing fields only.
          return {
            id: doc.id,
            itemCode: item.itemCode || "",
            name: item.name || "",
            unit: item.unit || "",
            category: item.category || "",
            sellingPrice: Number(item.sellingPrice ?? 0),
            currentStock: Number(item.currentStock ?? 0),
          };
        }

        // Full warehouse record for authorized administrators.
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
    console.error("Error fetching warehouse items:", error);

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
      category,
      location,
      reorderLevel,
      openingStock,
      barcode,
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

      if (item.isDeleted === true) return false;

      return (
        (item.itemCode || "").toLowerCase() ===
          code.toLowerCase() ||
        (item.name || "").toLowerCase() ===
          trimmedName.toLowerCase()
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

      category: category.trim(),
      location: location.trim(),

      reorderLevel,

      unitPrice,
      sellingPrice,

      openingStock: initialStock,
      totalStockIn: 0,
      totalStockOut: 0,
      currentStock: initialStock,

      barcode: barcode.trim() || code,

      isActive: true,
      isDeleted: false,

      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    };

    const docRef = await warehouseItemsRef.add(newItem);

    const createdDoc = await docRef.get();

    return res.status(201).json({
      success: true,
      message: "Warehouse item created successfully",
      item: {
        id: docRef.id,
        ...createdDoc.data(),
      },
    });
  } catch (error) {
    console.error("Error creating warehouse item:", error);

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
      if (updates[field] !== undefined) {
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
            updates.itemCode !== undefined &&
            (other.itemCode || "").toLowerCase() ===
              updates.itemCode.toLowerCase()
          ) ||
          (
            updates.name !== undefined &&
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

    updates.updatedAt = FieldValue.serverTimestamp();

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
    console.error("Error updating warehouse item:", error);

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
      updatedAt: FieldValue.serverTimestamp(),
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
          deletedAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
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
    console.error("Error deleting warehouse item:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to delete warehouse item",
    });
  }
});

export default router;
