
import express from "express";
import { db } from "../firebaseAdmin.js";
import {
  verifyToken,
  requireStationeryAdmin,
} from "../middleware/authMiddleware.js";

const router = express.Router();

const itemsRef = db.collection("items");
const transactionsRef = db.collection("stockTransactions");

router.use(verifyToken, requireStationeryAdmin);

// --------------------------------------------------
// HELPERS
// --------------------------------------------------

const toNumber = (value, fallback = 0) => {
  if (value === null || value === undefined || value === "") {
    return fallback;
  }

  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
};

const getStockValues = (item) => {
  const openingStock = toNumber(item.openingStock);
  const receivedIn = toNumber(item.receivedIn);
  const issuedOut = toNumber(item.issuedOut);

  if (openingStock < 0 || receivedIn < 0 || issuedOut < 0) {
    throw new Error("Invalid negative stock value.");
  }

  return {
    openingStock,
    receivedIn,
    issuedOut,
    balance: openingStock + receivedIn - issuedOut,
  };
};

// Get transaction unit price from items collection
const normalizeTransaction = (doc, itemPriceMap) => {
  const data = doc.data();

  const quantity = toNumber(data.quantity);

  // Always get unitPrice from items collection
  const unitPrice = toNumber(
    itemPriceMap.get(data.itemId)?.unitPrice
  );

  const totalPrice = Number(
    (quantity * unitPrice).toFixed(2)
  );

  return {
    id: doc.id,
    ...data,
    quantity,
    unitPrice,
    totalPrice,
  };
};

const formatItem = (doc) => {
  const item = doc.data();
  const stock = getStockValues(item);

  return {
    id: doc.id,
    name: item.name || "",
    unit: item.unit || "",
    unitPrice: toNumber(item.unitPrice),
    openingStock: stock.openingStock,
    receivedIn: stock.receivedIn,
    issuedOut: stock.issuedOut,
    balance: stock.balance,
    reorderLevel: item.reorderLevel ?? null,
    isActive: item.isActive === true,
  };
};

// --------------------------------------------------
// GET STOCK REGISTER
// --------------------------------------------------

router.get("/", async (req, res) => {
  try {
    const [transactionSnapshot, itemSnapshot] = await Promise.all([
      transactionsRef
        .orderBy("transactionDate", "desc")
        .get(),
      itemsRef.get(),
    ]);

    // Create item lookup map using Firestore document IDs
    const itemPriceMap = new Map();

    itemSnapshot.docs.forEach((doc) => {
      const item = doc.data();

      if (item.isDeleted !== true) {
        itemPriceMap.set(doc.id, {
          unitPrice: toNumber(item.unitPrice),
        });
      }
    });

    // Add item unitPrice and calculated totalPrice to transactions
    const transactions = transactionSnapshot.docs.map((doc) =>
      normalizeTransaction(doc, itemPriceMap)
    );

    const items = itemSnapshot.docs
      .filter((doc) => doc.data().isDeleted !== true)
      .map(formatItem)
      .sort((a, b) => a.name.localeCompare(b.name));

    return res.status(200).json({
      success: true,
      transactions,
      items,
      summary: {
        totalItems: items.length,
        totalTransactions: transactions.length,
      },
    });
  } catch (error) {
    console.error("Get stock register error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve stock register.",
    });
  }
});

// --------------------------------------------------
// GET STOCK TRANSACTIONS FOR ONE ITEM
// --------------------------------------------------

router.get("/item/:itemId", async (req, res) => {
  try {
    const { itemId } = req.params;

    const itemRef = itemsRef.doc(itemId);
    const itemDoc = await itemRef.get();

    if (!itemDoc.exists || itemDoc.data().isDeleted === true) {
      return res.status(404).json({
        success: false,
        message: "Inventory item not found.",
      });
    }

    const snapshot = await transactionsRef
      .where("itemId", "==", itemId)
      .get();

    const item = formatItem(itemDoc);

    const itemPriceMap = new Map([
      [
        itemId,
        {
          unitPrice: item.unitPrice,
        },
      ],
    ]);

    const transactions = snapshot.docs
      .map((doc) => normalizeTransaction(doc, itemPriceMap))
      .sort((a, b) => {
        const getDateValue = (value) => {
          if (value?.toDate) {
            return value.toDate().getTime();
          }

          const time = new Date(value).getTime();
          return Number.isNaN(time) ? 0 : time;
        };

        return (
          getDateValue(b.transactionDate) -
          getDateValue(a.transactionDate)
        );
      });

    return res.status(200).json({
      success: true,
      item: {
        id: item.id,
        name: item.name,
        unit: item.unit,
        unitPrice: item.unitPrice,
        openingStock: item.openingStock,
        receivedIn: item.receivedIn,
        issuedOut: item.issuedOut,
        balance: item.balance,
      },
      transactions,
    });
  } catch (error) {
    console.error("Get item stock transactions error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve item stock transactions.",
    });
  }
});

export default router;
