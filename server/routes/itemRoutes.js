
import express from "express";
import { db } from "../firebaseAdmin.js";
import {
  verifyToken,
  requireStationeryAdmin,
} from "../middleware/authMiddleware.js";

const router = express.Router();

const itemsRef = db.collection("items");

const MAX_IMAGE_SIZE = 700 * 1024;

// Only these fields can be updated through the Items module.
const allowedUpdateFields = [
  "name",
  "unit",
  "unitPrice",
  "reorderLevel",
  "image",
];

// --------------------------------------------------
// HELPERS
// --------------------------------------------------

const clean = (value) =>
  typeof value === "string" ? value.trim() : "";

const validateImage = (image) => {
  if (image === undefined || image === null || image === "") {
    return [];
  }

  if (typeof image !== "string") {
    return ["Invalid image format"];
  }

  const match = image.match(
    /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/
  );

  if (!match) {
    return [
      "Only JPEG, PNG and WEBP images are allowed",
    ];
  }

  const imageSize = Buffer.byteLength(
    match[2],
    "base64"
  );

  if (imageSize > MAX_IMAGE_SIZE) {
    return ["Image size must not exceed 700 KB"];
  }

  return [];
};

const validateItem = (data, isUpdate = false) => {
  const errors = [];

  if (!isUpdate || data.name !== undefined) {
    if (
      typeof data.name !== "string" ||
      !data.name.trim()
    ) {
      errors.push("Item name is required");
    } else if (data.name.trim().length > 150) {
      errors.push("Item name cannot exceed 150 characters");
    }
  }

  if (!isUpdate || data.unit !== undefined) {
    if (
      typeof data.unit !== "string" ||
      !data.unit.trim()
    ) {
      errors.push("Unit is required");
    } else if (data.unit.trim().length > 50) {
      errors.push("Unit cannot exceed 50 characters");
    }
  }

  if (!isUpdate || data.unitPrice !== undefined) {
    const price = Number(data.unitPrice);

    if (
      data.unitPrice === undefined ||
      data.unitPrice === null ||
      data.unitPrice === "" ||
      !Number.isFinite(price) ||
      price < 0
    ) {
      errors.push(
        "Unit price must be a non-negative number"
      );
    }
  }

  if (data.openingStock !== undefined) {
    if (
      typeof data.openingStock !== "number" ||
      !Number.isFinite(data.openingStock) ||
      data.openingStock < 0
    ) {
      errors.push(
        "Opening stock must be a non-negative number"
      );
    }
  }

  if (data.reorderLevel !== undefined) {
    if (
      data.reorderLevel !== null &&
      (
        typeof data.reorderLevel !== "number" ||
        !Number.isFinite(data.reorderLevel) ||
        data.reorderLevel < 0
      )
    ) {
      errors.push(
        "Reorder level must be a non-negative number or null"
      );
    }
  }

  if (
    data.isActive !== undefined &&
    typeof data.isActive !== "boolean"
  ) {
    errors.push("isActive must be true or false");
  }

  errors.push(...validateImage(data.image));

  return errors;
};

const calculateStock = (item) => {
  const openingStock = Number(item.openingStock ?? 0);
  const receivedIn = Number(item.receivedIn ?? 0);
  const issuedOut = Number(item.issuedOut ?? 0);
  const unitPrice = Number(item.unitPrice ?? 0);

  const currentStock =
    openingStock + receivedIn - issuedOut;

  return {
    currentStock,
    unitPrice,
    totalPrice: currentStock * unitPrice,
  };
};

const isValidStock = (item) => {
  const openingStock = Number(item.openingStock ?? 0);
  const receivedIn = Number(item.receivedIn ?? 0);
  const issuedOut = Number(item.issuedOut ?? 0);

  return (
    Number.isFinite(openingStock) &&
    openingStock >= 0 &&
    Number.isFinite(receivedIn) &&
    receivedIn >= 0 &&
    Number.isFinite(issuedOut) &&
    issuedOut >= 0
  );
};

const isDuplicateItemName = async (
  transaction,
  name,
  excludedId = null
) => {
  const snapshot = await transaction.get(itemsRef);

  return snapshot.docs.some((doc) => {
    if (doc.id === excludedId) return false;

    const existing = doc.data();

    return (
      existing.isDeleted !== true &&
      clean(existing.name).toLowerCase() ===
        name.toLowerCase()
    );
  });
};

