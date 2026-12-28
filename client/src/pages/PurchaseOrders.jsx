import { useEffect, useMemo, useRef, useState } from "react";
import {
  Plus,
  Search,
  Eye,
  Pencil,
  X,
  Trash2,
  ShoppingCart,
  RefreshCw,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import api from "../services/api";

const NO_REGISTERED_SUPPLIER = "No Registered Supplier";

const emptyLine = () => ({
  itemId: "",
  quantity: 1,
});

const emptyForm = () => ({
  supplierId: "",
  orderDate: new Date().toISOString().slice(0, 10),
  expectedDeliveryDate: "",
  orderItems: [emptyLine()],
});

const getArray = (response, keys = []) => {
  const data = response?.data;

  if (Array.isArray(data)) return data;

  for (const key of keys) {
    if (Array.isArray(data?.[key])) return data[key];
    if (Array.isArray(data?.data?.[key])) return data.data[key];
  }

  if (Array.isArray(data?.data)) return data.data;

  return [];
};

const getOrder = (response) => {
  const data = response?.data;

  return (
    data?.purchaseOrder ||
    data?.data?.purchaseOrder ||
    data?.data ||
    data
  );
};

const getOrderItems = (order) => {
  if (Array.isArray(order?.orderItems)) return order.orderItems;
  if (Array.isArray(order?.items)) return order.items;
  return [];
};

const toDate = (date) => {
  if (!date) return null;

  if (typeof date?.toDate === "function") return date.toDate();

  if (typeof date === "object" && date._seconds) {
    return new Date(date._seconds * 1000);
  }

  if (typeof date === "object" && date.seconds) {
    return new Date(date.seconds * 1000);
  }

  const value = new Date(date);

  return Number.isNaN(value.getTime()) ? null : value;
};

const formatCurrency = (amount) =>
  new Intl.NumberFormat("en-LK", {
    style: "currency",
    currency: "LKR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(amount || 0));

const formatDate = (date) => {
  const value = toDate(date);

  if (!value) return "-";

  return value.toLocaleDateString("en-GB");
};

const getDateInputValue = (date) => {
  if (!date) return "";

  if (
    typeof date === "string" &&
    /^\d{4}-\d{2}-\d{2}/.test(date)
  ) {
    return date.slice(0, 10);
  }

  const value = toDate(date);

  if (!value) return "";

  return value.toISOString().slice(0, 10);
};

const statusClasses = {
  Draft: "bg-gray-100 text-gray-700",
  Pending: "bg-yellow-100 text-yellow-800",
  "Partially Received": "bg-blue-100 text-blue-800",
  Completed: "bg-green-100 text-green-800",
  Cancelled: "bg-red-100 text-red-700",
};

const statusTranslationKeys = {
  Draft: "draft",
  Pending: "pending",
  "Partially Received": "partiallyReceived",
  Completed: "completed",
  Cancelled: "cancelled",
};

// SEARCHABLE ITEM DROPDOWN
function SearchableItemSelect({
  items,
  value,
  onChange,
  disabledItemIds = [],
}) {
  const { t } = useTranslation();

  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef(null);

  const selectedItem = items.find(
    (item) => item.id === value
  );

  const filteredItems = items.filter((item) =>
    String(item.name || "")
      .toLowerCase()
      .includes(search.toLowerCase().trim())
  );

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (
        wrapperRef.current &&
        !wrapperRef.current.contains(event.target)
      ) {
        setOpen(false);
        setSearch("");
      }
    };

    document.addEventListener("mousedown", handleClickOutside);

    return () => {
      document.removeEventListener(
        "mousedown",
        handleClickOutside
      );
    };
  }, []);

  return (
    <div ref={wrapperRef} className="relative">
      <input
        type="text"
        value={open ? search : selectedItem?.name || ""}
        placeholder={t(
          "purchaseOrders.form.searchItemsPlaceholder"
        )}
        onFocus={() => {
          setSearch("");
          setOpen(true);
        }}
        onChange={(event) => {
          setSearch(event.target.value);
          setOpen(true);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            setOpen(false);
            setSearch("");
          }

          if (event.key === "Enter") {
            event.preventDefault();

            const firstAvailable = filteredItems.find(
              (item) => !disabledItemIds.includes(item.id)
            );

            if (firstAvailable) {
              onChange(firstAvailable.id);
              setSearch("");
              setOpen(false);
            }
          }
        }}
        className="w-full rounded-lg border border-gray-300 p-2.5 text-sm outline-none focus:border-blue-500"
        required={!value}
      />

      {open && (
        <div className="absolute z-50 mt-1 max-h-56 w-full overflow-y-auto rounded-lg border border-gray-200 bg-white shadow-lg">
          {filteredItems.length === 0 ? (
            <p className="px-3 py-3 text-sm text-gray-500">
              {t("purchaseOrders.form.noItemsFound")}
            </p>
          ) : (
            filteredItems.map((item) => {
              const isDisabled =
                disabledItemIds.includes(item.id);

              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={isDisabled}
                  onClick={() => {
                    onChange(item.id);
                    setSearch("");
                    setOpen(false);
                  }}
                  className={`block w-full px-3 py-2.5 text-left text-sm ${
                    isDisabled
                      ? "cursor-not-allowed bg-gray-50 text-gray-400"
                      : "text-gray-700 hover:bg-blue-50 hover:text-blue-700"
                  }`}
                >
                  {item.name}
                  {isDisabled &&
                    ` (${t("purchaseOrders.form.alreadySelected")})`}
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}

export default function PurchaseOrders() {
  const { t } = useTranslation();

  const [orders, setOrders] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [items, setItems] = useState([]);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");

  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [viewingOrder, setViewingOrder] = useState(null);

  const [form, setForm] = useState(emptyForm());
  const [error, setError] = useState("");

  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);

  // FETCH PURCHASE ORDERS, SUPPLIERS AND ITEMS
  const fetchData = async () => {
    try {
      setLoading(true);
      setError("");

      const [orderResponse, supplierResponse, itemResponse] =
        await Promise.all([
          api.get("/api/purchase-orders"),
          api.get("/api/suppliers"),
          api.get("/api/items"),
        ]);

      setOrders(
        getArray(orderResponse, ["purchaseOrders", "orders"])
      );

      setSuppliers(
        getArray(supplierResponse, ["suppliers"])
      );

      setItems(
        getArray(itemResponse, ["items"])
      );
    } catch (err) {
      console.error("Purchase order loading error:", err);
      console.error("Loading error response:", err.response?.data);

      setError(
        err.response?.data?.message ||
          t("purchaseOrders.errors.load")
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  // ACTIVE SUPPLIERS AND ITEMS
  const activeSuppliers = suppliers.filter(
    (supplier) =>
      supplier.isActive === true &&
      supplier.isDeleted !== true
  );

  const activeItems = items.filter(
    (item) =>
      item.isActive === true &&
      item.isDeleted !== true
  );

  // GET UNIT PRICE FROM ITEM MASTER
  const getItemUnitPrice = (itemId) => {
    const selectedItem = items.find(
      (item) => item.id === itemId
    );

    return Number(selectedItem?.unitPrice ?? 0);
  };

  // SEARCH PURCHASE ORDERS
  const filteredOrders = useMemo(() => {
    const searchValue = search.toLowerCase().trim();

    if (!searchValue) return orders;

    return orders.filter((order) => {
      const supplierName =
        order.supplierName ||
        order.supplierSnapshot?.supplierName ||
        NO_REGISTERED_SUPPLIER;

      return (
        String(order.orderNumber || "")
          .toLowerCase()
          .includes(searchValue) ||
        String(supplierName)
          .toLowerCase()
          .includes(searchValue) ||
        String(order.status || "")
          .toLowerCase()
          .includes(searchValue)
      );
    });
  }, [orders, search]);

  // PAGINATION
  const totalPages = Math.max(
    1,
    Math.ceil(filteredOrders.length / itemsPerPage)
  );

  const paginatedOrders = useMemo(() => {
    const startIndex = (currentPage - 1) * itemsPerPage;

    return filteredOrders.slice(
      startIndex,
      startIndex + itemsPerPage
    );
  }, [filteredOrders, currentPage, itemsPerPage]);

  const firstItem =
    filteredOrders.length === 0
      ? 0
      : (currentPage - 1) * itemsPerPage + 1;

  const lastItem = Math.min(
    currentPage * itemsPerPage,
    filteredOrders.length
  );

  useEffect(() => {
    setCurrentPage(1);
  }, [search, itemsPerPage]);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  // CALCULATE TOTAL AMOUNT
  const totalAmount = form.orderItems.reduce(
    (total, line) => {
      const quantity = Number(line.quantity || 0);
      const unitPrice = getItemUnitPrice(line.itemId);

      return total + quantity * unitPrice;
    },
    0
  );

  // UPDATE ORDER LINE
  const updateLine = (index, field, value) => {
    setForm((previous) => ({
      ...previous,
      orderItems: previous.orderItems.map(
        (line, lineIndex) =>
          lineIndex === index
            ? {
                ...line,
                [field]: value,
              }
            : line
      ),
    }));
  };

  // ADD ORDER LINE
  const addLine = () => {
    setForm((previous) => ({
      ...previous,
      orderItems: [
        ...previous.orderItems,
        emptyLine(),
      ],
    }));
  };

  // REMOVE ORDER LINE
  const removeLine = (index) => {
    setForm((previous) => ({
      ...previous,
      orderItems:
        previous.orderItems.length === 1
          ? [emptyLine()]
          : previous.orderItems.filter(
              (_, lineIndex) => lineIndex !== index
            ),
    }));
  };

  // OPEN CREATE MODAL
  const openCreateModal = () => {
    setEditingId(null);
    setForm(emptyForm());
    setError("");
    setShowModal(true);
  };

  // OPEN EDIT MODAL
  const openEditModal = async (order) => {
    try {
      setError("");

      const response = await api.get(
        `/api/purchase-orders/${order.id}`
      );

      const details = getOrder(response);

      if (!details || details.status !== "Draft") {
        alert(t("purchaseOrders.warnings.draftOnly"));
        return;
      }

      const existingItems = getOrderItems(details);

      setEditingId(order.id);

      setForm({
        supplierId: details.supplierId || "",
        orderDate: getDateInputValue(details.orderDate),
        expectedDeliveryDate: getDateInputValue(
          details.expectedDeliveryDate
        ),
        orderItems:
          existingItems.length > 0
            ? existingItems.map((line) => ({
                itemId: line.itemId || "",
                quantity: line.quantity ?? 1,
              }))
            : [emptyLine()],
      });

      setShowModal(true);
    } catch (err) {
      console.error("Purchase order details error:", err);
      console.error("Details error response:", err.response?.data);

      alert(
        err.response?.data?.message ||
          t("purchaseOrders.errors.loadDetails")
      );
    }
  };

  // SAVE PURCHASE ORDER
  const handleSave = async (event) => {
    event.preventDefault();

    if (!form.orderItems.length) {
      setError(
        t("purchaseOrders.validation.addAtLeastOneItem")
      );
      return;
    }

    const seenItemIds = new Set();

    for (const line of form.orderItems) {
      if (!line.itemId) {
        setError(
          t("purchaseOrders.validation.selectEveryItem")
        );
        return;
      }

      if (seenItemIds.has(line.itemId)) {
        setError(
          t("purchaseOrders.validation.duplicateItems")
        );
        return;
      }

      seenItemIds.add(line.itemId);

      if (
        !Number.isFinite(Number(line.quantity)) ||
        Number(line.quantity) <= 0
      ) {
        setError(
          t("purchaseOrders.validation.invalidQuantity")
        );
        return;
      }

      const unitPrice = getItemUnitPrice(line.itemId);

      if (
        !Number.isFinite(unitPrice) ||
        unitPrice < 0
      ) {
        setError(
          t("purchaseOrders.validation.invalidUnitPrice")
        );
        return;
      }
    }

    if (
      form.orderDate &&
      form.expectedDeliveryDate &&
      form.expectedDeliveryDate < form.orderDate
    ) {
      setError(
        t("purchaseOrders.validation.invalidDeliveryDate")
      );
      return;
    }

    // BACKEND GETS UNIT PRICE FROM FIRESTORE
    const payload = {
      supplierId: form.supplierId || null,
      orderDate: form.orderDate || "",
      expectedDeliveryDate:
        form.expectedDeliveryDate || "",
      orderItems: form.orderItems.map((line) => ({
        itemId: line.itemId,
        quantity: Number(line.quantity),
      })),
    };

    try {
      setSaving(true);
      setError("");

      console.log("Submitting purchase order:", payload);

      if (editingId) {
        await api.put(
          `/api/purchase-orders/${editingId}`,
          payload
        );
      } else {
        await api.post(
          "/api/purchase-orders",
          payload
        );
      }

      const wasEditing = Boolean(editingId);

      setShowModal(false);
      setEditingId(null);
      setForm(emptyForm());

      await fetchData();

      alert(
        wasEditing
          ? t("purchaseOrders.messages.updated")
          : t("purchaseOrders.messages.created")
      );
    } catch (err) {
      console.error("Purchase order save error:", err);
      console.log(
        "Backend error response:",
        err.response?.data
      );

      console.log(
        "Backend HTTP status:",
        err.response?.status
      );

      setError(
        err.response?.data?.message ||
          err.response?.data?.error ||
          t("purchaseOrders.errors.save")
      );
    } finally {
      setSaving(false);
    }
  };

  // TRANSLATE STATUS
  const translateStatus = (status) => {
    if (!status) {
      return t("purchaseOrders.status.unknown");
    }

    const key = statusTranslationKeys[status];

    return key
      ? t(`purchaseOrders.status.${key}`)
      : status;
  };

  // UPDATE ORDER STATUS
  const updateStatus = async (order, status) => {
    const confirmed = window.confirm(
      t("purchaseOrders.messages.confirmStatus", {
        orderNumber: order.orderNumber,
        status: translateStatus(status),
      })
    );

    if (!confirmed) return;

    try {
      await api.patch(
        `/api/purchase-orders/${order.id}/status`,
        { status }
      );

      await fetchData();

      alert(
        t("purchaseOrders.messages.statusUpdated")
      );
    } catch (err) {
      console.error("Status update error:", err);

      alert(
        err.response?.data?.message ||
          t("purchaseOrders.errors.status")
      );
    }
  };

  // VIEW PURCHASE ORDER
  const viewOrder = async (order) => {
    try {
      const response = await api.get(
        `/api/purchase-orders/${order.id}`
      );

      setViewingOrder(getOrder(response));
    } catch (err) {
      console.error("View order error:", err);

      alert(
        err.response?.data?.message ||
          t("purchaseOrders.errors.loadDetails")
      );
    }
  };

  // CLOSE MODAL
  const closeModal = () => {
    if (saving) return;

    setShowModal(false);
    setEditingId(null);
    setForm(emptyForm());
    setError("");
  };

  const viewingItems = getOrderItems(viewingOrder);

  return (
    <div className="space-y-6 p-5 md:p-8">

      {/* PAGE HEADER */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div></div>

        <button
          onClick={openCreateModal}
          className="flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 font-medium text-white hover:bg-blue-700"
        >
          <Plus size={18} />
          {t("purchaseOrders.create")}
        </button>
      </div>

      {/* PAGE ERROR */}
      {error && !showModal && (
        <div className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* PURCHASE ORDER TABLE */}
      <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">

        <div className="mb-5 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h3 className="font-semibold text-gray-800">
              {t("purchaseOrders.records")}
            </h3>

            <p className="text-sm text-gray-500">
              {t("purchaseOrders.orderCount", {
                count: orders.length,
              })}
            </p>
          </div>

          <div className="flex gap-2">
            <div className="relative">
              <Search
                size={18}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
              />

              <input
                type="text"
                value={search}
                onChange={(event) =>
                  setSearch(event.target.value)
                }
                placeholder={t(
                  "purchaseOrders.searchPlaceholder"
                )}
                className="w-full rounded-lg border border-gray-300 py-2 pl-10 pr-3 text-sm outline-none focus:border-blue-500 sm:w-64"
              />
            </div>

            <button
              onClick={fetchData}
              className="rounded-lg border border-gray-300 p-2 text-gray-600 hover:bg-gray-50"
              title={t("common.refresh")}
            >
              <RefreshCw size={18} />
            </button>
          </div>
        </div>

        {loading ? (
          <p className="py-10 text-center text-gray-500">
            {t("purchaseOrders.loading")}
          </p>
        ) : filteredOrders.length === 0 ? (
          <div className="py-12 text-center">
            <ShoppingCart
              size={40}
              className="mx-auto mb-3 text-gray-300"
            />

            <p className="font-medium text-gray-600">
              {t("purchaseOrders.noOrders")}
            </p>

            <p className="mt-1 text-sm text-gray-400">
              {t("purchaseOrders.noOrdersHint")}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[850px] text-left text-sm">
              <thead>
                <tr className="border-b bg-gray-50 text-gray-600">
                  <th className="px-4 py-3">
                    {t("purchaseOrders.table.orderNumber")}
                  </th>

                  <th className="px-4 py-3">
                    {t("purchaseOrders.table.supplier")}
                  </th>

                  <th className="px-4 py-3">
                    {t("purchaseOrders.table.orderDate")}
                  </th>

                  <th className="px-4 py-3">
                    {t("purchaseOrders.table.totalAmount")}
                  </th>

                  <th className="px-4 py-3">
                    {t("purchaseOrders.table.status")}
                  </th>

                  <th className="px-4 py-3 text-center">
                    {t("purchaseOrders.table.actions")}
                  </th>
                </tr>
              </thead>

              <tbody>
                {paginatedOrders.map((order) => (
                  <tr
                    key={order.id}
                    className="border-b last:border-0 hover:bg-gray-50"
                  >
                    <td className="px-4 py-3 font-medium text-gray-800">
                      {order.orderNumber || "-"}
                    </td>

                    <td className="px-4 py-3 text-gray-600">
                      {order.supplierName ||
                        order.supplierSnapshot?.supplierName ||
                        t("purchaseOrders.noRegisteredSupplier")}
                    </td>

                    <td className="px-4 py-3 text-gray-600">
                      {formatDate(order.orderDate)}
                    </td>

                    <td className="px-4 py-3 font-medium text-gray-700">
                      {formatCurrency(order.totalAmount)}
                    </td>

                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-3 py-1 text-xs font-semibold ${
                          statusClasses[order.status] ||
                          "bg-gray-100 text-gray-700"
                        }`}
                      >
                        {translateStatus(order.status)}
                      </span>
                    </td>

                    <td className="px-4 py-3">
                      <div className="flex items-center justify-center gap-2">

                        <button
                          onClick={() => viewOrder(order)}
                          title={t("common.view")}
                          className="rounded-md p-2 text-blue-600 hover:bg-blue-50"
                        >
                          <Eye size={17} />
                        </button>

                        {order.status === "Draft" && (
                          <>
                            <button
                              onClick={() =>
                                openEditModal(order)
                              }
                              title={t("common.edit")}
                              className="rounded-md p-2 text-green-600 hover:bg-green-50"
                            >
                              <Pencil size={17} />
                            </button>

                            <button
                              onClick={() =>
                                updateStatus(order, "Pending")
                              }
                              title={t(
                                "purchaseOrders.actions.submit"
                              )}
                              className="rounded-md px-2 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-50"
                            >
                              {t(
                                "purchaseOrders.actions.submit"
                              )}
                            </button>
                          </>
                        )}

                        {(order.status === "Draft" ||
                          order.status === "Pending") && (
                          <button
                            onClick={() =>
                              updateStatus(order, "Cancelled")
                            }
                            title={t(
                              "purchaseOrders.actions.cancel"
                            )}
                            className="rounded-md p-2 text-red-600 hover:bg-red-50"
                          >
                            <X size={17} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* PAGINATION */}
        {!loading && filteredOrders.length > 0 && (
          <div className="mt-5 flex flex-col items-center justify-between gap-4 border-t border-gray-200 pt-4 sm:flex-row">

            <div className="text-sm text-gray-600">
              {t("purchaseOrders.pagination.showing")}{" "}
              {firstItem}–{lastItem}{" "}
              {t("common.of")} {filteredOrders.length}
            </div>

            <div className="flex items-center gap-2 text-sm text-gray-600">
              <span>
                {t("purchaseOrders.pagination.rowsPerPage")}
              </span>

              <select
                value={itemsPerPage}
                onChange={(event) =>
                  setItemsPerPage(Number(event.target.value))
                }
                className="rounded-lg border border-gray-300 px-2 py-1.5 outline-none focus:border-blue-500"
              >
                <option value={5}>5</option>
                <option value={10}>10</option>
                <option value={25}>25</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-1">
              <button
                onClick={() =>
                  setCurrentPage((previous) =>
                    Math.max(previous - 1, 1)
                  )
                }
                disabled={currentPage === 1}
                className="rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-600 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {t("purchaseOrders.pagination.previous")}
              </button>

              {Array.from(
                { length: totalPages },
                (_, index) => index + 1
              ).map((page) => (
                <button
                  key={page}
                  onClick={() => setCurrentPage(page)}
                  className={`rounded-lg px-3 py-2 text-sm font-medium ${
                    currentPage === page
                      ? "bg-blue-600 text-white"
                      : "border border-gray-300 text-gray-600 hover:bg-gray-50"
                  }`}
                >
                  {page}
                </button>
              ))}

              <button
                onClick={() =>
                  setCurrentPage((previous) =>
                    Math.min(previous + 1, totalPages)
                  )
                }
                disabled={currentPage === totalPages}
                className="rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-600 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {t("purchaseOrders.pagination.next")}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* CREATE / EDIT MODAL */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/50 p-4">
          <div className="my-8 max-h-[90vh] w-full max-w-5xl overflow-y-auto rounded-xl bg-white shadow-xl">

            <div className="sticky top-0 z-10 flex items-center justify-between border-b bg-white p-5">
              <div>
                <h3 className="text-xl font-bold text-gray-800">
                  {editingId
                    ? t("purchaseOrders.form.editTitle")
                    : t("purchaseOrders.form.createTitle")}
                </h3>

                <p className="mt-1 text-sm text-gray-500">
                  {t("purchaseOrders.form.subtitle")}
                </p>
              </div>

              <button
                type="button"
                onClick={closeModal}
                className="rounded-lg p-2 text-gray-500 hover:bg-gray-100"
              >
                <X size={22} />
              </button>
            </div>

            <form
              onSubmit={handleSave}
              className="space-y-6 p-5"
            >
              {error && (
                <div className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
                  {error}
                </div>
              )}

              {activeItems.length === 0 && (
                <div className="rounded-lg bg-yellow-50 p-3 text-sm text-yellow-800">
                  {t("purchaseOrders.warnings.noItems")}
                </div>
              )}

              {/* SUPPLIER AND DATES */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">

                <div>
                  <label className="mb-1 block text-sm font-medium text-gray-700">
                    {t("purchaseOrders.form.supplier")}
                  </label>

                  <select
                    value={form.supplierId}
                    onChange={(event) =>
                      setForm((previous) => ({
                        ...previous,
                        supplierId: event.target.value,
                      }))
                    }
                    className="w-full rounded-lg border border-gray-300 p-2.5 outline-none focus:border-blue-500"
                  >
                    <option value="">
                      {t("purchaseOrders.noRegisteredSupplier")}
                    </option>

                    {activeSuppliers.map((supplier) => (
                      <option
                        key={supplier.id}
                        value={supplier.id}
                      >
                        {supplier.supplierName}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-sm font-medium text-gray-700">
                    {t("purchaseOrders.form.orderDate")}
                  </label>

                  <input
                    type="date"
                    value={form.orderDate}
                    onChange={(event) =>
                      setForm((previous) => ({
                        ...previous,
                        orderDate: event.target.value,
                      }))
                    }
                    className="w-full rounded-lg border border-gray-300 p-2.5 outline-none focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-sm font-medium text-gray-700">
                    {t("purchaseOrders.form.expectedDeliveryDate")}
                  </label>

                  <input
                    type="date"
                    value={form.expectedDeliveryDate}
                    min={form.orderDate || undefined}
                    onChange={(event) =>
                      setForm((previous) => ({
                        ...previous,
                        expectedDeliveryDate: event.target.value,
                      }))
                    }
                    className="w-full rounded-lg border border-gray-300 p-2.5 outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              {/* ORDER ITEMS */}
              <div>
                <div className="mb-3 flex items-center justify-between">
                  <h4 className="font-semibold text-gray-800">
                    {t("purchaseOrders.form.orderItems")}
                  </h4>
                </div>

                <div className="space-y-3">

                  {form.orderItems.map((line, index) => {
                    const unitPrice = getItemUnitPrice(line.itemId);
                    const lineTotal =
                      Number(line.quantity || 0) * unitPrice;

                    return (
                      <div
                        key={index}
                        className="grid grid-cols-1 items-end gap-3 rounded-lg border border-gray-200 p-3 md:grid-cols-12"
                      >

                        {/* SEARCHABLE ITEM */}
                        <div className="md:col-span-5">
                          <label className="mb-1 block text-xs font-medium text-gray-600">
                            {t("purchaseOrders.form.item")} *
                          </label>

                          <SearchableItemSelect
                            items={activeItems}
                            value={line.itemId}
                            onChange={(value) =>
                              updateLine(index, "itemId", value)
                            }
                            disabledItemIds={form.orderItems
                              .filter(
                                (_, otherIndex) =>
                                  otherIndex !== index
                              )
                              .map((otherLine) => otherLine.itemId)
                              .filter(Boolean)}
                          />
                        </div>

                        {/* QUANTITY */}
                        <div className="md:col-span-3">
                          <label className="mb-1 block text-xs font-medium text-gray-600">
                            {t("purchaseOrders.form.quantity")} *
                          </label>

                          <input
                            type="number"
                            min="0.01"
                            step="any"
                            value={line.quantity}
                            onChange={(event) =>
                              updateLine(
                                index,
                                "quantity",
                                event.target.value
                              )
                            }
                            required
                            className="w-full rounded-lg border border-gray-300 p-2.5 text-sm outline-none focus:border-blue-500"
                          />
                        </div>

                        {/* LINE TOTAL */}
                        <div className="md:col-span-3">
                          <label className="mb-1 block text-xs font-medium text-gray-600">
                            {t("purchaseOrders.form.lineTotal")}
                          </label>

                          <input
                            type="text"
                            readOnly
                            value={formatCurrency(lineTotal)}
                            className="w-full rounded-lg border border-gray-300 bg-gray-100 p-2.5 text-sm font-medium text-gray-800"
                          />
                        </div>

                        {/* REMOVE */}
                        <div className="flex justify-end md:col-span-1">
                          <button
                            type="button"
                            onClick={() => removeLine(index)}
                            title={t(
                              "purchaseOrders.actions.removeItem"
                            )}
                            className="rounded-lg p-2 text-red-600 hover:bg-red-50"
                          >
                            <Trash2 size={18} />
                          </button>
                        </div>

                      </div>
                    );
                  })}

                </div>

                {/* ADD ITEM */}
                <button
                  type="button"
                  onClick={addLine}
                  className="mt-3 flex items-center gap-2 rounded-lg border border-blue-600 px-4 py-2 text-sm font-medium text-blue-600 hover:bg-blue-50"
                >
                  <Plus size={16} />
                  {t("purchaseOrders.form.addItem")}
                </button>
              </div>

              {/* TOTAL AMOUNT */}
              <div className="flex justify-end rounded-lg bg-gray-50 p-4">
                <div className="text-right">
                  <p className="text-sm text-gray-500">
                    {t("purchaseOrders.form.totalAmount")}
                  </p>

                  <p className="text-2xl font-bold text-gray-800">
                    {formatCurrency(totalAmount)}
                  </p>
                </div>
              </div>

              {/* FORM BUTTONS */}
              <div className="flex flex-col-reverse justify-end gap-3 border-t pt-4 sm:flex-row">

                <button
                  type="button"
                  onClick={closeModal}
                  disabled={saving}
                  className="rounded-lg border border-gray-300 px-5 py-2.5 text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                >
                  {t("common.close")}
                </button>

                <button
                  type="submit"
                  disabled={
                    saving || activeItems.length === 0
                  }
                  className="rounded-lg bg-blue-600 px-5 py-2.5 font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {saving
                    ? t("purchaseOrders.form.saving")
                    : editingId
                      ? t("purchaseOrders.form.update")
                      : t("purchaseOrders.form.saveDraft")}
                </button>

              </div>
            </form>
          </div>
        </div>
      )}

      {/* VIEW PURCHASE ORDER MODAL */}
      {viewingOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/50 p-4">
          <div className="my-8 max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-xl bg-white shadow-xl">

            <div className="flex items-center justify-between border-b p-5">
              <div>
                <h3 className="text-xl font-bold text-gray-800">
                  {t("purchaseOrders.view.title")}
                </h3>

                <p className="mt-1 text-sm text-gray-500">
                  {viewingOrder.orderNumber || "-"}
                </p>
              </div>

              <button
                onClick={() => setViewingOrder(null)}
                className="rounded-lg p-2 text-gray-500 hover:bg-gray-100"
              >
                <X size={22} />
              </button>
            </div>

            <div className="space-y-5 p-5">

              {/* ORDER INFORMATION */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">

                <div>
                  <p className="text-xs text-gray-500">
                    {t("purchaseOrders.view.supplier")}
                  </p>

                  <p className="font-medium text-gray-800">
                    {viewingOrder.supplierName ||
                      suppliers.find(
                        (supplier) =>
                          supplier.id === viewingOrder.supplierId
                      )?.supplierName ||
                      t("purchaseOrders.noRegisteredSupplier")}
                  </p>
                </div>

                <div>
                  <p className="text-xs text-gray-500">
                    {t("purchaseOrders.view.status")}
                  </p>

                  <span
                    className={`mt-1 inline-block rounded-full px-3 py-1 text-xs font-semibold ${
                      statusClasses[viewingOrder.status] ||
                      "bg-gray-100 text-gray-700"
                    }`}
                  >
                    {translateStatus(viewingOrder.status)}
                  </span>
                </div>

                <div>
                  <p className="text-xs text-gray-500">
                    {t("purchaseOrders.view.orderDate")}
                  </p>

                  <p className="font-medium text-gray-800">
                    {formatDate(viewingOrder.orderDate)}
                  </p>
                </div>

                <div>
                  <p className="text-xs text-gray-500">
                    {t("purchaseOrders.view.expectedDeliveryDate")}
                  </p>

                  <p className="font-medium text-gray-800">
                    {formatDate(
                      viewingOrder.expectedDeliveryDate
                    )}
                  </p>
                </div>
              </div>

              {/* ORDERED ITEMS */}
              <div>
                <h4 className="mb-3 font-semibold text-gray-800">
                  {t("purchaseOrders.view.orderedItems")}
                </h4>

                <div className="overflow-x-auto rounded-lg border">
                  <table className="w-full min-w-[450px] text-left text-sm">
                    <thead className="bg-gray-50 text-gray-600">
                      <tr>
                        <th className="px-3 py-3">
                          {t("purchaseOrders.view.item")}
                        </th>

                        <th className="px-3 py-3">
                          {t("purchaseOrders.view.quantity")}
                        </th>

                        <th className="px-3 py-3">
                          {t("purchaseOrders.form.lineTotal")}
                        </th>
                      </tr>
                    </thead>

                    <tbody>
                      {viewingItems.length === 0 ? (
                        <tr>
                          <td
                            colSpan="3"
                            className="px-3 py-6 text-center text-gray-500"
                          >
                            {t("purchaseOrders.view.noItems")}
                          </td>
                        </tr>
                      ) : (
                        viewingItems.map((line, index) => {
                          const currentItem = items.find(
                            (item) => item.id === line.itemId
                          );

                          const calculatedTotal =
                            Number(line.quantity || 0) *
                            Number(
                              line.unitPrice ??
                                currentItem?.unitPrice ??
                                0
                            );

                          return (
                            <tr
                              key={index}
                              className="border-t"
                            >
                              <td className="px-3 py-3">
                                {line.itemName ||
                                  currentItem?.name ||
                                  "-"}
                              </td>

                              <td className="px-3 py-3">
                                {line.quantity}
                                {line.unit
                                  ? ` ${line.unit}`
                                  : ""}
                              </td>

                              <td className="px-3 py-3 font-medium">
                                {formatCurrency(
                                  line.lineTotal ??
                                    calculatedTotal
                                )}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* ORDER TOTAL */}
              <div className="flex justify-end rounded-lg bg-gray-50 p-4">
                <div className="text-right">
                  <p className="text-sm text-gray-500">
                    {t("purchaseOrders.form.totalAmount")}
                  </p>

                  <p className="text-xl font-bold text-gray-800">
                    {formatCurrency(
                      viewingOrder.totalAmount
                    )}
                  </p>
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  onClick={() => setViewingOrder(null)}
                  className="rounded-lg border border-gray-300 px-5 py-2.5 text-gray-700 hover:bg-gray-50"
                >
                  {t("common.close")}
                </button>
              </div>

            </div>
          </div>
        </div>
      )}

    </div>
  );
}