import express from "express";
import { FieldValue } from "firebase-admin/firestore";
import { db } from "../firebaseAdmin.js";
import { verifyToken } from "../middleware/authMiddleware.js";

const router = express.Router();

const ordersRef = db.collection("customerOrders");
const warehouseItemsRef = db.collection("warehouseItems");
const customersRef = db.collection("customers");
const counterRef = db.collection("systemCounters").doc("customerOrderNumber");

const PAYMENT_WINDOW_MS = 2 * 60 * 60 * 1000;

// All roles are stored and compared in lowercase.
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

router.use(verifyToken);

// ======================================================
// HELPERS
// ======================================================

const getRole = (req) =>
  String(req.user?.role || "").trim().toLowerCase();

const isAdmin = (req) =>
  ADMIN_ROLES.includes(getRole(req));

const isFinance = (req) =>
  FINANCE_ROLES.includes(getRole(req));

const isWarehouse = (req) =>
  WAREHOUSE_ROLES.includes(getRole(req));

const isCustomer = (req) =>
  Boolean(req.user?.customerId);

const getTargetCustomerId = (req, body = {}) => {
  if (isAdmin(req)) {
    return body.customerId || req.user.customerId || null;
  }

  return req.user.customerId || null;
};

const getUserId = (req) =>
  req.user?.uid || req.user?.userId || null;