// --------------------------------------------------
// ALL ROUTES REQUIRE STATIONERY ADMIN ACCESS
// --------------------------------------------------

router.use(verifyToken, requireStationeryAdmin);

// --------------------------------------------------
// GET: RETRIEVE ALL INVENTORY ITEMS
// --------------------------------------------------

router.get("/", async (req, res) => {
  try {
    const snapshot = await itemsRef
      .orderBy("name")
      .get();

    const items = snapshot.docs
      .filter((doc) => doc.data().isDeleted !== true)
      .map((doc) => {
        const item = doc.data();

        return {
          id: doc.id,
          ...item,

          reorderLevel:
            item.reorderLevel === undefined
              ? null
              : item.reorderLevel,

          ...calculateStock(item),
        };
      });

    return res.status(200).json({
      success: true,
      count: items.length,
      items,
    });
  } catch (error) {
    console.error("Get inventory items error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve inventory items",
    });
  }
});

// --------------------------------------------------
// POST: CREATE NEW INVENTORY ITEM
// --------------------------------------------------

router.post("/", async (req, res) => {
  try {
    const {
      name,
      unit,
      unitPrice,
      reorderLevel = null,
      image = null,
    } = req.body;

    const trimmedName = clean(name);
    const trimmedUnit = clean(unit);

    const parsedUnitPrice = Number(unitPrice);

    const parsedReorderLevel =
      reorderLevel === "" || reorderLevel === null
        ? null
        : Number(reorderLevel);

    const errors = validateItem({
      name: trimmedName,
      unit: trimmedUnit,
      unitPrice: parsedUnitPrice,
      reorderLevel: parsedReorderLevel,
      image,
    });

    if (errors.length > 0) {
      return res.status(400).json({
        success: false,
        message: errors.join(", "),
      });
    }

    const itemRef = itemsRef.doc();

    const newItem = {
      name: trimmedName,
      unit: trimmedUnit,
      unitPrice: parsedUnitPrice,

      // Stock quantities are managed separately.
      openingStock: 0,
      receivedIn: 0,
      issuedOut: 0,
      balanceInWorkbook: 0,

      reorderLevel: parsedReorderLevel,

      image: image || null,

      isActive: true,
      isDeleted: false,

      createdAt: new Date(),
      updatedAt: new Date(),

      createdBy: req.user.uid,
      updatedBy: req.user.uid,
    };

    await db.runTransaction(async (transaction) => {
      const duplicate = await isDuplicateItemName(
        transaction,
        trimmedName
      );

      if (duplicate) {
        const error = new Error(
          "An item with this name already exists"
        );
        error.status = 409;
        throw error;
      }

      transaction.set(itemRef, newItem);
    });

    return res.status(201).json({
      success: true,
      message: "Inventory item added successfully",
      item: {
        id: itemRef.id,
        ...newItem,
        ...calculateStock(newItem),
      },
    });
  } catch (error) {
    console.error("Add inventory item error:", error);

    return res.status(error.status || 500).json({
      success: false,
      message:
        error.status
          ? error.message
          : "Failed to add inventory item",
    });
  }
});

// --------------------------------------------------
// PUT: UPDATE ITEM DETAILS
// STOCK QUANTITIES CANNOT BE CHANGED HERE
// --------------------------------------------------

