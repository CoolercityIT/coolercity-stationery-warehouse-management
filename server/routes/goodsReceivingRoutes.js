
import express from "express";
import { db } from "../firebaseAdmin.js";
import {
  verifyToken,
  requireStationeryAdmin,
} from "../middleware/authMiddleware.js";

const router = express.Router();

const goodsReceiptsRef = db.collection("goodsReceipts");
const purchaseOrdersRef = db.collection("purchaseOrders");
const itemsRef = db.collection("items");
const stockTransactionsRef = db.collection("stockTransactions");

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

const toPositiveNumber = (value) => {
  const number = Number(value);
  return Number.isFinite(number) && number > 0
    ? number
    : null;
};

// --------------------------------------------------
// GET ALL GOODS RECEIVING RECORDS
// --------------------------------------------------

router.get("/", async (req, res) => {
  try {
    const snapshot = await goodsReceiptsRef
      .orderBy("createdAt", "desc")
      .get();

    const records = snapshot.docs
      .filter((doc) => doc.data().isDeleted !== true)
      .map((doc) => ({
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

// --------------------------------------------------
// GET ONE GOODS RECEIVING RECORD
// --------------------------------------------------

router.get("/:id", async (req, res) => {
  try {
    const receiptDoc = await goodsReceiptsRef
      .doc(req.params.id)
      .get();

    if (
      !receiptDoc.exists ||
      receiptDoc.data().isDeleted === true
    ) {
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

// --------------------------------------------------
// CREATE GOODS RECEIVING RECORD
// --------------------------------------------------

router.post("/", async (req, res) => {
  try {
    const {
      purchaseOrderId,
      receiptDate,
      items,
    } = req.body;

    // BASIC VALIDATION
    if (
      !clean(purchaseOrderId) ||
      !receiptDate ||
      !Array.isArray(items) ||
      items.length === 0
    ) {
      throw createError(
        "Purchase order, receipt date and received items are required"
      );
    }

    if (typeof receiptDate !== "string" ||
        Number.isNaN(Date.parse(receiptDate))) {
      throw createError("Please provide a valid receipt date");
    }

    // Keep the transaction below Firestore's write limit.
    if (items.length > 200) {
      throw createError(
        "A maximum of 200 different items can be received in one receipt"
      );
    }

    // VALIDATE RECEIVED ITEMS
    const receivedItemIds = new Set();

    const normalizedReceivedItems = items.map((item) => {
      const itemId = clean(item?.itemId);
      const quantityReceived = toPositiveNumber(
        item?.quantityReceived
      );

      if (!itemId || quantityReceived === null) {
        throw createError(
          "Each received item must have a valid item ID and positive received quantity"
        );
      }

      if (receivedItemIds.has(itemId)) {
        throw createError(
          "An item cannot appear more than once in the same receipt"
        );
      }

      receivedItemIds.add(itemId);

      return {
        itemId,
        quantityReceived,
      };
    });

    const purchaseOrderRef = purchaseOrdersRef.doc(
      clean(purchaseOrderId)
    );

    const receiptRef = goodsReceiptsRef.doc();

    const result = await db.runTransaction(
      async (transaction) => {
        // ------------------------------------------
        // READ PURCHASE ORDER
        // ------------------------------------------

        const purchaseOrderDoc = await transaction.get(
          purchaseOrderRef
        );

        if (!purchaseOrderDoc.exists) {
          throw createError("Purchase order not found", 404);
        }

        const purchaseOrder = purchaseOrderDoc.data();

        if (
          !["Pending", "Partially Received"].includes(
            purchaseOrder.status
          )
        ) {
          throw createError(
            "Only Pending or Partially Received purchase orders can receive goods",
            409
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
          throw createError(
            "Purchase order has no valid items. Please check the purchase order."
          );
        }

        // NORMALIZE AND VALIDATE PURCHASE ORDER ITEMS
        const orderItemIds = new Set();

        const updatedOrderItems = purchaseOrderItems.map(
          (orderItem) => {
            const itemId = clean(orderItem.itemId);
            const quantity = Number(orderItem.quantity);
            const quantityReceived = Number(
              orderItem.quantityReceived ?? 0
            );

            if (!itemId) {
              throw createError(
                "Purchase order contains an item with a missing item ID"
              );
            }

            if (orderItemIds.has(itemId)) {
              throw createError(
                `Purchase order contains duplicate item ID: ${itemId}`
              );
            }

            orderItemIds.add(itemId);

            if (
              !Number.isFinite(quantity) ||
              quantity <= 0 ||
              !Number.isFinite(quantityReceived) ||
              quantityReceived < 0 ||
              quantityReceived > quantity
            ) {
              throw createError(
                `Invalid quantity information for ${orderItem.itemName || itemId}`
              );
            }

            return {
              ...orderItem,
              itemId,
              quantity,
              quantityReceived,
            };
          }
        );

        const updates = [];
        const receiptItems = [];

        // ------------------------------------------
        // VALIDATE RECEIVED QUANTITIES
        // ------------------------------------------

        for (const receivedItem of normalizedReceivedItems) {
          const orderItemIndex = updatedOrderItems.findIndex(
            (orderItem) =>
              orderItem.itemId === receivedItem.itemId
          );

          if (orderItemIndex === -1) {
            throw createError(
              `Item ${receivedItem.itemId} does not belong to this purchase order`
            );
          }

          const orderItem = updatedOrderItems[orderItemIndex];

          const outstandingQuantity =
            orderItem.quantity -
            orderItem.quantityReceived;

          if (
            receivedItem.quantityReceived >
            outstandingQuantity
          ) {
            throw createError(
              `Cannot receive ${receivedItem.quantityReceived} of ${
                orderItem.itemName || orderItem.itemId
              }. Outstanding quantity is ${outstandingQuantity}`
            );
          }

          const purchaseUnitPrice = Number(
            orderItem.unitPrice ??
            orderItem.purchasePrice ??
            0
          );

          if (
            !Number.isFinite(purchaseUnitPrice) ||
            purchaseUnitPrice < 0
          ) {
            throw createError(
              `Invalid purchase price for ${
                orderItem.itemName || orderItem.itemId
              }`
            );
          }

          const newReceivedQuantity =
            orderItem.quantityReceived +
            receivedItem.quantityReceived;

          updatedOrderItems[orderItemIndex] = {
            ...orderItem,
            quantityReceived: newReceivedQuantity,
          };

          const itemSnapshot = {
            itemId: orderItem.itemId,
            itemCode: orderItem.itemCode || "",
            itemName: orderItem.itemName || "",
            unit: orderItem.unit || "",
            quantityReceived: receivedItem.quantityReceived,
            purchaseUnitPrice,
            totalPurchaseCost:
              receivedItem.quantityReceived *
              purchaseUnitPrice,
          };

          receiptItems.push(itemSnapshot);

          updates.push({
            ...itemSnapshot,
            quantity: receivedItem.quantityReceived,
          });
        }

        // ------------------------------------------
        // READ ALL INVENTORY DOCUMENTS
        // ALL TRANSACTION READS MUST HAPPEN BEFORE WRITES
        // ------------------------------------------

        const itemRefs = updates.map((item) =>
          itemsRef.doc(item.itemId)
        );

        const itemDocs = await Promise.all(
          itemRefs.map((itemRef) =>
            transaction.get(itemRef)
          )
        );

        // ------------------------------------------
        // VALIDATE INVENTORY AND CALCULATE BALANCES
        // ------------------------------------------

        for (let i = 0; i < itemDocs.length; i++) {
          const itemDoc = itemDocs[i];
          const update = updates[i];

          if (
            !itemDoc.exists ||
            itemDoc.data().isDeleted === true
          ) {
            throw createError(
              `Inventory item ${
                update.itemName || update.itemId
              } was not found or is deleted`,
              404
            );
          }

          const itemData = itemDoc.data();

          const currentReceivedIn = Number(
            itemData.receivedIn ?? 0
          );

          const openingStock = Number(
            itemData.openingStock ?? 0
          );

          const issuedOut = Number(
            itemData.issuedOut ?? 0
          );

          if (
            !Number.isFinite(currentReceivedIn) ||
            currentReceivedIn < 0 ||
            !Number.isFinite(openingStock) ||
            openingStock < 0 ||
            !Number.isFinite(issuedOut) ||
            issuedOut < 0
          ) {
            throw createError(
              `Invalid stock information for ${
                update.itemName || update.itemId
              }`
            );
          }

          const newReceivedIn =
            currentReceivedIn + update.quantity;

          const balanceAfter =
            openingStock + newReceivedIn - issuedOut;

          if (balanceAfter < 0) {
            throw createError(
              `Invalid calculated stock balance for ${
                update.itemName || update.itemId
              }`
            );
          }

          updates[i].newReceivedIn = newReceivedIn;
          updates[i].balanceAfter = balanceAfter;
        }

        // ------------------------------------------
        // DETERMINE PURCHASE ORDER STATUS
        // ------------------------------------------

        const allReceived = updatedOrderItems.every(
          (item) =>
            item.quantityReceived >= item.quantity
        );

        const someReceived = updatedOrderItems.some(
          (item) => item.quantityReceived > 0
        );

        const newStatus = allReceived
          ? "Completed"
          : someReceived
            ? "Partially Received"
            : "Pending";

        const now = new Date().toISOString();

        // ------------------------------------------
        // UPDATE INVENTORY AND CREATE STOCK TRANSACTIONS
        // ------------------------------------------

        for (let i = 0; i < updates.length; i++) {
          const update = updates[i];

          // UPDATE INVENTORY
          transaction.update(itemRefs[i], {
            receivedIn: update.newReceivedIn,
            updatedAt: now,
          });

          // CREATE STOCK IN TRANSACTION
          const stockTransactionRef =
            stockTransactionsRef.doc();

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

            purchaseOrderId: purchaseOrderRef.id,
            purchaseOrderNumber:
              purchaseOrder.orderNumber || "",
            supplierName:
              purchaseOrder.supplierName || "",

            balanceAfter: update.balanceAfter,

            createdAt: now,
            createdBy: req.user.uid,
          });
        }

        // ------------------------------------------
        // UPDATE PURCHASE ORDER
        // ------------------------------------------

        transaction.update(purchaseOrderRef, {
          orderItems: updatedOrderItems,
          items: updatedOrderItems,
          status: newStatus,
          updatedAt: now,
        });

        // ------------------------------------------
        // CREATE GOODS RECEIVING RECORD
        // ------------------------------------------

        transaction.set(receiptRef, {
          receiptDate,
          purchaseOrderId: purchaseOrderRef.id,
          purchaseOrderNumber:
            purchaseOrder.orderNumber || "",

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
          isDeleted: false,
        });

        return {
          receiptId: receiptRef.id,
          purchaseOrderNumber:
            purchaseOrder.orderNumber || "",
          status: newStatus,
        };
      }
    );

    return res.status(201).json({
      success: true,
      message: "Goods received successfully",
      ...result,
    });
  } catch (error) {
    console.error("Create goods receiving error:", error);

    return res.status(error.status || 500).json({
      success: false,
      message:
        error.status
          ? error.message
          : "Failed to record goods received",
    });
  }
});

export default router;
