
import express from "express";
import { db } from "../firebaseAdmin.js";
import { verifyToken } from "../middleware/authMiddleware.js";

const router = express.Router();

const NO_REGISTERED_SUPPLIER = "No Registered Supplier";

// VALIDATE SUPPLIER AND ORDER ITEMS
const getValidatedOrderDetails = async (
  supplierId,
  orderItems,
  transaction
) => {
  if (!Array.isArray(orderItems) || orderItems.length === 0) {
    throw new Error("Please add at least one order item.");
  }

  let supplierName = NO_REGISTERED_SUPPLIER;
  let validatedSupplierId = null;

  // VALIDATE SUPPLIER
  if (
    supplierId !== undefined &&
    supplierId !== null &&
    String(supplierId).trim() !== ""
  ) {
    validatedSupplierId = String(supplierId).trim();

    const supplierRef = db
      .collection("suppliers")
      .doc(validatedSupplierId);

    const supplierSnapshot = await transaction.get(supplierRef);

    if (
      !supplierSnapshot.exists ||
      supplierSnapshot.data().isDeleted === true ||
      supplierSnapshot.data().isActive !== true
    ) {
      throw new Error(
        "The selected supplier does not exist or is inactive."
      );
    }

    supplierName = supplierSnapshot.data().supplierName;
  }

  const seenItemIds = new Set();
  const validatedItems = [];

  // VALIDATE ORDER ITEMS AND GET UNIT PRICE FROM FIRESTORE
  for (const line of orderItems) {
    const itemId = String(line.itemId || "").trim();

    if (!itemId || seenItemIds.has(itemId)) {
      throw new Error(
        "Each order item must be valid and appear only once."
      );
    }

    seenItemIds.add(itemId);

    const quantity = Number(line.quantity);

    if (!Number.isFinite(quantity) || quantity <= 0) {
      throw new Error("Item quantity must be greater than zero.");
    }

    const itemRef = db.collection("items").doc(itemId);
    const itemSnapshot = await transaction.get(itemRef);

    if (!itemSnapshot.exists) {
      throw new Error("One of the selected items does not exist.");
    }

    const itemData = itemSnapshot.data();

    if (
      itemData.isDeleted === true ||
      itemData.isActive !== true
    ) {
      throw new Error(
        "One of the selected items is inactive."
      );
    }

    // GET UNIT PRICE DIRECTLY FROM ITEMS COLLECTION
    const unitPrice = Number(itemData.unitPrice);

    if (!Number.isFinite(unitPrice) || unitPrice < 0) {
      throw new Error(
        `Invalid unit price for item: ${itemData.name}`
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
    });
  }

  // CALCULATE TOTAL AMOUNT
  const totalAmount = Number(
    validatedItems
      .reduce((total, item) => total + item.lineTotal, 0)
      .toFixed(2)
  );

  return {
    supplierId: validatedSupplierId,
    supplierName,
    orderItems: validatedItems,
    totalAmount,
  };
};

// VALIDATE OPTIONAL ORDER DATES
const validateOrderDates = (
  orderDate,
  expectedDeliveryDate
) => {
  const normalizedOrderDate =
    orderDate === undefined || orderDate === null
      ? ""
      : String(orderDate).trim();

  const normalizedExpectedDate =
    expectedDeliveryDate === undefined ||
    expectedDeliveryDate === null
      ? ""
      : String(expectedDeliveryDate).trim();

  if (
    normalizedOrderDate &&
    Number.isNaN(Date.parse(normalizedOrderDate))
  ) {
    throw new Error("Order date must be a valid date.");
  }

  if (
    normalizedExpectedDate &&
    Number.isNaN(Date.parse(normalizedExpectedDate))
  ) {
    throw new Error(
      "Expected delivery date must be a valid date."
    );
  }

  if (
    normalizedOrderDate &&
    normalizedExpectedDate &&
    normalizedExpectedDate < normalizedOrderDate
  ) {
    throw new Error(
      "Expected delivery date cannot be earlier than the order date."
    );
  }

  return {
    orderDate: normalizedOrderDate,
    expectedDeliveryDate: normalizedExpectedDate,
  };
};

