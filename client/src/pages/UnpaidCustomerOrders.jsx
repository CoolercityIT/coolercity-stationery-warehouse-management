
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  RefreshCw,
  Search,
  Clock,
  AlertCircle,
  CheckCircle,
  X,
  Package,
  User,
  CalendarDays,
  FileText,
  Hourglass,
} from "lucide-react";
import api from "../services/api";

const getDate = (value) => {
  if (!value) return null;

  if (typeof value.toDate === "function") {
    return value.toDate();
  }

  if (value._seconds) {
    return new Date(value._seconds * 1000);
  }

  if (value.seconds) {
    return new Date(value.seconds * 1000);
  }

  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

const formatDate = (value) => {
  const date = getDate(value);
  return date ? date.toLocaleString("en-LK") : "-";
};

const formatCurrency = (value) =>
  `Rs. ${Number(value || 0).toLocaleString("en-LK", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const getItems = (order) =>
  Array.isArray(order?.items)
    ? order.items
    : Array.isArray(order?.orderItems)
      ? order.orderItems
      : [];

const getOrderId = (order) =>
  order?.id || order?._id || order?.orderId || "";

const getDeadline = (order) => getDate(order?.paymentDeadline);

const getRemainingMilliseconds = (order, now) => {
  const deadline = getDeadline(order);
  if (!deadline) return 0;

  return Math.max(0, deadline.getTime() - now);
};

const formatCountdown = (milliseconds) => {
  if (milliseconds <= 0) return "00:00:00";

  const totalSeconds = Math.floor(milliseconds / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  return [hours, minutes, seconds]
    .map((value) => String(value).padStart(2, "0"))
    .join(":");
};

const isUnpaidOrder = (order) => {
  const status = String(order?.status || "").toLowerCase();
  const paymentStatus = String(order?.paymentStatus || "").toLowerCase();

  // Only orders where the customer has not submitted payment.
  return (
    order?.paymentSubmitted !== true &&
    ["awaiting_payment", "expired"].includes(status) &&
    !["pending_verification", "verified", "approved"].includes(paymentStatus)
  );
};

const getOrderStatus = (order, now) => {
  const status = String(order?.status || "").toLowerCase();

  if (status === "expired" || getRemainingMilliseconds(order, now) <= 0) {
    return "Expired";
  }

  return "Awaiting Payment";
};

const StatusBadge = ({ status }) => {
  const styles =
    status === "Expired"
      ? "bg-red-100 text-red-700"
      : "bg-amber-100 text-amber-700";

  return (
    <span className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${styles}`}>
      {status}
    </span>
  );
};

