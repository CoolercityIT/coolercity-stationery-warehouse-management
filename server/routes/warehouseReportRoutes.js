
import express from "express";
import { db } from "../firebaseAdmin.js";
import {
  verifyToken,
  requireWarehouseAdmin,
} from "../middleware/authMiddleware.js";

const router = express.Router();

router.use(verifyToken, requireWarehouseAdmin);

// Convert a valid non-negative number.
// Invalid values return null instead of silently becoming zero.
const toNumber = (value) => {
  if (
    value === null ||
    value === undefined ||
    value === ""
  ) {
    return null;
  }

  const number = Number(value);

  return Number.isFinite(number) && number >= 0
    ? number
    : null;
};

// Validate actual YYYY-MM-DD calendar dates.
const isValidDate = (value) => {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value)
  ) {
    return false;
  }

  const date = new Date(`${value}T00:00:00.000Z`);

  return (
    !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
  );
};

const getDateString = (value) => {
  if (!value) return "";

  if (typeof value === "string") {
    const datePart = value.slice(0, 10);

    return isValidDate(datePart) ? datePart : "";
  }

  let date;

  if (value instanceof Date) {
    date = value;
  } else if (
    typeof value.toDate === "function"
  ) {
    date = value.toDate();
  } else if (
    typeof value.seconds === "number"
  ) {
    date = new Date(value.seconds * 1000);
  } else {
    return "";
  }

  if (Number.isNaN(date.getTime())) {
    return "";
  }

  return date.toISOString().slice(0, 10);
};

const getItemKey = (item) => {
  return String(
    item.itemCode ||
      item.itemId ||
      item.itemName ||
      ""
  )
    .trim()
    .toLowerCase();
};

const getText = (value) => {
  return typeof value === "string" ? value : "";
};

