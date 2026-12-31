import express from "express";
import { FieldValue } from "firebase-admin/firestore";
import { db } from "../firebaseAdmin.js";
import { verifyToken } from "../middleware/authMiddleware.js";

import {
  ordersRef,
  customersRef,
  warehouseItemsRef,
  PAYMENT_WINDOW_MS,
  isAdmin,
  isCustomer,
  canViewOrders,
  getTargetCustomerId,
  getUserId,
  getDateMilliseconds,
  getNextOrderNumber,
  expireOrder,
  expireOrders,
  sendError,
} from "./customerOrderHelpers.js";

const router = express.Router();

router.use(verifyToken);

// ======================================================
// CUSTOMER DETAILS
// ======================================================

const getCustomerDetails = async (customerId) => {
  if (!customerId) return {};

  const snapshot = await customersRef.doc(customerId).get();

  if (!snapshot.exists) return {};

  const customer = snapshot.data();

  return {
    customerName:
      customer.customerName ||
      customer.name ||
      customer.companyName ||
      "",
    customerCode: customer.customerCode || "",
    shopCode: customer.shopCode || "",
    shopName: customer.shopName || "",
    address: customer.address || "",
    contactNumber: customer.contactNumber || "",
    email: customer.email || "",
    vatRegistrationNo: customer.vatRegistrationNo || "",
    tinNumber: customer.tinNumber || "",
  };
};

const enrichOrderWithCustomer = async (order) => {
  const customerDetails = await getCustomerDetails(order.customerId);

  return {
    ...order,
    customerName: order.customerName || customerDetails.customerName || "",
    customerCode: order.customerCode || customerDetails.customerCode || "",
    shopCode: order.shopCode || customerDetails.shopCode || "",
    shopName: order.shopName || customerDetails.shopName || "",
    address: order.address || customerDetails.address || "",
    contactNumber: order.contactNumber || customerDetails.contactNumber || "",
    email: order.email || customerDetails.email || "",
    vatRegistrationNo:
      order.vatRegistrationNo || customerDetails.vatRegistrationNo || "",
    tinNumber: order.tinNumber || customerDetails.tinNumber || "",
  };
};

// ======================================================
// CREATE CUSTOMER ORDER
// Stock is NOT deducted here.
// Stock is reserved only after Finance verification
// and Warehouse approval.
// ======================================================

