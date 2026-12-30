
import express from "express";
import { db } from "../firebaseAdmin.js";
import {
  verifyToken,
  requireStationeryAdmin,
} from "../middleware/authMiddleware.js";

const router = express.Router();

const purchaseOrdersRef = db.collection("purchaseOrders");
const suppliersRef = db.collection("suppliers");
const itemsRef = db.collection("items");

const NO_REGISTERED_SUPPLIER = "No Registered Supplier";

// All purchase order routes require Stationery Admin access.
router.use(verifyToken, requireStationeryAdmin);

// --------------------------------------------------
// HELPERS
// --------------------------------------------------

const createError = (message, status = 400) => {
  const error = new Error(message);
  error.status = status;
  return error;
};

const clean = (value) =>
  typeof value === "string" ? value.trim() : "";

const validateOrderDates = (
  orderDate,
  expectedDeliveryDate
) => {
  const normalizedOrderDate = clean(orderDate);
  const normalizedExpectedDate = clean(
    expectedDeliveryDate
  );

  const isValidDate = (value) => {
    if (!value) return true;

    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      return false;
    }

    const date = new Date(`${value}T00:00:00.000Z`);

    return (
      !Number.isNaN(date.getTime()) &&
      date.toISOString().slice(0, 10) === value
    );
  };

  if (!isValidDate(normalizedOrderDate)) {
    throw createError(
      "Order date must be a valid date in YYYY-MM-DD format."
    );
  }

  if (!isValidDate(normalizedExpectedDate)) {
    throw createError(
      "Expected delivery date must be a valid date in YYYY-MM-DD format."
    );
  }

  if (
    normalizedOrderDate &&
    normalizedExpectedDate &&
    normalizedExpectedDate < normalizedOrderDate
  ) {
    throw createError(
      "Expected delivery date cannot be earlier than the order date."
    );
  }

  return {
    orderDate: normalizedOrderDate,
    expectedDeliveryDate: normalizedExpectedDate,
  };
};

// --------------------------------------------------
// VALIDATE SUPPLIER AND ORDER ITEMS
// Prices are always retrieved from Firestore.
// --------------------------------------------------

const getValidatedOrderDetails = async (
  supplierId,
  orderItems,
  transaction
) => {
  if (
    !Array.isArray(orderItems) ||
    orderItems.length === 0
  ) {
    throw createError(
      "Please add at least one order item."
    );
  }

  if (orderItems.length > 200) {
    throw createError(
      "A maximum of 200 different items can be added to one purchase order."
    );
  }

  let supplierName = NO_REGISTERED_SUPPLIER;
  let validatedSupplierId = null;

  // VALIDATE SUPPLIER
  if (
    supplierId !== undefined &&
    supplierId !== null &&
    clean(String(supplierId)) !== ""
  ) {
    validatedSupplierId = clean(String(supplierId));

    const supplierRef = suppliersRef.doc(
      validatedSupplierId
    );

    const supplierSnapshot = await transaction.get(
      supplierRef
    );

    if (
      !supplierSnapshot.exists ||
      supplierSnapshot.data().isDeleted === true ||
      supplierSnapshot.data().isActive !== true
    ) {
      throw createError(
        "The selected supplier does not exist or is inactive."
      );
    }

    supplierName = clean(
      supplierSnapshot.data().supplierName
    );

    if (!supplierName) {
      throw createError(
        "The selected supplier does not have a valid name."
      );
    }
  }

  const seenItemIds = new Set();
  const validatedItems = [];

  // VALIDATE ORDER ITEMS
  for (const line of orderItems) {
    const itemId = clean(line?.itemId);

    if (!itemId) {
      throw createError(
        "Each order item must have a valid item ID."
      );
    }

    if (seenItemIds.has(itemId)) {
      throw createError(
        "Each item must appear only once in a purchase order."
      );
    }

    seenItemIds.add(itemId);

    const quantity = Number(line.quantity);

    if (
      !Number.isFinite(quantity) ||
      quantity <= 0 ||
      !Number.isSafeInteger(quantity)
    ) {
      throw createError(
        "Item quantity must be a positive whole number."
      );
    }

    const itemRef = itemsRef.doc(itemId);

    const itemSnapshot = await transaction.get(itemRef);

    if (!itemSnapshot.exists) {
      throw createError(
        "One of the selected items does not exist."
      );
    }

    const itemData = itemSnapshot.data();

    if (
      itemData.isDeleted === true ||
      itemData.isActive !== true
    ) {
      throw createError(
        `Item ${itemData.name || itemId} is inactive or deleted.`
      );
    }

    // GET PRICE DIRECTLY FROM FIRESTORE
    const unitPrice = Number(itemData.unitPrice);

    if (
      !Number.isFinite(unitPrice) ||
      unitPrice < 0
    ) {
      throw createError(
        `Invalid unit price for item: ${itemData.name || itemId}`
      );
    }

    const lineTotal = Number(
      (quantity * unitPrice).toFixed(2)
    );

    validatedItems.push({
      itemId,
      itemName: itemData.name,
      unit: itemData.unit || "",
      quantity,
      unitPrice,
      lineTotal,
      quantityReceived: 0,
    });
  }

  const totalAmount = Number(
    validatedItems
      .reduce(
        (total, item) => total + item.lineTotal,
        0
      )
      .toFixed(2)
  );

  return {
    supplierId: validatedSupplierId,
    supplierName,
    orderItems: validatedItems,
    totalAmount,
  };
};

