
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Search,
  RefreshCw,
  Eye,
  CheckCircle,
  PackageCheck,
  Clock,
  AlertCircle,
  X,
  User,
  CalendarDays,
  FileText,
  Boxes,
  Loader2,
} from "lucide-react";

import api from "../services/api";

// --------------------------------------------------
// HELPERS
// --------------------------------------------------

const formatDate = (value) => {
  if (!value) return "-";

  let date;

  if (typeof value?.toDate === "function") {
    date = value.toDate();
  } else if (typeof value?._seconds === "number") {
    date = new Date(value._seconds * 1000);
  } else if (typeof value?.seconds === "number") {
    date = new Date(value.seconds * 1000);
  } else {
    date = new Date(value);
  }

  if (Number.isNaN(date.getTime())) return "-";

  return date.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
};

const formatCurrency = (value) =>
  `Rs. ${Number(value || 0).toLocaleString("en-LK", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const getOrderId = (order) =>
  order?.id || order?._id || "";

const getOrderItems = (order) => {
  if (Array.isArray(order?.items)) return order.items;
  if (Array.isArray(order?.orderItems)) return order.orderItems;
  return [];
};

const getOrderTotal = (order) =>
  Number(order?.totalAmount || 0);

const getItemPrice = (item) =>
  Number(item?.sellingPrice ?? item?.unitPrice ?? 0);

const getItemTotal = (item) =>
  Number(
    item?.totalPrice ??
    item?.total ??
    Number(item?.quantity || 0) * getItemPrice(item)
  );

// --------------------------------------------------
// ORDER STATUS
// --------------------------------------------------

const getStatus = (order) => {
  if (
    order?.issued === true ||
    order?.warehouseStatus === "issued" ||
    order?.status === "issued"
  ) {
    return "Issued";
  }

  if (
    order?.warehouseStatus === "approved" ||
    order?.status === "warehouse_approved"
  ) {
    return "Approved";
  }

  return "Pending Approval";
};

const StatusBadge = ({ status }) => {
  const styles = {
    "Pending Approval": "bg-amber-100 text-amber-700",
    Approved: "bg-blue-100 text-blue-700",
    Issued: "bg-emerald-100 text-emerald-700",
  };

  return (
    <span
      className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${
        styles[status] || "bg-gray-100 text-gray-700"
      }`}
    >
      {status}
    </span>
  );
};

// --------------------------------------------------
// MAIN COMPONENT
// --------------------------------------------------

