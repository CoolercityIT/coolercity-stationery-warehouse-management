
import express from "express";
import { db } from "../firebaseAdmin.js";
import {
  verifyToken,
  requireStationeryAdmin,
} from "../middleware/authMiddleware.js";

const router = express.Router();

router.use(verifyToken);

// Roles allowed to submit requests and view their own requests.
const requestAccessRoles = [
  "admin",
  "superAdmin",
  "stationeryAdmin",
  "warehouseAdmin",
  "receiptingAdmin",
  "department",
];

const requireRequestAccess = (req, res, next) => {
  if (!requestAccessRoles.includes(req.user?.role)) {
    return res.status(403).json({
      success: false,
      message: "You do not have permission to access department requests.",
    });
  }

  next();
};

const isValidDate = (dateString) => {
  if (
    typeof dateString !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(dateString)
  ) {
    return false;
  }

  const date = new Date(`${dateString}T00:00:00.000Z`);

  return (
    !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === dateString
  );
};

const getTimestamp = (value) => {
  if (value?.toMillis) {
    return value.toMillis();
  }

  const timestamp = new Date(value || 0).getTime();

  return Number.isNaN(timestamp) ? 0 : timestamp;
};

// GET: Retrieve all department requests.
// Only Stationery Admin, Admin and Super Admin can access this.
router.get("/", requireStationeryAdmin, async (req, res) => {
  try {
    const snapshot = await db
      .collection("departmentRequests")
      .get();

    const requests = snapshot.docs.map((doc) => ({
      id: doc.id,
      ...doc.data(),
    }));

    requests.sort(
      (a, b) =>
        getTimestamp(b.submittedAt) -
        getTimestamp(a.submittedAt)
    );

    return res.status(200).json({
      success: true,
      count: requests.length,
      requests,
    });
  } catch (error) {
    console.error("Get all department requests error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve department requests.",
    });
  }
});

// PATCH: Approve or reject a department request.
// Only Stationery Admin, Admin and Super Admin can review.
router.patch("/:id/review", requireStationeryAdmin, async (req, res) => {
  try {
    const { id } = req.params;

    const {
      status,
      items,
      adminComment = "",
    } = req.body;

    if (!id?.trim()) {
      return res.status(400).json({
        success: false,
        message: "Invalid department request ID.",
      });
    }

    if (!["Approved", "Rejected"].includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Status must be Approved or Rejected.",
      });
    }

    if (
      typeof adminComment !== "string" ||
      adminComment.trim().length > 1000
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Administrator comment must be 1000 characters or fewer.",
      });
    }

    const requestRef = db
      .collection("departmentRequests")
      .doc(id);

    const updatedRequest = await db.runTransaction(
      async (transaction) => {
        const requestDoc = await transaction.get(requestRef);

        if (!requestDoc.exists) {
          const error = new Error("Department request not found.");
          error.statusCode = 404;
          throw error;
        }

        const requestData = requestDoc.data();

        if (requestData.status !== "Pending") {
          const error = new Error(
            "Only pending requests can be reviewed."
          );

          error.statusCode = 409;
          throw error;
        }

        if (
          !Array.isArray(requestData.items) ||
          requestData.items.length === 0
        ) {
          const error = new Error(
            "This request does not contain valid items."
          );

          error.statusCode = 400;
          throw error;
        }

        let reviewedItems;

        if (status === "Rejected") {
          reviewedItems = requestData.items.map((item) => ({
            ...item,
            approvedQuantity: 0,
          }));
        } else {
          if (
            !Array.isArray(items) ||
            items.length !== requestData.items.length
          ) {
            const error = new Error(
              "Provide an approved quantity for every requested item."
            );

            error.statusCode = 400;
            throw error;
          }

          const approvalMap = new Map();

          for (const approval of items) {
            if (
              typeof approval.itemId !== "string" ||
              !Number.isSafeInteger(approval.approvedQuantity) ||
              approval.approvedQuantity < 0
            ) {
              const error = new Error(
                "Each item must have a valid approved quantity."
              );

              error.statusCode = 400;
              throw error;
            }

            if (approvalMap.has(approval.itemId)) {
              const error = new Error(
                "Duplicate item approval was provided."
              );

              error.statusCode = 400;
              throw error;
            }

            approvalMap.set(
              approval.itemId,
              approval.approvedQuantity
            );
          }

          reviewedItems = requestData.items.map((item) => {
            if (!approvalMap.has(item.itemId)) {
              const error = new Error(
                `Approved quantity missing for ${item.itemName}.`
              );

              error.statusCode = 400;
              throw error;
            }

            const approvedQuantity = approvalMap.get(item.itemId);

            if (
              !Number.isSafeInteger(item.requestedQuantity) ||
              item.requestedQuantity <= 0 ||
              approvedQuantity > item.requestedQuantity
            ) {
              const error = new Error(
                `Approved quantity cannot exceed requested quantity for ${item.itemName}.`
              );

              error.statusCode = 400;
              throw error;
            }

            return {
              ...item,
              approvedQuantity,
            };
          });

          if (
            !reviewedItems.some(
              (item) => item.approvedQuantity > 0
            )
          ) {
            const error = new Error(
              "Approve at least one item with a quantity greater than zero, or reject the request."
            );

            error.statusCode = 400;
            throw error;
          }
        }

        const now = new Date();

        const updateData = {
          items: reviewedItems,
          status,
          adminComment: adminComment.trim(),
          reviewedBy: req.user.email || req.user.uid,
          reviewedAt: now,
          updatedAt: now,
        };

        transaction.update(requestRef, updateData);

        return {
          id: requestDoc.id,
          ...requestData,
          ...updateData,
        };
      }
    );

    return res.status(200).json({
      success: true,
      message:
        status === "Approved"
          ? "Department request approved successfully."
          : "Department request rejected successfully.",
      request: updatedRequest,
    });
  } catch (error) {
    console.error("Review department request error:", error);

    return res.status(error.statusCode || 500).json({
      success: false,
      message:
        error.statusCode
          ? error.message
          : "Failed to review department request.",
    });
  }
});

