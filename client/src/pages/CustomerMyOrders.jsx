
import React, { useEffect, useState, useCallback } from "react";
import { useTranslation } from "react-i18next";
import {
  RefreshCw,
  Search,
  AlertCircle,
  Package,
  Clock,
  CheckCircle,
  XCircle,
  Eye,
  X,
  User,
  Calendar,
  ShoppingCart,
  CreditCard,
  Building2,
  Send,
  FileText,
} from "lucide-react";
import api from "../services/api";

// --------------------------------------------------
// DATE HELPERS
// --------------------------------------------------

const getToday = () => {
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
};

const getCurrentTime = () => {
  const date = new Date();

  return `${String(date.getHours()).padStart(2, "0")}:${String(
    date.getMinutes()
  ).padStart(2, "0")}`;
};

const initialPaymentForm = () => ({
  depositedAmount: "",
  depositDate: getToday(),
  depositTime: getCurrentTime(),
  bankName: "",
  bankBranch: "",
  referenceNumber: "",
  depositedBy: "",
  notes: "",
});

const CustomerMyOrders = () => {
  const { t } = useTranslation();

  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [currentTime, setCurrentTime] = useState(Date.now());

  const [selectedOrder, setSelectedOrder] = useState(null);
  const [showPaymentForm, setShowPaymentForm] = useState(false);

  const [paymentForm, setPaymentForm] = useState(initialPaymentForm);
  const [submittingPayment, setSubmittingPayment] = useState(false);
  const [paymentError, setPaymentError] = useState("");
  const [paymentSuccess, setPaymentSuccess] = useState("");

  const API_URL = "/api/customer/orders";

  // --------------------------------------------------
  // PAYMENT COUNTDOWN TIMER
  // --------------------------------------------------

  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(Date.now());
    }, 1000);

    return () => clearInterval(timer);
  }, []);

  // --------------------------------------------------
  // DATE FUNCTIONS
  // --------------------------------------------------

  const getDateMilliseconds = (date) => {
    if (!date) return NaN;

    if (typeof date?.toDate === "function") {
      return date.toDate().getTime();
    }

    if (typeof date === "object" && typeof date?._seconds === "number") {
      return date._seconds * 1000;
    }

    if (typeof date === "object" && typeof date?.seconds === "number") {
      return date.seconds * 1000;
    }

    return new Date(date).getTime();
  };

  const formatDate = (date) => {
    const value = getDateMilliseconds(date);

    if (!Number.isFinite(value)) return "-";

    return new Date(value).toLocaleString("en-LK", {
      dateStyle: "medium",
      timeStyle: "short",
    });
  };

  // --------------------------------------------------
  // PAYMENT STATUS
  // --------------------------------------------------

  const isPaymentVerified = (order) =>
    order?.paymentVerified === true &&
    String(order?.paymentStatus || "").toLowerCase() === "verified";

  const getOrderStatus = (order) =>
    String(order?.status || "").toLowerCase();

  const getPaymentStatus = (order) =>
    String(order?.paymentStatus || "").toLowerCase();

  const isCancelled = (order) =>
    getOrderStatus(order) === "cancelled" ||
    getPaymentStatus(order) === "cancelled";

  const isRejected = (order) =>
    getOrderStatus(order) === "rejected" ||
    getPaymentStatus(order) === "rejected";

  const isExpired = (order) =>
    getOrderStatus(order) === "expired" ||
    getPaymentStatus(order) === "expired" ||
    order?.reservationReleased === true;

  // --------------------------------------------------
  // LOAD CUSTOMER ORDERS
  // --------------------------------------------------

  const fetchOrders = useCallback(async () => {
    try {
      setLoading(true);
      setError("");

      const response = await api.get(API_URL);
      const data = response.data;

      const fetchedOrders = Array.isArray(data)
        ? data
        : Array.isArray(data?.orders)
          ? data.orders
          : Array.isArray(data?.data)
            ? data.data
            : [];

      setOrders(fetchedOrders);

      setSelectedOrder((current) => {
        if (!current) return null;

        const updatedOrder = fetchedOrders.find(
          (order) =>
            String(order.id || order._id) ===
            String(current.id || current._id)
        );

        return updatedOrder || current;
      });
    } catch (err) {
      console.error("Customer orders loading error:", err);

      setError(
        err.response?.data?.message ||
          t("customerMyOrders.loadOrdersError")
      );
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    fetchOrders();
  }, [fetchOrders]);

  // --------------------------------------------------
  // PAYMENT COUNTDOWN
  // --------------------------------------------------

  const getRemainingTime = (deadline) => {
    const deadlineTime = getDateMilliseconds(deadline);

    if (!Number.isFinite(deadlineTime)) return 0;

    return Math.max(0, deadlineTime - currentTime);
  };

  const formatCountdown = (milliseconds) => {
    const totalSeconds = Math.floor(milliseconds / 1000);

    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    return [
      String(hours).padStart(2, "0"),
      String(minutes).padStart(2, "0"),
      String(seconds).padStart(2, "0"),
    ].join(":");
  };

  const shouldShowCountdown = (order) => {
    if (
      isCancelled(order) ||
      isRejected(order) ||
      isExpired(order) ||
      isPaymentVerified(order)
    ) {
      return false;
    }

    return (
      getOrderStatus(order) === "awaiting_payment" &&
      order?.paymentSubmitted !== true &&
      Boolean(order?.paymentDeadline)
    );
  };

  // --------------------------------------------------
  // ORDER STATUS
  // --------------------------------------------------

  const getDisplayOrderStatus = (order) => {
    if (isCancelled(order)) return t("customerMyOrders.cancelled");
    if (isRejected(order)) return t("customerMyOrders.rejected");
    if (isExpired(order)) return t("customerMyOrders.expired");

    if (isPaymentVerified(order)) {
      return t("customerMyOrders.paymentVerified");
    }

    return order?.status || t("customerMyOrders.pending");
  };

  const getStatusStyle = (status) => {
    const value = String(status || "").toLowerCase();

    if (
      [
        "approved",
        "confirmed",
        "completed",
        "issued",
        "verified",
        "payment verified",
        "warehouse_approved",
      ].includes(value)
    ) {
      return "bg-green-100 text-green-700";
    }

    if (["cancelled", "rejected", "expired"].includes(value)) {
      return "bg-red-100 text-red-700";
    }

    if (
      [
        "pending",
        "pending payment",
        "pending approval",
        "awaiting_payment",
        "pending_verification",
        "partially_verified",
      ].includes(value)
    ) {
      return "bg-yellow-100 text-yellow-700";
    }

    return "bg-gray-100 text-gray-700";
  };

  // --------------------------------------------------
  // PRICE
  // --------------------------------------------------

  const formatPrice = (amount) =>
    `LKR ${Number(amount || 0).toLocaleString("en-LK", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;

  // --------------------------------------------------
  // COUNTDOWN DISPLAY
  // --------------------------------------------------

  const renderCountdown = (order) => {
    if (isCancelled(order)) {
      return (
        <div className="flex items-center gap-2 text-red-600">
          <XCircle size={17} />
          <span className="text-xs font-semibold">
            {t("customerMyOrders.paymentCancelled")}
          </span>
        </div>
      );
    }

    if (isRejected(order)) {
      return (
        <div className="flex items-center gap-2 text-red-600">
          <XCircle size={17} />
          <span className="text-xs font-semibold">
            {t("customerMyOrders.paymentRejected")}
          </span>
        </div>
      );
    }

    if (isExpired(order)) {
      return (
        <div className="flex items-center gap-2 text-red-600">
          <Clock size={17} />
          <span className="text-xs font-semibold">
            {t("customerMyOrders.paymentExpired")}
          </span>
        </div>
      );
    }

    if (isPaymentVerified(order)) {
      return (
        <div className="flex items-center gap-2 text-green-700">
          <CheckCircle size={17} />
          <span className="text-xs font-semibold">
            {t("customerMyOrders.paymentVerified")}
          </span>
        </div>
      );
    }

    if (order?.paymentSubmitted === true) {
      return (
        <div className="flex items-center gap-2 text-orange-600">
          <Clock size={17} />
          <span className="text-xs font-semibold">
            {t("customerMyOrders.awaitingVerification")}
          </span>
        </div>
      );
    }

    if (!shouldShowCountdown(order)) {
      return <span className="text-xs text-gray-400">-</span>;
    }

    const remaining = getRemainingTime(order.paymentDeadline);

    if (remaining <= 0) {
      return (
        <span className="text-xs font-semibold text-red-600">
          {t("customerMyOrders.paymentTimeExpired")}
        </span>
      );
    }

    const isUrgent = remaining <= 15 * 60 * 1000;

    return (
      <div className={isUrgent ? "text-red-600" : "text-orange-600"}>
        <div className="flex items-center gap-2">
          <Clock size={17} />

          <span className="font-bold text-base tabular-nums">
            {formatCountdown(remaining)}
          </span>
        </div>

        <span className="text-xs">
          {t("customerMyOrders.timeRemaining")}
        </span>
      </div>
    );
  };

  // --------------------------------------------------
  // FILTER ORDERS
  // --------------------------------------------------

  const filteredOrders = orders.filter((order) => {
    const query = search.toLowerCase();

    return (
      String(order.orderNumber || order.id || "")
        .toLowerCase()
        .includes(query) ||
      String(getDisplayOrderStatus(order))
        .toLowerCase()
        .includes(query) ||
      String(order.customerName || "")
        .toLowerCase()
        .includes(query)
    );
  });

  // --------------------------------------------------
  // ORDER DETAILS
  // --------------------------------------------------

  const openOrderDetails = async (order) => {
    setSelectedOrder(order);
    setShowPaymentForm(false);
    setPaymentError("");
    setPaymentSuccess("");
    setPaymentForm(initialPaymentForm());

    const orderId = order.id || order._id;

    if (!orderId) return;

    try {
      const response = await api.get(`${API_URL}/${orderId}`);

      const updatedOrder =
        response.data?.order ||
        response.data?.data?.order ||
        response.data?.data ||
        null;

      if (updatedOrder) {
        setSelectedOrder(updatedOrder);
      }
    } catch (err) {
      console.error("Order details loading error:", err);
    }
  };

  const closeOrderDetails = () => {
    if (submittingPayment) return;

    setSelectedOrder(null);
    setShowPaymentForm(false);
    setPaymentError("");
    setPaymentSuccess("");
  };

  // --------------------------------------------------
  // PAYMENT FORM
  // --------------------------------------------------

  const updatePaymentField = (field, value) => {
    setPaymentForm((previous) => ({
      ...previous,
      [field]: value,
    }));
  };

  const canSubmitPayment = (order) => {
    if (!order) return false;

    if (
      isCancelled(order) ||
      isRejected(order) ||
      isExpired(order) ||
      order?.issued === true
    ) {
      return false;
    }

    if (isPaymentVerified(order)) {
      return false;
    }

    if (
      shouldShowCountdown(order) &&
      getRemainingTime(order.paymentDeadline) <= 0
    ) {
      return false;
    }

    return true;
  };

  // --------------------------------------------------
  // SUBMIT PAYMENT DETAILS
  // --------------------------------------------------

  const submitPaymentDetails = async (event) => {
    event.preventDefault();

    if (!selectedOrder) return;

    setPaymentError("");
    setPaymentSuccess("");

    const amount = Number(paymentForm.depositedAmount);

    if (!Number.isFinite(amount) || amount <= 0) {
      setPaymentError(t("customerMyOrders.validAmountError"));
      return;
    }

    if (
      !paymentForm.depositDate ||
      !paymentForm.depositTime ||
      !paymentForm.bankName.trim() ||
      !paymentForm.bankBranch.trim() ||
      !paymentForm.referenceNumber.trim() ||
      !paymentForm.depositedBy.trim()
    ) {
      setPaymentError(t("customerMyOrders.requiredFieldsError"));
      return;
    }

    setSubmittingPayment(true);

    try {
      const orderId = selectedOrder.id || selectedOrder._id;

      const response = await api.post(
        `${API_URL}/${orderId}/payments`,
        {
          depositedAmount: amount,
          depositDate: paymentForm.depositDate,
          depositTime: paymentForm.depositTime,
          bankName: paymentForm.bankName.trim(),
          bankBranch: paymentForm.bankBranch.trim(),
          referenceNumber: paymentForm.referenceNumber.trim(),
          depositedBy: paymentForm.depositedBy.trim(),
          notes: paymentForm.notes.trim(),
        }
      );

      setPaymentSuccess(
        response.data?.message ||
          t("customerMyOrders.paymentSuccess")
      );

      setShowPaymentForm(false);

      await fetchOrders();

      const updatedOrderResponse = await api.get(
        `${API_URL}/${orderId}`
      );

      const updatedOrder =
        updatedOrderResponse.data?.order ||
        updatedOrderResponse.data?.data?.order ||
        updatedOrderResponse.data?.data ||
        null;

      if (updatedOrder) {
        setSelectedOrder(updatedOrder);
      }

      setPaymentForm(initialPaymentForm());
    } catch (err) {
      console.error("Payment submission error:", err);

      setPaymentError(
        err.response?.data?.message ||
          t("customerMyOrders.paymentSubmitError")
      );
    } finally {
      setSubmittingPayment(false);
    }
  };

  // --------------------------------------------------
  // RENDER
  // --------------------------------------------------

  return (
    <div className="p-4 md:p-6 space-y-6">

      {/* HEADER */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div></div>

        <button
          onClick={fetchOrders}
          disabled={loading}
          className="flex items-center justify-center gap-2 px-4 py-2 rounded-lg border border-gray-300 bg-white hover:bg-gray-50 disabled:opacity-50"
        >
          <RefreshCw
            size={17}
            className={loading ? "animate-spin" : ""}
          />
          {t("customerMyOrders.refresh")}
        </button>
      </div>

      {/* PAYMENT NOTICE */}
      <div className="flex items-start gap-3 p-4 rounded-xl border border-orange-200 bg-orange-50">
        <Clock size={22} className="text-orange-600 mt-0.5 shrink-0" />

        <div>
          <h3 className="font-semibold text-orange-800">
            {t("customerMyOrders.paymentPeriod")}
          </h3>

          <p className="text-sm text-orange-700 mt-1">
            {t("customerMyOrders.paymentNotice")}
          </p>
        </div>
      </div>

      {/* SEARCH */}
      <div className="bg-white rounded-xl border border-gray-200 p-4">
        <div className="relative max-w-md">
          <Search
            size={18}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
          />

          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("customerMyOrders.searchPlaceholder")}
            className="w-full pl-10 pr-4 py-2.5 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
      </div>

      {/* ERROR */}
      {error && (
        <div className="flex items-start gap-3 p-4 rounded-lg bg-red-50 text-red-700">
          <AlertCircle size={20} className="mt-0.5 shrink-0" />
          <p className="text-sm">{error}</p>
        </div>
      )}

      {/* ORDERS */}
      {loading ? (
        <div className="bg-white rounded-xl border p-10 text-center text-gray-500">
          {t("customerMyOrders.loading")}
        </div>
      ) : filteredOrders.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-10 text-center">
          <Package size={42} className="mx-auto text-gray-300 mb-3" />

          <h3 className="font-semibold text-gray-700">
            {t("customerMyOrders.noOrders")}
          </h3>

          <p className="text-sm text-gray-500 mt-1">
            {t("customerMyOrders.noOrdersDescription")}
          </p>
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-gray-50 text-gray-600">
              <tr>
                <th className="px-5 py-4">{t("customerMyOrders.orderNumber")}</th>
                <th className="px-5 py-4">{t("customerMyOrders.customerName")}</th>
                <th className="px-5 py-4">{t("customerMyOrders.orderDate")}</th>
                <th className="px-5 py-4">{t("customerMyOrders.items")}</th>
                <th className="px-5 py-4">{t("customerMyOrders.total")}</th>
                <th className="px-5 py-4">{t("customerMyOrders.status")}</th>
                <th className="px-5 py-4">{t("customerMyOrders.paymentCountdown")}</th>
                <th className="px-5 py-4 text-center">{t("customerMyOrders.action")}</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-gray-100">
              {filteredOrders.map((order) => (
                <tr key={order.id || order._id} className="hover:bg-gray-50">
                  <td className="px-5 py-4 font-medium text-gray-800">
                    {order.orderNumber || order.id || order._id}
                  </td>

                  <td className="px-5 py-4 text-gray-700">
                    {order.customerName || "-"}
                  </td>

                  <td className="px-5 py-4 text-gray-600">
                    {formatDate(order.orderDate || order.createdAt)}
                  </td>

                  <td className="px-5 py-4 text-gray-600">
                    {Array.isArray(order.items)
                      ? order.items.reduce(
                          (total, item) =>
                            total + Number(item.quantity || 0),
                          0
                        )
                      : Number(order.totalQuantity || 0)}
                  </td>

                  <td className="px-5 py-4 text-gray-700">
                    {formatPrice(order.totalAmount)}
                  </td>

                  <td className="px-5 py-4">
                    <span
                      className={`inline-block px-3 py-1 rounded-full text-xs font-medium ${getStatusStyle(
                        getDisplayOrderStatus(order)
                      )}`}
                    >
                      {getDisplayOrderStatus(order)}
                    </span>
                  </td>

                  <td className="px-5 py-4 min-w-[190px]">
                    {renderCountdown(order)}
                  </td>

                  <td className="px-5 py-4 text-center">
                    <button
                      onClick={() => openOrderDetails(order)}
                      title={t("customerMyOrders.viewOrderDetails")}
                      className="inline-flex items-center justify-center p-2 rounded-lg text-blue-600 hover:bg-blue-50"
                    >
                      <Eye size={19} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* SELECTED ORDER MODAL */}
      {selectedOrder && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={closeOrderDetails}
        >
          <div
            className="bg-white rounded-xl shadow-xl w-full max-w-4xl max-h-[92vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            {/* MODAL HEADER */}
            <div className="sticky top-0 bg-white border-b px-6 py-4 flex items-center justify-between z-10">
              <div>
                <h2 className="text-xl font-bold text-gray-800">
                  {t("customerMyOrders.orderDetails")}
                </h2>

                <p className="text-sm text-gray-500 mt-1">
                  {selectedOrder.orderNumber || selectedOrder.id}
                </p>
              </div>

              <button
                onClick={closeOrderDetails}
                disabled={submittingPayment}
                className="p-2 rounded-lg hover:bg-gray-100 text-gray-500"
              >
                <X size={21} />
              </button>
            </div>

            <div className="p-6 space-y-6">

              {/* SUCCESS MESSAGE */}
              {paymentSuccess && (
                <div className="flex items-start gap-3 p-4 rounded-lg bg-green-50 text-green-700">
                  <CheckCircle size={20} className="shrink-0" />
                  <p className="text-sm">{paymentSuccess}</p>
                </div>
              )}

              {/* CUSTOMER AND ORDER INFORMATION */}
              <div>
                <h3 className="font-semibold text-gray-800 mb-3">
                  {t("customerMyOrders.customerOrderInformation")}
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">

                  <div className="p-4 bg-gray-50 rounded-lg">
                    <div className="flex items-center gap-2 text-gray-500 mb-2">
                      <User size={17} />
                      <span className="text-sm">
                        {t("customerMyOrders.customerName")}
                      </span>
                    </div>

                    <p className="font-semibold text-gray-800">
                      {selectedOrder.customerName || "-"}
                    </p>

                    <p className="text-sm text-gray-500 mt-1">
                      {t("customerMyOrders.customerCode")}: {selectedOrder.customerCode || "-"}
                    </p>

                    <p className="text-sm text-gray-500">
                      {t("customerMyOrders.shop")}: {selectedOrder.shopName || "-"}
                    </p>
                  </div>

                  <div className="p-4 bg-gray-50 rounded-lg">
                    <div className="flex items-center gap-2 text-gray-500 mb-2">
                      <Calendar size={17} />
                      <span className="text-sm">
                        {t("customerMyOrders.orderDate")}
                      </span>
                    </div>

                    <p className="font-semibold text-gray-800">
                      {formatDate(selectedOrder.createdAt)}
                    </p>
                  </div>

                  <div className="p-4 bg-gray-50 rounded-lg">
                    <p className="text-sm text-gray-500 mb-2">
                      {t("customerMyOrders.orderStatus")}
                    </p>

                    <span
                      className={`inline-block px-3 py-1 rounded-full text-xs font-medium ${getStatusStyle(
                        getDisplayOrderStatus(selectedOrder)
                      )}`}
                    >
                      {getDisplayOrderStatus(selectedOrder)}
                    </span>
                  </div>

                  <div className="p-4 bg-gray-50 rounded-lg">
                    <div className="flex items-center gap-2 text-gray-500 mb-2">
                      <CreditCard size={17} />
                      <span className="text-sm">
                        {t("customerMyOrders.paymentStatus")}
                      </span>
                    </div>

                    <p className="font-semibold text-gray-800">
                      {isCancelled(selectedOrder)
                        ? t("customerMyOrders.cancelled")
                        : isRejected(selectedOrder)
                          ? t("customerMyOrders.rejected")
                          : isExpired(selectedOrder)
                            ? t("customerMyOrders.expired")
                            : isPaymentVerified(selectedOrder)
                              ? t("customerMyOrders.paymentVerified")
                              : selectedOrder.paymentStatus || t("customerMyOrders.pending")}
                    </p>
                  </div>

                </div>
              </div>

              {/* COUNTDOWN */}
              {shouldShowCountdown(selectedOrder) && (
                <div className="p-4 bg-orange-50 border border-orange-200 rounded-lg">
                  <p className="text-sm font-medium text-orange-800 mb-2">
                    {t("customerMyOrders.paymentTimeRemaining")}
                  </p>

                  <p className="text-2xl font-bold text-orange-600 tabular-nums">
                    {formatCountdown(
                      getRemainingTime(selectedOrder.paymentDeadline)
                    )}
                  </p>

                  <p className="text-xs text-orange-700 mt-2">
                    {t("customerMyOrders.paymentDeadline")}:{" "}
                    {formatDate(selectedOrder.paymentDeadline)}
                  </p>
                </div>
              )}

              {/* ORDERED ITEMS */}
              <div>
                <div className="flex items-center gap-2 mb-3">
                  <ShoppingCart size={19} className="text-gray-600" />

                  <h3 className="font-semibold text-gray-800">
                    {t("customerMyOrders.orderedItems")}
                  </h3>
                </div>

                <div className="overflow-x-auto border rounded-lg">
                  <table className="w-full text-sm">
                    <thead className="bg-gray-50 text-gray-600">
                      <tr>
                        <th className="px-4 py-3 text-left">
                          {t("customerMyOrders.itemCode")}
                        </th>
                        <th className="px-4 py-3 text-left">
                          {t("customerMyOrders.itemName")}
                        </th>
                        <th className="px-4 py-3 text-right">
                          {t("customerMyOrders.quantity")}
                        </th>
                        <th className="px-4 py-3 text-right">
                          {t("customerMyOrders.unitPrice")}
                        </th>
                        <th className="px-4 py-3 text-right">
                          {t("customerMyOrders.total")}
                        </th>
                      </tr>
                    </thead>

                    <tbody className="divide-y">
                      {(selectedOrder.items || []).map((item, index) => (
                        <tr key={item.itemId || index}>
                          <td className="px-4 py-3">
                            {item.itemCode || "-"}
                          </td>

                          <td className="px-4 py-3">
                            <p className="font-medium text-gray-800">
                              {item.itemName || "-"}
                            </p>
                          </td>

                          <td className="px-4 py-3 text-right">
                            {item.quantity || 0}
                          </td>

                          <td className="px-4 py-3 text-right">
                            {formatPrice(item.sellingPrice)}
                          </td>

                          <td className="px-4 py-3 text-right font-medium">
                            {formatPrice(item.totalPrice)}
                          </td>
                        </tr>
                      ))}
                    </tbody>

                    <tfoot className="bg-gray-50">
                      <tr>
                        <td
                          colSpan="4"
                          className="px-4 py-4 text-right font-semibold"
                        >
                          {t("customerMyOrders.grandTotal")}
                        </td>

                        <td className="px-4 py-4 text-right font-bold text-blue-700">
                          {formatPrice(selectedOrder.totalAmount)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>

              {/* PAYMENT INFORMATION */}
              <div className="border-t pt-4 space-y-2 text-sm">
                <h3 className="font-semibold text-gray-800 mb-3">
                  {t("customerMyOrders.paymentInformation")}
                </h3>

                <p>
                  <span className="text-gray-500">
                    {t("customerMyOrders.paymentSubmitted")}:
                  </span>{" "}
                  <span className="font-medium">
                    {selectedOrder.paymentSubmitted
                      ? t("customerMyOrders.yes")
                      : t("customerMyOrders.no")}
                  </span>
                </p>

                <p>
                  <span className="text-gray-500">
                    {t("customerMyOrders.paymentVerifiedLabel")}:
                  </span>{" "}
                  <span className="font-medium">
                    {isPaymentVerified(selectedOrder)
                      ? t("customerMyOrders.yes")
                      : t("customerMyOrders.no")}
                  </span>
                </p>

                <p>
                  <span className="text-gray-500">
                    {t("customerMyOrders.issued")}:
                  </span>{" "}
                  <span className="font-medium">
                    {selectedOrder.issued
                      ? t("customerMyOrders.yes")
                      : t("customerMyOrders.no")}
                  </span>
                </p>

                <p>
                  <span className="text-gray-500">
                    {t("customerMyOrders.warehouseStatus")}:
                  </span>{" "}
                  <span className="font-medium">
                    {selectedOrder.warehouseStatus || t("customerMyOrders.pending")}
                  </span>
                </p>
              </div>

              {/* PAYMENT FORM BUTTON */}
              {!showPaymentForm && canSubmitPayment(selectedOrder) && (
                <div className="border-t pt-5">
                  <button
                    onClick={() => {
                      setPaymentForm(initialPaymentForm());
                      setPaymentError("");
                      setShowPaymentForm(true);
                    }}
                    className="flex items-center justify-center gap-2 w-full sm:w-auto px-5 py-3 rounded-lg bg-blue-600 text-white hover:bg-blue-700 font-medium"
                  >
                    <CreditCard size={19} />
                    {t("customerMyOrders.submitBankPaymentDetails")}
                  </button>
                </div>
              )}

              {/* PAYMENT FORM */}
              {showPaymentForm && (
                <div className="border border-blue-200 rounded-xl overflow-hidden">

                  <div className="bg-blue-50 px-5 py-4">
                    <div className="flex items-center gap-2">
                      <CreditCard size={21} className="text-blue-700" />

                      <h3 className="font-bold text-blue-900">
                        {t("customerMyOrders.bankDepositDetails")}
                      </h3>
                    </div>

                    <p className="text-sm text-blue-700 mt-1">
                      {t("customerMyOrders.bankDepositDescription")}
                    </p>
                  </div>

                  <form
                    onSubmit={submitPaymentDetails}
                    className="p-5 space-y-5"
                  >
                    {paymentError && (
                      <div className="flex items-start gap-2 p-3 bg-red-50 text-red-700 rounded-lg">
                        <AlertCircle size={19} className="shrink-0" />
                        <p className="text-sm">{paymentError}</p>
                      </div>
                    )}

                    {/* ORDER SUMMARY */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">

                      <div className="p-3 rounded-lg bg-gray-50">
                        <label className="text-xs text-gray-500">
                          {t("customerMyOrders.orderNumber")}
                        </label>

                        <p className="font-semibold text-gray-800">
                          {selectedOrder.orderNumber || selectedOrder.id}
                        </p>
                      </div>

                      <div className="p-3 rounded-lg bg-gray-50">
                        <label className="text-xs text-gray-500">
                          {t("customerMyOrders.customerName")}
                        </label>

                        <p className="font-semibold text-gray-800">
                          {selectedOrder.customerName || "-"}
                        </p>
                      </div>

                      <div className="p-3 rounded-lg bg-gray-50">
                        <label className="text-xs text-gray-500">
                          {t("customerMyOrders.orderTotal")}
                        </label>

                        <p className="font-semibold text-blue-700">
                          {formatPrice(selectedOrder.totalAmount)}
                        </p>
                      </div>

                      <div className="p-3 rounded-lg bg-gray-50">
                        <label className="text-xs text-gray-500">
                          {t("customerMyOrders.orderDate")}
                        </label>

                        <p className="font-semibold text-gray-800">
                          {formatDate(selectedOrder.createdAt)}
                        </p>
                      </div>

                    </div>

                    {/* DEPOSITED AMOUNT */}
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-1">
                        {t("customerMyOrders.depositedAmount")}
                      </label>

                      <input
                        type="number"
                        min="0.01"
                        step="0.01"
                        required
                        value={paymentForm.depositedAmount}
                        onChange={(e) =>
                          updatePaymentField("depositedAmount", e.target.value)
                        }
                        placeholder={t("customerMyOrders.enterDepositedAmount")}
                        className="w-full px-3 py-2.5 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>

                    {/* DEPOSIT DATE AND TIME */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">

                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1">
                          {t("customerMyOrders.depositDate")}
                        </label>

                        <input
                          type="date"
                          required
                          value={paymentForm.depositDate}
                          onChange={(e) =>
                            updatePaymentField("depositDate", e.target.value)
                          }
                          className="w-full px-3 py-2.5 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-blue-500"
                        />
                      </div>

                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1">
                          {t("customerMyOrders.depositTime")}
                        </label>

                        <input
                          type="time"
                          required
                          value={paymentForm.depositTime}
                          onChange={(e) =>
                            updatePaymentField("depositTime", e.target.value)
                          }
                          className="w-full px-3 py-2.5 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-blue-500"
                        />
                      </div>

                    </div>

                    {/* BANK DETAILS */}
                    <div className="border-t pt-4">
                      <div className="flex items-center gap-2 mb-4">
                        <Building2 size={19} className="text-gray-600" />

                        <h4 className="font-semibold text-gray-800">
                          {t("customerMyOrders.bankInformation")}
                        </h4>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">

                        <div>
                          <label className="block text-sm font-medium text-gray-700 mb-1">
                            {t("customerMyOrders.bankName")}
                          </label>

                          <input
                            type="text"
                            required
                            value={paymentForm.bankName}
                            onChange={(e) =>
                              updatePaymentField("bankName", e.target.value)
                            }
                            placeholder={t("customerMyOrders.enterBankName")}
                            className="w-full px-3 py-2.5 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-blue-500"
                          />
                        </div>

                        <div>
                          <label className="block text-sm font-medium text-gray-700 mb-1">
                            {t("customerMyOrders.bankBranch")}
                          </label>

                          <input
                            type="text"
                            required
                            value={paymentForm.bankBranch}
                            onChange={(e) =>
                              updatePaymentField("bankBranch", e.target.value)
                            }
                            placeholder={t("customerMyOrders.enterBranch")}
                            className="w-full px-3 py-2.5 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-blue-500"
                          />
                        </div>

                      </div>
                    </div>

                    {/* TRANSACTION DETAILS */}
                    <div className="border-t pt-4">
                      <div className="flex items-center gap-2 mb-4">
                        <FileText size={19} className="text-gray-600" />

                        <h4 className="font-semibold text-gray-800">
                          {t("customerMyOrders.transactionInformation")}
                        </h4>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">

                        <div>
                          <label className="block text-sm font-medium text-gray-700 mb-1">
                            {t("customerMyOrders.transactionReference")}
                          </label>

                          <input
                            type="text"
                            required
                            value={paymentForm.referenceNumber}
                            onChange={(e) =>
                              updatePaymentField("referenceNumber", e.target.value)
                            }
                            placeholder={t("customerMyOrders.enterTransactionReference")}
                            className="w-full px-3 py-2.5 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-blue-500"
                          />
                        </div>

                        <div>
                          <label className="block text-sm font-medium text-gray-700 mb-1">
                            {t("customerMyOrders.depositedBy")}
                          </label>

                          <input
                            type="text"
                            required
                            value={paymentForm.depositedBy}
                            onChange={(e) =>
                              updatePaymentField("depositedBy", e.target.value)
                            }
                            placeholder={t("customerMyOrders.enterDepositorName")}
                            className="w-full px-3 py-2.5 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-blue-500"
                          />
                        </div>

                      </div>
                    </div>

                    {/* NOTES */}
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-1">
                        {t("customerMyOrders.additionalNotes")}
                      </label>

                      <textarea
                        rows="3"
                        value={paymentForm.notes}
                        onChange={(e) =>
                          updatePaymentField("notes", e.target.value)
                        }
                        placeholder={t("customerMyOrders.enterAdditionalInformation")}
                        className="w-full px-3 py-2.5 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-blue-500 resize-y"
                      />
                    </div>

                    {/* FORM BUTTONS */}
                    <div className="flex flex-col-reverse sm:flex-row justify-end gap-3 border-t pt-4">

                      <button
                        type="button"
                        disabled={submittingPayment}
                        onClick={() => {
                          setShowPaymentForm(false);
                          setPaymentError("");
                        }}
                        className="px-5 py-2.5 rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                      >
                        {t("customerMyOrders.cancel")}
                      </button>

                      <button
                        type="submit"
                        disabled={submittingPayment}
                        className="flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
                      >
                        {submittingPayment ? (
                          <>
                            <RefreshCw size={17} className="animate-spin" />
                            {t("customerMyOrders.submitting")}
                          </>
                        ) : (
                          <>
                            <Send size={17} />
                            {t("customerMyOrders.submitPaymentDetails")}
                          </>
                        )}
                      </button>

                    </div>
                  </form>
                </div>
              )}

              {/* UNAVAILABLE PAYMENT NOTICE */}
              {!canSubmitPayment(selectedOrder) && (
                <div className="p-4 bg-gray-50 border rounded-lg text-sm text-gray-600">
                  {isCancelled(selectedOrder)
                    ? t("customerMyOrders.cancelledNotice")
                    : isRejected(selectedOrder)
                      ? t("customerMyOrders.rejectedNotice")
                      : isPaymentVerified(selectedOrder)
                        ? t("customerMyOrders.verifiedNotice")
                        : selectedOrder.issued
                          ? t("customerMyOrders.issuedNotice")
                          : isExpired(selectedOrder)
                            ? t("customerMyOrders.expiredNotice")
                            : t("customerMyOrders.unavailableNotice")}
                </div>
              )}

            </div>

            {/* MODAL FOOTER */}
            <div className="border-t px-6 py-4 flex justify-end">
              <button
                onClick={closeOrderDetails}
                disabled={submittingPayment}
                className="px-5 py-2 rounded-lg bg-gray-800 text-white hover:bg-gray-700 disabled:opacity-50"
              >
                {t("customerMyOrders.close")}
              </button>
            </div>

          </div>
        </div>
      )}

    </div>
  );
};

export default CustomerMyOrders;