// GET ALL PURCHASE ORDERS
router.get("/", verifyToken, async (req, res) => {
  try {
    const snapshot = await db
      .collection("purchaseOrders")
      .orderBy("createdAt", "desc")
      .get();

    const purchaseOrders = snapshot.docs.map((doc) => ({
      id: doc.id,
      ...doc.data(),
      supplierName:
        doc.data().supplierName || NO_REGISTERED_SUPPLIER,
      orderDate: doc.data().orderDate || "",
      expectedDeliveryDate:
        doc.data().expectedDeliveryDate || "",
    }));

    return res.status(200).json(purchaseOrders);
  } catch (error) {
    console.error("Error fetching purchase orders:", error);

    return res.status(500).json({
      message: "Failed to fetch purchase orders.",
    });
  }
});

// GET ONE PURCHASE ORDER
router.get("/:id", verifyToken, async (req, res) => {
  try {
    const doc = await db
      .collection("purchaseOrders")
      .doc(req.params.id)
      .get();

    if (!doc.exists) {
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
    console.error("Error fetching purchase order:", error);

    return res.status(500).json({
      message: "Failed to fetch purchase order.",
    });
  }
});

// CREATE PURCHASE ORDER
router.post("/", verifyToken, async (req, res) => {
  try {
    const {
      supplierId = null,
      orderDate = "",
      expectedDeliveryDate = "",
      orderItems,
      remarks = "",
    } = req.body;

    const dates = validateOrderDates(
      orderDate,
      expectedDeliveryDate
    );

    const orderRef = db.collection("purchaseOrders").doc();

    const result = await db.runTransaction(async (transaction) => {
      const details = await getValidatedOrderDetails(
        supplierId,
        orderItems,
        transaction
      );

      const orderNumber = `PO-${Date.now()}-${orderRef.id
        .slice(0, 5)
        .toUpperCase()}`;

      const purchaseOrder = {
        orderNumber,
        ...details,
        ...dates,
        remarks: String(remarks).trim(),
        status: "Draft",
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      transaction.set(orderRef, purchaseOrder);

      return {
        id: orderRef.id,
        ...purchaseOrder,
      };
    });

    return res.status(201).json({
      message: "Purchase order created successfully.",
      purchaseOrder: result,
    });
  } catch (error) {
    console.error("Error creating purchase order:", error);

    return res.status(400).json({
      message: error.message,
    });
  }
});

// UPDATE A DRAFT PURCHASE ORDER
router.put("/:id", verifyToken, async (req, res) => {
  try {
    const {
      supplierId = null,
      orderDate = "",
      expectedDeliveryDate = "",
      orderItems,
      remarks = "",
    } = req.body;

    const dates = validateOrderDates(
      orderDate,
      expectedDeliveryDate
    );

    const orderRef = db
      .collection("purchaseOrders")
      .doc(req.params.id);

    const result = await db.runTransaction(async (transaction) => {
      const orderSnapshot = await transaction.get(orderRef);

      if (!orderSnapshot.exists) {
        throw new Error("Purchase order not found.");
      }

      if (orderSnapshot.data().status !== "Draft") {
        throw new Error(
          "Only Draft purchase orders can be edited."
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
        remarks: String(remarks).trim(),
        updatedAt: new Date(),
      };

      transaction.update(orderRef, updatedData);

      return {
        id: orderRef.id,
        ...orderSnapshot.data(),
        ...updatedData,
      };
    });

    return res.status(200).json({
      message: "Purchase order updated successfully.",
      purchaseOrder: result,
    });
  } catch (error) {
    console.error("Error updating purchase order:", error);

    return res.status(400).json({
      message: error.message,
    });
  }
});

// UPDATE PURCHASE ORDER STATUS
router.patch("/:id/status", verifyToken, async (req, res) => {
  try {
    const { status } = req.body;

    const allowedTransitions = {
      Draft: ["Pending", "Cancelled"],
      Pending: ["Cancelled"],
      Cancelled: [],
    };

    const orderRef = db
      .collection("purchaseOrders")
      .doc(req.params.id);

    const updatedOrder = await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(orderRef);

      if (!snapshot.exists) {
        throw new Error("Purchase order not found.");
      }

      const currentStatus = snapshot.data().status;
      const allowed = allowedTransitions[currentStatus] || [];

      if (!allowed.includes(status)) {
        throw new Error(
          `Cannot change purchase order status from ${currentStatus} to ${status}.`
        );
      }

      transaction.update(orderRef, {
        status,
        updatedAt: new Date(),
      });

      return {
        id: snapshot.id,
        ...snapshot.data(),
        status,
      };
    });

    return res.status(200).json({
      message: "Purchase order status updated successfully.",
      purchaseOrder: updatedOrder,
    });
  } catch (error) {
    console.error("Error updating purchase order status:", error);

    return res.status(400).json({
      message: error.message,
    });
  }
});

export default router;