const getDateMilliseconds = (value) => {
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

const paymentCollection = (orderId) =>
  ordersRef.doc(orderId).collection("payments");

const sendError = (res, status, message) =>
  res.status(status).json({
    success: false,
    message,
  });

// ======================================================
// FINANCE PERMISSION
// ======================================================

const requireFinance = (req, res, next) => {
  if (!isFinance(req)) {
    console.log("Finance permission denied:", {
      uid: req.user?.uid,
      role: req.user?.role,
      normalizedRole: getRole(req),
    });

    return sendError(res, 403, "Finance permission required");
  }

  next();
};

// ======================================================
// WAREHOUSE PERMISSION
// ======================================================

const requireWarehouse = (req, res, next) => {
  if (!isWarehouse(req)) {
    console.log("Warehouse permission denied:", {
      uid: req.user?.uid,
      role: req.user?.role,
      normalizedRole: getRole(req),
    });

    return sendError(res, 403, "Warehouse permission required");
  }

  next();
};

// ======================================================
// ORDER NUMBER GENERATOR
// ======================================================

const getNextOrderNumber = async (transaction) => {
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

// ======================================================
// READ ORDER STOCK ITEMS
// ======================================================

const readOrderStockItems = async (transaction, order) => {
  const orderItems = Array.isArray(order.items) ? order.items : [];

  const itemUpdates = [];

  for (const orderItem of orderItems) {
    const itemId = orderItem.itemId || orderItem.id;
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

    itemUpdates.push({
      itemRef,
      item: itemSnapshot.data(),
      quantity,
    });
  }

  return itemUpdates;
};

// ======================================================
// RESTORE ORDER STOCK
// Restore stock only once.
// ======================================================

const restoreOrderStock = (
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

// ======================================================
// ORDER EXPIRY
// ======================================================

const expireOrder = async (orderId) => {
  const orderRef = ordersRef.doc(orderId);

  await db.runTransaction(async (transaction) => {
    const orderSnapshot = await transaction.get(orderRef);

    if (!orderSnapshot.exists) return;

    const order = orderSnapshot.data();

    if (order.status !== "awaiting_payment") return;

    // Submitted payments are handled by Finance.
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

// ======================================================
// EXPIRE ORDERS
// ======================================================

const expireOrders = async (customerId = null) => {
  const snapshot = await ordersRef
    .where("status", "==", "awaiting_payment")
    .get();

  const orders = snapshot.docs.filter((doc) => {
    if (!customerId) return true;
    return doc.data().customerId === customerId;
  });

  for (const doc of orders) {
    await expireOrder(doc.id);
  }
};

// ======================================================
// CREATE CUSTOMER ORDER
// Deduct currentStock immediately.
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
          itemRef,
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

      // Stock is reserved at order creation.
      // Do not update totalStockOut here.
      for (const entry of itemSnapshots) {
        transaction.update(entry.itemRef, {
          currentStock:
            Number(entry.item.currentStock || 0) - entry.quantity,
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      transaction.set(orderRef, {
        orderNumber,
        customerId,

        customerName:
          customer.customerName ||
          customer.name ||
          customer.companyName ||
          "",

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

        stockDeducted: true,
        stockReturned: false,

        createdAt: FieldValue.serverTimestamp(),
        paymentDeadline,
        updatedAt: FieldValue.serverTimestamp(),

        createdBy: getUserId(req),
      });

      return {
        id: orderRef.id,
        orderNumber,
        totalAmount,
        paymentDeadline: paymentDeadline.toISOString(),
        items: savedItems,
      };
    });

    return res.status(201).json({
      success: true,
      message: "Order created successfully. Stock has been deducted.",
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
    const customerId =
      isCustomer(req) && !isAdmin(req)
        ? req.user.customerId
        : null;

    if (
      !isCustomer(req) &&
      !isAdmin(req) &&
      !isFinance(req) &&
      !isWarehouse(req)
    ) {
      return sendError(res, 403, "Permission denied");
    }

    await expireOrders(customerId);

    const snapshot = customerId
      ? await ordersRef.where("customerId", "==", customerId).get()
      : await ordersRef.get();

    const orders = snapshot.docs.map((doc) => ({
      id: doc.id,
      ...doc.data(),
    }));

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
// CUSTOMER PAYMENT HISTORY
// ======================================================

router.get("/payments", async (req, res) => {
  try {
    if (
      !isCustomer(req) &&
      !isAdmin(req) &&
      !isFinance(req)
    ) {
      return sendError(res, 403, "Permission denied");
    }

    const snapshot = await db.collectionGroup("payments").get();

    const paymentResults = await Promise.all(
      snapshot.docs.map(async (doc) => {
        const paymentData = doc.data();
        const orderRef = doc.ref.parent.parent;

        if (!orderRef) return null;

        const orderSnapshot = await orderRef.get();

        if (!orderSnapshot.exists) return null;

        const orderData = orderSnapshot.data();

        // Customers can only access their own order payments.
        if (
          isCustomer(req) &&
          !isAdmin(req) &&
          !isFinance(req) &&
          orderData.customerId !== req.user.customerId
        ) {
          return null;
        }

        return {
          id: doc.id,

          customerId: orderData.customerId || "",

          customerName:
            orderData.customerName ||
            orderData.customer?.name ||
            orderData.shopName ||
            "",

          orderId: orderSnapshot.id,

          orderNumber:
            orderData.orderNumber || orderSnapshot.id,

          amount:
            paymentData.amount ??
            paymentData.depositedAmount ??
            0,

          depositedAmount:
            paymentData.depositedAmount ??
            paymentData.amount ??
            0,

          depositDate:
            paymentData.depositDate ??
            paymentData.paymentDate ??
            null,

          depositTime:
            paymentData.depositTime ??
            paymentData.paymentTime ??
            "",

          depositedBy:
            paymentData.depositedBy ??
            paymentData.depositorName ??
            "",

          bankName:
            paymentData.bankName ??
            paymentData.bank ??
            "",

          bankBranch:
            paymentData.bankBranch ??
            paymentData.branch ??
            "",

          referenceNumber:
            paymentData.referenceNumber ??
            paymentData.reference ??
            "",

          notes: paymentData.notes || "",

          status:
            paymentData.status || "pending_verification",

          submittedAt: paymentData.submittedAt || null,

          rejectionReason:
            paymentData.rejectionReason || "",
        };
      })
    );

    const payments = paymentResults
      .filter(Boolean)
      .sort(
        (a, b) =>
          getDateMilliseconds(b.submittedAt) -
          getDateMilliseconds(a.submittedAt)
      );

    return res.json({
      success: true,
      count: payments.length,
      payments,
    });
  } catch (error) {
    console.error("Customer payment history error:", error);

    return sendError(
      res,
      500,
      "Failed to retrieve payment history"
    );
  }
});

// ======================================================
// FINANCE PAYMENT REVIEW LIST
// GET /api/customer/orders/payments/review
// ======================================================

router.get(
  "/payments/review",
  requireFinance,
  async (req, res) => {
    try {
      const snapshot = await db
        .collectionGroup("payments")
        .get();

      const paymentResults = await Promise.all(
        snapshot.docs
          .filter(
            (doc) =>
              doc.data().status === "pending_verification"
          )
          .map(async (doc) => {
            const paymentData = doc.data();
            const orderRef = doc.ref.parent.parent;

            if (!orderRef) return null;

            const orderSnapshot = await orderRef.get();

            if (!orderSnapshot.exists) {
              console.warn(
                `Order not found for payment: ${doc.id}`
              );
              return null;
            }

            const orderData = orderSnapshot.data();

            const order = {
              id: orderSnapshot.id,
              ...orderData,
              shopName:
                orderData.shopName ||
                orderData.shop?.name ||
                orderData.customerName ||
                orderData.customer?.name ||
                "N/A",
            };

            return {
              id: doc.id,
              paymentId: doc.id,
              ...paymentData,

              depositedAmount:
                paymentData.depositedAmount ??
                paymentData.amount ??
                0,

              bankName:
                paymentData.bankName ||
                paymentData.bank ||
                "",

              bankBranch:
                paymentData.bankBranch ||
                paymentData.branch ||
                "",

              depositedBy:
                paymentData.depositedBy ||
                paymentData.depositorName ||
                "",

              depositDate:
                paymentData.depositDate ||
                paymentData.paymentDate ||
                null,

              depositTime:
                paymentData.depositTime ||
                paymentData.paymentTime ||
                "",

              orderId: orderSnapshot.id,

              orderNumber:
                orderData.orderNumber || orderSnapshot.id,

              customerName:
                orderData.customerName ||
                orderData.customer?.name ||
                "N/A",

              order,
            };
          })
      );

      const payments = paymentResults
        .filter(Boolean)
        .sort(
          (a, b) =>
            getDateMilliseconds(b.submittedAt) -
            getDateMilliseconds(a.submittedAt)
        );

      return res.json({
        success: true,
        count: payments.length,
        payments,
      });
    } catch (error) {
      console.error("Payment review list error:", error);

      return sendError(
        res,
        500,
        "Failed to retrieve payments for review"
      );
    }
  }
);

// ======================================================
// WAREHOUSE ORDER LIST
// ======================================================

router.get(
  "/warehouse",
  requireWarehouse,
  async (req, res) => {
    try {
      await expireOrders();

      const snapshot = await ordersRef
        .where("paymentVerified", "==", true)
        .get();

      const orders = snapshot.docs
        .map((doc) => ({
          id: doc.id,
          ...doc.data(),
        }))
        .filter(
          (order) =>
            order.status !== "expired" &&
            order.status !== "cancelled" &&
            order.stockReturned !== true
        );

      return res.json({
        success: true,
        count: orders.length,
        orders,
      });
    } catch (error) {
      console.error("Warehouse order list error:", error);

      return sendError(
        res,
        500,
        "Failed to retrieve warehouse orders"
      );
    }
  }
);

// ======================================================
// GET ONE ORDER
// ======================================================

router.get("/:id", async (req, res) => {
  try {
    await expireOrder(req.params.id);

    const snapshot = await ordersRef
      .doc(req.params.id)
      .get();

    if (!snapshot.exists) {
      return sendError(res, 404, "Order not found");
    }

    const order = snapshot.data();

    if (
      isCustomer(req) &&
      !isAdmin(req) &&
      order.customerId !== req.user.customerId
    ) {
      return sendError(res, 403, "Access denied");
    }

    return res.json({
      success: true,
      order: {
        id: snapshot.id,
        ...order,
      },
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

// ======================================================
// GET WAREHOUSE ISSUING HISTORY
// ======================================================

router.get(
  "/issuing",
  requireWarehouse,
  async (req, res) => {
    try {
      const snapshot = await ordersRef
        .where("issued", "==", true)
        .get();

      const issues = snapshot.docs
        .map((doc) => {
          const order = doc.data();

          return {
            id: doc.id,
            orderId: doc.id,
            issueNumber: order.orderNumber || doc.id,
            orderNumber: order.orderNumber || "",
            customerName: order.customerName || "",
            items: order.items || [],
            issueDate: order.issuedAt || null,
            createdAt: order.issuedAt || order.updatedAt || null,
            issuedBy: order.issuedBy || "",
            totalAmount: Number(order.totalAmount || 0),
          };
        })
        .sort((a, b) => {
          return (
            getDateMilliseconds(b.issueDate) -
            getDateMilliseconds(a.issueDate)
          );
        });

      return res.json({
        success: true,
        count: issues.length,
        issues,
      });
    } catch (error) {
      console.error("Warehouse issuing history error:", error);

      return sendError(
        res,
        500,
        "Failed to retrieve warehouse issuing history"
      );
    }
  }
);

// ======================================================
// SUBMIT PAYMENT
// Records external bank payment details only.
// ======================================================

router.post("/:id/payments", async (req, res) => {
  try {
    const orderId = req.params.id;
    const orderRef = ordersRef.doc(orderId);

    if (!isCustomer(req) && !isAdmin(req)) {
      return sendError(res, 403, "Permission denied");
    }

    await expireOrder(orderId);

    const amount = Number(
      req.body.depositedAmount ?? req.body.amount
    );

    const paymentDate =
      req.body.depositDate ?? req.body.paymentDate;

    const paymentTime =
      req.body.depositTime ?? req.body.paymentTime ?? "";

    const bank = String(
      req.body.bankName ?? req.body.bank ?? ""
    ).trim();

    const branch = String(
      req.body.bankBranch ?? req.body.branch ?? ""
    ).trim();

    const referenceNumber = String(
      req.body.referenceNumber ||
      req.body.reference ||
      ""
    ).trim();

    const depositorName = String(
      req.body.depositedBy ??
      req.body.depositorName ??
      ""
    ).trim();

    const notes = String(req.body.notes || "").trim();

    if (!Number.isFinite(amount) || amount <= 0) {
      return sendError(
        res,
        400,
        "Valid payment amount is required"
      );
    }

    if (
      !paymentDate ||
      !bank ||
      !branch ||
      !referenceNumber ||
      !depositorName
    ) {
      return sendError(
        res,
        400,
        "Complete payment details are required"
      );
    }

    const paymentRef = paymentCollection(orderId).doc();

    const result = await db.runTransaction(async (transaction) => {
      const orderSnapshot = await transaction.get(orderRef);

      if (!orderSnapshot.exists) {
        throw new Error("Order not found");
      }

      const order = orderSnapshot.data();

      if (
        isCustomer(req) &&
        !isAdmin(req) &&
        order.customerId !== req.user.customerId
      ) {
        throw new Error("Access denied");
      }

      if (
        order.status !== "awaiting_payment" ||
        order.issued === true ||
        order.stockReturned === true
      ) {
        throw new Error(
          "This order is no longer available for payment"
        );
      }

      if (order.paymentVerified === true) {
        throw new Error("Order is already fully paid");
      }

      if (order.paymentSubmitted !== true) {
        const deadline = getDateMilliseconds(
          order.paymentDeadline
        );

        if (!deadline || Date.now() > deadline) {
          throw new Error(
            "The 2-hour payment submission period has expired"
          );
        }
      }

      const paymentsSnapshot = await transaction.get(
        paymentCollection(orderId)
      );

      const recordedAmount = paymentsSnapshot.docs.reduce(
        (sum, doc) => {
          const payment = doc.data();

          if (
            payment.status === "pending_verification" ||
            payment.status === "verified"
          ) {
            return sum + Number(payment.amount || 0);
          }

          return sum;
        },
        0
      );

      const outstanding = Math.max(
        0,
        Number(order.totalAmount || 0) - recordedAmount
      );

      if (amount > outstanding) {
        throw new Error(
          `Payment exceeds outstanding balance. Outstanding: ${outstanding}`
        );
      }

      // Store both naming conventions for compatibility.
      transaction.set(paymentRef, {
        amount,
        depositedAmount: amount,

        depositDate: paymentDate,
        paymentDate,

        depositTime: paymentTime,
        paymentTime,

        bankName: bank,
        bank,

        bankBranch: branch,
        branch,

        referenceNumber,
        notes,

        depositedBy: depositorName,
        depositorName,

        customerId: order.customerId,
        orderId,

        status: "pending_verification",
        submittedAt: FieldValue.serverTimestamp(),
        submittedBy: getUserId(req),
      });

      transaction.update(orderRef, {
        paymentSubmitted: true,
        paymentStatus: "pending_verification",
        updatedAt: FieldValue.serverTimestamp(),
      });

      return {
        paymentId: paymentRef.id,
        amount,
      };
    });

    return res.status(201).json({
      success: true,
      message: "Payment details submitted for Finance verification",
      payment: result,
    });
  } catch (error) {
    console.error("Submit payment error:", error);

    return sendError(
      res,
      400,
      error.message || "Payment submission failed"
    );
  }
});

// ======================================================
// VERIFY PAYMENT
// ======================================================

router.patch(
  "/:orderId/payments/:paymentId/verify",
  requireFinance,
  async (req, res) => {
    try {
      const { orderId, paymentId } = req.params;

      const orderRef = ordersRef.doc(orderId);
      const paymentRef = paymentCollection(orderId).doc(paymentId);

      const result = await db.runTransaction(async (transaction) => {
        const orderSnapshot = await transaction.get(orderRef);
        const paymentSnapshot = await transaction.get(paymentRef);

        if (!orderSnapshot.exists || !paymentSnapshot.exists) {
          throw new Error("Order or payment not found");
        }

        const order = orderSnapshot.data();
        const payment = paymentSnapshot.data();

        if (payment.status !== "pending_verification") {
          throw new Error("Payment is not awaiting verification");
        }

        if (
          order.status === "expired" ||
          order.status === "cancelled" ||
          order.stockReturned === true
        ) {
          throw new Error("Unavailable order cannot be verified");
        }

        const allPaymentsSnapshot = await transaction.get(
          paymentCollection(orderId)
        );

        const verifiedAmount = allPaymentsSnapshot.docs.reduce(
          (sum, doc) => {
            const data = doc.data();

            if (
              data.status === "verified" ||
              doc.id === paymentId
            ) {
              return sum + Number(data.amount || 0);
            }

            return sum;
          },
          0
        );

        const totalAmount = Number(order.totalAmount || 0);
        const fullyPaid = verifiedAmount >= totalAmount;

        transaction.update(paymentRef, {
          status: "verified",
          verifiedAt: FieldValue.serverTimestamp(),
          verifiedBy: getUserId(req),
        });

        transaction.update(orderRef, {
          paidAmount: verifiedAmount,

          balanceAmount: Math.max(
            0,
            totalAmount - verifiedAmount
          ),

          paymentStatus: fullyPaid
            ? "verified"
            : "partially_verified",

          paymentVerified: fullyPaid,
          updatedAt: FieldValue.serverTimestamp(),
        });

        return {
          verifiedAmount,
          fullyPaid,
        };
      });

      return res.json({
        success: true,
        message: "Payment verified successfully",
        ...result,
      });
    } catch (error) {
      console.error("Verify payment error:", error);

      return sendError(
        res,
        400,
        error.message || "Payment verification failed"
      );
    }
  }
);

// ======================================================
// REJECT PAYMENT
// Restore stock only when no payment remains pending
// or verified.
// ======================================================

router.patch(
  "/:orderId/payments/:paymentId/reject",
  requireFinance,
  async (req, res) => {
    try {
      const { orderId, paymentId } = req.params;

      const orderRef = ordersRef.doc(orderId);
      const paymentRef = paymentCollection(orderId).doc(paymentId);

      await db.runTransaction(async (transaction) => {
        const orderSnapshot = await transaction.get(orderRef);
        const paymentSnapshot = await transaction.get(paymentRef);

        if (!orderSnapshot.exists || !paymentSnapshot.exists) {
          throw new Error("Order or payment not found");
        }

        const order = orderSnapshot.data();
        const payment = paymentSnapshot.data();

        if (payment.status !== "pending_verification") {
          throw new Error("Payment is not awaiting verification");
        }

        if (
          order.issued === true ||
          order.warehouseStatus === "approved"
        ) {
          throw new Error(
            "Approved or issued order cannot be cancelled through payment rejection"
          );
        }

        const allPaymentsSnapshot = await transaction.get(
          paymentCollection(orderId)
        );

        const verifiedAmount = allPaymentsSnapshot.docs.reduce(
          (sum, doc) => {
            if (doc.data().status === "verified") {
              return sum + Number(doc.data().amount || 0);
            }

            return sum;
          },
          0
        );

        const stillPending = allPaymentsSnapshot.docs.some(
          (doc) =>
            doc.id !== paymentId &&
            doc.data().status === "pending_verification"
        );

        const totalAmount = Number(order.totalAmount || 0);
        const fullyPaid = verifiedAmount >= totalAmount;

        const shouldCancel =
          verifiedAmount === 0 && !stillPending;

        let stockItems = [];

        if (
          shouldCancel &&
          order.stockDeducted === true &&
          order.stockReturned !== true
        ) {
          stockItems = await readOrderStockItems(
            transaction,
            order
          );
        }

        transaction.update(paymentRef, {
          status: "rejected",
          rejectionReason: req.body.reason || "",
          rejectedAt: FieldValue.serverTimestamp(),
          rejectedBy: getUserId(req),
        });

        if (shouldCancel) {
          restoreOrderStock(
            transaction,
            orderRef,
            order,
            stockItems
          );
        }

        transaction.update(orderRef, {
          paidAmount: verifiedAmount,

          balanceAmount: Math.max(
            0,
            totalAmount - verifiedAmount
          ),

          paymentStatus: fullyPaid
            ? "verified"
            : stillPending
              ? "pending_verification"
              : verifiedAmount > 0
                ? "partially_verified"
                : "rejected",

          paymentVerified: fullyPaid,

          ...(shouldCancel
            ? {
                status: "cancelled",
                warehouseStatus: "cancelled",
                cancelledAt: FieldValue.serverTimestamp(),
                cancellationReason: "Payment rejected",
              }
            : {}),

          updatedAt: FieldValue.serverTimestamp(),
        });
      });

      return res.json({
        success: true,
        message: "Payment rejected",
      });
    } catch (error) {
      console.error("Reject payment error:", error);

      return sendError(
        res,
        400,
        error.message || "Payment rejection failed"
      );
    }
  }
);

// ======================================================
// WAREHOUSE APPROVE
// Stock has already been deducted at order creation.
// ======================================================

router.post(
  "/:id/approve",
  requireWarehouse,
  async (req, res) => {
    try {
      const orderRef = ordersRef.doc(req.params.id);

      await db.runTransaction(async (transaction) => {
        const orderSnapshot = await transaction.get(orderRef);

        if (!orderSnapshot.exists) {
          throw new Error("Order not found");
        }

        const order = orderSnapshot.data();

        if (
          order.paymentVerified !== true ||
          order.paymentStatus !== "verified"
        ) {
          throw new Error(
            "Order must be fully paid before approval"
          );
        }

        if (order.issued === true) {
          throw new Error("Order has already been issued");
        }

        if (
          order.stockReturned === true ||
          order.stockDeducted !== true
        ) {
          throw new Error("Order stock is not available");
        }

        if (order.warehouseStatus === "approved") {
          throw new Error("Order has already been approved");
        }

        transaction.update(orderRef, {
          status: "warehouse_approved",
          warehouseStatus: "approved",
          warehouseApproved: true,

          warehouseApprovedAt: FieldValue.serverTimestamp(),
          warehouseApprovedBy: getUserId(req),

          updatedAt: FieldValue.serverTimestamp(),
        });
      });

      return res.json({
        success: true,
        message: "Order approved by Warehouse",
      });
    } catch (error) {
      console.error("Warehouse approval error:", error);

      return sendError(
        res,
        400,
        error.message || "Approval failed"
      );
    }
  }
);

// ======================================================
// WAREHOUSE ISSUE
// Do not deduct currentStock again.
// Update totalStockOut only.
// ======================================================

router.patch(
  "/:id/issue",
  requireWarehouse,
  async (req, res) => {
    try {
      const orderRef = ordersRef.doc(req.params.id);

      await db.runTransaction(async (transaction) => {
        const orderSnapshot = await transaction.get(orderRef);

        if (!orderSnapshot.exists) {
          throw new Error("Order not found");
        }

        const order = orderSnapshot.data();

        if (order.status !== "warehouse_approved") {
          throw new Error(
            "Order must be approved before issuing"
          );
        }

        if (order.paymentVerified !== true) {
          throw new Error(
            "Order must be fully paid before issuing"
          );
        }

        if (order.issued === true) {
          throw new Error("Order has already been issued");
        }

        if (
          order.stockDeducted !== true ||
          order.stockReturned === true
        ) {
          throw new Error("Order stock is not available");
        }

        const orderItems = Array.isArray(order.items)
          ? order.items
          : [];

        if (orderItems.length === 0) {
          throw new Error("Order has no items");
        }

        const itemUpdates = [];

        // Read every item before performing writes.
        for (const orderItem of orderItems) {
          const itemId = orderItem.itemId || orderItem.id;
          const quantity = Number(orderItem.quantity || 0);

          if (
            !itemId ||
            !Number.isInteger(quantity) ||
            quantity <= 0
          ) {
            throw new Error("Invalid order item");
          }

          const itemRef = warehouseItemsRef.doc(itemId);
          const itemSnapshot = await transaction.get(itemRef);

          if (!itemSnapshot.exists) {
            throw new Error(
              `Warehouse item not found: ${itemId}`
            );
          }

          itemUpdates.push({
            itemRef,
            item: itemSnapshot.data(),
            quantity,
          });
        }

        // Current stock was already deducted at order creation.
        // Only update totalStockOut here.
        for (const entry of itemUpdates) {
          transaction.update(entry.itemRef, {
            totalStockOut:
              Number(entry.item.totalStockOut || 0) +
              entry.quantity,

            updatedAt: FieldValue.serverTimestamp(),
          });
        }

        transaction.update(orderRef, {
          status: "issued",
          warehouseStatus: "issued",
          issued: true,

          issuedAt: FieldValue.serverTimestamp(),
          issuedBy: getUserId(req),

          updatedAt: FieldValue.serverTimestamp(),
        });
      });

      return res.json({
        success: true,
        message: "Order issued successfully",
      });
    } catch (error) {
      console.error("Warehouse issue error:", error);

      return sendError(
        res,
        400,
        error.message || "Issue failed"
      );
    }
  }
);

export default router;