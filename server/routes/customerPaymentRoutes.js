
import express from "express";
import { FieldValue } from "firebase-admin/firestore";
import { db } from "../firebaseAdmin.js";
import { verifyToken } from "../middleware/authMiddleware.js";

import {
  ordersRef,
  isCustomer,
  isAdmin,
  requireFinance,
  getUserId,
  getDateMilliseconds,
  paymentCollection,
  expireOrder,
  sendError,
  readOrderStockItems,
  restoreOrderStock,
} from "./customerOrderHelpers.js";

const router = express.Router();

router.use(verifyToken);

// ======================================================
// CUSTOMER PAYMENT HISTORY
// ======================================================

router.get("/payments", async (req, res) => {
  try {
    if (!isCustomer(req) && !isAdmin(req) && !requireFinance) {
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

        if (
          isCustomer(req) &&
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

            if (!orderSnapshot.exists) return null;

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
// SUBMIT PAYMENT
// Records external bank payment details only.
// Does not execute payments.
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

    if (
      typeof paymentDate !== "string" &&
      !(paymentDate instanceof Date)
    ) {
      return sendError(res, 400, "Invalid payment date");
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
          order.stockReturned === true ||
          order.issued === true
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

        if (
          !Number.isFinite(verifiedAmount) ||
          verifiedAmount > totalAmount
        ) {
          throw new Error("Invalid verified payment total");
        }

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

        // Compatibility for legacy orders that deducted stock.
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
          rejectionReason: String(req.body.reason || "").trim(),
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

export default router;
