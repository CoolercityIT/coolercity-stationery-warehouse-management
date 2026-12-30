
import express from "express";
import { db } from "../firebaseAdmin.js";
import {
  verifyToken,
  requireStationeryAdmin,
} from "../middleware/authMiddleware.js";

const router = express.Router();

const itemsRef = db.collection("items");
const requestsRef = db.collection("departmentRequests");
const stockIssuesRef = db.collection("stockIssues");
const stockTransactionsRef = db.collection("stockTransactions");

// Only Stationery Admin and Super Admin can issue stationery.
router.use(verifyToken, requireStationeryAdmin);

// --------------------------------------------------
// HELPERS
// --------------------------------------------------

const isValidDate = (date) => {
  if (
    typeof date !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(date)
  ) {
    return false;
  }

  const parsed = new Date(`${date}T00:00:00.000Z`);

  return (
    !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === date
  );
};

const clean = (value) =>
  typeof value === "string" ? value.trim() : "";

const createError = (message, status = 400) => {
  const error = new Error(message);
  error.status = status;
  return error;
};

const getStockBalance = (item) => {
  const openingStock = Number(item.openingStock ?? 0);
  const receivedIn = Number(item.receivedIn ?? 0);
  const issuedOut = Number(item.issuedOut ?? 0);

  if (
    !Number.isFinite(openingStock) ||
    !Number.isFinite(receivedIn) ||
    !Number.isFinite(issuedOut) ||
    openingStock < 0 ||
    receivedIn < 0 ||
    issuedOut < 0
  ) {
    throw createError(
      `Invalid stock information for ${item.name || "an inventory item"}.`,
      409
    );
  }

  return {
    openingStock,
    receivedIn,
    issuedOut,
    availableStock:
      openingStock + receivedIn - issuedOut,
  };
};

// --------------------------------------------------
// GET ALL STOCK ISSUING RECORDS
// --------------------------------------------------

router.get("/", async (req, res) => {
  try {
    const snapshot = await stockIssuesRef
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
    console.error(
      "Get stock issuing records error:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve stock issuing records.",
    });
  }
});

// --------------------------------------------------
// GET APPROVED REQUESTS WITH QUANTITIES STILL TO ISSUE
// Keep this route BEFORE /:id.
// --------------------------------------------------

router.get("/pending-requests", async (req, res) => {
  try {
    const snapshot = await requestsRef
      .where("status", "in", [
        "Approved",
        "Partially Issued",
      ])
      .get();

    const requests = snapshot.docs
      .map((doc) => {
        const data = doc.data();

        const pendingItems = (data.items || [])
          .map((item) => {
            const approvedQuantity = Number(
              item.approvedQuantity ?? 0
            );

            const issuedQuantity = Number(
              item.issuedQuantity ?? 0
            );

            const remainingQuantity =
              approvedQuantity - issuedQuantity;

            return {
              itemId: item.itemId,
              itemName: item.itemName,
              unit: item.unit,
              approvedQuantity,
              issuedQuantity,
              remainingQuantity,
            };
          })
          .filter(
            (item) => item.remainingQuantity > 0
          );

        return {
          id: doc.id,
          departmentId: data.departmentId || "",
          departmentName: data.departmentName || "",
          requestedBy: data.requestedBy || "",
          requesterEmail: data.requesterEmail || "",
          requiredDate: data.requiredDate || "",
          purpose: data.purpose || "",
          remarks: data.remarks || "",
          submittedAt: data.submittedAt || "",
          items: pendingItems,
        };
      })
      .filter((request) => request.items.length > 0)
      .sort((a, b) => {
        const getTime = (value) => {
          if (value?.toDate) {
            return value.toDate().getTime();
          }

          const time = new Date(value).getTime();

          return Number.isNaN(time) ? 0 : time;
        };

        return (
          getTime(b.submittedAt) -
          getTime(a.submittedAt)
        );
      });

    return res.status(200).json({
      success: true,
      requests,
    });
  } catch (error) {
    console.error(
      "Get approved department requests error:",
      error
    );

    return res.status(500).json({
      success: false,
      message:
        "Failed to retrieve approved department requests.",
    });
  }
});

// --------------------------------------------------
// GET ONE STOCK ISSUING RECORD
// --------------------------------------------------

