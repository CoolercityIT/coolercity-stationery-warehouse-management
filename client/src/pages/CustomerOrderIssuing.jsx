import React, {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";

import { useTranslation } from "react-i18next";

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
  Printer,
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

const getOrderId = (order) => order?.id || order?._id || "";

const getOrderItems = (order) => {
  if (Array.isArray(order?.items)) return order.items;
  if (Array.isArray(order?.orderItems)) return order.orderItems;
  return [];
};

const getOrderTotal = (order) => Number(order?.totalAmount || 0);

const getItemPrice = (item) =>
  Number(item?.sellingPrice ?? item?.unitPrice ?? 0);

const getItemTotal = (item) =>
  Number(
    item?.totalPrice ??
      item?.total ??
      Number(item?.quantity || 0) * getItemPrice(item)
  );

const getOrderPaid = (order) => Number(order?.paidAmount || 0);

const getOrderBalance = (order) => {
  if (order?.balanceAmount !== undefined) {
    return Number(order.balanceAmount || 0);
  }

  return getOrderTotal(order) - getOrderPaid(order);
};

const getCustomerAddress = (order) =>
  order?.customerAddress ||
  order?.address ||
  order?.customer?.address ||
  "";

const getCustomerPhone = (order) =>
  order?.customerPhone ||
  order?.phone ||
  order?.customer?.phone ||
  "";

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

const StatusBadge = ({ status, t }) => {
  const styles = {
    "Pending Approval": "bg-amber-100 text-amber-700",
    Approved: "bg-blue-100 text-blue-700",
    Issued: "bg-emerald-100 text-emerald-700",
  };

  const labels = {
    "Pending Approval": t("customerOrders.status.pending"),
    Approved: t("customerOrders.status.approved"),
    Issued: t("customerOrders.status.issued"),
  };

  return (
    <span
      className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${
        styles[status] || "bg-gray-100 text-gray-700"
      }`}
    >
      {labels[status] || status}
    </span>
  );
};

// --------------------------------------------------
// PRINTABLE INVOICE
// --------------------------------------------------

const PrintableInvoice = ({ order, t }) => {
  if (!order) return null;

  const items = getOrderItems(order);

  return (
    <div id="customer-order-invoice" className="invoice-print-area">
      <div className="invoice-paper">

        {/* LEFT DETACHABLE STUB */}
        <aside className="invoice-stub">
          <div className="stub-content">
            <h3>{t("customerOrders.invoice.deliveryStub")}</h3>

            <p className="stub-subtitle">
              {t("customerOrders.invoice.customerAcknowledgement")}
            </p>

            <div className="stub-divider" />

            <div className="stub-field">
              <span>{t("customerOrders.invoice.orderNo")}</span>
              <strong>{order.orderNumber || getOrderId(order)}</strong>
            </div>

            <div className="stub-field">
              <span>{t("customerOrders.invoice.date")}</span>
              <strong>{formatDate(order.createdAt)}</strong>
            </div>

            <div className="stub-field">
              <span>{t("customerOrders.invoice.customer")}</span>
              <strong>{order.customerName || "-"}</strong>
            </div>

            <div className="stub-field">
              <span>{t("customerOrders.invoice.customerId")}</span>
              <strong>{order.customerId || "-"}</strong>
            </div>

            <div className="stub-divider" />

            <div className="stub-field">
              <span>{t("customerOrders.invoice.totalAmount")}</span>
              <strong>{formatCurrency(getOrderTotal(order))}</strong>
            </div>

            <div className="stub-field">
              <span>{t("customerOrders.invoice.paidAmount")}</span>
              <strong>{formatCurrency(getOrderPaid(order))}</strong>
            </div>

            <div className="stub-field">
              <span>{t("customerOrders.invoice.balance")}</span>
              <strong>{formatCurrency(getOrderBalance(order))}</strong>
            </div>

            <div className="stub-signature">
              <div />
              <span>{t("customerOrders.invoice.customerSignature")}</span>
            </div>

            <div className="stub-signature">
              <div />
              <span>{t("customerOrders.invoice.receivedDate")}</span>
            </div>

            <p className="stub-thankyou">
              {t("customerOrders.invoice.keepAcknowledgement")}
            </p>
          </div>
        </aside>

        {/* RIGHT MAIN INVOICE */}
        <main className="invoice-main">
          <header className="invoice-header">
            <div className="company-placeholder">
              <h1>COOLER CITY</h1>
              <p>{t("customerOrders.invoice.companyAddress")}</p>
              <p>{t("customerOrders.invoice.telephone")}: __________________</p>
              <p>{t("customerOrders.invoice.email")}: ______________________</p>
            </div>

            <div className="invoice-heading">
              <h2>{t("customerOrders.invoice.invoice")}</h2>
              <p>{t("customerOrders.invoice.originalDuplicate")}</p>
            </div>
          </header>

          <div className="invoice-meta">
            <div>
              <span>{t("customerOrders.invoice.orderNumber")}</span>
              <strong>{order.orderNumber || getOrderId(order)}</strong>
            </div>

            <div>
              <span>{t("customerOrders.invoice.orderDate")}</span>
              <strong>{formatDate(order.createdAt)}</strong>
            </div>

            <div>
              <span>{t("customerOrders.invoice.approvedDate")}</span>
              <strong>
                {formatDate(
                  order.warehouseApprovedAt || order.approvedAt
                )}
              </strong>
            </div>

            <div>
              <span>{t("customerOrders.invoice.customerId")}</span>
              <strong>{order.customerId || "-"}</strong>
            </div>
          </div>

          <section className="invoice-customer">
            <h3>{t("customerOrders.invoice.customerDetails")}</h3>

            <div className="customer-info-grid">
              <div>
                <span>{t("customerOrders.invoice.customerName")}</span>
                <strong>{order.customerName || "-"}</strong>
              </div>

              <div>
                <span>{t("customerOrders.invoice.contactNumber")}</span>
                <strong>{getCustomerPhone(order) || "-"}</strong>
              </div>

              <div className="customer-address">
                <span>{t("customerOrders.invoice.address")}</span>
                <strong>{getCustomerAddress(order) || "-"}</strong>
              </div>
            </div>
          </section>

          <section className="invoice-items">
            <h3>{t("customerOrders.invoice.orderDetails")}</h3>

            <table>
              <thead>
                <tr>
                  <th style={{ width: "7%" }}>{t("customerOrders.invoice.no")}</th>
                  <th style={{ width: "43%" }}>{t("customerOrders.invoice.description")}</th>
                  <th style={{ width: "15%" }}>{t("customerOrders.invoice.quantityShort")}</th>
                  <th style={{ width: "17%" }}>{t("customerOrders.invoice.unitPrice")}</th>
                  <th style={{ width: "18%" }}>{t("customerOrders.invoice.amount")}</th>
                </tr>
              </thead>

              <tbody>
                {items.length > 0 ? (
                  items.map((item, index) => (
                    <tr key={item.itemId || item.id || index}>
                      <td>{index + 1}</td>
                      <td>
                        <strong>{item.itemName || item.name || "-"}</strong>
                        {(item.itemCode || item.itemId) && (
                          <small>{item.itemCode || item.itemId}</small>
                        )}
                      </td>
                      <td>{Number(item.quantity || 0)}</td>
                      <td>{formatCurrency(getItemPrice(item))}</td>
                      <td>{formatCurrency(getItemTotal(item))}</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan="5">
                      {t("customerOrders.messages.noOrderItems")}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </section>

          <section className="invoice-bottom">
            <div className="invoice-notes">
              <strong>{t("customerOrders.invoice.remarks")}:</strong>
              <div className="remarks-line" />
              <div className="remarks-line" />
            </div>

            <div className="invoice-totals">
              <div>
                <span>{t("customerOrders.invoice.totalAmount")}</span>
                <strong>{formatCurrency(getOrderTotal(order))}</strong>
              </div>

              <div>
                <span>{t("customerOrders.invoice.paidAmount")}</span>
                <strong>{formatCurrency(getOrderPaid(order))}</strong>
              </div>

              <div className="balance-row">
                <span>{t("customerOrders.invoice.balanceAmount")}</span>
                <strong>{formatCurrency(getOrderBalance(order))}</strong>
              </div>
            </div>
          </section>

          <footer className="invoice-footer">
            <div>
              <div className="signature-line" />
              <span>{t("customerOrders.invoice.preparedBy")}</span>
            </div>

            <div>
              <div className="signature-line" />
              <span>{t("customerOrders.invoice.authorizedSignature")}</span>
            </div>

            <div>
              <div className="signature-line" />
              <span>{t("customerOrders.invoice.customerSignature")}</span>
            </div>
          </footer>

          <p className="invoice-thankyou">
            {t("customerOrders.invoice.thankYou")}
          </p>
        </main>
      </div>
    </div>
  );
};

// --------------------------------------------------
// MAIN COMPONENT
// --------------------------------------------------

export default function CustomerOrderIssuing() {
  const { t } = useTranslation();

  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [invoiceOrder, setInvoiceOrder] = useState(null);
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

      const response = await api.get("/api/customer/orders/warehouse");
      const data = response.data?.orders;

      if (!Array.isArray(data)) {
        console.error("Unexpected warehouse response:", response.data);
        throw new Error(t("customerOrders.errors.invalidResponse"));
      }

      setOrders(data);

      setSelectedOrder((current) => {
        if (!current) return null;

        const currentId = getOrderId(current);

        return (
          data.find((order) => getOrderId(order) === currentId) || null
        );
      });

      setInvoiceOrder((current) => {
        if (!current) return null;

        const currentId = getOrderId(current);
        const updatedOrder = data.find(
          (order) => getOrderId(order) === currentId
        );

        return updatedOrder ? { ...current, ...updatedOrder } : current;
      });
    } catch (err) {
      console.error("Customer order issuing fetch error:", err);

      setError(
        err.response?.data?.message ||
          err.message ||
          t("customerOrders.errors.loadFailed")
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [t]);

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
        String(order.orderNumber || "").toLowerCase().includes(keyword) ||
        String(order.customerName || "").toLowerCase().includes(keyword) ||
        String(order.customerId || "").toLowerCase().includes(keyword);

      const matchesFilter =
        filter === "all" ||
        (filter === "pending" && status === "Pending Approval") ||
        (filter === "approved" && status === "Approved") ||
        (filter === "issued" && status === "Issued");

      return matchesSearch && matchesFilter;
    });
  }, [orders, search, filter]);

  // --------------------------------------------------
  // SUMMARY COUNTS
  // --------------------------------------------------

  const counts = useMemo(
    () => ({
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
    }),
    [orders]
  );

  // --------------------------------------------------
  // APPROVE ORDER
  // --------------------------------------------------

  const handleApprove = async (order) => {
    const orderId = getOrderId(order);

    if (!orderId) {
      setError(t("customerOrders.errors.missingOrderId"));
      return;
    }

    if (
      order.paymentVerified !== true ||
      order.paymentStatus !== "verified"
    ) {
      setError(t("customerOrders.errors.paymentNotVerified"));
      return;
    }

    const confirmed = window.confirm(
      t("customerOrders.confirm.approve", {
        orderNumber: order.orderNumber || orderId,
      })
    );

    if (!confirmed) return;

    try {
      setProcessingId(orderId);
      setError("");
      setSuccess("");

      const response = await api.post(
        `/api/customer/orders/${orderId}/approve`
      );

      const returnedOrder =
        response.data?.order ||
        response.data?.data?.order ||
        response.data?.data ||
        {};

      const approvedOrder = {
        ...order,
        ...returnedOrder,
        id: orderId,
        warehouseStatus: "approved",
        status:
          returnedOrder.status ||
          (order.status === "issued"
            ? "issued"
            : "warehouse_approved"),
        warehouseApprovedAt:
          returnedOrder.warehouseApprovedAt ||
          returnedOrder.approvedAt ||
          new Date(),
      };

      setInvoiceOrder(approvedOrder);
      setSelectedOrder(null);

      setSuccess(
        t("customerOrders.success.approved", {
          orderNumber: order.orderNumber || orderId,
        })
      );

      await loadOrders(true);
    } catch (err) {
      console.error("Order approval error:", err);

      setError(
        err.response?.data?.message ||
          t("customerOrders.errors.approveFailed")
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
      setError(t("customerOrders.errors.missingOrderId"));
      return;
    }

    const confirmed = window.confirm(
      t("customerOrders.confirm.issue", {
        orderNumber: order.orderNumber || orderId,
      })
    );

    if (!confirmed) return;

    try {
      setProcessingId(orderId);
      setError("");
      setSuccess("");

      await api.patch(`/api/customer/orders/${orderId}/issue`);

      setSuccess(
        t("customerOrders.success.issued", {
          orderNumber: order.orderNumber || orderId,
        })
      );

      setSelectedOrder(null);
      await loadOrders(true);
    } catch (err) {
      console.error("Order issue error:", err);

      setError(
        err.response?.data?.message ||
          t("customerOrders.errors.issueFailed")
      );
    } finally {
      setProcessingId(null);
    }
  };

  // --------------------------------------------------
  // PRINT INVOICE
  // --------------------------------------------------

  const handlePrintInvoice = () => {
    if (!invoiceOrder) return;
    window.print();
  };

  const closeDetails = () => setSelectedOrder(null);
  const closeInvoice = () => setInvoiceOrder(null);

  // --------------------------------------------------
  // RENDER
  // --------------------------------------------------

  return (
    <div className="min-h-screen bg-slate-50 p-4 md:p-6">

      {/* KEEP YOUR ORIGINAL INVOICE AND PRINT CSS BLOCK HERE UNCHANGED */}

      <div className="mx-auto max-w-7xl space-y-6">

        {/* HEADER */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div />

          <button
            type="button"
            onClick={() => loadOrders(true)}
            disabled={refreshing || loading}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
          >
            <RefreshCw
              size={16}
              className={refreshing ? "animate-spin" : ""}
            />
            {t("customerOrders.actions.refresh")}
          </button>
        </div>

        {/* ERROR MESSAGE */}
        {error && (
          <div className="flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            <AlertCircle size={19} className="mt-0.5 shrink-0" />
            <span className="flex-1">{error}</span>
            <button type="button" onClick={() => setError("")}>
              <X size={17} />
            </button>
          </div>
        )}

        {/* SUCCESS MESSAGE */}
        {success && (
          <div className="flex items-start gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-700">
            <CheckCircle size={19} className="mt-0.5 shrink-0" />
            <span className="flex-1">{success}</span>
            <button type="button" onClick={() => setSuccess("")}>
              <X size={17} />
            </button>
          </div>
        )}

        {/* SUMMARY CARDS */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[
            {
              label: t("customerOrders.summary.total"),
              count: counts.total,
              icon: <Boxes className="text-slate-500" size={21} />,
              border: "border-slate-200",
              number: "text-slate-800",
            },
            {
              label: t("customerOrders.summary.pending"),
              count: counts.pending,
              icon: <Clock className="text-amber-500" size={21} />,
              border: "border-amber-200",
              number: "text-amber-600",
            },
            {
              label: t("customerOrders.summary.approved"),
              count: counts.approved,
              icon: <CheckCircle className="text-blue-500" size={21} />,
              border: "border-blue-200",
              number: "text-blue-600",
            },
            {
              label: t("customerOrders.summary.issued"),
              count: counts.issued,
              icon: <PackageCheck className="text-emerald-500" size={21} />,
              border: "border-emerald-200",
              number: "text-emerald-600",
            },
          ].map((card) => (
            <div
              key={card.label}
              className={`rounded-xl border ${card.border} bg-white p-5 shadow-sm`}
            >
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium text-slate-500">
                  {card.label}
                </p>
                {card.icon}
              </div>
              <p className={`mt-3 text-3xl font-bold ${card.number}`}>
                {card.count}
              </p>
            </div>
          ))}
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
                onChange={(event) => setSearch(event.target.value)}
                placeholder={t("customerOrders.searchPlaceholder")}
                className="w-full rounded-lg border border-slate-300 py-2.5 pl-10 pr-4 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
              />
            </div>

            <div className="flex flex-wrap gap-2">
              {[
                ["all", t("customerOrders.filters.all")],
                ["pending", t("customerOrders.filters.pending")],
                ["approved", t("customerOrders.filters.approved")],
                ["issued", t("customerOrders.filters.issued")],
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
                  {t("customerOrders.messages.loading")}
                </p>
              </div>
            </div>
          ) : filteredOrders.length === 0 ? (
            <div className="flex min-h-60 flex-col items-center justify-center px-4 text-center">
              <FileText size={40} className="text-slate-300" />
              <h3 className="mt-3 font-semibold text-slate-700">
                {t("customerOrders.messages.noOrders")}
              </h3>
              <p className="mt-1 text-sm text-slate-500">
                {t("customerOrders.messages.noOrdersDescription")}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[850px] text-left">
                <thead className="bg-slate-100 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-5 py-4">{t("customerOrders.table.orderNumber")}</th>
                    <th className="px-5 py-4">{t("customerOrders.table.customer")}</th>
                    <th className="px-5 py-4">{t("customerOrders.table.orderDate")}</th>
                    <th className="px-5 py-4">{t("customerOrders.table.items")}</th>
                    <th className="px-5 py-4">{t("customerOrders.table.totalAmount")}</th>
                    <th className="px-5 py-4">{t("customerOrders.table.status")}</th>
                    <th className="px-5 py-4 text-right">{t("customerOrders.table.action")}</th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-slate-100">
                  {filteredOrders.map((order) => {
                    const orderId = getOrderId(order);
                    const status = getStatus(order);
                    const itemCount = getOrderItems(order).length;
                    const busy = processingId === orderId;

                    return (
                      <tr key={orderId} className="transition hover:bg-slate-50">
                        <td className="px-5 py-4">
                          <p className="font-semibold text-slate-800">
                            {order.orderNumber || orderId}
                          </p>
                          <p className="mt-1 text-xs text-slate-400">{orderId}</p>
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
                          {formatCurrency(getOrderTotal(order))}
                        </td>

                        <td className="px-5 py-4">
                          <StatusBadge status={status} t={t} />
                        </td>

                        <td className="px-5 py-4">
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setSelectedOrder(order)}
                              title={t("customerOrders.actions.viewOrder")}
                              className="rounded-lg border border-slate-300 p-2 text-slate-600 hover:bg-slate-100"
                            >
                              <Eye size={17} />
                            </button>

                            {status === "Pending Approval" && (
                              <button
                                type="button"
                                onClick={() => handleApprove(order)}
                                disabled={busy}
                                className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                              >
                                {busy ? (
                                  <Loader2 size={15} className="animate-spin" />
                                ) : (
                                  <CheckCircle size={15} />
                                )}
                                {busy
                                  ? t("customerOrders.actions.processing")
                                  : t("customerOrders.actions.approve")}
                              </button>
                            )}

                            {status === "Approved" && (
                              <button
                                type="button"
                                onClick={() => handleIssue(order)}
                                disabled={busy}
                                className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                              >
                                {busy ? (
                                  <Loader2 size={15} className="animate-spin" />
                                ) : (
                                  <PackageCheck size={15} />
                                )}
                                {busy
                                  ? t("customerOrders.actions.processing")
                                  : t("customerOrders.actions.issue")}
                              </button>
                            )}

                            {status === "Issued" && (
                              <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700">
                                <CheckCircle size={14} />
                                {t("customerOrders.actions.completed")}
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
            className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/50 p-3 sm:p-6 no-print"
            onClick={closeDetails}
          >
            <div
              className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white shadow-2xl"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white px-5 py-4">
                <div>
                  <h2 className="text-lg font-bold text-slate-800">
                    {t("customerOrders.details.title")}
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">
                    {selectedOrder.orderNumber || getOrderId(selectedOrder)}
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
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="rounded-lg bg-slate-50 p-4">
                    <div className="flex items-center gap-2 text-sm text-slate-500">
                      <User size={16} />
                      {t("customerOrders.details.customer")}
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
                      {t("customerOrders.details.orderDate")}
                    </div>
                    <p className="mt-2 font-semibold text-slate-800">
                      {formatDate(selectedOrder.createdAt)}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 className="font-semibold text-slate-800">
                    {t("customerOrders.details.orderedItems")}
                  </h3>
                  <StatusBadge status={getStatus(selectedOrder)} t={t} />
                </div>

                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full min-w-[500px] text-sm">
                    <thead className="bg-slate-100 text-xs uppercase text-slate-500">
                      <tr>
                        <th className="px-4 py-3 text-left">{t("customerOrders.details.item")}</th>
                        <th className="px-4 py-3 text-right">{t("customerOrders.details.quantity")}</th>
                        <th className="px-4 py-3 text-right">{t("customerOrders.details.unitPrice")}</th>
                        <th className="px-4 py-3 text-right">{t("customerOrders.details.total")}</th>
                      </tr>
                    </thead>

                    <tbody className="divide-y divide-slate-100">
                      {getOrderItems(selectedOrder).length > 0 ? (
                        getOrderItems(selectedOrder).map((item, index) => (
                          <tr key={item.itemId || item.id || index}>
                            <td className="px-4 py-3">
                              <p className="font-medium text-slate-700">
                                {item.itemName || item.name || "-"}
                              </p>
                              <p className="mt-1 text-xs text-slate-400">
                                {item.itemCode || item.itemId || ""}
                              </p>
                            </td>
                            <td className="px-4 py-3 text-right">
                              {Number(item.quantity || 0)}
                            </td>
                            <td className="px-4 py-3 text-right">
                              {formatCurrency(getItemPrice(item))}
                            </td>
                            <td className="px-4 py-3 text-right font-semibold">
                              {formatCurrency(getItemTotal(item))}
                            </td>
                          </tr>
                        ))
                      ) : (
                        <tr>
                          <td colSpan="4" className="px-4 py-6 text-center text-slate-400">
                            {t("customerOrders.messages.noOrderItems")}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                <div className="ml-auto max-w-sm space-y-2 rounded-lg bg-slate-50 p-4">
                  <div className="flex justify-between text-sm text-slate-600">
                    <span>{t("customerOrders.invoice.totalAmount")}</span>
                    <span className="font-bold text-slate-800">
                      {formatCurrency(selectedOrder.totalAmount)}
                    </span>
                  </div>

                  <div className="flex justify-between text-sm text-slate-600">
                    <span>{t("customerOrders.invoice.paidAmount")}</span>
                    <span className="font-semibold text-emerald-700">
                      {formatCurrency(selectedOrder.paidAmount)}
                    </span>
                  </div>

                  <div className="flex justify-between text-sm text-slate-600">
                    <span>{t("customerOrders.invoice.balance")}</span>
                    <span className="font-semibold text-red-600">
                      {formatCurrency(getOrderBalance(selectedOrder))}
                    </span>
                  </div>
                </div>

                <div className="rounded-lg border border-blue-100 bg-blue-50 p-3 text-sm text-blue-800">
                  <p className="font-semibold">
                    {t("customerOrders.stock.title")}
                  </p>
                  <p className="mt-1">
                    {t("customerOrders.stock.description")}
                  </p>
                </div>

                <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 pt-4">
                  {getStatus(selectedOrder) === "Pending Approval" && (
                    <button
                      type="button"
                      onClick={() => handleApprove(selectedOrder)}
                      disabled={processingId === getOrderId(selectedOrder)}
                      className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                    >
                      <CheckCircle size={16} />
                      {t("customerOrders.actions.approveOrder")}
                    </button>
                  )}

                  {getStatus(selectedOrder) === "Approved" && (
                    <button
                      type="button"
                      onClick={() => handleIssue(selectedOrder)}
                      disabled={processingId === getOrderId(selectedOrder)}
                      className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <PackageCheck size={16} />
                      {t("customerOrders.actions.issueOrder")}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={closeDetails}
                    className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-100"
                  >
                    {t("customerOrders.actions.close")}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* INVOICE PREVIEW MODAL */}
        {invoiceOrder && (
          <div className="invoice-modal fixed inset-0 z-50 overflow-y-auto bg-slate-950/60 p-3 sm:p-6">
            <div className="mx-auto max-w-5xl rounded-xl bg-white shadow-2xl">
              <div className="invoice-toolbar sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-4">
                <div>
                  <h2 className="text-lg font-bold text-slate-800">
                    {t("customerOrders.invoice.approvedOrderInvoice")}
                  </h2>
                  <p className="text-sm text-slate-500">
                    {invoiceOrder.orderNumber || getOrderId(invoiceOrder)}
                  </p>
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handlePrintInvoice}
                    className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
                  >
                    <Printer size={17} />
                    {t("customerOrders.actions.printInvoice")}
                  </button>

                  <button
                    type="button"
                    onClick={closeInvoice}
                    className="rounded-lg border border-slate-300 p-2 text-slate-600 hover:bg-slate-100"
                    title={t("customerOrders.actions.closeInvoice")}
                  >
                    <X size={20} />
                  </button>
                </div>
              </div>

              <div className="invoice-instructions p-4 sm:p-6">
                <div className="rounded-lg border border-blue-100 bg-blue-50 p-3 text-sm text-blue-800">
                  <strong>{t("customerOrders.invoice.printingInstructions")}</strong>{" "}
                  {t("customerOrders.invoice.printingDescription")}
                </div>
              </div>

              <PrintableInvoice order={invoiceOrder} t={t} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}