export default function CustomerOrderIssuing() {
  const [orders, setOrders] = useState([]);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");

  const [selectedOrder, setSelectedOrder] = useState(null);

  const [processingId, setProcessingId] = useState(null);

  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  // --------------------------------------------------
  // LOAD WAREHOUSE ORDERS
  // --------------------------------------------------

  const loadOrders = useCallback(async (showRefresh = false) => {
    try {
      setError("");

      if (showRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }

      const response = await api.get(
        "/api/customer/orders/warehouse"
      );

      const data = response.data?.orders;

      if (!Array.isArray(data)) {
        console.error(
          "Unexpected warehouse response:",
          response.data
        );

        throw new Error(
          "Invalid customer orders response from server."
        );
      }

      setOrders(data);

      // Keep selected order synchronized after refresh.
      setSelectedOrder((current) => {
        if (!current) return null;

        const currentId = getOrderId(current);

        return (
          data.find(
            (order) => getOrderId(order) === currentId
          ) || null
        );
      });
    } catch (err) {
      console.error(
        "Customer order issuing fetch error:",
        err
      );

      setError(
        err.response?.data?.message ||
        err.message ||
        "Failed to load customer orders. Please try again."
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  // --------------------------------------------------
  // FILTER ORDERS
  // --------------------------------------------------

  const filteredOrders = useMemo(() => {
    const keyword = search.trim().toLowerCase();

    return orders.filter((order) => {
      const status = getStatus(order);

      const matchesSearch =
        !keyword ||
        String(order.orderNumber || "")
          .toLowerCase()
          .includes(keyword) ||
        String(order.customerName || "")
          .toLowerCase()
          .includes(keyword) ||
        String(order.customerId || "")
          .toLowerCase()
          .includes(keyword);

      const matchesFilter =
        filter === "all" ||
        (filter === "pending" &&
          status === "Pending Approval") ||
        (filter === "approved" &&
          status === "Approved") ||
        (filter === "issued" &&
          status === "Issued");

      return matchesSearch && matchesFilter;
    });
  }, [orders, search, filter]);

  // --------------------------------------------------
  // SUMMARY COUNTS
  // --------------------------------------------------

  const counts = useMemo(() => {
    return {
      total: orders.length,

      pending: orders.filter(
        (order) => getStatus(order) === "Pending Approval"
      ).length,

      approved: orders.filter(
        (order) => getStatus(order) === "Approved"
      ).length,

      issued: orders.filter(
        (order) => getStatus(order) === "Issued"
      ).length,
    };
  }, [orders]);

  // --------------------------------------------------
  // APPROVE ORDER
  // --------------------------------------------------

  const handleApprove = async (order) => {
    const orderId = getOrderId(order);

    if (!orderId) {
      setError("Order ID is missing.");
      return;
    }

    if (
      order.paymentVerified !== true ||
      order.paymentStatus !== "verified"
    ) {
      setError(
        "This order cannot be approved because its payment has not been fully verified."
      );
      return;
    }

    const confirmed = window.confirm(
      `Approve order ${order.orderNumber || orderId}?`
    );

    if (!confirmed) return;

    try {
      setProcessingId(orderId);
      setError("");
      setSuccess("");

      await api.post(
        `/api/customer/orders/${orderId}/approve`
      );

      setSuccess(
        `Order ${order.orderNumber || orderId} approved successfully.`
      );

      await loadOrders(true);
    } catch (err) {
      console.error("Order approval error:", err);

      setError(
        err.response?.data?.message ||
        "Failed to approve the order."
      );
    } finally {
      setProcessingId(null);
    }
  };

  // --------------------------------------------------
  // ISSUE ORDER
  // --------------------------------------------------

  const handleIssue = async (order) => {
    const orderId = getOrderId(order);

    if (!orderId) {
      setError("Order ID is missing.");
      return;
    }

    const confirmed = window.confirm(
      `Confirm issuing order ${order.orderNumber || orderId}?`
    );

    if (!confirmed) return;

    try {
      setProcessingId(orderId);
      setError("");
      setSuccess("");

      await api.patch(
        `/api/customer/orders/${orderId}/issue`
      );

      setSuccess(
        `Order ${order.orderNumber || orderId} issued successfully.`
      );

      await loadOrders(true);
    } catch (err) {
      console.error("Order issue error:", err);

      setError(
        err.response?.data?.message ||
        "Failed to issue the order."
      );
    } finally {
      setProcessingId(null);
    }
  };

  // --------------------------------------------------
  // CLOSE DETAILS
  // --------------------------------------------------

  const closeDetails = () => {
    setSelectedOrder(null);
  };

  // --------------------------------------------------
  // RENDER
  // --------------------------------------------------

  return (
    <div className="min-h-screen bg-slate-50 p-4 md:p-6">
      <div className="mx-auto max-w-7xl space-y-6">

        {/* HEADER */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            
          </div>

          <button
            type="button"
            onClick={() => loadOrders(true)}
            disabled={refreshing || loading}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
          >
            <RefreshCw
              size={16}
              className={
                refreshing ? "animate-spin" : ""
              }
            />
            Refresh
          </button>
        </div>

        {/* ERROR MESSAGE */}
        {error && (
          <div className="flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            <AlertCircle
              size={19}
              className="mt-0.5 shrink-0"
            />

            <span className="flex-1">{error}</span>

            <button
              type="button"
              onClick={() => setError("")}
            >
              <X size={17} />
            </button>
          </div>
        )}

        {/* SUCCESS MESSAGE */}
        {success && (
          <div className="flex items-start gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-700">
            <CheckCircle
              size={19}
              className="mt-0.5 shrink-0"
            />

            <span className="flex-1">{success}</span>

            <button
              type="button"
              onClick={() => setSuccess("")}
            >
              <X size={17} />
            </button>
          </div>
        )}

        {/* SUMMARY CARDS */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">

          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium text-slate-500">
                Total Orders
              </p>

              <Boxes className="text-slate-500" size={21} />
            </div>

            <p className="mt-3 text-3xl font-bold text-slate-800">
              {counts.total}
            </p>
          </div>

          <div className="rounded-xl border border-amber-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium text-slate-500">
                Pending Approval
              </p>

              <Clock className="text-amber-500" size={21} />
            </div>

            <p className="mt-3 text-3xl font-bold text-amber-600">
              {counts.pending}
            </p>
          </div>

          <div className="rounded-xl border border-blue-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium text-slate-500">
                Approved
              </p>

              <CheckCircle className="text-blue-500" size={21} />
            </div>

            <p className="mt-3 text-3xl font-bold text-blue-600">
              {counts.approved}
            </p>
          </div>

          <div className="rounded-xl border border-emerald-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium text-slate-500">
                Issued
              </p>

              <PackageCheck
                className="text-emerald-500"
                size={21}
              />
            </div>

            <p className="mt-3 text-3xl font-bold text-emerald-600">
              {counts.issued}
            </p>
          </div>

        </div>

        {/* SEARCH AND FILTERS */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">

            <div className="relative w-full lg:max-w-md">
              <Search
                size={18}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
              />

              <input
                type="text"
                value={search}
                onChange={(event) =>
                  setSearch(event.target.value)
                }
                placeholder="Search order number or customer..."
                className="w-full rounded-lg border border-slate-300 py-2.5 pl-10 pr-4 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
              />
            </div>

            <div className="flex flex-wrap gap-2">
              {[
                ["all", "All Orders"],
                ["pending", "Pending"],
                ["approved", "Approved"],
                ["issued", "Issued"],
              ].map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setFilter(value)}
                  className={`rounded-lg px-4 py-2 text-sm font-medium transition ${
                    filter === value
                      ? "bg-blue-600 text-white"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

          </div>
        </div>

        {/* ORDERS TABLE */}
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">

          {loading ? (
            <div className="flex min-h-60 items-center justify-center">
              <div className="text-center">
                <Loader2
                  size={28}
                  className="mx-auto animate-spin text-blue-600"
                />

                <p className="mt-3 text-sm text-slate-500">
                  Loading customer orders...
                </p>
              </div>
            </div>
          ) : filteredOrders.length === 0 ? (
            <div className="flex min-h-60 flex-col items-center justify-center px-4 text-center">
              <FileText size={40} className="text-slate-300" />

              <h3 className="mt-3 font-semibold text-slate-700">
                No orders found
              </h3>

              <p className="mt-1 text-sm text-slate-500">
                No customer orders match your search or selected filter.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[850px] text-left">

                <thead className="bg-slate-100 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-5 py-4">
                      Order Number
                    </th>

                    <th className="px-5 py-4">
                      Customer
                    </th>

                    <th className="px-5 py-4">
                      Order Date
                    </th>

                    <th className="px-5 py-4">
                      Items
                    </th>

                    <th className="px-5 py-4">
                      Total Amount
                    </th>

                    <th className="px-5 py-4">
                      Status
                    </th>

                    <th className="px-5 py-4 text-right">
                      Action
                    </th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-slate-100">
                  {filteredOrders.map((order) => {
                    const orderId = getOrderId(order);
                    const status = getStatus(order);

                    const itemCount =
                      getOrderItems(order).length;

                    const busy =
                      processingId === orderId;

                    return (
                      <tr
                        key={orderId}
                        className="transition hover:bg-slate-50"
                      >
                        <td className="px-5 py-4">
                          <p className="font-semibold text-slate-800">
                            {order.orderNumber || orderId}
                          </p>

                          <p className="mt-1 text-xs text-slate-400">
                            {orderId}
                          </p>
                        </td>

                        <td className="px-5 py-4">
                          <p className="font-medium text-slate-700">
                            {order.customerName || "-"}
                          </p>

                          <p className="mt-1 text-xs text-slate-400">
                            {order.customerId || ""}
                          </p>
                        </td>

                        <td className="px-5 py-4 text-sm text-slate-600">
                          {formatDate(order.createdAt)}
                        </td>

                        <td className="px-5 py-4 text-sm text-slate-600">
                          {itemCount}
                        </td>

                        <td className="px-5 py-4 text-sm font-semibold text-slate-700">
                          {formatCurrency(
                            getOrderTotal(order)
                          )}
                        </td>

                        <td className="px-5 py-4">
                          <StatusBadge status={status} />
                        </td>

                        <td className="px-5 py-4">
                          <div className="flex justify-end gap-2">

                            <button
                              type="button"
                              onClick={() =>
                                setSelectedOrder(order)
                              }
                              title="View order"
                              className="rounded-lg border border-slate-300 p-2 text-slate-600 hover:bg-slate-100"
                            >
                              <Eye size={17} />
                            </button>

                            {status === "Pending Approval" && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleApprove(order)
                                }
                                disabled={busy}
                                className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                              >
                                {busy ? (
                                  <Loader2
                                    size={15}
                                    className="animate-spin"
                                  />
                                ) : (
                                  <CheckCircle size={15} />
                                )}

                                {busy ? "Processing..." : "Approve"}
                              </button>
                            )}

                            {status === "Approved" && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleIssue(order)
                                }
                                disabled={busy}
                                className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                              >
                                {busy ? (
                                  <Loader2
                                    size={15}
                                    className="animate-spin"
                                  />
                                ) : (
                                  <PackageCheck size={15} />
                                )}

                                {busy ? "Processing..." : "Issue"}
                              </button>
                            )}

                            {status === "Issued" && (
                              <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700">
                                <CheckCircle size={14} />
                                Completed
                              </span>
                            )}

                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>

              </table>
            </div>
          )}

        </div>

        {/* ORDER DETAILS MODAL */}
        {selectedOrder && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-3 sm:p-6"
            onClick={closeDetails}
          >
            <div
              className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white shadow-2xl"
              onClick={(event) => event.stopPropagation()}
            >

              <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white px-5 py-4">
                <div>
                  <h2 className="text-lg font-bold text-slate-800">
                    Order Details
                  </h2>

                  <p className="mt-1 text-xs text-slate-500">
                    {selectedOrder.orderNumber ||
                      getOrderId(selectedOrder)}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={closeDetails}
                  className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"
                >
                  <X size={20} />
                </button>
              </div>

              <div className="space-y-5 p-5">

                {/* CUSTOMER DETAILS */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">

                  <div className="rounded-lg bg-slate-50 p-4">
                    <div className="flex items-center gap-2 text-sm text-slate-500">
                      <User size={16} />
                      Customer
                    </div>

                    <p className="mt-2 font-semibold text-slate-800">
                      {selectedOrder.customerName || "-"}
                    </p>

                    <p className="mt-1 text-xs text-slate-500">
                      {selectedOrder.customerId || ""}
                    </p>
                  </div>

                  <div className="rounded-lg bg-slate-50 p-4">
                    <div className="flex items-center gap-2 text-sm text-slate-500">
                      <CalendarDays size={16} />
                      Order Date
                    </div>

                    <p className="mt-2 font-semibold text-slate-800">
                      {formatDate(selectedOrder.createdAt)}
                    </p>
                  </div>

                </div>

                {/* ORDER STATUS */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 className="font-semibold text-slate-800">
                    Ordered Items
                  </h3>

                  <StatusBadge
                    status={getStatus(selectedOrder)}
                  />
                </div>

                {/* ITEMS TABLE */}
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full min-w-[500px] text-sm">

                    <thead className="bg-slate-100 text-xs uppercase text-slate-500">
                      <tr>
                        <th className="px-4 py-3 text-left">
                          Item
                        </th>

                        <th className="px-4 py-3 text-right">
                          Quantity
                        </th>

                        <th className="px-4 py-3 text-right">
                          Unit Price
                        </th>

                        <th className="px-4 py-3 text-right">
                          Total
                        </th>
                      </tr>
                    </thead>

                    <tbody className="divide-y divide-slate-100">
                      {getOrderItems(selectedOrder).length > 0 ? (
                        getOrderItems(selectedOrder).map(
                          (item, index) => (
                            <tr
                              key={item.itemId || item.id || index}
                            >
                              <td className="px-4 py-3">
                                <p className="font-medium text-slate-700">
                                  {item.itemName ||
                                    item.name ||
                                    "-"}
                                </p>

                                <p className="mt-1 text-xs text-slate-400">
                                  {item.itemCode ||
                                    item.itemId ||
                                    ""}
                                </p>
                              </td>

                              <td className="px-4 py-3 text-right">
                                {Number(item.quantity || 0)}
                              </td>

                              <td className="px-4 py-3 text-right">
                                {formatCurrency(
                                  getItemPrice(item)
                                )}
                              </td>

                              <td className="px-4 py-3 text-right font-semibold">
                                {formatCurrency(
                                  getItemTotal(item)
                                )}
                              </td>
                            </tr>
                          )
                        )
                      ) : (
                        <tr>
                          <td
                            colSpan="4"
                            className="px-4 py-6 text-center text-slate-400"
                          >
                            No order items available.
                          </td>
                        </tr>
                      )}
                    </tbody>

                  </table>
                </div>

                {/* AMOUNTS */}
                <div className="ml-auto max-w-sm space-y-2 rounded-lg bg-slate-50 p-4">

                  <div className="flex justify-between text-sm text-slate-600">
                    <span>Total Amount</span>

                    <span className="font-bold text-slate-800">
                      {formatCurrency(
                        selectedOrder.totalAmount
                      )}
                    </span>
                  </div>

                  <div className="flex justify-between text-sm text-slate-600">
                    <span>Paid Amount</span>

                    <span className="font-semibold text-emerald-700">
                      {formatCurrency(
                        selectedOrder.paidAmount
                      )}
                    </span>
                  </div>

                  <div className="flex justify-between text-sm text-slate-600">
                    <span>Balance</span>

                    <span className="font-semibold text-red-600">
                      {formatCurrency(
                        selectedOrder.balanceAmount
                      )}
                    </span>
                  </div>

                </div>

                {/* STOCK INFORMATION */}
                <div className="rounded-lg border border-blue-100 bg-blue-50 p-3 text-sm text-blue-800">
                  <p className="font-semibold">
                    Stock information
                  </p>

                  <p className="mt-1">
                    Stock was deducted when the customer placed this
                    order. Warehouse approval and issuing will not
                    deduct stock again.
                  </p>
                </div>

                {/* ACTIONS */}
                <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 pt-4">

                  {getStatus(selectedOrder) === "Pending Approval" && (
                    <button
                      type="button"
                      onClick={() =>
                        handleApprove(selectedOrder)
                      }
                      disabled={
                        processingId ===
                        getOrderId(selectedOrder)
                      }
                      className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                    >
                      <CheckCircle size={16} />
                      Approve Order
                    </button>
                  )}

                  {getStatus(selectedOrder) === "Approved" && (
                    <button
                      type="button"
                      onClick={() =>
                        handleIssue(selectedOrder)
                      }
                      disabled={
                        processingId ===
                        getOrderId(selectedOrder)
                      }
                      className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <PackageCheck size={16} />
                      Issue Order
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={closeDetails}
                    className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-100"
                  >
                    Close
                  </button>

                </div>

              </div>
            </div>
          </div>
        )}

      </div>
    </div>
  );
}