// GET: Generate warehouse sales and purchase report.
router.get("/", async (req, res) => {
  try {
    const { startDate, endDate } = req.query;

    if (
      !isValidDate(startDate) ||
      !isValidDate(endDate) ||
      startDate > endDate
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Please provide a valid start date and end date in YYYY-MM-DD format.",
      });
    }

    // ==========================================
    // 1. CUSTOMER SALES - ISSUED ORDERS ONLY
    // ==========================================

    const ordersSnapshot = await db
      .collection("customerOrders")
      .get();

    const customerDetails = [];
    const salesMap = new Map();

    for (const doc of ordersSnapshot.docs) {
      const order = doc.data();

      // Only fully issued orders are included.
      if (order.issued !== true) continue;

      const issuedDate = getDateString(order.issuedAt);

      if (
        !issuedDate ||
        issuedDate < startDate ||
        issuedDate > endDate
      ) {
        continue;
      }

      const items = Array.isArray(order.items)
        ? order.items
        : [];

      for (let index = 0; index < items.length; index++) {
        const item = items[index];

        const quantity = toNumber(item.quantity);

        const sellingPrice = toNumber(
          item.sellingPrice ?? item.unitPrice
        );

        if (
          quantity === null ||
          sellingPrice === null
        ) {
          console.warn(
            `Invalid sales quantity or price in order ${doc.id}`
          );

          continue;
        }

        const storedTotal =
          item.total ??
          item.totalPrice;

        const parsedTotal =
          storedTotal === undefined ||
          storedTotal === null ||
          storedTotal === ""
            ? quantity * sellingPrice
            : toNumber(storedTotal);

        if (parsedTotal === null) {
          console.warn(
            `Invalid sales total in order ${doc.id}`
          );

          continue;
        }

        const totalAmount = parsedTotal;

        const row = {
          id: `${doc.id}-${index}`,
          orderId: doc.id,
          orderNumber: getText(order.orderNumber),
          orderDate: getDateString(order.createdAt),
          issuedDate,
          customerId: getText(order.customerId),
          customerName: getText(order.customerName),
          customerCode: getText(order.customerCode),
          itemId: getText(item.itemId),
          itemCode: getText(item.itemCode),
          itemName: getText(
            item.itemName || item.name
          ),
          quantity,
          sellingPrice,
          totalAmount,
          totalSalesValue: totalAmount,
        };

        customerDetails.push(row);

        const key = getItemKey(item);

        if (!key) continue;

        if (!salesMap.has(key)) {
          salesMap.set(key, {
            itemCode: row.itemCode,
            itemName: row.itemName,
            totalQuantitySold: 0,
            totalSalesValue: 0,
          });
        }

        const summary = salesMap.get(key);

        summary.totalQuantitySold += quantity;
        summary.totalSalesValue += totalAmount;
      }
    }

    // ==========================================
    // 2. WAREHOUSE PURCHASES
    // Source: warehouseReceipts ONLY
    // ==========================================

    const receiptsSnapshot = await db
      .collection("warehouseReceipts")
      .get();

    const purchaseDetails = [];
    const purchaseMap = new Map();

    let totalPurchaseQuantity = 0;
    let totalPurchaseCost = 0;
    let receiptsMissingPrice = 0;

    for (const doc of receiptsSnapshot.docs) {
      const receipt = doc.data();

      const receiptDate = getDateString(
        receipt.receiptDate
      );

      if (
        !receiptDate ||
        receiptDate < startDate ||
        receiptDate > endDate
      ) {
        continue;
      }

      const quantityReceived = toNumber(
        receipt.quantity
      );

      if (quantityReceived === null) {
        console.warn(
          `Invalid receipt quantity in receipt ${doc.id}`
        );

        continue;
      }

      // Purchase price is optional because older
      // warehouse receipts may not contain this field.
      const priceValue = receipt.purchaseUnitPrice;

      const hasPrice =
        priceValue !== undefined &&
        priceValue !== null &&
        priceValue !== "";

      const parsedPrice = hasPrice
        ? toNumber(priceValue)
        : null;

      const validPrice =
        hasPrice && parsedPrice !== null;

      const purchaseUnitPrice = validPrice
        ? parsedPrice
        : null;

      const itemTotalCost = validPrice
        ? quantityReceived * purchaseUnitPrice
        : 0;

      if (!validPrice) {
        receiptsMissingPrice++;
      }

      totalPurchaseQuantity += quantityReceived;
      totalPurchaseCost += itemTotalCost;

      const row = {
        id: doc.id,
        receiptId: doc.id,
        receiptNumber: getText(receipt.receiptNumber),
        receiptDate,
        supplierName: getText(receipt.supplierName),
        itemId: getText(receipt.itemId),
        itemCode: getText(receipt.itemCode),
        itemName: getText(receipt.itemName),
        quantityReceived,
        purchaseUnitPrice,
        totalPurchaseCost: itemTotalCost,
      };

      purchaseDetails.push(row);

      const key = getItemKey(receipt);

      if (!key) continue;

      if (!purchaseMap.has(key)) {
        purchaseMap.set(key, {
          itemCode: row.itemCode,
          itemName: row.itemName,
          totalPurchaseQuantity: 0,
          totalPurchaseCost: 0,
          pricedPurchaseQuantity: 0,
        });
      }

      const summary = purchaseMap.get(key);

      summary.totalPurchaseQuantity += quantityReceived;
      summary.totalPurchaseCost += itemTotalCost;

      if (validPrice) {
        summary.pricedPurchaseQuantity += quantityReceived;
      }
    }

    // ==========================================
    // 3. ITEM-WISE SALES AND PURCHASE SUMMARY
    // ==========================================

    const allKeys = new Set([
      ...salesMap.keys(),
      ...purchaseMap.keys(),
    ]);

    const itemSummary = [];

    for (const key of allKeys) {
      const sales = salesMap.get(key) || {};
      const purchases = purchaseMap.get(key) || {};

      const salesValue =
        sales.totalSalesValue || 0;

      const purchaseCost =
        purchases.totalPurchaseCost || 0;

      const pricedQuantity =
        purchases.pricedPurchaseQuantity || 0;

      const itemPurchaseUnitPrice =
        pricedQuantity > 0
          ? purchaseCost / pricedQuantity
          : null;

      const difference =
        salesValue - purchaseCost;

      itemSummary.push({
        itemCode:
          sales.itemCode ||
          purchases.itemCode ||
          "",

        itemName:
          sales.itemName ||
          purchases.itemName ||
          "",

        totalQuantitySold:
          sales.totalQuantitySold || 0,

        totalSalesValue: salesValue,

        totalPurchaseQuantity:
          purchases.totalPurchaseQuantity || 0,

        purchaseUnitPrice:
          itemPurchaseUnitPrice,

        totalPurchaseCost: purchaseCost,

        difference,

        salesVsPurchaseDifference: difference,
      });
    }

    itemSummary.sort((a, b) =>
      a.itemName.localeCompare(b.itemName)
    );

    // ==========================================
    // 4. TOTALS
    // ==========================================

    const totals = {
      totalCustomerOrders: new Set(
        customerDetails.map((item) => item.orderId)
      ).size,

      totalQuantitySold: customerDetails.reduce(
        (sum, item) => sum + item.quantity,
        0
      ),

      totalSalesValue: customerDetails.reduce(
        (sum, item) => sum + item.totalSalesValue,
        0
      ),

      totalPurchaseReceipts:
        purchaseDetails.length,

      totalPurchaseQuantity,

      totalPurchaseCost,

      receiptsMissingPrice,
    };

    // ==========================================
    // 5. RESPONSE
    // ==========================================

    return res.status(200).json({
      success: true,
      startDate,
      endDate,
      totals,
      customerDetails,
      itemSummary,
      purchaseDetails,
    });
  } catch (error) {
    console.error("Warehouse report error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to generate warehouse report.",
    });
  }
});

export default router;