router.post("/", async (req, res) => {
  try {
    if (!isCustomer(req) && !isAdmin(req)) {
      return sendError(res, 403, "You cannot create an order");
    }

    const customerId = getTargetCustomerId(req, req.body);
    const requestedItems = req.body.items;

    if (
      !customerId ||
      !Array.isArray(requestedItems) ||
      requestedItems.length === 0
    ) {
      return sendError(
        res,
        400,
        "Customer and order items are required"
      );
    }

    if (requestedItems.length > 100) {
      return sendError(res, 400, "Too many order items");
    }

    const itemMap = new Map();

    for (const entry of requestedItems) {
      const itemId = String(
        entry.itemId || entry.id || ""
      ).trim();

      const quantity = Number(entry.quantity);

      if (
        !itemId ||
        !Number.isInteger(quantity) ||
        quantity <= 0
      ) {
        return sendError(res, 400, "Invalid item or quantity");
      }

      itemMap.set(
        itemId,
        (itemMap.get(itemId) || 0) + quantity
      );
    }

    const orderItems = [...itemMap.entries()].map(
      ([itemId, quantity]) => ({
        itemId,
        quantity,
      })
    );

    const orderRef = ordersRef.doc();

    const result = await db.runTransaction(async (transaction) => {
      const customerRef = customersRef.doc(customerId);
      const customerSnapshot = await transaction.get(customerRef);

      if (!customerSnapshot.exists) {
        throw new Error("Customer not found");
      }

      const customer = customerSnapshot.data();

      if (
        customer.isActive === false ||
        customer.isDeleted === true
      ) {
        throw new Error("Customer account is inactive");
      }

      const itemSnapshots = [];

      for (const orderItem of orderItems) {
        const itemRef = warehouseItemsRef.doc(orderItem.itemId);
        const itemSnapshot = await transaction.get(itemRef);

        if (!itemSnapshot.exists) {
          throw new Error(`Item not found: ${orderItem.itemId}`);
        }

        const item = itemSnapshot.data();

        if (
          item.isActive === false ||
          item.isDeleted === true
        ) {
          throw new Error(
            `Item is inactive: ${item.name || orderItem.itemId}`
          );
        }

        const currentStock = Number(item.currentStock || 0);

        if (
          !Number.isFinite(currentStock) ||
          currentStock < orderItem.quantity
        ) {
          throw new Error(
            `Insufficient stock for ${
              item.name || orderItem.itemId
            }. Available: ${currentStock}`
          );
        }

        const sellingPrice = Number(item.sellingPrice);

        if (
          !Number.isFinite(sellingPrice) ||
          sellingPrice < 0
        ) {
          throw new Error(
            `Invalid selling price for ${
              item.name || orderItem.itemId
            }`
          );
        }

        itemSnapshots.push({
          item,
          itemId: orderItem.itemId,
          quantity: orderItem.quantity,
          sellingPrice,
        });
      }

      const orderNumber = await getNextOrderNumber(transaction);

      const totalAmount = itemSnapshots.reduce(
        (total, entry) =>
          total + entry.quantity * entry.sellingPrice,
        0
      );

      const paymentDeadline = new Date(
        Date.now() + PAYMENT_WINDOW_MS
      );

      const savedItems = itemSnapshots.map((entry) => {
        const lineTotal =
          entry.quantity * entry.sellingPrice;

        return {
          itemId: entry.itemId,
          itemName: entry.item.name || "",
          itemCode: entry.item.itemCode || "",
          quantity: entry.quantity,
          sellingPrice: entry.sellingPrice,
          unitPrice: entry.sellingPrice,
          total: lineTotal,
          totalPrice: lineTotal,
        };
      });

      const customerDetails = {
        customerName:
          customer.customerName ||
          customer.name ||
          customer.companyName ||
          "",
        customerCode: customer.customerCode || "",
        shopCode: customer.shopCode || "",
        shopName: customer.shopName || "",
        address: customer.address || "",
        contactNumber: customer.contactNumber || "",
        email: customer.email || "",
        vatRegistrationNo: customer.vatRegistrationNo || "",
        tinNumber: customer.tinNumber || "",
      };

      // No stock updates happen during order creation.
      transaction.set(orderRef, {
        orderNumber,
        customerId,
        ...customerDetails,
        items: savedItems,

        totalAmount,
        paidAmount: 0,
        balanceAmount: totalAmount,

        status: "awaiting_payment",
        paymentStatus: "pending",
        paymentSubmitted: false,
        paymentVerified: false,

        warehouseStatus: "pending",
        warehouseApproved: false,
        issued: false,

        stockDeducted: false,
        stockReturned: false,

        createdAt: FieldValue.serverTimestamp(),
        paymentDeadline,
        updatedAt: FieldValue.serverTimestamp(),

        createdBy: getUserId(req),
      });

      return {
        id: orderRef.id,
        orderNumber,
        ...customerDetails,
        totalAmount,
        paymentDeadline: paymentDeadline.toISOString(),
        items: savedItems,
      };
    });

    return res.status(201).json({
      success: true,
      message:
        "Order created successfully. Stock will be reserved after Finance verification and Warehouse approval.",
      order: result,
    });
  } catch (error) {
    console.error("Create customer order error:", error);

    return sendError(
      res,
      400,
      error.message || "Failed to create order"
    );
  }
});

// ======================================================
// GET ALL CUSTOMER ORDERS
// ======================================================

router.get("/", async (req, res) => {
  try {
    if (!canViewOrders(req)) {
      return sendError(res, 403, "Permission denied");
    }

    const customerId = isCustomer(req)
      ? req.user.customerId
      : null;

    await expireOrders(customerId);

    const snapshot = customerId
      ? await ordersRef.where("customerId", "==", customerId).get()
      : await ordersRef.get();

    const orders = await Promise.all(
      snapshot.docs.map(async (doc) => {
        const order = {
          id: doc.id,
          ...doc.data(),
        };

        return enrichOrderWithCustomer(order);
      })
    );

    orders.sort(
      (a, b) =>
        getDateMilliseconds(b.createdAt) -
        getDateMilliseconds(a.createdAt)
    );

    return res.json({
      success: true,
      count: orders.length,
      orders,
    });
  } catch (error) {
    console.error("Get customer orders error:", error);

    return sendError(
      res,
      500,
      error.message || "Failed to retrieve orders"
    );
  }
});

// ======================================================
// GET ONE ORDER
// ======================================================

router.get("/:id", async (req, res) => {
  try {
    if (!canViewOrders(req)) {
      return sendError(res, 403, "Permission denied");
    }

    await expireOrder(req.params.id);

    const snapshot = await ordersRef.doc(req.params.id).get();

    if (!snapshot.exists) {
      return sendError(res, 404, "Order not found");
    }

    const order = snapshot.data();

    if (
      isCustomer(req) &&
      order.customerId !== req.user.customerId
    ) {
      return sendError(res, 403, "Access denied");
    }

    const enrichedOrder = await enrichOrderWithCustomer({
      id: snapshot.id,
      ...order,
    });

    return res.json({
      success: true,
      order: enrichedOrder,
    });
  } catch (error) {
    console.error("Get customer order error:", error);

    return sendError(
      res,
      500,
      error.message || "Failed to retrieve order"
    );
  }
});

export default router;