// --------------------------------------------------
// GET ALL PURCHASE ORDERS
// --------------------------------------------------

router.get("/", async (req, res) => {
  try {
    const snapshot = await purchaseOrdersRef
      .orderBy("createdAt", "desc")
      .get();

    const purchaseOrders = snapshot.docs
      .filter((doc) => doc.data().isDeleted !== true)
      .map((doc) => {
        const data = doc.data();

        return {
          id: doc.id,
          ...data,
          supplierName:
            data.supplierName || NO_REGISTERED_SUPPLIER,
          orderDate: data.orderDate || "",
          expectedDeliveryDate:
            data.expectedDeliveryDate || "",
        };
      });

    return res.status(200).json(purchaseOrders);
  } catch (error) {
    console.error("Get purchase orders error:", error);

    return res.status(500).json({
      message: "Failed to fetch purchase orders.",
    });
  }
});

// --------------------------------------------------
// GET ONE PURCHASE ORDER
// --------------------------------------------------

router.get("/:id", async (req, res) => {
  try {
    const doc = await purchaseOrdersRef
      .doc(req.params.id)
      .get();

    if (
      !doc.exists ||
      doc.data().isDeleted === true
    ) {
      return res.status(404).json({
        message: "Purchase order not found.",
      });
    }

    const data = doc.data();

    return res.status(200).json({
      id: doc.id,
      ...data,
      supplierName:
        data.supplierName || NO_REGISTERED_SUPPLIER,
      orderDate: data.orderDate || "",
      expectedDeliveryDate:
        data.expectedDeliveryDate || "",
    });
  } catch (error) {
    console.error("Get purchase order error:", error);

    return res.status(500).json({
      message: "Failed to fetch purchase order.",
    });
  }
});

// --------------------------------------------------
// CREATE PURCHASE ORDER
// Initial status: Draft
// --------------------------------------------------

router.post("/", async (req, res) => {
  try {
    const {
      supplierId = null,
      orderDate = "",
      expectedDeliveryDate = "",
      orderItems,
      remarks = "",
    } = req.body;

    if (
      typeof remarks !== "string" ||
      remarks.length > 2000
    ) {
      throw createError(
        "Remarks must be text and cannot exceed 2000 characters."
      );
    }

    const dates = validateOrderDates(
      orderDate,
      expectedDeliveryDate
    );

    const orderRef = purchaseOrdersRef.doc();

    const result = await db.runTransaction(
      async (transaction) => {
        const details = await getValidatedOrderDetails(
          supplierId,
          orderItems,
          transaction
        );

        const now = new Date();

        const orderNumber =
          `PO-${Date.now()}-${orderRef.id
            .slice(0, 5)
            .toUpperCase()}`;

        const purchaseOrder = {
          orderNumber,
          ...details,
          ...dates,

          remarks: clean(remarks),

          status: "Draft",

          createdAt: now,
          updatedAt: now,

          createdBy: req.user.uid,
          updatedBy: req.user.uid,

          isDeleted: false,
        };

        transaction.set(orderRef, purchaseOrder);

        return {
          id: orderRef.id,
          ...purchaseOrder,
        };
      }
    );

    return res.status(201).json({
      message: "Purchase order created successfully.",
      purchaseOrder: result,
    });
  } catch (error) {
    console.error("Create purchase order error:", error);

    return res.status(error.status || 500).json({
      message:
        error.status
          ? error.message
          : "Failed to create purchase order.",
    });
  }
});