router.put("/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const updates = {};

    for (const field of allowedUpdateFields) {
      if (req.body[field] !== undefined) {
        updates[field] = req.body[field];
      }
    }

    if (updates.name !== undefined) {
      updates.name = clean(updates.name);
    }

    if (updates.unit !== undefined) {
      updates.unit = clean(updates.unit);
    }

    if (updates.unitPrice !== undefined) {
      if (updates.unitPrice === "") {
        return res.status(400).json({
          success: false,
          message: "Unit price is required",
        });
      }

      updates.unitPrice = Number(updates.unitPrice);
    }

    if (updates.reorderLevel !== undefined) {
      updates.reorderLevel =
        updates.reorderLevel === "" ||
        updates.reorderLevel === null
          ? null
          : Number(updates.reorderLevel);
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({
        success: false,
        message: "No valid item details provided for update",
      });
    }

    const errors = validateItem(updates, true);

    if (errors.length > 0) {
      return res.status(400).json({
        success: false,
        message: errors.join(", "),
      });
    }

    const itemRef = itemsRef.doc(id);

    const updatedItem = await db.runTransaction(
      async (transaction) => {
        const itemDoc = await transaction.get(itemRef);

        if (
          !itemDoc.exists ||
          itemDoc.data().isDeleted === true
        ) {
          return null;
        }

        const existingItem = itemDoc.data();

        if (updates.name !== undefined) {
          const duplicate = await isDuplicateItemName(
            transaction,
            updates.name,
            id
          );

          if (duplicate) {
            const error = new Error(
              "Another item already uses this name"
            );
            error.status = 409;
            throw error;
          }
        }

        const updatedData = {
          ...updates,
          updatedAt: new Date(),
          updatedBy: req.user.uid,
        };

        transaction.update(itemRef, updatedData);

        return {
          id,
          ...existingItem,
          ...updatedData,
          ...calculateStock({
            ...existingItem,
            ...updatedData,
          }),
        };
      }
    );

    if (!updatedItem) {
      return res.status(404).json({
        success: false,
        message: "Inventory item not found",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Inventory item updated successfully",
      item: updatedItem,
    });
  } catch (error) {
    console.error("Update inventory item error:", error);

    return res.status(error.status || 500).json({
      success: false,
      message:
        error.status
          ? error.message
          : "Failed to update inventory item",
    });
  }
});

// --------------------------------------------------
// PATCH: ACTIVATE OR DEACTIVATE INVENTORY ITEM
// --------------------------------------------------

router.patch("/:id/status", async (req, res) => {
  try {
    const { isActive } = req.body;

    if (typeof isActive !== "boolean") {
      return res.status(400).json({
        success: false,
        message: "isActive must be true or false",
      });
    }

    const itemRef = itemsRef.doc(req.params.id);

    const itemDoc = await itemRef.get();

    if (
      !itemDoc.exists ||
      itemDoc.data().isDeleted === true
    ) {
      return res.status(404).json({
        success: false,
        message: "Inventory item not found",
      });
    }

    await itemRef.update({
      isActive,
      updatedAt: new Date(),
      updatedBy: req.user.uid,
    });

    return res.status(200).json({
      success: true,
      message: isActive
        ? "Inventory item reactivated successfully"
        : "Inventory item deactivated successfully",
    });
  } catch (error) {
    console.error("Change item status error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to change item status",
    });
  }
});

// --------------------------------------------------
// DELETE: SOFT DELETE INVENTORY ITEM
// ONLY ALLOWED WHEN STOCK BALANCE IS ZERO
// --------------------------------------------------

router.delete("/:id", async (req, res) => {
  try {
    const itemRef = itemsRef.doc(req.params.id);

    const result = await db.runTransaction(
      async (transaction) => {
        const itemDoc = await transaction.get(itemRef);

        if (!itemDoc.exists) {
          return {
            status: 404,
            message: "Inventory item not found",
          };
        }

        const item = itemDoc.data();

        if (item.isDeleted === true) {
          return {
            status: 404,
            message: "This item has already been deleted",
          };
        }

        if (!isValidStock(item)) {
          return {
            status: 409,
            message:
              "Cannot delete this item because its stock information is invalid.",
          };
        }

        const balance =
          Number(item.openingStock ?? 0) +
          Number(item.receivedIn ?? 0) -
          Number(item.issuedOut ?? 0);

        if (Math.abs(balance) > 0.000001) {
          return {
            status: 409,
            message:
              "Cannot delete this item because its stock balance is not zero.",
          };
        }

        const now = new Date();

        transaction.update(itemRef, {
          isDeleted: true,
          deletedAt: now,
          deletedBy: req.user.uid,
          updatedAt: now,
          updatedBy: req.user.uid,
        });

        return {
          status: 200,
          message: "Inventory item deleted successfully",
        };
      }
    );

    return res.status(result.status).json({
      success: result.status === 200,
      message: result.message,
    });
  } catch (error) {
    console.error("Delete inventory item error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to delete inventory item",
    });
  }
});

export default router;