// GET: Retrieve active stationery items for requests.
// Available to users who have request access.
router.get("/items", requireRequestAccess, async (req, res) => {
  try {
    const snapshot = await db
      .collection("items")
      .orderBy("name")
      .get();

    const items = snapshot.docs
      .filter((doc) => {
        const data = doc.data();

        return (
          data.isActive === true &&
          data.isDeleted !== true
        );
      })
      .map((doc) => ({
        id: doc.id,
        name: doc.data().name,
        unit: doc.data().unit,
      }));

    return res.status(200).json({
      success: true,
      items,
    });
  } catch (error) {
    console.error(
      "Error retrieving department stationery catalogue:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve stationery catalogue.",
    });
  }
});

// GET: Retrieve requests submitted by the logged-in user.
router.get("/my", requireRequestAccess, async (req, res) => {
  try {
    const snapshot = await db
      .collection("departmentRequests")
      .where("requestedByUid", "==", req.user.uid)
      .get();

    const requests = snapshot.docs.map((doc) => ({
      id: doc.id,
      ...doc.data(),
    }));

    requests.sort(
      (a, b) =>
        getTimestamp(b.submittedAt) -
        getTimestamp(a.submittedAt)
    );

    return res.status(200).json({
      success: true,
      count: requests.length,
      requests,
    });
  } catch (error) {
    console.error("Error retrieving user's department requests:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve your department requests.",
    });
  }
});