export default function UnpaidCustomerOrders() {
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [error, setError] = useState("");
  const [now, setNow] = useState(Date.now());

  // Update countdown every second.
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
    }, 1000);

    return () => clearInterval(timer);
  }, []);

  const loadOrders = useCallback(async (isRefresh = false) => {
    try {
      setError("");

      if (isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }

      const response = await api.get("/api/customer/orders");

      const data =
        response.data?.orders ||
        response.data?.data?.orders ||
        [];

      setOrders(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error("Unpaid orders loading error:", err);

      setError(
        err.response?.data?.message ||
        "Unable to load unpaid customer orders. Please try again."
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  // Refresh from backend periodically so server-side expiry is applied.
  useEffect(() => {
    const refreshTimer = setInterval(() => {
      loadOrders(true);
    }, 60000);

    return () => clearInterval(refreshTimer);
  }, [loadOrders]);

  const unpaidOrders = useMemo(
    () => orders.filter(isUnpaidOrder),
    [orders]
  );

  const filteredOrders = useMemo(() => {
    const keyword = search.trim().toLowerCase();

    return unpaidOrders.filter((order) => {
      const status = getOrderStatus(order, now);

      const matchesSearch =
        !keyword ||
        String(order.orderNumber || "").toLowerCase().includes(keyword) ||
        String(order.customerName || "").toLowerCase().includes(keyword) ||
        String(order.customerId || "").toLowerCase().includes(keyword);

      const matchesFilter =
        filter === "all" ||
        (filter === "active" && status === "Awaiting Payment") ||
        (filter === "expired" && status === "Expired");

      return matchesSearch && matchesFilter;
    });
  }, [unpaidOrders, search, filter, now]);

  const activeCount = unpaidOrders.filter(
    (order) => getOrderStatus(order, now) === "Awaiting Payment"
  ).length;

  const expiredCount = unpaidOrders.filter(
    (order) => getOrderStatus(order, now) === "Expired"
  ).length;

  const totalUnpaidAmount = unpaidOrders
    .filter((order) => getOrderStatus(order, now) === "Awaiting Payment")
    .reduce((total, order) => total + Number(order.totalAmount || 0), 0);

  return (
    <div className="min-h-screen bg-slate-50 p-4 md:p-6">
      <div className="mx-auto max-w-7xl space-y-6">

        {/* Header */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            
          </div>

          <button
            type="button"
            onClick={() => loadOrders(true)}
            disabled={refreshing}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
          >
            <RefreshCw
              size={16}
              className={refreshing ? "animate-spin" : ""}
            />
            Refresh
          </button>
        </div>

        {/* Error */}
        {error && (
          <div className="flex items-center gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            <AlertCircle size={19} />
            <span className="flex-1">{error}</span>
            <button type="button" onClick={() => setError("")}>
              <X size={17} />
            </button>
          </div>
        )}

        {/* Summary cards */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <p className="text-sm text-slate-500">Unpaid Orders</p>
              <FileText size={22} className="text-slate-500" />
            </div>
            <p className="mt-3 text-3xl font-bold text-slate-800">
              {unpaidOrders.length}
            </p>
          </div>

          <div className="rounded-xl border border-amber-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <p className="text-sm text-slate-500">Awaiting Payment</p>
              <Clock size={22} className="text-amber-500" />
            </div>
            <p className="mt-3 text-3xl font-bold text-amber-600">
              {activeCount}
            </p>
          </div>

          <div className="rounded-xl border border-red-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <p className="text-sm text-slate-500">Expired Orders</p>
              <AlertCircle size={22} className="text-red-500" />
            </div>
            <p className="mt-3 text-3xl font-bold text-red-600">
              {expiredCount}
            </p>
          </div>
        </div>

        {/* Total amount */}
        <div className="rounded-xl border border-blue-200 bg-blue-50 p-5">
          <p className="text-sm font-medium text-blue-700">
            Total Amount Awaiting Payment
          </p>
          <p className="mt-2 text-2xl font-bold text-blue-800">
            {formatCurrency(totalUnpaidAmount)}
          </p>
        </div>

        {/* Search and filters */}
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
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search order number or customer..."
                className="w-full rounded-lg border border-slate-300 py-2.5 pl-10 pr-4 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
              />
            </div>

            <div className="flex flex-wrap gap-2">
              {[
                ["all", "All Unpaid Orders"],
                ["active", "Awaiting Payment"],
                ["expired", "Expired"],
              ].map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setFilter(value)}
                  className={`rounded-lg px-4 py-2 text-sm font-medium ${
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

        {/* Orders table */}
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          {loading ? (
            <div className="flex min-h-60 items-center justify-center">
              <div className="text-center">
                <RefreshCw size={28} className="mx-auto animate-spin text-blue-600" />
                <p className="mt-3 text-sm text-slate-500">
                  Loading unpaid orders...
                </p>
              </div>
            </div>
          ) : filteredOrders.length === 0 ? (
            <div className="flex min-h-60 flex-col items-center justify-center px-4 text-center">
              <CheckCircle size={40} className="text-emerald-400" />
              <h3 className="mt-3 font-semibold text-slate-700">
                No unpaid orders found
              </h3>
              <p className="mt-1 text-sm text-slate-500">
                There are no orders matching the selected filter.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1050px] text-left text-sm">
                <thead className="bg-slate-100 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-5 py-4">Order Number</th>
                    <th className="px-5 py-4">Customer</th>
                    <th className="px-5 py-4">Order Date</th>
                    <th className="px-5 py-4">Items</th>
                    <th className="px-5 py-4">Total Amount</th>
                    <th className="px-5 py-4">Payment Countdown</th>
                    <th className="px-5 py-4">Status</th>
                    <th className="px-5 py-4 text-right">Action</th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-slate-100">
                  {filteredOrders.map((order) => {
                    const orderId = getOrderId(order);
                    const status = getOrderStatus(order, now);
                    const remaining = getRemainingMilliseconds(order, now);
                    const expired = status === "Expired";

                    return (
                      <tr key={orderId} className="hover:bg-slate-50">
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

                        <td className="px-5 py-4 text-slate-600">
                          {formatDate(order.createdAt)}
                        </td>

                        <td className="px-5 py-4 text-slate-600">
                          {getItems(order).length}
                        </td>

                        <td className="px-5 py-4 font-semibold text-slate-700">
                          {formatCurrency(order.totalAmount)}
                        </td>

                        <td className="px-5 py-4">
                          <div className={`inline-flex items-center gap-2 font-mono font-bold ${
                            expired ? "text-red-600" : "text-amber-700"
                          }`}>
                            <Hourglass size={16} />
                            {expired ? "00:00:00" : formatCountdown(remaining)}
                          </div>
                          <p className="mt-1 text-xs text-slate-400">
                            Deadline: {formatDate(order.paymentDeadline)}
                          </p>
                        </td>

                        <td className="px-5 py-4">
                          <StatusBadge status={status} />
                        </td>

                        <td className="px-5 py-4 text-right">
                          <button
                            type="button"
                            onClick={() => setSelectedOrder(order)}
                            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                          >
                            <Package size={15} />
                            View Details
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Order details modal */}
        {selectedOrder && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-3 sm:p-6"
            onClick={() => setSelectedOrder(null)}
          >
            <div
              className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white shadow-2xl"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="sticky top-0 z-10 flex items-center justify-between border-b bg-white px-5 py-4">
                <div>
                  <h2 className="text-lg font-bold text-slate-800">
                    Unpaid Order Details
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">
                    {selectedOrder.orderNumber || getOrderId(selectedOrder)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedOrder(null)}
                  className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"
                >
                  <X size={20} />
                </button>
              </div>

              <div className="space-y-5 p-5">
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

                <div className="rounded-lg border border-amber-200 bg-amber-50 p-4">
                  <p className="text-sm font-semibold text-amber-800">
                    Payment Countdown
                  </p>
                  <p className="mt-2 font-mono text-2xl font-bold text-amber-700">
                    {getOrderStatus(selectedOrder, now) === "Expired"
                      ? "00:00:00"
                      : formatCountdown(getRemainingMilliseconds(selectedOrder, now))}
                  </p>
                  <p className="mt-1 text-xs text-amber-700">
                    Payment deadline: {formatDate(selectedOrder.paymentDeadline)}
                  </p>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <h3 className="font-semibold text-slate-800">
                    Ordered Items
                  </h3>
                  <StatusBadge status={getOrderStatus(selectedOrder, now)} />
                </div>

                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full min-w-[500px] text-sm">
                    <thead className="bg-slate-100 text-xs uppercase text-slate-500">
                      <tr>
                        <th className="px-4 py-3 text-left">Item</th>
                        <th className="px-4 py-3 text-right">Quantity</th>
                        <th className="px-4 py-3 text-right">Selling Price</th>
                        <th className="px-4 py-3 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {getItems(selectedOrder).length ? (
                        getItems(selectedOrder).map((item, index) => {
                          const price = Number(
                            item.sellingPrice ?? item.unitPrice ?? 0
                          );
                          const quantity = Number(item.quantity || 0);
                          const lineTotal = Number(
                            item.total ?? item.totalPrice ?? quantity * price
                          );

                          return (
                            <tr key={item.itemId || index}>
                              <td className="px-4 py-3">
                                <p className="font-medium text-slate-700">
                                  {item.itemName || item.name || "-"}
                                </p>
                                <p className="mt-1 text-xs text-slate-400">
                                  {item.itemCode || ""}
                                </p>
                              </td>
                              <td className="px-4 py-3 text-right">
                                {quantity}
                              </td>
                              <td className="px-4 py-3 text-right">
                                {formatCurrency(price)}
                              </td>
                              <td className="px-4 py-3 text-right font-semibold">
                                {formatCurrency(lineTotal)}
                              </td>
                            </tr>
                          );
                        })
                      ) : (
                        <tr>
                          <td colSpan="4" className="px-4 py-5 text-center text-slate-400">
                            No order items available.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                <div className="ml-auto max-w-sm rounded-lg bg-slate-50 p-4">
                  <div className="flex justify-between text-sm">
                    <span className="text-slate-600">Total Amount</span>
                    <span className="font-bold text-slate-800">
                      {formatCurrency(selectedOrder.totalAmount)}
                    </span>
                  </div>
                  <div className="mt-2 flex justify-between text-sm">
                    <span className="text-slate-600">Paid Amount</span>
                    <span className="font-semibold text-emerald-700">
                      {formatCurrency(selectedOrder.paidAmount)}
                    </span>
                  </div>
                  <div className="mt-2 flex justify-between text-sm">
                    <span className="text-slate-600">Balance</span>
                    <span className="font-semibold text-red-600">
                      {formatCurrency(selectedOrder.balanceAmount)}
                    </span>
                  </div>
                </div>

                <div className="flex justify-end border-t pt-4">
                  <button
                    type="button"
                    onClick={() => setSelectedOrder(null)}
                    className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100"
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
