
import express from "express";
import { db } from "../firebaseAdmin.js";
import { verifyToken } from "../middleware/authMiddleware.js";

const router = express.Router();

// GET ALL GOODS RECEIVING RECORDS
router.get("/", verifyToken, async (req, res) => {
  try {
    const snapshot = await db
      .collection("goodsReceipts")
      .orderBy("createdAt", "desc")
      .get();

    const records = snapshot.docs.map((doc) => ({
      id: doc.id,
      ...doc.data(),
    }));

    return res.status(200).json({
      success: true,
      records,
    });
  } catch (error) {
    console.error("Get goods receiving error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve goods receiving records",
    });
  }
});

// GET ONE GOODS RECEIVING RECORD
router.get("/:id", verifyToken, async (req, res) => {
  try {
    const receiptRef = db
      .collection("goodsReceipts")
      .doc(req.params.id);

    const receiptDoc = await receiptRef.get();

    if (!receiptDoc.exists) {
      return res.status(404).json({
        success: false,
        message: "Goods receiving record not found",
      });
    }

    return res.status(200).json({
      success: true,
      record: {
        id: receiptDoc.id,
        ...receiptDoc.data(),
      },
    });
  } catch (error) {
    console.error("Get goods receiving record error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve goods receiving record",
    });
  }
});

