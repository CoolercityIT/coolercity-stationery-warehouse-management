import React, { useEffect, useState, useCallback } from "react";
import { useTranslation } from "react-i18next";
import {
  CreditCard,
  RefreshCw,
  AlertCircle,
  Clock,
  CheckCircle,
  XCircle,
  Search,
} from "lucide-react";
import api from "../services/api";

const CustomerPayments = () => {
  const { t } = useTranslation();

  const [payments, setPayments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");

  const API_URL = "/api/customer/orders/payments";

  // FETCH PAYMENTS
  const fetchPayments = useCallback(async () => {
    try {
      setLoading(true);
      setError("");

      const response = await api.get(API_URL);
      const data = response.data;

      setPayments(
        Array.isArray(data?.payments) ? data.payments : []
      );
    } catch (err) {
      console.error("Customer payments loading error:", err);

      setError(
        err.response?.data?.message ||
          t("customerPayments.loadError")
      );
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    fetchPayments();
  }, [fetchPayments]);

  // PAYMENT STATUS
  const getStatus = (status) => {
    const value = String(status || "").toLowerCase();

    if (value === "verified") {
      return {
        label: t("customerPayments.verified"),
        style: "bg-green-100 text-green-700",
        icon: <CheckCircle size={15} />,
      };
    }

    if (value === "rejected") {
      return {
        label: t("customerPayments.rejected"),
        style: "bg-red-100 text-red-700",
        icon: <XCircle size={15} />,
      };
    }

    return {
      label:
        value === "pending_verification"
          ? t("customerPayments.pendingVerification")
          : value || t("customerPayments.pendingVerification"),
      style: "bg-yellow-100 text-yellow-700",
      icon: <Clock size={15} />,
    };
  };

  // DATE CONVERSION
  const convertDate = (date) => {
    if (!date) return null;

    if (typeof date.toDate === "function") {
      return date.toDate();
    }

    if (typeof date.toMillis === "function") {
      return new Date(date.toMillis());
    }

    if (typeof date === "object" && date._seconds) {
      return new Date(date._seconds * 1000);
    }

    if (typeof date === "object" && date.seconds) {
      return new Date(date.seconds * 1000);
    }

    if (typeof date === "number") {
      return new Date(date);
    }

    const value = new Date(date);

    return Number.isNaN(value.getTime()) ? null : value;
  };

  const formatDate = (date) => {
    const value = convertDate(date);

    if (!value) return "-";

    return value.toLocaleDateString("en-GB");
  };

  const formatSubmittedAt = (date) => {
    const value = convertDate(date);

    if (!value) return "-";

    return value.toLocaleString("en-GB", {
      dateStyle: "medium",
      timeStyle: "short",
    });
  };

  // AMOUNT FORMAT
  const formatAmount = (amount) =>
    `LKR ${Number(amount || 0).toLocaleString("en-LK", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;

  // SEARCH FILTER
  const filteredPayments = payments.filter((payment) => {
    const query = search.toLowerCase();

    return [
      payment.customerName,
      payment.orderNumber,
      payment.orderId,
      payment.referenceNumber,
      payment.bankName,
      payment.bankBranch,
      payment.depositedBy,
      payment.status,
      payment.rejectionReason,
    ].some((value) =>
      String(value || "").toLowerCase().includes(query)
    );
  });

  // PAYMENT SUMMARY
  const verifiedCount = payments.filter(
    (payment) => payment.status === "verified"
  ).length;

  const pendingCount = payments.filter(
    (payment) => payment.status === "pending_verification"
  ).length;

  const rejectedCount = payments.filter(
    (payment) => payment.status === "rejected"
  ).length;

  // RENDER
  return (
    <div className="p-4 md:p-6 space-y-6">

      {/* HEADER */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div />
        <button
          onClick={fetchPayments}
          disabled={loading}
          className="flex items-center justify-center gap-2 px-4 py-2 rounded-lg border border-gray-300 bg-white hover:bg-gray-50 disabled:opacity-50"
        >
          <RefreshCw
            size={17}
            className={loading ? "animate-spin" : ""}
          />
          {t("customerPayments.refresh")}
        </button>
      </div>

      {/* PAYMENT SUMMARY */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">

        <div className="bg-white rounded-xl border border-gray-200 p-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-gray-500">
                {t("customerPayments.totalPayments")}
              </p>

              <h2 className="text-2xl font-bold text-gray-800 mt-1">
                {payments.length}
              </h2>
            </div>

            <div className="p-3 bg-blue-50 text-blue-600 rounded-lg">
              <CreditCard size={22} />
            </div>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-gray-200 p-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-gray-500">
                {t("customerPayments.pendingVerification")}
              </p>

              <h2 className="text-2xl font-bold text-yellow-600 mt-1">
                {pendingCount}
              </h2>
            </div>

            <div className="p-3 bg-yellow-50 text-yellow-600 rounded-lg">
              <Clock size={22} />
            </div>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-gray-200 p-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-gray-500">
                {t("customerPayments.verifiedPayments")}
              </p>

              <h2 className="text-2xl font-bold text-green-600 mt-1">
                {verifiedCount}
              </h2>
            </div>

            <div className="p-3 bg-green-50 text-green-600 rounded-lg">
              <CheckCircle size={22} />
            </div>
          </div>
        </div>

      </div>

      {/* REJECTED PAYMENT NOTICE */}
      {rejectedCount > 0 && (
        <div className="flex items-start gap-3 p-4 rounded-lg bg-red-50 border border-red-200 text-red-700">
          <AlertCircle size={20} className="mt-0.5 shrink-0" />

          <div>
            <p className="font-semibold">
              {t("customerPayments.rejectedNotice", {
                count: rejectedCount,
              })}
            </p>

            <p className="text-sm mt-1">
              {t("customerPayments.rejectedDescription")}
            </p>
          </div>
        </div>
      )}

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
            placeholder={t("customerPayments.searchPlaceholder")}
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

      {/* PAYMENTS TABLE */}
      {loading ? (
        <div className="bg-white rounded-xl border p-10 text-center text-gray-500">
          {t("customerPayments.loading")}
        </div>
      ) : filteredPayments.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-10 text-center">
          <CreditCard
            size={42}
            className="mx-auto text-gray-300 mb-3"
          />

          <h3 className="font-semibold text-gray-700">
            {t("customerPayments.noPayments")}
          </h3>

          <p className="text-sm text-gray-500 mt-1">
            {t("customerPayments.noPaymentsDescription")}
          </p>
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-gray-50 text-gray-600">
              <tr>
                <th className="px-5 py-4">{t("customerPayments.customerName")}</th>
                <th className="px-5 py-4">{t("customerPayments.orderNumber")}</th>
                <th className="px-5 py-4">{t("customerPayments.depositDate")}</th>
                <th className="px-5 py-4">{t("customerPayments.depositTime")}</th>
                <th className="px-5 py-4">{t("customerPayments.depositedBy")}</th>
                <th className="px-5 py-4">{t("customerPayments.bank")}</th>
                <th className="px-5 py-4">{t("customerPayments.branch")}</th>
                <th className="px-5 py-4">{t("customerPayments.referenceNumber")}</th>
                <th className="px-5 py-4">{t("customerPayments.amount")}</th>
                <th className="px-5 py-4">{t("customerPayments.submittedAt")}</th>
                <th className="px-5 py-4">{t("customerPayments.status")}</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-gray-100">
              {filteredPayments.map((payment) => {
                const status = getStatus(payment.status);

                return (
                  <tr
                    key={payment.id}
                    className="hover:bg-gray-50"
                  >
                    <td className="px-5 py-4 text-gray-700 font-medium whitespace-nowrap">
                      {payment.customerName || "-"}
                    </td>

                    <td className="px-5 py-4 font-medium text-gray-800 whitespace-nowrap">
                      {payment.orderNumber || payment.orderId || "-"}
                    </td>

                    <td className="px-5 py-4 text-gray-600 whitespace-nowrap">
                      {formatDate(payment.depositDate)}
                    </td>

                    <td className="px-5 py-4 text-gray-600 whitespace-nowrap">
                      {payment.depositTime || "-"}
                    </td>

                    <td className="px-5 py-4 text-gray-600">
                      {payment.depositedBy || "-"}
                    </td>

                    <td className="px-5 py-4 text-gray-600">
                      {payment.bankName || "-"}
                    </td>

                    <td className="px-5 py-4 text-gray-600">
                      {payment.bankBranch || "-"}
                    </td>

                    <td className="px-5 py-4 text-gray-600">
                      {payment.referenceNumber || "-"}
                    </td>

                    <td className="px-5 py-4 text-gray-700 font-medium whitespace-nowrap">
                      {formatAmount(
                        payment.depositedAmount ?? payment.amount
                      )}
                    </td>

                    <td className="px-5 py-4 text-gray-600 whitespace-nowrap">
                      {formatSubmittedAt(payment.submittedAt)}
                    </td>

                    <td className="px-5 py-4">
                      <span
                        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium whitespace-nowrap ${status.style}`}
                      >
                        {status.icon}
                        {status.label}
                      </span>

                      {payment.status === "rejected" &&
                        payment.rejectionReason && (
                          <p className="text-xs text-red-600 mt-2 max-w-48">
                            {t("customerPayments.rejectionReason")}:{" "}
                            {payment.rejectionReason}
                          </p>
                        )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* RECORD COUNT */}
      {!loading && filteredPayments.length > 0 && (
        <p className="text-sm text-gray-500">
          {t("customerPayments.showingRecords", {
            count: filteredPayments.length,
          })}
        </p>
      )}
    </div>
  );
};

export default CustomerPayments;