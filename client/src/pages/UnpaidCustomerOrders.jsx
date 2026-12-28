
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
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

const formatDate = (value, language) => {
  const date = getDate(value);
  if (!date) return "-";

  const locale = language?.startsWith("zh") ? "zh-CN" : "en-LK";

  return date.toLocaleString(locale, {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
};

const formatCurrency = (value, language) =>
  `Rs. ${Number(value || 0).toLocaleString(
    language?.startsWith("zh") ? "zh-CN" : "en-LK",
    {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }
  )}`;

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

  return (
    order?.paymentSubmitted !== true &&
    ["awaiting_payment", "expired"].includes(status) &&
    !["pending_verification", "verified", "approved"].includes(paymentStatus)
  );
};

const getOrderStatus = (order, now) => {
  const status = String(order?.status || "").toLowerCase();

  if (status === "expired" || getRemainingMilliseconds(order, now) <= 0) {
    return "expired";
  }

  return "awaitingPayment";
};

const StatusBadge = ({ status, t }) => {
  const isExpired = status === "expired";

  const styles = isExpired
    ? "bg-red-100 text-red-700"
    : "bg-amber-100 text-amber-700";

  return (
    <span
      className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${styles}`}
    >
      {t(`unpaidOrders.status.${status}`)}
    </span>
  );
};

export default function UnpaidCustomerOrders() {
  const { t, i18n } = useTranslation();
  const language = i18n.resolvedLanguage || i18n.language || "en";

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
        (filter === "active" && status === "awaitingPayment") ||
        (filter === "expired" && status === "expired");

      return matchesSearch && matchesFilter;
    });
  }, [unpaidOrders, search, filter, now]);

  const activeCount = unpaidOrders.filter(
    (order) => getOrderStatus(order, now) === "awaitingPayment"
  ).length;

  const expiredCount = unpaidOrders.filter(
    (order) => getOrderStatus(order, now) === "expired"
  ).length;

  const totalUnpaidAmount = unpaidOrders
    .filter((order) => getOrderStatus(order, now) === "awaitingPayment")
    .reduce((total, order) => total + Number(order.totalAmount || 0), 0);

  const displayDate = (value) => formatDate(value, language);
  const displayCurrency = (value) => formatCurrency(value, language);

  const filters = [
    { value: "all", label: t("unpaidOrders.filters.all") },
    { value: "active", label: t("unpaidOrders.filters.active") },
    { value: "expired", label: t("unpaidOrders.filters.expired") },
  ];

  return (
    <div className="min-h-screen bg-slate-50 p-4 md:p-6">
      <div className="mx-auto max-w-7xl space-y-6">
        {/* Header */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div />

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
            {t("unpaidOrders.actions.refresh")}
          </button>
        </div>

        {/* Error */}
        {error && (
          <div className="flex items-center gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            <AlertCircle size={19} />
            <span className="flex-1">{error}</span>
            <button
              type="button"
              onClick={() => setError("")}
              aria-label={t("unpaidOrders.actions.dismiss")}
            >
              <X size={17} />
            </button>
          </div>
        )}

        {/* Summary cards */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <p className="text-sm text-slate-500">
                {t("unpaidOrders.summary.unpaidOrders")}
              </p>
              <FileText size={22} className="text-slate-500" />
            </div>
            <p className="mt-3 text-3xl font-bold text-slate-800">
              {unpaidOrders.length}
            </p>
          </div>

          <div className="rounded-xl border border-amber-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <p className="text-sm text-slate-500">
                {t("unpaidOrders.summary.awaitingPayment")}
              </p>
              <Clock size={22} className="text-amber-500" />
            </div>
            <p className="mt-3 text-3xl font-bold text-amber-600">
              {activeCount}
            </p>
          </div>

          <div className="rounded-xl border border-red-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <p className="text-sm text-slate-500">
                {t("unpaidOrders.summary.expiredOrders")}
              </p>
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
            {t("unpaidOrders.summary.totalAwaitingPayment")}
          </p>
          <p className="mt-2 text-2xl font-bold text-blue-800">
            {displayCurrency(totalUnpaidAmount)}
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
                placeholder={t("unpaidOrders.searchPlaceholder")}
                className="w-full rounded-lg border border-slate-300 py-2.5 pl-10 pr-4 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
              />
            </div>

            <div className="flex flex-wrap gap-2">
              {filters.map(({ value, label }) => (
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
                <RefreshCw
                  size={28}
                  className="mx-auto animate-spin text-blue-600"
                />
                <p className="mt-3 text-sm text-slate-500">
                  {t("unpaidOrders.loading")}
                </p>
              </div>
            </div>
          ) : filteredOrders.length === 0 ? (
            <div className="flex min-h-60 flex-col items-center justify-center px-4 text-center">
              <CheckCircle size={40} className="text-emerald-400" />
              <h3 className="mt-3 font-semibold text-slate-700">
                {t("unpaidOrders.empty.title")}
              </h3>
              <p className="mt-1 text-sm text-slate-500">
                {t("unpaidOrders.empty.description")}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1050px] text-left text-sm">
                <thead className="bg-slate-100 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-5 py-4">
                      {t("unpaidOrders.table.orderNumber")}
                    </th>
                    <th className="px-5 py-4">
                      {t("unpaidOrders.table.customer")}
                    </th>
                    <th className="px-5 py-4">
                      {t("unpaidOrders.table.orderDate")}
                    </th>
                    <th className="px-5 py-4">
                      {t("unpaidOrders.table.items")}
                    </th>
                    <th className="px-5 py-4">
                      {t("unpaidOrders.table.totalAmount")}
                    </th>
                    <th className="px-5 py-4">
                      {t("unpaidOrders.table.paymentCountdown")}
                    </th>
                    <th className="px-5 py-4">
                      {t("unpaidOrders.table.status")}
                    </th>
                    <th className="px-5 py-4 text-right">
                      {t("unpaidOrders.table.action")}
                    </th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-slate-100">
                  {filteredOrders.map((order) => {
                    const orderId = getOrderId(order);
                    const status = getOrderStatus(order, now);
                    const remaining = getRemainingMilliseconds(order, now);
                    const expired = status === "expired";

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
                          {displayDate(order.createdAt)}
                        </td>

                        <td className="px-5 py-4 text-slate-600">
                          {getItems(order).length}
                        </td>

                        <td className="px-5 py-4 font-semibold text-slate-700">
                          {displayCurrency(order.totalAmount)}
                        </td>

                        <td className="px-5 py-4">
                          <div
                            className={`inline-flex items-center gap-2 font-mono font-bold ${
                              expired ? "text-red-600" : "text-amber-700"
                            }`}
                          >
                            <Hourglass size={16} />
                            {expired
                              ? "00:00:00"
                              : formatCountdown(remaining)}
                          </div>
                          <p className="mt-1 text-xs text-slate-400">
                            {t("unpaidOrders.table.deadline")}:{" "}
                            {displayDate(order.paymentDeadline)}
                          </p>
                        </td>

                        <td className="px-5 py-4">
                          <StatusBadge status={status} t={t} />
                        </td>

                        <td className="px-5 py-4 text-right">
                          <button
                            type="button"
                            onClick={() => setSelectedOrder(order)}
                            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                          >
                            <Package size={15} />
                            {t("unpaidOrders.actions.viewDetails")}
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
                    {t("unpaidOrders.modal.title")}
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">
                    {selectedOrder.orderNumber || getOrderId(selectedOrder)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedOrder(null)}
                  className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"
                  aria-label={t("unpaidOrders.actions.close")}
                >
                  <X size={20} />
                </button>
              </div>

              <div className="space-y-5 p-5">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="rounded-lg bg-slate-50 p-4">
                    <div className="flex items-center gap-2 text-sm text-slate-500">
                      <User size={16} />
                      {t("unpaidOrders.modal.customer")}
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
                      {t("unpaidOrders.modal.orderDate")}
                    </div>
                    <p className="mt-2 font-semibold text-slate-800">
                      {displayDate(selectedOrder.createdAt)}
                    </p>
                  </div>
                </div>

                <div className="rounded-lg border border-amber-200 bg-amber-50 p-4">
                  <p className="text-sm font-semibold text-amber-800">
                    {t("unpaidOrders.modal.paymentCountdown")}
                  </p>
                  <p className="mt-2 font-mono text-2xl font-bold text-amber-700">
                    {getOrderStatus(selectedOrder, now) === "expired"
                      ? "00:00:00"
                      : formatCountdown(
                          getRemainingMilliseconds(selectedOrder, now)
                        )}
                  </p>
                  <p className="mt-1 text-xs text-amber-700">
                    {t("unpaidOrders.modal.paymentDeadline")}:{" "}
                    {displayDate(selectedOrder.paymentDeadline)}
                  </p>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <h3 className="font-semibold text-slate-800">
                    {t("unpaidOrders.modal.orderedItems")}
                  </h3>
                  <StatusBadge
                    status={getOrderStatus(selectedOrder, now)}
                    t={t}
                  />
                </div>

                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full min-w-[500px] text-sm">
                    <thead className="bg-slate-100 text-xs uppercase text-slate-500">
                      <tr>
                        <th className="px-4 py-3 text-left">
                          {t("unpaidOrders.modal.item")}
                        </th>
                        <th className="px-4 py-3 text-right">
                          {t("unpaidOrders.modal.quantity")}
                        </th>
                        <th className="px-4 py-3 text-right">
                          {t("unpaidOrders.modal.sellingPrice")}
                        </th>
                        <th className="px-4 py-3 text-right">
                          {t("unpaidOrders.modal.total")}
                        </th>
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
                            item.total ??
                              item.totalPrice ??
                              quantity * price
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
                                {displayCurrency(price)}
                              </td>
                              <td className="px-4 py-3 text-right font-semibold">
                                {displayCurrency(lineTotal)}
                              </td>
                            </tr>
                          );
                        })
                      ) : (
                        <tr>
                          <td
                            colSpan="4"
                            className="px-4 py-5 text-center text-slate-400"
                          >
                            {t("unpaidOrders.modal.noItems")}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                <div className="ml-auto max-w-sm rounded-lg bg-slate-50 p-4">
                  <div className="flex justify-between text-sm">
                    <span className="text-slate-600">
                      {t("unpaidOrders.modal.totalAmount")}
                    </span>
                    <span className="font-bold text-slate-800">
                      {displayCurrency(selectedOrder.totalAmount)}
                    </span>
                  </div>
                  <div className="mt-2 flex justify-between text-sm">
                    <span className="text-slate-600">
                      {t("unpaidOrders.modal.paidAmount")}
                    </span>
                    <span className="font-semibold text-emerald-700">
                      {displayCurrency(selectedOrder.paidAmount)}
                    </span>
                  </div>
                  <div className="mt-2 flex justify-between text-sm">
                    <span className="text-slate-600">
                      {t("unpaidOrders.modal.balance")}
                    </span>
                    <span className="font-semibold text-red-600">
                      {displayCurrency(selectedOrder.balanceAmount)}
                    </span>
                  </div>
                </div>

                <div className="flex justify-end border-t pt-4">
                  <button
                    type="button"
                    onClick={() => setSelectedOrder(null)}
                    className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100"
                  >
                    {t("unpaidOrders.actions.close")}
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
