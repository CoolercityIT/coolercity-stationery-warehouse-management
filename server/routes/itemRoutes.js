
import express from "express";
import { db } from "../firebaseAdmin.js";
import { verifyToken } from "../middleware/authMiddleware.js";

const router = express.Router();

const MAX_IMAGE_SIZE = 700 * 1024; // 700 KB

const allowedUpdateFields = [
  "name",
  "unit",
  "unitPrice",
  "reorderLevel",
  "image",
];

const validateImage = (image) => {
  if (image === undefined || image === null || image === "") {
    return [];
  }

  if (typeof image !== "string") {
    return ["Invalid image format"];
  }

  const match = image.match(
    /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/
  );

  if (!match) {
    return ["Only JPEG, PNG and WEBP images are allowed"];
  }

  const imageSize = Buffer.byteLength(match[2], "base64");

  if (imageSize > MAX_IMAGE_SIZE) {
    return ["Image size must be less than 700 KB"];
  }

  return [];
};

const validateItem = (data, isUpdate = false) => {
  const errors = [];

  if (!isUpdate || data.name !== undefined) {
    if (
      typeof data.name !== "string" ||
      data.name.trim().length === 0
    ) {
      errors.push("Item name is required");
    }
  }

  if (!isUpdate || data.unit !== undefined) {
    if (
      typeof data.unit !== "string" ||
      data.unit.trim().length === 0
    ) {
      errors.push("Unit is required");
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
      errors.push("Unit price must be a non-negative number");
    }
  }

  if (data.openingStock !== undefined) {
    if (
      typeof data.openingStock !== "number" ||
      !Number.isFinite(data.openingStock) ||
      data.openingStock < 0
    ) {
      errors.push("Opening stock must be a non-negative number");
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
  const currentStock =
    Number(item.openingStock || 0) +
    Number(item.receivedIn || 0) -
    Number(item.issuedOut || 0);

  const unitPrice = Number(item.unitPrice || 0);

  return {
    currentStock,
    unitPrice,
    totalPrice: currentStock * unitPrice,
  };
};

// GET: Retrieve all inventory items
router.get("/", verifyToken, async (req, res) => {
  try {
    const snapshot = await db
      .collection("items")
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
    console.error("Error fetching inventory:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve inventory items",
    });
  }
});

// POST: Add a new inventory item
router.post("/", verifyToken, async (req, res) => {
  try {
    const {
      name,
      unit,
      unitPrice,
      reorderLevel = null,
      image = null,
    } = req.body;

    const parsedUnitPrice = Number(unitPrice);

    const parsedReorderLevel =
      reorderLevel === "" || reorderLevel === null
        ? null
        : Number(reorderLevel);

    const errors = validateItem({
      name,
      unit,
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

    const trimmedName = name.trim();
    const trimmedUnit = unit.trim();

    const existingItems = await db
      .collection("items")
      .get();

    const duplicate = existingItems.docs.some((doc) => {
      const existing = doc.data();

      return (
        existing.isDeleted !== true &&
        (existing.name || "").toLowerCase() ===
          trimmedName.toLowerCase()
      );
    });

    if (duplicate) {
      return res.status(409).json({
        success: false,
        message: "An item with this name already exists",
      });
    }

    const newItem = {
      name: trimmedName,
      unit: trimmedUnit,
      unitPrice: parsedUnitPrice,

      // Stock fields are managed separately.
      openingStock: 0,
      receivedIn: 0,
      issuedOut: 0,
      balanceInWorkbook: 0,

      // Reorder level can be set from the Items page.
      reorderLevel: parsedReorderLevel,

      image: image || null,

      isActive: true,
      isDeleted: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const docRef = await db
      .collection("items")
      .add(newItem);

    return res.status(201).json({
      success: true,
      message: "Inventory item added successfully",
      item: {
        id: docRef.id,
        ...newItem,
        ...calculateStock(newItem),
      },
    });
  } catch (error) {
    console.error("Error adding inventory item:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to add inventory item",
    });
  }
});

// PUT: Update item details without changing stock quantities
router.put("/:id", verifyToken, async (req, res) => {
  try {
    const { id } = req.params;
    const updates = {};

    for (const field of allowedUpdateFields) {
      if (req.body[field] !== undefined) {
        updates[field] = req.body[field];
      }
    }

    if (updates.unitPrice !== undefined) {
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

    if (updates.name !== undefined) {
      updates.name = updates.name.trim();

      const existingItems = await db
        .collection("items")
        .get();

      const duplicate = existingItems.docs.some((doc) => {
        if (doc.id === id) return false;

        const existing = doc.data();

        return (
          existing.isDeleted !== true &&
          (existing.name || "").toLowerCase() ===
            updates.name.toLowerCase()
        );
      });

      if (duplicate) {
        return res.status(409).json({
          success: false,
          message: "Another item already uses this name",
        });
      }
    }

    if (updates.unit !== undefined) {
      updates.unit = updates.unit.trim();
    }

    updates.updatedAt = new Date();

    const itemRef = db.collection("items").doc(id);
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

    await itemRef.update(updates);

    const updatedDoc = await itemRef.get();
    const updatedItem = updatedDoc.data();

    return res.status(200).json({
      success: true,
      message: "Inventory item updated successfully",
      item: {
        id: updatedDoc.id,
        ...updatedItem,
        ...calculateStock(updatedItem),
      },
    });
  } catch (error) {
    console.error("Error updating inventory item:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update inventory item",
    });
  }
});

// PATCH: Deactivate or reactivate an inventory item
router.patch("/:id/status", verifyToken, async (req, res) => {
  try {
    const { id } = req.params;
    const { isActive } = req.body;

    if (typeof isActive !== "boolean") {
      return res.status(400).json({
        success: false,
        message: "isActive must be true or false",
      });
    }

    const itemRef = db.collection("items").doc(id);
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
    });

    return res.status(200).json({
      success: true,
      message: isActive
        ? "Inventory item reactivated successfully"
        : "Inventory item deactivated successfully",
    });
  } catch (error) {
    console.error("Error changing item status:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to change item status",
    });
  }
});

// DELETE: Soft-delete an inventory item
router.delete("/:id", verifyToken, async (req, res) => {
  try {
    const { id } = req.params;
    const itemRef = db.collection("items").doc(id);

    const result = await db.runTransaction(async (transaction) => {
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

      const balance =
        Number(item.openingStock || 0) +
        Number(item.receivedIn || 0) -
        Number(item.issuedOut || 0);

      if (balance !== 0) {
        return {
          status: 409,
          message:
            "Cannot delete this item because its stock balance is not zero.",
        };
      }

      transaction.update(itemRef, {
        isDeleted: true,
        deletedAt: new Date(),
        updatedAt: new Date(),
      });

      return {
        status: 200,
        message: "Inventory item deleted successfully",
      };
    });

    return res.status(result.status).json({
      success: result.status === 200,
      message: result.message,
    });
  } catch (error) {
    console.error("Error deleting inventory item:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to delete inventory item",
    });
  }
});

export default router;
