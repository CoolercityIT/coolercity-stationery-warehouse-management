
import { FieldValue } from "firebase-admin/firestore";
import { db } from "../firebaseAdmin.js";

export const ordersRef = db.collection("customerOrders");
export const warehouseItemsRef = db.collection("warehouseItems");
export const customersRef = db.collection("customers");
export const counterRef = db
  .collection("systemCounters")
  .doc("customerOrderNumber");

export const PAYMENT_WINDOW_MS = 2 * 60 * 60 * 1000;

const ADMIN_ROLES = ["admin", "superadmin"];

const FINANCE_ROLES = [
  "admin",
  "superadmin",
  "receiptingadmin",
  "financeadmin",
];

const WAREHOUSE_ROLES = [
  "admin",
  "superadmin",
  "warehouseadmin",
];

export const getRole = (req) =>
  String(req.user?.role || "").trim().toLowerCase();

export const isAdmin = (req) =>
  ADMIN_ROLES.includes(getRole(req));

export const isFinance = (req) =>
  FINANCE_ROLES.includes(getRole(req));

export const isWarehouse = (req) =>
  WAREHOUSE_ROLES.includes(getRole(req));

export const isCustomer = (req) =>
  getRole(req) === "customer" && Boolean(req.user?.customerId);

export const canViewOrders = (req) =>
  isCustomer(req) ||
  isAdmin(req) ||
  isFinance(req) ||
  isWarehouse(req);

export const getTargetCustomerId = (req, body = {}) => {
  if (isAdmin(req)) {
    return body.customerId || req.user.customerId || null;
  }

  return req.user.customerId || null;
};

export const getUserId = (req) =>
  req.user?.uid || req.user?.userId || null;

export const getDateMilliseconds = (value) => {
  if (!value) return 0;

  if (typeof value.toMillis === "function") {
    return value.toMillis();
  }

  if (typeof value.toDate === "function") {
    return value.toDate().getTime();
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

export const paymentCollection = (orderId) =>
  ordersRef.doc(orderId).collection("payments");

export const sendError = (res, status, message) =>
  res.status(status).json({
    success: false,
    message,
  });

export const requireFinance = (req, res, next) => {
  if (!isFinance(req)) {
    return sendError(res, 403, "Finance permission required");
  }

  next();
};

export const requireWarehouse = (req, res, next) => {
  if (!isWarehouse(req)) {
    return sendError(res, 403, "Warehouse permission required");
  }

  next();
};

export const getNextOrderNumber = async (transaction) => {
  const counterSnapshot = await transaction.get(counterRef);

  const currentNumber = counterSnapshot.exists
    ? Number(counterSnapshot.data().lastNumber || 0)
    : 0;

  const nextNumber = currentNumber + 1;

  transaction.set(
    counterRef,
    {
      lastNumber: nextNumber,
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  return `CO-${String(nextNumber).padStart(5, "0")}`;
};

// Read all order stock items before transaction writes.
export const readOrderStockItems = async (transaction, order) => {
  const orderItems = Array.isArray(order.items) ? order.items : [];

  if (orderItems.length === 0) {
    throw new Error("Order has no items");
  }

  const itemUpdates = [];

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
      throw new Error("Invalid item in order");
    }

    const itemRef = warehouseItemsRef.doc(itemId);
    const itemSnapshot = await transaction.get(itemRef);

    if (!itemSnapshot.exists) {
      throw new Error(`Warehouse item not found: ${itemId}`);
    }

    const item = itemSnapshot.data();

    if (item.isActive === false || item.isDeleted === true) {
      throw new Error(
        `Warehouse item is inactive: ${item.name || itemId}`
      );
    }

    const currentStock = Number(item.currentStock || 0);

    if (!Number.isFinite(currentStock) || currentStock < 0) {
      throw new Error(
        `Invalid stock quantity for ${item.name || itemId}`
      );
    }

    itemUpdates.push({
      itemRef,
      item,
      itemId,
      quantity,
      currentStock,
    });
  }

  return itemUpdates;
};

// Restore stock only for legacy orders that already deducted it.
export const restoreOrderStock = (
  transaction,
  orderRef,
  order,
  preloadedItems = []
) => {
  if (order.stockDeducted !== true) return false;
  if (order.stockReturned === true) return false;

  if (order.issued === true) {
    throw new Error("Issued order stock cannot be restored");
  }

  for (const entry of preloadedItems) {
    transaction.update(entry.itemRef, {
      currentStock:
        Number(entry.item.currentStock || 0) + entry.quantity,
      updatedAt: FieldValue.serverTimestamp(),
    });
  }

  transaction.update(orderRef, {
    stockDeducted: false,
    stockReturned: true,
    stockReturnedAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });

  return true;
};

// Expire orders only when payment has not been submitted.
export const expireOrder = async (orderId) => {
  const orderRef = ordersRef.doc(orderId);

  await db.runTransaction(async (transaction) => {
    const orderSnapshot = await transaction.get(orderRef);

    if (!orderSnapshot.exists) return;

    const order = orderSnapshot.data();

    if (order.status !== "awaiting_payment") return;
    if (order.paymentSubmitted === true) return;

    const deadline = getDateMilliseconds(order.paymentDeadline);

    if (!deadline || Date.now() <= deadline) return;

    const stockItems =
      order.stockDeducted === true &&
      order.stockReturned !== true
        ? await readOrderStockItems(transaction, order)
        : [];

    restoreOrderStock(
      transaction,
      orderRef,
      order,
      stockItems
    );

    transaction.update(orderRef, {
      status: "expired",
      paymentStatus: "expired",
      expiredAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
  });
};

export const expireOrders = async (customerId = null) => {
  const snapshot = await ordersRef
    .where("status", "==", "awaiting_payment")
    .get();

  const matchingOrders = snapshot.docs.filter((doc) => {
    if (!customerId) return true;
    return doc.data().customerId === customerId;
  });

  for (const doc of matchingOrders) {
    await expireOrder(doc.id);
  }
};