// POST: Submit a new stationery request.
router.post("/", requireRequestAccess, async (req, res) => {
  try {
    const {
      requestedBy,
      requiredDate,
      purpose,
      remarks = "",
      items,
    } = req.body;

    const userRole = req.user.role;
    const departmentId = req.user.departmentId || null;

    if (
      typeof requestedBy !== "string" ||
      !requestedBy.trim()
    ) {
      return res.status(400).json({
        success: false,
        message: "Requested By name is required.",
      });
    }

    if (requestedBy.trim().length > 150) {
      return res.status(400).json({
        success: false,
        message: "Requested By name is too long.",
      });
    }

    if (!isValidDate(requiredDate)) {
      return res.status(400).json({
        success: false,
        message: "A valid required date is required.",
      });
    }

    if (
      typeof purpose !== "string" ||
      !purpose.trim()
    ) {
      return res.status(400).json({
        success: false,
        message: "Request purpose is required.",
      });
    }

    if (purpose.trim().length > 1000) {
      return res.status(400).json({
        success: false,
        message: "Request purpose is too long.",
      });
    }

    if (
      typeof remarks !== "string" ||
      remarks.length > 2000
    ) {
      return res.status(400).json({
        success: false,
        message: "Remarks must be 2000 characters or fewer.",
      });
    }

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Add at least one stationery item.",
      });
    }

    if (items.length > 50) {
      return res.status(400).json({
        success: false,
        message: "A maximum of 50 item lines is allowed.",
      });
    }

    // Department users must be linked to an active department.
    let departmentData = null;

    if (userRole === "department") {
      if (!departmentId) {
        return res.status(403).json({
          success: false,
          message: "Department account is not linked to a department.",
        });
      }

      const departmentDoc = await db
        .collection("departments")
        .doc(departmentId)
        .get();

      if (
        !departmentDoc.exists ||
        departmentDoc.data().isActive !== true
      ) {
        return res.status(403).json({
          success: false,
          message: "Department is inactive or unavailable.",
        });
      }

      departmentData = departmentDoc.data();
    }

    // Validate requested items and combine duplicate item IDs.
    const requestedItems = new Map();

    for (const item of items) {
      if (
        !item ||
        typeof item.itemId !== "string" ||
        !item.itemId.trim() ||
        !Number.isSafeInteger(item.quantity) ||
        item.quantity <= 0
      ) {
        return res.status(400).json({
          success: false,
          message:
            "Each item must have a valid item ID and positive whole-number quantity.",
        });
      }

      const itemId = item.itemId.trim();

      const previousQuantity =
        requestedItems.get(itemId) || 0;

      const combinedQuantity =
        previousQuantity + item.quantity;

      if (!Number.isSafeInteger(combinedQuantity)) {
        return res.status(400).json({
          success: false,
          message: "Requested quantity is too large.",
        });
      }

      requestedItems.set(itemId, combinedQuantity);
    }

    const validatedItems = [];

    for (const [itemId, quantity] of requestedItems.entries()) {
      const itemDoc = await db
        .collection("items")
        .doc(itemId)
        .get();

      if (
        !itemDoc.exists ||
        itemDoc.data().isActive !== true ||
        itemDoc.data().isDeleted === true
      ) {
        return res.status(400).json({
          success: false,
          message: `Selected inventory item is unavailable: ${itemId}`,
        });
      }

      const itemData = itemDoc.data();

      validatedItems.push({
        itemId,
        itemName: itemData.name,
        unit: itemData.unit,
        requestedQuantity: quantity,
        approvedQuantity: null,
        issuedQuantity: 0,
      });
    }

    const roleDepartmentNames = {
      admin: "Administration",
      superAdmin: "Administration",
      stationeryAdmin: "Stationery",
      warehouseAdmin: "Warehouse",
      receiptingAdmin: "Receipting",
    };

    const requestData = {
      departmentId,
      departmentName:
        departmentData?.departmentName ||
        roleDepartmentNames[userRole] ||
        "Other",
      requestedBy: requestedBy.trim(),
      requestedByUid: req.user.uid,
      requesterEmail: req.user.email || "",
      requesterRole: userRole,
      requiredDate,
      purpose: purpose.trim(),
      remarks: remarks.trim(),
      items: validatedItems,
      status: "Pending",
      submittedAt: new Date(),
      updatedAt: new Date(),
      adminComment: "",
      reviewedBy: null,
      reviewedAt: null,
    };

    const requestRef = await db
      .collection("departmentRequests")
      .add(requestData);

    return res.status(201).json({
      success: true,
      message: "Stationery request submitted successfully.",
      request: {
        id: requestRef.id,
        ...requestData,
      },
    });
  } catch (error) {
    console.error("Error submitting department request:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to submit stationery request.",
    });
  }
});

export default router;