router.get("/:id", async (req, res) => {
  try {
    const issueDoc = await stockIssuesRef
      .doc(req.params.id)
      .get();

    if (
      !issueDoc.exists ||
      issueDoc.data().isDeleted === true
    ) {
      return res.status(404).json({
        success: false,
        message: "Stock issuing record not found.",
      });
    }

    return res.status(200).json({
      success: true,
      record: {
        id: issueDoc.id,
        ...issueDoc.data(),
      },
    });
  } catch (error) {
    console.error(
      "Get stock issuing record error:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve stock issuing record.",
    });
  }
});

// --------------------------------------------------
// ISSUE ITEMS AGAINST AN APPROVED DEPARTMENT REQUEST
// --------------------------------------------------

router.post("/", async (req, res) => {
  try {
    const {
      requestId,
      issueDate,
      issuedTo,
      items,
    } = req.body;

    const normalizedRequestId = clean(requestId);
    const normalizedIssuedTo = clean(issuedTo);

    if (
      !normalizedRequestId ||
      !isValidDate(issueDate) ||
      !normalizedIssuedTo ||
      normalizedIssuedTo.length > 150 ||
      !Array.isArray(items) ||
      items.length === 0
    ) {
      throw createError(
        "A valid request, issue date, recipient and at least one item are required."
      );
    }

    if (items.length > 200) {
      throw createError(
        "A maximum of 200 items can be issued in one transaction."
      );
    }

    // VALIDATE SUBMITTED ITEMS
    const itemIds = new Set();

    const validatedLines = items.map((line) => {
      const itemId = clean(line?.itemId);
      const quantity = Number(line?.quantity);

      if (
        !itemId ||
        !Number.isSafeInteger(quantity) ||
        quantity <= 0
      ) {
        throw createError(
          "Each item must have a valid ID and positive whole quantity."
        );
      }

      if (itemIds.has(itemId)) {
        throw createError(
          "An item cannot appear more than once in one issue."
        );
      }

      itemIds.add(itemId);

      return {
        itemId,
        quantity,
      };
    });

    const requestRef = requestsRef.doc(
      normalizedRequestId
    );

    const issueRef = stockIssuesRef.doc();

    const result = await db.runTransaction(
      async (transaction) => {
        // READ DEPARTMENT REQUEST
        const requestDoc = await transaction.get(
          requestRef
        );

        if (!requestDoc.exists) {
          throw createError(
            "Department request not found.",
            404
          );
        }

        const requestData = requestDoc.data();

        if (
          !["Approved", "Partially Issued"].includes(
            requestData.status
          )
        ) {
          throw createError(
            "Only approved requests with outstanding quantities can be issued.",
            409
          );
        }

        const requestItems = requestData.items || [];

        // VALIDATE REQUEST ITEMS
        const linesToIssue = validatedLines.map(
          (line) => {
            const requestItem = requestItems.find(
              (item) => item.itemId === line.itemId
            );

            if (!requestItem) {
              throw createError(
                "An item in this issue does not belong to the selected request."
              );
            }

            const approvedQuantity = Number(
              requestItem.approvedQuantity ?? 0
            );

            const issuedQuantity = Number(
              requestItem.issuedQuantity ?? 0
            );

            if (
              !Number.isSafeInteger(approvedQuantity) ||
              !Number.isSafeInteger(issuedQuantity) ||
              approvedQuantity < 0 ||
              issuedQuantity < 0 ||
              issuedQuantity > approvedQuantity
            ) {
              throw createError(
                `Invalid approved or issued quantity for ${requestItem.itemName}.`,
                409
              );
            }

            const remainingQuantity =
              approvedQuantity - issuedQuantity;

            if (line.quantity > remainingQuantity) {
              throw createError(
                `Cannot issue ${line.quantity} of ${requestItem.itemName}. Remaining approved quantity: ${remainingQuantity}.`,
                409
              );
            }

            return {
              ...line,
              requestItem,
            };
          }
        );

        // READ ALL INVENTORY DOCUMENTS BEFORE WRITES
        const itemRefs = linesToIssue.map((line) =>
          itemsRef.doc(line.itemId)
        );

        const itemDocs = await Promise.all(
          itemRefs.map((itemRef) =>
            transaction.get(itemRef)
          )
        );

        const updates = [];
        const issueItems = [];

        for (let i = 0; i < itemDocs.length; i++) {
          const itemDoc = itemDocs[i];
          const line = linesToIssue[i];

          if (
            !itemDoc.exists ||
            itemDoc.data().isDeleted === true
          ) {
            throw createError(
              `Inventory item ${line.requestItem.itemName} was not found.`,
              404
            );
          }

          const itemData = itemDoc.data();

          if (itemData.isActive !== true) {
            throw createError(
              `${itemData.name || line.requestItem.itemName} is inactive.`,
              409
            );
          }

          const {
            openingStock,
            receivedIn,
            issuedOut,
            availableStock,
          } = getStockBalance(itemData);

          if (line.quantity > availableStock) {
            throw createError(
              `Insufficient stock for ${itemData.name}. Available: ${availableStock}, Requested: ${line.quantity}.`,
              409
            );
          }

          const newIssuedOut =
            issuedOut + line.quantity;

          const balanceAfter =
            openingStock +
            receivedIn -
            newIssuedOut;

          updates.push({
            itemRef: itemRefs[i],
            itemId: itemDoc.id,
            itemName: itemData.name,
            unit: itemData.unit || "",
            quantity: line.quantity,
            newIssuedOut,
            balanceAfter,
          });

          issueItems.push({
            itemId: itemDoc.id,
            itemName: itemData.name,
            unit: itemData.unit || "",
            quantity: line.quantity,
          });
        }

        const now = new Date();

        const issueNumber =
          `SI-${Date.now()}-${issueRef.id
            .slice(0, 5)
            .toUpperCase()}`;

        // UPDATE INVENTORY AND CREATE STOCK TRANSACTIONS
        for (const update of updates) {
          transaction.update(update.itemRef, {
            issuedOut: update.newIssuedOut,
            updatedAt: now,
            updatedBy: req.user.uid,
          });

          const stockTransactionRef =
            stockTransactionsRef.doc();

          transaction.set(stockTransactionRef, {
            itemId: update.itemId,
            itemName: update.itemName,
            unit: update.unit,

            transactionType: "OUT",
            transactionDate: issueDate,
            quantity: update.quantity,

            referenceType: "Department Request",
            referenceId: normalizedRequestId,
            referenceNumber: issueNumber,
            stockIssueId: issueRef.id,

            issuedTo: normalizedIssuedTo,
            department: requestData.departmentName || "",
            purpose: requestData.purpose || "",

            balanceAfter: update.balanceAfter,

            createdAt: now,
            createdBy: req.user.uid,
          });
        }

        // UPDATE DEPARTMENT REQUEST ISSUED QUANTITIES
        const updatedRequestItems = requestItems.map(
          (requestItem) => {
            const issuedLine = linesToIssue.find(
              (line) =>
                line.itemId === requestItem.itemId
            );

            if (!issuedLine) {
              return requestItem;
            }

            return {
              ...requestItem,
              issuedQuantity:
                Number(requestItem.issuedQuantity ?? 0) +
                issuedLine.quantity,
            };
          }
        );

        const allFullyIssued =
          updatedRequestItems.every(
            (item) =>
              Number(item.issuedQuantity ?? 0) >=
              Number(item.approvedQuantity ?? 0)
          );

        const newStatus = allFullyIssued
          ? "Issued"
          : "Partially Issued";

        // UPDATE REQUEST
        transaction.update(requestRef, {
          items: updatedRequestItems,
          status: newStatus,
          lastIssuedAt: now,
          updatedAt: now,
          updatedBy: req.user.uid,
        });

        // CREATE STOCK ISSUE HISTORY
        transaction.set(issueRef, {
          issueNumber,
          requestId: normalizedRequestId,

          issueDate,
          issuedTo: normalizedIssuedTo,

          department: requestData.departmentName || "",
          departmentId: requestData.departmentId || "",
          purpose: requestData.purpose || "",

          items: issueItems,

          createdAt: now,
          createdBy: req.user.uid,

          isDeleted: false,
        });

        return {
          issueId: issueRef.id,
          issueNumber,
          requestStatus: newStatus,
          message:
            "Stationery issued against the department request successfully.",
        };
      }
    );

    return res.status(201).json({
      success: true,
      ...result,
    });
  } catch (error) {
    console.error("Create stock issue error:", error);

    return res.status(error.status || 500).json({
      success: false,
      message:
        error.status
          ? error.message
          : "Failed to issue stock.",
    });
  }
});

export default router;
