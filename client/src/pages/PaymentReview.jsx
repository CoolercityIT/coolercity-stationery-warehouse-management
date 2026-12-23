import { useState, useEffect, useCallback } from "react";
import { useTranslation } from "react-i18next";

import {
  Search,
  RefreshCw,
  CheckCircle,
  XCircle,
  Eye,
  Clock,
  CreditCard,
  X,
  AlertCircle,
  FileText,
  ShoppingBag,
  Loader2,
} from "lucide-react";

import api from "../services/api";

export default function PaymentReview() {
  const { t } = useTranslation();

  const [payments, setPayments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [processing, setProcessing] = useState(false);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");

  const [selectedPayment, setSelectedPayment] = useState(null);
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [orderLoading, setOrderLoading] = useState(false);

  const [rejectPayment, setRejectPayment] = useState(null);
  const [rejectionReason, setRejectionReason] = useState("");

  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  // --------------------------------------------------
  // HELPERS
  // --------------------------------------------------

  const getPaymentId = (payment) =>
    payment?.id || payment?.paymentId || payment?._id || "";

  const getOrderId = (payment) =>
    payment?.orderId ||
    payment?.order?.id ||
    payment?.order?._id ||
    "";

  const getStatus = (payment) => {
    const status = String(
      payment?.status || payment?.paymentStatus || "pending"
    ).toLowerCase();

    if (status === "pending_verification") return "pending";
    if (status === "verified" || status === "approved") return "approved";

    return status;
  };

  const getCustomerName = (payment) =>
    payment?.customerName ||
    payment?.order?.customerName ||
    payment?.order?.customer?.name ||
    payment?.order?.customer?.companyName ||
    t("paymentReview.notAvailable");

  const getOrderNumber = (payment) =>
    payment?.order?.orderNumber ||
    payment?.orderNumber ||
    getOrderId(payment) ||
    t("paymentReview.notAvailable");

  const getAmount = (payment) =>
    Number(
      payment?.amount ??
      payment?.depositedAmount ??
      payment?.paymentAmount ??
      0
    );

  const getBankName = (payment) =>
    payment?.bankName ||
    payment?.bank ||
    t("paymentReview.notAvailable");

  const getBankBranch = (payment) =>
    payment?.bankBranch ||
    payment?.branch ||
    t("paymentReview.notAvailable");

  const getDepositor = (payment) =>
    payment?.depositedBy ||
    payment?.depositorName ||
    t("paymentReview.notAvailable");

  const getItems = (order) => {
    if (Array.isArray(order?.items)) return order.items;
    if (Array.isArray(order?.orderItems)) return order.orderItems;
    return [];
  };

  const getItemPrice = (item) =>
    Number(item?.sellingPrice ?? item?.unitPrice ?? 0);

  const getItemTotal = (item) =>
    Number(
      item?.totalPrice ??
      item?.total ??
      Number(item?.quantity || 0) * getItemPrice(item)
    );

  const formatCurrency = (amount) =>
    Number(amount || 0).toLocaleString("en-LK", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });

  const formatDate = (date) => {
    if (!date) return t("paymentReview.notAvailable");

    let value;

    if (typeof date?.toDate === "function") {
      value = date.toDate();
    } else if (
      typeof date === "object" &&
      typeof date?._seconds === "number"
    ) {
      value = new Date(date._seconds * 1000);
    } else if (
      typeof date === "object" &&
      typeof date?.seconds === "number"
    ) {
      value = new Date(date.seconds * 1000);
    } else {
      value = new Date(date);
    }

    if (Number.isNaN(value.getTime())) {
      return t("paymentReview.notAvailable");
    }

    return value.toLocaleString();
  };

  const StatusBadge = ({ status }) => {
    const normalized = String(status || "pending").toLowerCase();

    const styles = {
      pending: "bg-amber-100 text-amber-700",
      approved: "bg-green-100 text-green-700",
      rejected: "bg-red-100 text-red-700",
    };

    const labels = {
      pending: t("paymentReview.pending"),
      approved: t("paymentReview.approved"),
      rejected: t("paymentReview.rejected"),
    };

    return (
      <span
        className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${
          styles[normalized] || "bg-slate-100 text-slate-600"
        }`}
      >
        {labels[normalized] || normalized}
      </span>
    );
  };

  // --------------------------------------------------
  // LOAD PAYMENTS AND RELATED ORDERS
  // --------------------------------------------------

  const fetchPayments = useCallback(async () => {
    try {
      setLoading(true);
      setError("");

      const [paymentsResponse, ordersResponse] = await Promise.all([
        api.get("/api/customer/orders/payments"),
        api.get("/api/customer/orders"),
      ]);

      const paymentData = paymentsResponse.data;
      const orderData = ordersResponse.data;

      const paymentList = Array.isArray(paymentData)
        ? paymentData
        : Array.isArray(paymentData?.payments)
          ? paymentData.payments
          : Array.isArray(paymentData?.data)
            ? paymentData.data
            : [];

      const orderList = Array.isArray(orderData)
        ? orderData
        : Array.isArray(orderData?.orders)
          ? orderData.orders
          : Array.isArray(orderData?.data)
            ? orderData.data
            : [];

      const orderMap = new Map();

      orderList.forEach((order) => {
        const orderId = order?.id || order?._id;

        if (orderId) {
          orderMap.set(String(orderId), order);
        }
      });

      const enrichedPayments = paymentList.map((payment) => {
        const orderId = getOrderId(payment);

        const relatedOrder = orderId
          ? orderMap.get(String(orderId))
          : null;

        return {
          ...payment,
          order: relatedOrder || payment.order || null,
        };
      });

      setPayments(enrichedPayments);

      setSelectedPayment((current) => {
        if (!current) return null;

        const currentId = getPaymentId(current);

        return (
          enrichedPayments.find(
            (payment) => getPaymentId(payment) === currentId
          ) || null
        );
      });
    } catch (err) {
      console.error("Payment loading error:", err);

      setError(
        err.response?.data?.message ||
        t("paymentReview.loadError")
      );
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    fetchPayments();
  }, [fetchPayments]);

  // --------------------------------------------------
  // LOAD RELATED ORDER DETAILS
  // --------------------------------------------------

  const openPaymentDetails = async (payment) => {
    setSelectedPayment(payment);
    setSelectedOrder(payment?.order || null);
    setError("");

    const orderId = getOrderId(payment);

    if (!orderId) {
      setSelectedOrder(null);
      return;
    }

    try {
      setOrderLoading(true);

      const response = await api.get(
        `/api/customer/orders/${orderId}`
      );

      const order =
        response.data?.order ||
        response.data?.data?.order ||
        response.data?.data ||
        null;

      setSelectedOrder(order);
    } catch (err) {
      console.error("Order details loading error:", err);

      setSelectedOrder(payment?.order || null);

      setError(
        err.response?.data?.message ||
        t("paymentReview.orderLoadError")
      );
    } finally {
      setOrderLoading(false);
    }
  };

  // --------------------------------------------------
  // APPROVE / VERIFY PAYMENT
  // --------------------------------------------------

  const handleApprove = async (payment) => {
    const orderId = getOrderId(payment);
    const paymentId = getPaymentId(payment);

    if (!orderId || !paymentId) {
      setError(t("paymentReview.missingIds"));
      return;
    }

    const confirmed = window.confirm(
      t("paymentReview.verifyConfirmation", {
        orderNumber: getOrderNumber(payment),
      })
    );

    if (!confirmed) return;

    try {
      setProcessing(true);
      setError("");
      setSuccess("");

      await api.patch(
        `/api/customer/orders/${orderId}/payments/${paymentId}/verify`
      );

      setSuccess(t("paymentReview.verifySuccess"));

      setSelectedPayment(null);
      setSelectedOrder(null);

      await fetchPayments();
    } catch (err) {
      console.error("Payment verification error:", err);

      setError(
        err.response?.data?.message ||
        t("paymentReview.verifyError")
      );
    } finally {
      setProcessing(false);
    }
  };

  // --------------------------------------------------
  // REJECT PAYMENT
  // --------------------------------------------------

  const handleReject = async () => {
    if (!rejectionReason.trim()) {
      setError(t("paymentReview.enterRejectionReason"));
      return;
    }

    const orderId = getOrderId(rejectPayment);
    const paymentId = getPaymentId(rejectPayment);

    if (!orderId || !paymentId) {
      setError(t("paymentReview.missingIds"));
      return;
    }

    try {
      setProcessing(true);
      setError("");
      setSuccess("");

      await api.patch(
        `/api/customer/orders/${orderId}/payments/${paymentId}/reject`,
        {
          reason: rejectionReason.trim(),
        }
      );

      setSuccess(t("paymentReview.rejectSuccess"));

      setRejectPayment(null);
      setSelectedPayment(null);
      setSelectedOrder(null);
      setRejectionReason("");

      await fetchPayments();
    } catch (err) {
      console.error("Payment rejection error:", err);

      setError(
        err.response?.data?.message ||
        t("paymentReview.rejectError")
      );
    } finally {
      setProcessing(false);
    }
  };

  // --------------------------------------------------
  // FILTERS
  // --------------------------------------------------

  const filteredPayments = payments.filter((payment) => {
    const status = getStatus(payment);

    const matchesStatus =
      statusFilter === "All" ||
      status === statusFilter.toLowerCase();

    const searchValue = search.trim().toLowerCase();

    const searchableValues = [
      getCustomerName(payment),
      getOrderNumber(payment),
      getBankName(payment),
      getBankBranch(payment),
      payment?.referenceNumber,
      getDepositor(payment),
      getPaymentId(payment),
    ];

    const matchesSearch =
      !searchValue ||
      searchableValues
        .filter(Boolean)
        .some((value) =>
          String(value).toLowerCase().includes(searchValue)
        );

    return matchesStatus && matchesSearch;
  });

  const pendingCount = payments.filter(
    (payment) => getStatus(payment) === "pending"
  ).length;

  const approvedCount = payments.filter(
    (payment) => getStatus(payment) === "approved"
  ).length;

  const rejectedCount = payments.filter(
    (payment) => getStatus(payment) === "rejected"
  ).length;

  // --------------------------------------------------
  // RENDER
  // --------------------------------------------------

  return (
    <div className="min-h-screen bg-slate-50 p-4 md:p-8">

      {/* HEADER */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          
        </div>

        <button
          onClick={fetchPayments}
          disabled={loading}
          className="flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
        >
          <RefreshCw
            size={17}
            className={loading ? "animate-spin" : ""}
          />
          {t("paymentReview.refresh")}
        </button>
      </div>

      {/* MESSAGES */}
      {error && (
        <div className="mb-5 flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          <AlertCircle size={18} />
          <span className="flex-1">{error}</span>

          <button onClick={() => setError("")}>
            <X size={17} />
          </button>
        </div>
      )}

      {success && (
        <div className="mb-5 flex items-center gap-2 rounded-lg border border-green-200 bg-green-50 p-4 text-sm text-green-700">
          <CheckCircle size={18} />
          <span className="flex-1">{success}</span>

          <button onClick={() => setSuccess("")}>
            <X size={17} />
          </button>
        </div>
      )}

      {/* SUMMARY */}
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-3">

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-slate-500">
                {t("paymentReview.pendingPayments")}
              </p>
              <h2 className="mt-2 text-2xl font-bold text-amber-600">
                {pendingCount}
              </h2>
            </div>
            <Clock size={30} className="text-amber-500" />
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-slate-500">
                {t("paymentReview.approvedPayments")}
              </p>
              <h2 className="mt-2 text-2xl font-bold text-green-600">
                {approvedCount}
              </h2>
            </div>
            <CheckCircle size={30} className="text-green-500" />
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-slate-500">
                {t("paymentReview.rejectedPayments")}
              </p>
              <h2 className="mt-2 text-2xl font-bold text-red-600">
                {rejectedCount}
              </h2>
            </div>
            <XCircle size={30} className="text-red-500" />
          </div>
        </div>

      </div>

      {/* FILTERS */}
      <div className="mb-5 flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm md:flex-row">

        <div className="relative flex-1">
          <Search
            size={18}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
          />

          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("paymentReview.searchPlaceholder")}
            className="w-full rounded-lg border border-slate-200 py-2.5 pl-10 pr-4 text-sm outline-none focus:border-blue-500"
          />
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-slate-200 px-4 py-2.5 text-sm outline-none focus:border-blue-500"
        >
          <option value="All">
            {t("paymentReview.allPayments")}
          </option>
          <option value="Pending">
            {t("paymentReview.pendingPayments")}
          </option>
          <option value="Approved">
            {t("paymentReview.approvedPayments")}
          </option>
          <option value="Rejected">
            {t("paymentReview.rejectedPayments")}
          </option>
        </select>

      </div>

      {/* PAYMENT TABLE */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">

        {loading ? (
          <div className="p-12 text-center text-slate-500">
            <Loader2
              className="mx-auto mb-3 animate-spin"
              size={28}
            />
            {t("paymentReview.loadingPayments")}
          </div>
        ) : filteredPayments.length === 0 ? (
          <div className="p-12 text-center">
            <CreditCard
              size={42}
              className="mx-auto mb-3 text-slate-300"
            />

            <p className="font-medium text-slate-600">
              {t("paymentReview.noPayments")}
            </p>

            <p className="mt-1 text-sm text-slate-400">
              {t("paymentReview.noPaymentsHint")}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">

              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-5 py-4">
                    {t("paymentReview.orderNumber")}
                  </th>
                  <th className="px-5 py-4">
                    {t("paymentReview.customer")}
                  </th>
                  <th className="px-5 py-4">
                    {t("paymentReview.amountLKR")}
                  </th>
                  <th className="px-5 py-4">
                    {t("paymentReview.submittedDate")}
                  </th>
                  <th className="px-5 py-4">
                    {t("paymentReview.status")}
                  </th>
                  <th className="px-5 py-4 text-center">
                    {t("paymentReview.action")}
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-100">
                {filteredPayments.map((payment, index) => (
                  <tr
                    key={getPaymentId(payment) || index}
                    className="hover:bg-slate-50"
                  >
                    <td className="px-5 py-4 font-semibold text-slate-700">
                      {getOrderNumber(payment)}
                    </td>

                    <td className="px-5 py-4 text-slate-600">
                      {getCustomerName(payment)}
                    </td>

                    <td className="px-5 py-4 font-semibold text-slate-700">
                      {formatCurrency(getAmount(payment))}
                    </td>

                    <td className="px-5 py-4 text-slate-500">
                      {formatDate(
                        payment.submittedAt ||
                        payment.createdAt
                      )}
                    </td>

                    <td className="px-5 py-4">
                      <StatusBadge status={getStatus(payment)} />
                    </td>

                    <td className="px-5 py-4 text-center">
                      <button
                        onClick={() => openPaymentDetails(payment)}
                        className="inline-flex items-center gap-2 rounded-lg bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                      >
                        <Eye size={15} />
                        {t("paymentReview.view")}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>

            </table>
          </div>
        )}
      </div>

      {/* PAYMENT DETAILS MODAL */}
      {selectedPayment && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">

          <div className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-xl bg-white shadow-xl">

            <div className="sticky top-0 z-10 flex items-center justify-between border-b bg-white px-6 py-4">
              <div>
                <h2 className="text-lg font-bold text-slate-800">
                  {t("paymentReview.paymentDetails")}
                </h2>

                <p className="text-sm text-slate-500">
                  {t("paymentReview.order")}:{" "}
                  {selectedOrder?.orderNumber ||
                    getOrderNumber(selectedPayment)}
                </p>
              </div>

              <button
                onClick={() => {
                  setSelectedPayment(null);
                  setSelectedOrder(null);
                  setError("");
                }}
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"
              >
                <X size={20} />
              </button>
            </div>

            <div className="space-y-6 p-6">

              {/* PAYMENT INFORMATION */}
              <section>
                <h3 className="mb-3 flex items-center gap-2 font-semibold text-slate-700">
                  <CreditCard size={18} />
                  {t("paymentReview.paymentInformation")}
                </h3>

                <div className="grid grid-cols-1 gap-4 rounded-lg bg-slate-50 p-4 sm:grid-cols-2">

                  <div>
                    <p className="text-xs text-slate-500">
                      {t("paymentReview.customer")}
                    </p>
                    <p className="mt-1 font-medium">
                      {selectedOrder?.customerName ||
                        getCustomerName(selectedPayment)}
                    </p>
                  </div>

                  <div>
                    <p className="text-xs text-slate-500">
                      {t("paymentReview.depositedAmount")}
                    </p>
                    <p className="mt-1 font-semibold text-blue-700">
                      LKR {formatCurrency(getAmount(selectedPayment))}
                    </p>
                  </div>

                  <div>
                    <p className="text-xs text-slate-500">
                      {t("paymentReview.bankName")}
                    </p>
                    <p className="mt-1 font-medium">
                      {getBankName(selectedPayment)}
                    </p>
                  </div>

                  <div>
                    <p className="text-xs text-slate-500">
                      {t("paymentReview.bankBranch")}
                    </p>
                    <p className="mt-1 font-medium">
                      {getBankBranch(selectedPayment)}
                    </p>
                  </div>

                  <div>
                    <p className="text-xs text-slate-500">
                      {t("paymentReview.referenceNumber")}
                    </p>
                    <p className="mt-1 font-medium">
                      {selectedPayment.referenceNumber ||
                        t("paymentReview.notAvailable")}
                    </p>
                  </div>

                  <div>
                    <p className="text-xs text-slate-500">
                      {t("paymentReview.depositedBy")}
                    </p>
                    <p className="mt-1 font-medium">
                      {getDepositor(selectedPayment)}
                    </p>
                  </div>

                  <div>
                    <p className="text-xs text-slate-500">
                      {t("paymentReview.depositDate")}
                    </p>
                    <p className="mt-1 font-medium">
                      {formatDate(
                        selectedPayment.depositDate ||
                        selectedPayment.paymentDate
                      )}
                    </p>
                  </div>

                  <div>
                    <p className="text-xs text-slate-500">
                      {t("paymentReview.depositTime")}
                    </p>
                    <p className="mt-1 font-medium">
                      {selectedPayment.paymentTime ||
                        selectedPayment.depositTime ||
                        t("paymentReview.notAvailable")}
                    </p>
                  </div>

                  <div>
                    <p className="text-xs text-slate-500">
                      {t("paymentReview.submittedDate")}
                    </p>
                    <p className="mt-1 font-medium">
                      {formatDate(
                        selectedPayment.submittedAt ||
                        selectedPayment.createdAt
                      )}
                    </p>
                  </div>

                  <div>
                    <p className="text-xs text-slate-500">
                      {t("paymentReview.paymentStatus")}
                    </p>
                    <div className="mt-1">
                      <StatusBadge
                        status={getStatus(selectedPayment)}
                      />
                    </div>
                  </div>

                  {selectedPayment.notes && (
                    <div className="sm:col-span-2">
                      <p className="text-xs text-slate-500">
                        {t("paymentReview.notes")}
                      </p>
                      <p className="mt-1 font-medium">
                        {selectedPayment.notes}
                      </p>
                    </div>
                  )}

                </div>
              </section>

              {/* ORDER INFORMATION */}
              <section>
                <h3 className="mb-3 flex items-center gap-2 font-semibold text-slate-700">
                  <ShoppingBag size={18} />
                  {t("paymentReview.orderInformation")}
                </h3>

                {orderLoading ? (
                  <div className="rounded-lg bg-slate-50 p-8 text-center text-slate-500">
                    <Loader2
                      className="mx-auto mb-2 animate-spin"
                      size={25}
                    />
                    {t("paymentReview.loadingOrderDetails")}
                  </div>
                ) : selectedOrder ? (
                  <div className="space-y-4">

                    <div className="grid grid-cols-1 gap-4 rounded-lg bg-slate-50 p-4 sm:grid-cols-2">

                      <div>
                        <p className="text-xs text-slate-500">
                          {t("paymentReview.orderNumber")}
                        </p>
                        <p className="mt-1 font-medium">
                          {selectedOrder.orderNumber ||
                            getOrderNumber(selectedPayment)}
                        </p>
                      </div>

                      <div>
                        <p className="text-xs text-slate-500">
                          {t("paymentReview.orderStatus")}
                        </p>
                        <p className="mt-1 font-medium">
                          {selectedOrder.status ||
                            t("paymentReview.notAvailable")}
                        </p>
                      </div>

                      <div>
                        <p className="text-xs text-slate-500">
                          {t("paymentReview.customer")}
                        </p>
                        <p className="mt-1 font-medium">
                          {selectedOrder.customerName ||
                            getCustomerName(selectedPayment)}
                        </p>
                      </div>

                      <div>
                        <p className="text-xs text-slate-500">
                          {t("paymentReview.orderDate")}
                        </p>
                        <p className="mt-1 font-medium">
                          {formatDate(selectedOrder.createdAt)}
                        </p>
                      </div>

                      <div>
                        <p className="text-xs text-slate-500">
                          {t("paymentReview.totalOrderAmount")}
                        </p>
                        <p className="mt-1 font-semibold">
                          LKR {formatCurrency(selectedOrder.totalAmount)}
                        </p>
                      </div>

                      <div>
                        <p className="text-xs text-slate-500">
                          {t("paymentReview.paidAmount")}
                        </p>
                        <p className="mt-1 font-semibold text-green-700">
                          LKR {formatCurrency(selectedOrder.paidAmount)}
                        </p>
                      </div>

                      <div>
                        <p className="text-xs text-slate-500">
                          {t("paymentReview.balanceAmount")}
                        </p>
                        <p className="mt-1 font-semibold text-red-600">
                          LKR {formatCurrency(selectedOrder.balanceAmount)}
                        </p>
                      </div>

                      <div>
                        <p className="text-xs text-slate-500">
                          {t("paymentReview.paymentDeadline")}
                        </p>
                        <p className="mt-1 font-medium">
                          {formatDate(selectedOrder.paymentDeadline)}
                        </p>
                      </div>

                    </div>

                    {/* ORDER ITEMS */}
                    <div className="overflow-x-auto rounded-lg border border-slate-200">

                      <table className="w-full text-sm">

                        <thead className="bg-slate-50 text-xs text-slate-500">
                          <tr>
                            <th className="px-4 py-3 text-left">
                              {t("paymentReview.item")}
                            </th>
                            <th className="px-4 py-3 text-right">
                              {t("paymentReview.quantity")}
                            </th>
                            <th className="px-4 py-3 text-right">
                              {t("paymentReview.sellingPrice")}
                            </th>
                            <th className="px-4 py-3 text-right">
                              {t("paymentReview.total")}
                            </th>
                          </tr>
                        </thead>

                        <tbody className="divide-y divide-slate-100">
                          {getItems(selectedOrder).length > 0 ? (
                            getItems(selectedOrder).map((item, index) => (
                              <tr
                                key={item.itemId || item.id || index}
                              >
                                <td className="px-4 py-3">
                                  <p className="font-medium text-slate-700">
                                    {item.itemName ||
                                      item.name ||
                                      t("paymentReview.notAvailable")}
                                  </p>

                                  {item.itemCode && (
                                    <p className="text-xs text-slate-400">
                                      {item.itemCode}
                                    </p>
                                  )}
                                </td>

                                <td className="px-4 py-3 text-right">
                                  {item.quantity ?? 0}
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
                              <td
                                colSpan="4"
                                className="px-4 py-5 text-center text-slate-400"
                              >
                                {t("paymentReview.noOrderItems")}
                              </td>
                            </tr>
                          )}
                        </tbody>

                        {getItems(selectedOrder).length > 0 && (
                          <tfoot className="border-t bg-slate-50">
                            <tr>
                              <td
                                colSpan="3"
                                className="px-4 py-3 text-right font-semibold"
                              >
                                {t("paymentReview.grandTotal")}
                              </td>

                              <td className="px-4 py-3 text-right font-bold text-blue-700">
                                LKR {formatCurrency(
                                  selectedOrder.totalAmount
                                )}
                              </td>
                            </tr>
                          </tfoot>
                        )}

                      </table>
                    </div>

                  </div>
                ) : (
                  <div className="rounded-lg bg-amber-50 p-4 text-sm text-amber-700">
                    {t("paymentReview.orderUnavailable")}
                  </div>
                )}
              </section>

              {/* PAYMENT PROOF */}
              {(selectedPayment.paymentProof ||
                selectedPayment.proofUrl ||
                selectedPayment.receiptUrl ||
                selectedPayment.imageUrl) && (
                <section>
                  <h3 className="mb-3 flex items-center gap-2 font-semibold text-slate-700">
                    <FileText size={18} />
                    {t("paymentReview.paymentProof")}
                  </h3>

                  <a
                    href={
                      selectedPayment.paymentProof ||
                      selectedPayment.proofUrl ||
                      selectedPayment.receiptUrl ||
                      selectedPayment.imageUrl
                    }
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 rounded-lg bg-blue-50 px-4 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-100"
                  >
                    <Eye size={16} />
                    {t("paymentReview.viewPaymentProof")}
                  </a>
                </section>
              )}

              {/* REJECTION REASON */}
              {selectedPayment.rejectionReason && (
                <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                  <strong>
                    {t("paymentReview.rejectionReason")}
                  </strong>
                  <p className="mt-1">
                    {selectedPayment.rejectionReason}
                  </p>
                </div>
              )}

              {/* APPROVE / REJECT */}
              {getStatus(selectedPayment) === "pending" && (
                <div className="flex flex-wrap justify-end gap-3 border-t pt-5">

                  <button
                    onClick={() => {
                      setError("");
                      setRejectPayment(selectedPayment);
                    }}
                    disabled={processing}
                    className="flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                  >
                    <XCircle size={17} />
                    {t("paymentReview.reject")}
                  </button>

                  <button
                    onClick={() => handleApprove(selectedPayment)}
                    disabled={processing}
                    className="flex items-center gap-2 rounded-lg bg-green-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-green-700 disabled:opacity-50"
                  >
                    {processing ? (
                      <Loader2
                        size={17}
                        className="animate-spin"
                      />
                    ) : (
                      <CheckCircle size={17} />
                    )}

                    {processing
                      ? t("paymentReview.processing")
                      : t("paymentReview.verifyPayment")}
                  </button>

                </div>
              )}

            </div>
          </div>
        </div>
      )}

      {/* REJECTION MODAL */}
      {rejectPayment && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4">

          <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl">

            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-800">
                {t("paymentReview.rejectPayment")}
              </h2>

              <button
                onClick={() => {
                  setRejectPayment(null);
                  setRejectionReason("");
                }}
                disabled={processing}
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"
              >
                <X size={19} />
              </button>
            </div>

            <p className="mt-2 text-sm text-slate-500">
              {t("paymentReview.order")}:{" "}
              {getOrderNumber(rejectPayment)}
            </p>

            <label className="mt-5 block text-sm font-medium text-slate-700">
              {t("paymentReview.rejectionReason")}{" "}
              <span className="text-red-600">*</span>
            </label>

            <textarea
              value={rejectionReason}
              onChange={(e) => setRejectionReason(e.target.value)}
              rows={4}
              placeholder={t("paymentReview.rejectionPlaceholder")}
              className="mt-2 w-full rounded-lg border border-slate-300 p-3 text-sm outline-none focus:border-red-500"
            />

            <p className="mt-1 text-xs text-slate-400">
              {t("paymentReview.rejectionRequired")}
            </p>

            <div className="mt-5 flex justify-end gap-3">

              <button
                onClick={() => {
                  setRejectPayment(null);
                  setRejectionReason("");
                }}
                disabled={processing}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50"
              >
                {t("paymentReview.cancel")}
              </button>

              <button
                onClick={handleReject}
                disabled={processing || !rejectionReason.trim()}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {processing
                  ? t("paymentReview.processing")
                  : t("paymentReview.confirmReject")}
              </button>

            </div>
          </div>
        </div>
      )}

    </div>
  );
}