// --------------------------------------------------
// UPDATE DRAFT PURCHASE ORDER
// Only Draft orders can be edited.
// --------------------------------------------------

router.put("/:id", async (req, res) => {
  try {
    const {
      supplierId = null,
      orderDate = "",
      expectedDeliveryDate = "",
      orderItems,
      remarks = "",
    } = req.body;

    if (
      typeof remarks !== "string" ||
      remarks.length > 2000
    ) {
      throw createError(
        "Remarks must be text and cannot exceed 2000 characters."
      );
    }

    const dates = validateOrderDates(
      orderDate,
      expectedDeliveryDate
    );

    const orderRef = purchaseOrdersRef.doc(
      req.params.id
    );

    const result = await db.runTransaction(
      async (transaction) => {
        const orderSnapshot = await transaction.get(
          orderRef
        );

        if (
          !orderSnapshot.exists ||
          orderSnapshot.data().isDeleted === true
        ) {
          throw createError(
            "Purchase order not found.",
            404
          );
        }

        const existingOrder = orderSnapshot.data();

        if (existingOrder.status !== "Draft") {
          throw createError(
            "Only Draft purchase orders can be edited.",
            409
          );
        }

        const details = await getValidatedOrderDetails(
          supplierId,
          orderItems,
          transaction
        );

        const updatedData = {
          ...details,
          ...dates,

          remarks: clean(remarks),

          updatedAt: new Date(),
          updatedBy: req.user.uid,
        };

        transaction.update(orderRef, updatedData);

        return {
          id: orderRef.id,
          ...existingOrder,
          ...updatedData,
        };
      }
    );

    return res.status(200).json({
      message: "Purchase order updated successfully.",
      purchaseOrder: result,
    });
  } catch (error) {
    console.error("Update purchase order error:", error);

    return res.status(error.status || 500).json({
      message:
        error.status
          ? error.message
          : "Failed to update purchase order.",
    });
  }
});

// --------------------------------------------------
// UPDATE PURCHASE ORDER STATUS
// --------------------------------------------------

router.patch("/:id/status", async (req, res) => {
  try {
    const { status } = req.body;

    const allowedTransitions = {
      Draft: ["Pending", "Cancelled"],
      Pending: ["Cancelled"],
      "Partially Received": [],
      Completed: [],
      Cancelled: [],
    };

    const orderRef = purchaseOrdersRef.doc(
      req.params.id
    );

    const updatedOrder = await db.runTransaction(
      async (transaction) => {
        const snapshot = await transaction.get(
          orderRef
        );

        if (
          !snapshot.exists ||
          snapshot.data().isDeleted === true
        ) {
          throw createError(
            "Purchase order not found.",
            404
          );
        }

        const existingOrder = snapshot.data();
        const currentStatus = existingOrder.status;

        const allowed =
          allowedTransitions[currentStatus] || [];

        if (!allowed.includes(status)) {
          throw createError(
            `Cannot change purchase order status from ${currentStatus} to ${status}.`,
            409
          );
        }

        const now = new Date();

        transaction.update(orderRef, {
          status,
          updatedAt: now,
          updatedBy: req.user.uid,
        });

        return {
          id: snapshot.id,
          ...existingOrder,
          status,
          updatedAt: now,
          updatedBy: req.user.uid,
        };
      }
    );

    return res.status(200).json({
      message: "Purchase order status updated successfully.",
      purchaseOrder: updatedOrder,
    });
  } catch (error) {
    console.error("Update purchase order status error:", error);

    return res.status(error.status || 500).json({
      message:
        error.status
          ? error.message
          : "Failed to update purchase order status.",
    });
  }
});

export default router;
