
import { db } from "../firebaseAdmin.js";

const itemNames = [
  "Blue Pen",
  "A4 sheets Bundles",
  "Black Pen",
  "Red Pen",
  "Pencils",
  "Glue",
  "Correction Bottle",
  "Scissors",
  "Single Rule Books 200 page",
  "Square Rule Book 400 page",
  "Stick Notes",
  "Big Clippers",
  "Small Clippers",
  "Triangee clips box",
  "Round clips",
  'Ruler 12"',
  'Ruler 6"',
  "Paper cutter",
  "Cutter",
  "Calculater",
  "Eraser",
  "Staplers",
  "Staplers pcss box",
  "Whiteboard Eraser",
  "Whiteboard Marker Blue pen",
  "Whiteboard Marker Red pen",
  "Whiteboard Marker Black pen",
  "Battery AAA",
  "Battery AA",
  "Serviette Cloth",
  "Punch",
  "Garbage Bags Large Pack",
  "Garbage Bags Small Pack",
  "Garbage Bags Pack",
  "Garbage Bags Medium Pack",
  "Pen-Holder",
  "Clip Board Files",
  "Clear Files",
  "Cardboard Files",
  "File holder",
  "Box file",
  "40 Pockets files Red",
  "40 Pockets files Blue",
  "40 Pockets files Yellow",
  "40 Pockets files Green",
  "40 Pockets files Pink",
  "40 Pockets files Gray",
  "40 Pockets files Purple",
  "Serviettes Bundle",
  "Labal Sticker Roll",
  "Lysol bottle",
  "Adapter",
  "Separator File",
  "Management File",
  "Envelope Small size",
  "Envelope A4 size",
  "Envelope Medium size",
  "Permanet Marker",
  "Tape Cutter",
  "Face mask 50 PCS",
  "Separate Sheets",
  "Labal paper Roll",
  "Rubber Bands Pack 1",
  "Paper Fastener",
  "clear bag",
  "Highlighter",
  "Bill Book",
  "Ear Freshener",
];

const importItems = async () => {
  try {
    const snapshot = await db.collection("items").get();

    const existingNames = new Set(
      snapshot.docs
        .filter((doc) => doc.data().isDeleted !== true)
        .map((doc) =>
          (doc.data().name || "").trim().toLowerCase()
        )
    );

    const batch = db.batch();

    let addedCount = 0;
    let skippedCount = 0;

    for (const name of itemNames) {
      const normalizedName = name.trim().toLowerCase();

      if (existingNames.has(normalizedName)) {
        skippedCount++;
        continue;
      }

      const itemRef = db.collection("items").doc();

      batch.set(itemRef, {
        name: name.trim(),

        // Admin / Manager will complete these details.
        unit: "",
        unitPrice: 0,
        openingStock: 0,
        receivedIn: 0,
        issuedOut: 0,
        balanceInWorkbook: 0,
        reorderLevel: null,

        // Image can be added later.
        image: null,

        isActive: true,
        isDeleted: false,

        createdAt: new Date(),
        updatedAt: new Date(),
      });

      existingNames.add(normalizedName);
      addedCount++;
    }

    if (addedCount > 0) {
      await batch.commit();
    }

    console.log("--------------------------------");
    console.log("ITEM IMPORT COMPLETED");
    console.log("--------------------------------");
    console.log("Total names:", itemNames.length);
    console.log("New items added:", addedCount);
    console.log("Existing items skipped:", skippedCount);
    console.log("--------------------------------");

    process.exit(0);
  } catch (error) {
    console.error("Item import failed:", error);
    process.exit(1);
  }
};

importItems();