// CREATE GOODS RECEIVING RECORD
router.post("/", verifyToken, async (req, res) => {
  try {
    const { purchaseOrderId, receiptDate, items } = req.body;

    // BASIC VALIDATION
    if (
      !purchaseOrderId ||
      !receiptDate ||
      !Array.isArray(items) ||
      items.length === 0
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Purchase order, receipt date and received items are required",
      });
    }

    if (Number.isNaN(Date.parse(receiptDate))) {
      return res.status(400).json({
        success: false,
        message: "Please provide a valid receipt date",
      });
    }

    // VALIDATE RECEIVED QUANTITIES
    const receivedItemIds = new Set();

    for (const receivedItem of items) {
      const itemId = String(receivedItem.itemId || "").trim();
      const quantityReceived = Number(
        receivedItem.quantityReceived
      );

      if (
        !itemId ||
        !Number.isFinite(quantityReceived) ||
        quantityReceived <= 0
      ) {
        return res.status(400).json({
          success: false,
          message:
            "Each item must have a valid item ID and positive received quantity",
        });
      }

      if (receivedItemIds.has(itemId)) {
        return res.status(400).json({
          success: false,
          message:
            "An item cannot appear more than once in the same receipt",
        });
      }

      receivedItemIds.add(itemId);
    }

    const purchaseOrderRef = db
      .collection("purchaseOrders")
      .doc(purchaseOrderId);

    const receiptRef = db
      .collection("goodsReceipts")
      .doc();

    const result = await db.runTransaction(async (transaction) => {
      // READ PURCHASE ORDER
      const purchaseOrderDoc = await transaction.get(
        purchaseOrderRef
      );

      if (!purchaseOrderDoc.exists) {
        throw new Error("Purchase order not found");
      }

      const purchaseOrder = purchaseOrderDoc.data();

      // CHECK PURCHASE ORDER STATUS
      if (
        !["Pending", "Partially Received"].includes(
          purchaseOrder.status
        )
      ) {
        throw new Error(
          "Only Pending or Partially Received purchase orders can receive goods"
        );
      }

      // SUPPORT BOTH orderItems AND items FIELDS
      const purchaseOrderItems = Array.isArray(
        purchaseOrder.orderItems
      )
        ? purchaseOrder.orderItems
        : Array.isArray(purchaseOrder.items)
          ? purchaseOrder.items
          : [];

      if (purchaseOrderItems.length === 0) {
        throw new Error(
          "Purchase order has no valid items. Please check the purchase order items."
        );
      }

      // NORMALIZE PURCHASE ORDER ITEMS
      const updatedOrderItems = purchaseOrderItems.map(
        (orderItem) => ({
          ...orderItem,
          itemId: String(orderItem.itemId || "").trim(),
          quantity: Number(orderItem.quantity),
          quantityReceived: Number(
            orderItem.quantityReceived || 0
          ),
        })
      );

      const updates = [];
      const receiptItems = [];

      // VALIDATE RECEIVED ITEMS AGAINST PURCHASE ORDER
      for (const receivedItem of items) {
        const receivedItemId = String(
          receivedItem.itemId
        ).trim();

        const orderItemIndex = updatedOrderItems.findIndex(
          (orderItem) =>
            orderItem.itemId === receivedItemId
        );

        if (orderItemIndex === -1) {
          throw new Error(
            `Item ${receivedItemId} does not belong to this purchase order`
          );
        }

        const orderItem = updatedOrderItems[orderItemIndex];

        const orderedQuantity = Number(orderItem.quantity);

        const previouslyReceived = Number(
          orderItem.quantityReceived || 0
        );

        const newQuantity = Number(
          receivedItem.quantityReceived
        );

        if (
          !Number.isFinite(orderedQuantity) ||
          orderedQuantity <= 0 ||
          !Number.isFinite(previouslyReceived) ||
          previouslyReceived < 0 ||
          previouslyReceived > orderedQuantity
        ) {
          throw new Error(
            `Invalid quantity information for ${
              orderItem.itemName || orderItem.itemId
            }`
          );
        }

        const outstandingQuantity =
          orderedQuantity - previouslyReceived;

        if (newQuantity > outstandingQuantity) {
          throw new Error(
            `Cannot receive ${newQuantity} of ${
              orderItem.itemName || orderItem.itemId
            }. Outstanding quantity is ${outstandingQuantity}`
          );
        }

        // GET PURCHASE PRICE FROM PURCHASE ORDER
        const purchaseUnitPrice = Number(
          orderItem.unitPrice ??
          orderItem.purchasePrice ??
          0
        );

        if (
          !Number.isFinite(purchaseUnitPrice) ||
          purchaseUnitPrice < 0
        ) {
          throw new Error(
            `Invalid purchase price for ${
              orderItem.itemName || orderItem.itemId
            }`
          );
        }

        // UPDATE RECEIVED QUANTITY
        updatedOrderItems[orderItemIndex].quantityReceived =
          previouslyReceived + newQuantity;

        updates.push({
          itemId: orderItem.itemId,
          quantity: newQuantity,
          itemCode: orderItem.itemCode || "",
          itemName: orderItem.itemName || "",
          unit: orderItem.unit || "",
          purchaseUnitPrice,
          totalPurchaseCost: newQuantity * purchaseUnitPrice,
        });

        // SAVE PRICE SNAPSHOT IN RECEIPT ITEM
        receiptItems.push({
          itemId: orderItem.itemId,
          itemCode: orderItem.itemCode || "",
          itemName: orderItem.itemName || "",
          unit: orderItem.unit || "",

          quantityReceived: newQuantity,

          purchaseUnitPrice,
          totalPurchaseCost:
            newQuantity * purchaseUnitPrice,
        });
      }

      // READ ALL INVENTORY DOCUMENTS BEFORE WRITING
      const itemRefs = updates.map((item) =>
        db.collection("items").doc(item.itemId)
      );

      const itemDocs = await Promise.all(
        itemRefs.map((itemRef) =>
          transaction.get(itemRef)
        )
      );

      // VALIDATE INVENTORY AND CALCULATE NEW BALANCES
      for (let i = 0; i < itemDocs.length; i++) {
        const itemDoc = itemDocs[i];
        const update = updates[i];

        if (
          !itemDoc.exists ||
          itemDoc.data().isDeleted === true
        ) {
          throw new Error(
            `Inventory item ${
              update.itemName || update.itemId
            } was not found or is deleted`
          );
        }

        const itemData = itemDoc.data();

        const currentReceivedIn = Number(
          itemData.receivedIn || 0
        );

        const openingStock = Number(
          itemData.openingStock || 0
        );

        const issuedOut = Number(
          itemData.issuedOut || 0
        );

        if (
          !Number.isFinite(currentReceivedIn) ||
          !Number.isFinite(openingStock) ||
          !Number.isFinite(issuedOut)
        ) {
          throw new Error(
            `Invalid stock information for ${update.itemName}`
          );
        }

        updates[i].newReceivedIn =
          currentReceivedIn + update.quantity;

        updates[i].balanceAfter =
          openingStock +
          updates[i].newReceivedIn -
          issuedOut;
      }

      // DETERMINE PURCHASE ORDER STATUS
      const allReceived = updatedOrderItems.every(
        (item) =>
          Number(item.quantityReceived || 0) >=
          Number(item.quantity)
      );

      const someReceived = updatedOrderItems.some(
        (item) =>
          Number(item.quantityReceived || 0) > 0
      );

      const newStatus = allReceived
        ? "Completed"
        : someReceived
          ? "Partially Received"
          : "Pending";

      const now = new Date().toISOString();

      // UPDATE INVENTORY AND CREATE STOCK IN TRANSACTIONS
      for (let i = 0; i < updates.length; i++) {
        const update = updates[i];

        // UPDATE INVENTORY
        transaction.update(itemRefs[i], {
          receivedIn: update.newReceivedIn,
          updatedAt: now,
        });

        // CREATE STOCK TRANSACTION
        const stockTransactionRef = db
          .collection("stockTransactions")
          .doc();

        transaction.set(stockTransactionRef, {
          itemId: update.itemId,
          itemCode: update.itemCode,
          itemName: update.itemName,
          unit: update.unit,

          transactionType: "IN",
          transactionDate: receiptDate,
          quantity: update.quantity,

          purchaseUnitPrice: update.purchaseUnitPrice,
          totalPurchaseCost: update.totalPurchaseCost,

          referenceType: "Goods Receipt",
          referenceId: receiptRef.id,
          referenceNumber: receiptRef.id,

          purchaseOrderId,
          purchaseOrderNumber: purchaseOrder.orderNumber,
          supplierName: purchaseOrder.supplierName,

          balanceAfter: update.balanceAfter,

          createdAt: now,
          createdBy: req.user.uid,
        });
      }

      // UPDATE PURCHASE ORDER
      transaction.update(purchaseOrderRef, {
        orderItems: updatedOrderItems,
        items: updatedOrderItems,
        status: newStatus,
        updatedAt: now,
      });

      // CREATE GOODS RECEIVING RECORD
      transaction.set(receiptRef, {
        receiptDate,
        purchaseOrderId,
        purchaseOrderNumber: purchaseOrder.orderNumber,
        supplierId: purchaseOrder.supplierId || null,
        supplierName: purchaseOrder.supplierName || "",

        items: receiptItems,

        totalPurchaseCost: receiptItems.reduce(
          (total, item) =>
            total + item.totalPurchaseCost,
          0
        ),

        createdAt: now,
        createdBy: req.user.uid,
      });

      return {
        receiptId: receiptRef.id,
        purchaseOrderNumber: purchaseOrder.orderNumber,
        status: newStatus,
      };
    });

    return res.status(201).json({
      success: true,
      message: "Goods received successfully",
      ...result,
    });
  } catch (error) {
    console.error("Create goods receiving error:", error);

    return res.status(400).json({
      success: false,
      message:
        error.message || "Failed to record goods received",
    });
  }
});

export default router;
