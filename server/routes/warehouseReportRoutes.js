
import express from "express";
import { db } from "../firebaseAdmin.js";
import {
  verifyToken,
  requireWarehouseAdmin,
} from "../middleware/authMiddleware.js";

const router = express.Router();

router.use(verifyToken, requireWarehouseAdmin);

const toNumber = (value) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
};

const getDateString = (value) => {
  if (!value) return "";

  if (typeof value === "string") return value.slice(0, 10);

  if (value.toDate) {
    return value.toDate().toISOString().slice(0, 10);
  }

  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }

  if (value.seconds) {
    return new Date(value.seconds * 1000)
      .toISOString()
      .slice(0, 10);
  }

  return "";
};

const getItemKey = (item) => {
  return String(
    item.itemCode || item.itemId || item.itemName || ""
  ).trim().toLowerCase();
};

router.get("/", async (req, res) => {
  try {
    const { startDate, endDate } = req.query;

    if (!startDate || !endDate) {
      return res.status(400).json({
        success: false,
        message: "Start date and end date are required.",
      });
    }

    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(startDate) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(endDate) ||
      startDate > endDate
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid date range.",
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

      if (order.issued !== true) continue;

      const issuedDate = getDateString(order.issuedAt);

      if (
        !issuedDate ||
        issuedDate < startDate ||
        issuedDate > endDate
      ) {
        continue;
      }

      const items = Array.isArray(order.items) ? order.items : [];

      for (const item of items) {
        const quantity = toNumber(item.quantity);
        const sellingPrice = toNumber(
          item.sellingPrice ?? item.unitPrice
        );

        const totalAmount = toNumber(
          item.total ??
          item.totalPrice ??
          quantity * sellingPrice
        );

        const row = {
          id: `${doc.id}-${item.itemId || item.itemCode || item.itemName}`,
          orderId: doc.id,
          orderNumber: order.orderNumber || "",
          orderDate: getDateString(order.createdAt),
          issuedDate,
          customerId: order.customerId || "",
          customerName: order.customerName || "",
          customerCode: order.customerCode || "",
          itemId: item.itemId || "",
          itemCode: item.itemCode || "",
          itemName: item.itemName || item.name || "",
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
    // IMPORTANT: warehouseReceipts ONLY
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

      const receiptDate = getDateString(receipt.receiptDate);

      if (
        !receiptDate ||
        receiptDate < startDate ||
        receiptDate > endDate
      ) {
        continue;
      }

      // Each warehouse receipt represents one item.
      const quantityReceived = toNumber(receipt.quantity);

      // Current warehouseReceiving route does not save
      // purchaseUnitPrice, so do not invent a purchase cost.
      const priceValue = receipt.purchaseUnitPrice;

      const hasPrice =
        priceValue !== undefined &&
        priceValue !== null &&
        priceValue !== "";

      const purchaseUnitPrice = hasPrice
        ? toNumber(priceValue)
        : null;

      const itemTotalCost = hasPrice
        ? quantityReceived * purchaseUnitPrice
        : 0;

      if (!hasPrice) {
        receiptsMissingPrice++;
      }

      totalPurchaseQuantity += quantityReceived;
      totalPurchaseCost += itemTotalCost;

      const row = {
        id: doc.id,
        receiptId: doc.id,
        receiptNumber: receipt.receiptNumber || "",
        receiptDate,
        supplierName: receipt.supplierName || "",
        itemId: receipt.itemId || "",
        itemCode: receipt.itemCode || "",
        itemName: receipt.itemName || "",
        quantityReceived,
        purchaseUnitPrice,
        totalPurchaseCost: itemTotalCost,
      };

      purchaseDetails.push(row);

      const key = getItemKey(receipt);
      if (!key) continue;

      if (!purchaseMap.has(key)) {
        purchaseMap.set(key, {
          itemCode: receipt.itemCode || "",
          itemName: receipt.itemName || "",
          totalPurchaseQuantity: 0,
          totalPurchaseCost: 0,
          pricedPurchaseQuantity: 0,
        });
      }

      const summary = purchaseMap.get(key);

      summary.totalPurchaseQuantity += quantityReceived;
      summary.totalPurchaseCost += itemTotalCost;

      if (hasPrice) {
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

      const salesValue = toNumber(sales.totalSalesValue);
      const purchaseCost = toNumber(purchases.totalPurchaseCost);

      const pricedQuantity = toNumber(
        purchases.pricedPurchaseQuantity
      );

      itemSummary.push({
        itemCode: sales.itemCode || purchases.itemCode || "",
        itemName: sales.itemName || purchases.itemName || "",
        totalQuantitySold: toNumber(sales.totalQuantitySold),
        totalSalesValue: salesValue,
        totalPurchaseQuantity: toNumber(
          purchases.totalPurchaseQuantity
        ),
        purchaseUnitPrice:
          pricedQuantity > 0
            ? purchaseCost / pricedQuantity
            : null,
        totalPurchaseCost: purchaseCost,
        difference: salesValue - purchaseCost,
        salesVsPurchaseDifference: salesValue - purchaseCost,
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

      totalPurchaseReceipts: purchaseDetails.length,
      totalPurchaseQuantity,
      totalPurchaseCost,
      receiptsMissingPrice,
    };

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
      error: error.message,
    });
  }
});

export default router;
