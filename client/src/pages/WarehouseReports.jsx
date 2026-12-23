import React, { useState } from "react";
import {
  FileSpreadsheet,
  FileText,
  Printer,
  RefreshCw,
  Search,
  AlertTriangle,
  TrendingUp,
  Package,
  ShoppingCart,
  DollarSign,
  Eye,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import api from "../services/api";

const formatCurrency = (value) =>
  `Rs. ${Number(value || 0).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const formatDate = (value) => {
  if (!value) return "-";

  const date = value?.toDate ? value.toDate() : new Date(value);

  return Number.isNaN(date.getTime())
    ? "-"
    : date.toLocaleDateString();
};

const getToday = () => new Date().toISOString().slice(0, 10);

const getFirstDayOfMonth = () => {
  const date = new Date();
  return new Date(date.getFullYear(), date.getMonth(), 1)
    .toISOString()
    .slice(0, 10);
};

export default function WarehouseReports() {
  const { t } = useTranslation();

  const [startDate, setStartDate] = useState(getFirstDayOfMonth());
  const [endDate, setEndDate] = useState(getToday());
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [selectedCustomer, setSelectedCustomer] = useState(null);

  // GENERATE REPORT
  const generateReport = async () => {
    if (!startDate || !endDate) {
      setError(t("warehouseReports.selectBothDates"));
      return;
    }

    if (startDate > endDate) {
      setError(t("warehouseReports.invalidDateRange"));
      return;
    }

    try {
      setLoading(true);
      setError("");

      const response = await api.get("/warehouse/reports", {
        params: { startDate, endDate },
      });

      const data = response.data?.data || response.data;

      setReport(data);
      setSelectedCustomer(null);
    } catch (err) {
      console.error("Warehouse report error:", err);

      setError(
        err.response?.data?.message ||
          t("warehouseReports.generateError")
      );

      setReport(null);
    } finally {
      setLoading(false);
    }
  };

  // DOWNLOAD CSV
  const downloadCSV = (filename, headers, rows) => {
    const escapeCSV = (value) => {
      const text = String(value ?? "");
      return `"${text.replace(/"/g, '""')}"`;
    };

    const csv = [
      headers.map(escapeCSV).join(","),
      ...rows.map((row) => row.map(escapeCSV).join(",")),
    ].join("\n");

    const blob = new Blob(["\uFEFF" + csv], {
      type: "text/csv;charset=utf-8;",
    });

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = filename;
    link.click();

    URL.revokeObjectURL(url);
  };

  // CUSTOMER ITEM DETAILS CSV
  const exportCustomerCSV = () => {
    const rows = (report?.customerDetails || []).map((item) => [
      item.customerName,
      item.customerCode,
      item.orderNumber,
      formatDate(item.orderDate),
      item.itemCode,
      item.itemName,
      item.quantity,
      item.sellingPrice,
      item.totalAmount,
    ]);

    downloadCSV(
      "customer-item-details.csv",
      [
        t("warehouseReports.customerName"),
        t("warehouseReports.customerCode"),
        t("warehouseReports.orderNumber"),
        t("warehouseReports.orderDate"),
        t("warehouseReports.itemCode"),
        t("warehouseReports.itemName"),
        t("warehouseReports.quantity"),
        t("warehouseReports.sellingPrice"),
        t("warehouseReports.totalAmount"),
      ],
      rows
    );
  };

  // ITEM-WISE SUMMARY CSV
  const exportSummaryCSV = () => {
    const rows = (report?.itemSummary || []).map((item) => [
      item.itemCode,
      item.itemName,
      item.totalQuantitySold,
      item.totalSalesValue,
      item.purchaseUnitPrice,
      item.totalPurchaseCost,
      item.difference,
    ]);

    downloadCSV(
      "item-wise-summary.csv",
      [
        t("warehouseReports.itemCode"),
        t("warehouseReports.itemName"),
        t("warehouseReports.quantitySold"),
        t("warehouseReports.salesValue"),
        t("warehouseReports.purchaseUnitPrice"),
        t("warehouseReports.purchaseCost"),
        t("warehouseReports.difference"),
      ],
      rows
    );
  };

  // COMPANY PURCHASE CSV
  const exportPurchaseCSV = () => {
    const rows = (report?.purchaseDetails || []).map((item) => [
      item.receiptNumber,
      formatDate(item.receiptDate),
      item.supplierName,
      item.itemCode,
      item.itemName,
      item.quantityReceived,
      item.purchaseUnitPrice,
      item.totalPurchaseCost,
    ]);

    downloadCSV(
      "company-purchase-details.csv",
      [
        t("warehouseReports.receiptNumber"),
        t("warehouseReports.receiptDate"),
        t("warehouseReports.supplier"),
        t("warehouseReports.itemCode"),
        t("warehouseReports.itemName"),
        t("warehouseReports.quantityReceived"),
        t("warehouseReports.purchaseUnitPrice"),
        t("warehouseReports.totalPurchaseCost"),
      ],
      rows
    );
  };

  // CUSTOMER-WISE TOTAL ORDER SUMMARY
  const customerOrderSummary = Object.values(
    (report?.customerDetails || []).reduce((acc, item) => {
      const customerKey =
        item.customerCode ||
        item.customerName ||
        "Unknown Customer";

      if (!acc[customerKey]) {
        acc[customerKey] = {
          customerName: item.customerName || "-",
          customerCode: item.customerCode || "-",
          orderNumbers: new Set(),
          totalOrderValue: 0,
        };
      }

      if (item.orderNumber) {
        acc[customerKey].orderNumbers.add(item.orderNumber);
      }

      acc[customerKey].totalOrderValue += Number(
        item.totalAmount || 0
      );

      return acc;
    }, {})
  ).map((customer) => ({
    ...customer,
    totalOrders: customer.orderNumbers.size,
  }));

  // CUSTOMER SUMMARY CSV
  const exportCustomerSummaryCSV = () => {
    const rows = customerOrderSummary.map((customer) => [
      customer.customerName,
      customer.customerCode,
      customer.totalOrders,
      customer.totalOrderValue,
    ]);

    downloadCSV(
      "customer-wise-order-summary.csv",
      [
        t("warehouseReports.customerName"),
        t("warehouseReports.customerCode"),
        t("warehouseReports.totalOrders"),
        t("warehouseReports.totalOrderValue"),
      ],
      rows
    );
  };

  // GRAND TOTAL CUSTOMER ORDER VALUE
  const grandTotalOrderValue = customerOrderSummary.reduce(
    (total, customer) => total + customer.totalOrderValue,
    0
  );

  // GET SELECTED CUSTOMER ITEM DETAILS
  const selectedCustomerDetails = selectedCustomer
    ? (report?.customerDetails || []).filter((item) => {
        const customerKey =
          item.customerCode ||
          item.customerName ||
          "Unknown Customer";

        const selectedKey =
          selectedCustomer.customerCode !== "-"
            ? selectedCustomer.customerCode
            : selectedCustomer.customerName;

        return customerKey === selectedKey;
      })
    : [];

  // PRINT REPORT
  const printReport = () => {
    window.print();
  };

  const totals = report?.totals || {};

  return (
    <div className="p-6 space-y-6 bg-gray-50 min-h-screen">
      <style>
        {`
          @media print {
            body {
              background: white !important;
            }

            .no-print {
              display: none !important;
            }

            .print-area {
              padding: 0 !important;
            }

            table {
              page-break-inside: auto;
            }

            tr {
              page-break-inside: avoid;
            }
          }
        `}
      </style>

      {/* HEADER */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-gray-800">
            {t("warehouseReports.title")}
          </h1>

          <p className="text-sm text-gray-500 mt-1">
            {t("warehouseReports.description")}
          </p>
        </div>

        <button
          type="button"
          onClick={printReport}
          disabled={!report}
          className="no-print flex items-center justify-center gap-2 px-4 py-2 bg-gray-800 text-white rounded-lg hover:bg-gray-700 disabled:opacity-50"
        >
          <Printer size={17} />
          {t("warehouseReports.printReport")}
        </button>
      </div>

      {/* DATE FILTER */}
      <div className="no-print bg-white rounded-xl shadow-sm border p-5">
        <h2 className="font-semibold text-gray-700 mb-4">
          {t("warehouseReports.selectPeriod")}
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-600 mb-1">
              {t("warehouseReports.startDate")}
            </label>

            <input
              type="date"
              value={startDate}
              max={endDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full border rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-600 mb-1">
              {t("warehouseReports.endDate")}
            </label>

            <input
              type="date"
              value={endDate}
              min={startDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="w-full border rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div className="flex items-end">
            <button
              type="button"
              onClick={generateReport}
              disabled={loading}
              className="w-full flex items-center justify-center gap-2 bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700 disabled:opacity-50"
            >
              {loading ? (
                <RefreshCw size={17} className="animate-spin" />
              ) : (
                <Search size={17} />
              )}

              {loading
                ? t("warehouseReports.generating")
                : t("warehouseReports.generateReport")}
            </button>
          </div>
        </div>

        {error && (
          <p className="mt-3 text-sm text-red-600">
            {error}
          </p>
        )}
      </div>

      {/* EMPTY STATE */}
      {!report && !loading && (
        <div className="bg-white rounded-xl border p-12 text-center text-gray-500">
          <FileText size={42} className="mx-auto mb-3 text-gray-400" />

          <p>
            {t("warehouseReports.emptyState")}
          </p>
        </div>
      )}

      {/* REPORT CONTENT */}
      {report && (
        <div className="print-area space-y-6">
          {/* REPORT HEADER */}
          <div className="flex flex-col md:flex-row md:justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold text-gray-800">
                {t("warehouseReports.reportTitle")}
              </h2>

              <p className="text-sm text-gray-500">
                {t("warehouseReports.reportPeriod")}: {startDate}{" "}
                {t("warehouseReports.to")} {endDate}
              </p>
            </div>
          </div>

          {/* SUMMARY CARDS */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <SummaryCard
              title={t("warehouseReports.customerOrders")}
              value={totals.totalCustomerOrders || 0}
              icon={<ShoppingCart size={22} />}
            />

            <SummaryCard
              title={t("warehouseReports.totalQuantitySold")}
              value={totals.totalQuantitySold || 0}
              icon={<Package size={22} />}
            />

            <SummaryCard
              title={t("warehouseReports.totalSalesValue")}
              value={formatCurrency(totals.totalSalesValue)}
              icon={<TrendingUp size={22} />}
            />

            <SummaryCard
              title={t("warehouseReports.purchaseExpenditure")}
              value={formatCurrency(totals.totalPurchaseCost)}
              icon={<DollarSign size={22} />}
            />
          </div>

          {/* MISSING PURCHASE PRICE WARNING */}
          {Number(totals.receiptsMissingPrice || 0) > 0 && (
            <div className="flex gap-3 p-4 bg-yellow-50 border border-yellow-200 rounded-lg text-yellow-800">
              <AlertTriangle size={22} className="shrink-0" />

              <div>
                <p className="font-semibold">
                  {t("warehouseReports.missingPurchasePrices")}
                </p>

                <p className="text-sm mt-1">
                  {t("warehouseReports.missingPurchasePricesDescription", {
                    count: totals.receiptsMissingPrice,
                  })}
                </p>
              </div>
            </div>
          )}

          {/* 1. CUSTOMER-WISE TOTAL ORDER SUMMARY */}
          <ReportSection
            title={`1. ${t("warehouseReports.customerOrderSummary")}`}
            exportLabel={t("warehouseReports.exportCSV")}
            onExport={exportCustomerSummaryCSV}
          >
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-gray-100 text-gray-600">
                  <tr>
                    <th className="p-3">
                      {t("warehouseReports.customerName")}
                    </th>

                    <th className="p-3">
                      {t("warehouseReports.customerCode")}
                    </th>

                    <th className="p-3 text-right">
                      {t("warehouseReports.totalOrders")}
                    </th>

                    <th className="p-3 text-right">
                      {t("warehouseReports.totalOrderValue")}
                    </th>

                    <th className="p-3 text-center">
                      {t("warehouseReports.breakdown")}
                    </th>
                  </tr>
                </thead>

                <tbody>
                  {customerOrderSummary.map((customer, index) => (
                    <tr
                      key={`${customer.customerCode}-${index}`}
                      className="border-b hover:bg-gray-50"
                    >
                      <td className="p-3 font-medium">
                        {customer.customerName}
                      </td>

                      <td className="p-3">
                        {customer.customerCode}
                      </td>

                      <td className="p-3 text-right">
                        {customer.totalOrders}
                      </td>

                      <td className="p-3 text-right font-semibold text-blue-700">
                        {formatCurrency(customer.totalOrderValue)}
                      </td>

                      <td className="p-3 text-center">
                        <button
                          type="button"
                          onClick={() => setSelectedCustomer(customer)}
                          title={t("warehouseReports.viewBreakdown")}
                          aria-label={t("warehouseReports.viewBreakdown")}
                          className="inline-flex items-center justify-center p-2 text-blue-600 hover:bg-blue-50 rounded-lg"
                        >
                          <Eye size={18} />
                        </button>
                      </td>
                    </tr>
                  ))}

                  {!customerOrderSummary.length && (
                    <tr>
                      <td
                        colSpan="5"
                        className="p-6 text-center text-gray-500"
                      >
                        {t("warehouseReports.noCustomerOrders")}
                      </td>
                    </tr>
                  )}
                </tbody>

                {customerOrderSummary.length > 0 && (
                  <tfoot className="bg-gray-50 font-bold">
                    <tr>
                      <td className="p-3" colSpan="3">
                        {t("warehouseReports.grandTotal")}
                      </td>

                      <td className="p-3 text-right text-blue-700">
                        {formatCurrency(grandTotalOrderValue)}
                      </td>

                      <td />
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </ReportSection>

          {/* 2. CUSTOMER ITEM DETAILS */}
          <ReportSection
            title={`2. ${t("warehouseReports.customerItemDetails")}`}
            exportLabel={t("warehouseReports.exportCSV")}
            onExport={exportCustomerCSV}
          >
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-gray-100 text-gray-600">
                  <tr>
                    <th className="p-3">
                      {t("warehouseReports.customer")}
                    </th>

                    <th className="p-3">
                      {t("warehouseReports.orderNumber")}
                    </th>

                    <th className="p-3">
                      {t("warehouseReports.orderDate")}
                    </th>

                    <th className="p-3">
                      {t("warehouseReports.itemCode")}
                    </th>

                    <th className="p-3">
                      {t("warehouseReports.itemName")}
                    </th>

                    <th className="p-3 text-right">
                      {t("warehouseReports.quantity")}
                    </th>

                    <th className="p-3 text-right">
                      {t("warehouseReports.sellingPrice")}
                    </th>

                    <th className="p-3 text-right">
                      {t("warehouseReports.total")}
                    </th>
                  </tr>
                </thead>

                <tbody>
                  {(report.customerDetails || []).map((item, index) => (
                    <tr
                      key={item.id || index}
                      className="border-b hover:bg-gray-50"
                    >
                      <td className="p-3">
                        <div className="font-medium">
                          {item.customerName || "-"}
                        </div>

                        <div className="text-xs text-gray-500">
                          {item.customerCode || ""}
                        </div>
                      </td>

                      <td className="p-3">
                        {item.orderNumber || "-"}
                      </td>

                      <td className="p-3">
                        {formatDate(item.orderDate)}
                      </td>

                      <td className="p-3">
                        {item.itemCode || "-"}
                      </td>

                      <td className="p-3">
                        {item.itemName || "-"}
                      </td>

                      <td className="p-3 text-right">
                        {item.quantity || 0}
                      </td>

                      <td className="p-3 text-right">
                        {formatCurrency(item.sellingPrice)}
                      </td>

                      <td className="p-3 text-right font-medium">
                        {formatCurrency(item.totalAmount)}
                      </td>
                    </tr>
                  ))}

                  {!report.customerDetails?.length && (
                    <tr>
                      <td
                        colSpan="8"
                        className="p-6 text-center text-gray-500"
                      >
                        {t("warehouseReports.noCustomerDetails")}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </ReportSection>

          {/* 3. ITEM-WISE SALES AND PURCHASE SUMMARY */}
          <ReportSection
            title={`3. ${t("warehouseReports.itemWiseSummary")}`}
            exportLabel={t("warehouseReports.exportCSV")}
            onExport={exportSummaryCSV}
          >
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-gray-100 text-gray-600">
                  <tr>
                    <th className="p-3">
                      {t("warehouseReports.itemCode")}
                    </th>

                    <th className="p-3">
                      {t("warehouseReports.itemName")}
                    </th>

                    <th className="p-3 text-right">
                      {t("warehouseReports.quantitySold")}
                    </th>

                    <th className="p-3 text-right">
                      {t("warehouseReports.salesValue")}
                    </th>

                    <th className="p-3 text-right">
                      {t("warehouseReports.purchaseUnitPrice")}
                    </th>

                    <th className="p-3 text-right">
                      {t("warehouseReports.purchaseCost")}
                    </th>

                    <th className="p-3 text-right">
                      {t("warehouseReports.difference")}
                    </th>
                  </tr>
                </thead>

                <tbody>
                  {(report.itemSummary || []).map((item, index) => (
                    <tr
                      key={item.id || index}
                      className="border-b hover:bg-gray-50"
                    >
                      <td className="p-3">
                        {item.itemCode || "-"}
                      </td>

                      <td className="p-3 font-medium">
                        {item.itemName || "-"}
                      </td>

                      <td className="p-3 text-right">
                        {item.totalQuantitySold || 0}
                      </td>

                      <td className="p-3 text-right">
                        {formatCurrency(item.totalSalesValue)}
                      </td>

                      <td className="p-3 text-right">
                        {item.purchaseUnitPrice == null
                          ? "-"
                          : formatCurrency(item.purchaseUnitPrice)}
                      </td>

                      <td className="p-3 text-right">
                        {formatCurrency(item.totalPurchaseCost)}
                      </td>

                      <td className="p-3 text-right font-semibold">
                        {item.difference == null
                          ? "-"
                          : formatCurrency(item.difference)}
                      </td>
                    </tr>
                  ))}

                  {!report.itemSummary?.length && (
                    <tr>
                      <td
                        colSpan="7"
                        className="p-6 text-center text-gray-500"
                      >
                        {t("warehouseReports.noItemSummary")}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </ReportSection>

          {/* 4. COMPANY PURCHASE DETAILS */}
          <ReportSection
            title={`4. ${t("warehouseReports.companyPurchaseDetails")}`}
            exportLabel={t("warehouseReports.exportCSV")}
            onExport={exportPurchaseCSV}
          >
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-gray-100 text-gray-600">
                  <tr>
                    <th className="p-3">
                      {t("warehouseReports.receiptNumber")}
                    </th>

                    <th className="p-3">
                      {t("warehouseReports.receiptDate")}
                    </th>

                    <th className="p-3">
                      {t("warehouseReports.supplier")}
                    </th>

                    <th className="p-3">
                      {t("warehouseReports.itemCode")}
                    </th>

                    <th className="p-3">
                      {t("warehouseReports.itemName")}
                    </th>

                    <th className="p-3 text-right">
                      {t("warehouseReports.quantityReceived")}
                    </th>

                    <th className="p-3 text-right">
                      {t("warehouseReports.purchaseUnitPrice")}
                    </th>

                    <th className="p-3 text-right">
                      {t("warehouseReports.totalPurchaseCost")}
                    </th>
                  </tr>
                </thead>

                <tbody>
                  {(report.purchaseDetails || []).map((item, index) => (
                    <tr
                      key={item.id || index}
                      className="border-b hover:bg-gray-50"
                    >
                      <td className="p-3">
                        {item.receiptNumber || "-"}
                      </td>

                      <td className="p-3">
                        {formatDate(item.receiptDate)}
                      </td>

                      <td className="p-3">
                        {item.supplierName || "-"}
                      </td>

                      <td className="p-3">
                        {item.itemCode || "-"}
                      </td>

                      <td className="p-3">
                        {item.itemName || "-"}
                      </td>

                      <td className="p-3 text-right">
                        {item.quantityReceived || 0}
                      </td>

                      <td className="p-3 text-right">
                        {item.purchaseUnitPrice == null
                          ? "-"
                          : formatCurrency(item.purchaseUnitPrice)}
                      </td>

                      <td className="p-3 text-right font-medium">
                        {item.totalPurchaseCost == null
                          ? "-"
                          : formatCurrency(item.totalPurchaseCost)}
                      </td>
                    </tr>
                  ))}

                  {!report.purchaseDetails?.length && (
                    <tr>
                      <td
                        colSpan="8"
                        className="p-6 text-center text-gray-500"
                      >
                        {t("warehouseReports.noPurchaseDetails")}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </ReportSection>

          {/* EXPORT AND PRINT BUTTONS */}
          <div className="no-print flex flex-wrap gap-3 justify-end">
            <button
              type="button"
              onClick={exportCustomerSummaryCSV}
              className="flex items-center gap-2 px-4 py-2 border rounded-lg bg-white hover:bg-gray-50"
            >
              <FileSpreadsheet size={17} />
              {t("warehouseReports.customerSummaryCSV")}
            </button>

            <button
              type="button"
              onClick={exportCustomerCSV}
              className="flex items-center gap-2 px-4 py-2 border rounded-lg bg-white hover:bg-gray-50"
            >
              <FileSpreadsheet size={17} />
              {t("warehouseReports.customerDetailsCSV")}
            </button>

            <button
              type="button"
              onClick={exportSummaryCSV}
              className="flex items-center gap-2 px-4 py-2 border rounded-lg bg-white hover:bg-gray-50"
            >
              <FileSpreadsheet size={17} />
              {t("warehouseReports.itemSummaryCSV")}
            </button>

            <button
              type="button"
              onClick={exportPurchaseCSV}
              className="flex items-center gap-2 px-4 py-2 border rounded-lg bg-white hover:bg-gray-50"
            >
              <FileSpreadsheet size={17} />
              {t("warehouseReports.purchaseCSV")}
            </button>

            <button
              type="button"
              onClick={printReport}
              className="flex items-center gap-2 px-4 py-2 bg-gray-800 text-white rounded-lg hover:bg-gray-700"
            >
              <Printer size={17} />
              {t("warehouseReports.printSavePDF")}
            </button>
          </div>
        </div>
      )}

      {/* CUSTOMER ORDER BREAKDOWN MODAL */}
      {selectedCustomer && (
        <div className="no-print fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-5xl max-h-[90vh] overflow-hidden flex flex-col">

            {/* MODAL HEADER */}
            <div className="flex items-center justify-between p-5 border-b">
              <div>
                <h2 className="text-lg font-bold text-gray-800">
                  {t("warehouseReports.customerOrderBreakdown")}
                </h2>

                <p className="text-sm text-gray-500 mt-1">
                  {selectedCustomer.customerName} (
                  {selectedCustomer.customerCode})
                </p>

                <p className="text-xs text-gray-500 mt-1">
                  {t("warehouseReports.reportPeriod")}: {startDate}{" "}
                  {t("warehouseReports.to")} {endDate}
                </p>
              </div>

              <button
                type="button"
                onClick={() => setSelectedCustomer(null)}
                className="p-2 rounded-lg hover:bg-gray-100 text-gray-500"
                aria-label={t("warehouseReports.close")}
              >
                <X size={20} />
              </button>
            </div>

            {/* CUSTOMER TOTALS */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-5 bg-gray-50">
              <div className="bg-white border rounded-lg p-4">
                <p className="text-sm text-gray-500">
                  {t("warehouseReports.totalOrders")}
                </p>

                <p className="text-xl font-bold text-gray-800 mt-1">
                  {selectedCustomer.totalOrders}
                </p>
              </div>

              <div className="bg-white border rounded-lg p-4">
                <p className="text-sm text-gray-500">
                  {t("warehouseReports.totalOrderValue")}
                </p>

                <p className="text-xl font-bold text-blue-700 mt-1">
                  {formatCurrency(selectedCustomer.totalOrderValue)}
                </p>
              </div>
            </div>

            {/* ITEM BREAKDOWN */}
            <div className="p-5 overflow-y-auto">
              <h3 className="font-semibold text-gray-700 mb-3">
                {t("warehouseReports.purchasedItemDetails")}
              </h3>

              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-gray-100 text-gray-600">
                    <tr>
                      <th className="p-3">
                        {t("warehouseReports.orderDate")}
                      </th>

                      <th className="p-3">
                        {t("warehouseReports.orderNumber")}
                      </th>

                      <th className="p-3">
                        {t("warehouseReports.itemCode")}
                      </th>

                      <th className="p-3">
                        {t("warehouseReports.itemName")}
                      </th>

                      <th className="p-3 text-right">
                        {t("warehouseReports.quantity")}
                      </th>

                      <th className="p-3 text-right">
                        {t("warehouseReports.unitPrice")}
                      </th>

                      <th className="p-3 text-right">
                        {t("warehouseReports.total")}
                      </th>
                    </tr>
                  </thead>

                  <tbody>
                    {selectedCustomerDetails.map((item, index) => (
                      <tr
                        key={item.id || index}
                        className="border-b hover:bg-gray-50"
                      >
                        <td className="p-3">
                          {formatDate(item.orderDate)}
                        </td>

                        <td className="p-3">
                          {item.orderNumber || "-"}
                        </td>

                        <td className="p-3">
                          {item.itemCode || "-"}
                        </td>

                        <td className="p-3 font-medium">
                          {item.itemName || "-"}
                        </td>

                        <td className="p-3 text-right">
                          {item.quantity || 0}
                        </td>

                        <td className="p-3 text-right">
                          {formatCurrency(item.sellingPrice)}
                        </td>

                        <td className="p-3 text-right font-semibold">
                          {formatCurrency(item.totalAmount)}
                        </td>
                      </tr>
                    ))}

                    {!selectedCustomerDetails.length && (
                      <tr>
                        <td
                          colSpan="7"
                          className="p-6 text-center text-gray-500"
                        >
                          {t("warehouseReports.noOrderDetails")}
                        </td>
                      </tr>
                    )}
                  </tbody>

                  {selectedCustomerDetails.length > 0 && (
                    <tfoot className="bg-gray-50 font-bold">
                      <tr>
                        <td colSpan="6" className="p-3 text-right">
                          {t("warehouseReports.customerTotal")}
                        </td>

                        <td className="p-3 text-right text-blue-700">
                          {formatCurrency(
                            selectedCustomerDetails.reduce(
                              (total, item) =>
                                total + Number(item.totalAmount || 0),
                              0
                            )
                          )}
                        </td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>

            {/* MODAL FOOTER */}
            <div className="flex justify-end p-4 border-t">
              <button
                type="button"
                onClick={() => setSelectedCustomer(null)}
                className="px-5 py-2 bg-gray-800 text-white rounded-lg hover:bg-gray-700"
              >
                {t("warehouseReports.close")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// SUMMARY CARD
function SummaryCard({ title, value, icon }) {
  return (
    <div className="bg-white border rounded-xl p-5 shadow-sm">
      <div className="flex items-center justify-between">
        <p className="text-sm text-gray-500">
          {title}
        </p>

        <div className="text-blue-600 bg-blue-50 p-2 rounded-lg">
          {icon}
        </div>
      </div>

      <p className="text-xl font-bold text-gray-800 mt-3">
        {value}
      </p>
    </div>
  );
}

// REPORT SECTION
function ReportSection({
  title,
  onExport,
  exportLabel,
  children,
}) {
  return (
    <section className="bg-white border rounded-xl shadow-sm overflow-hidden">
      <div className="flex items-center justify-between gap-3 p-4 border-b">
        <h2 className="font-semibold text-gray-800">
          {title}
        </h2>

        <button
          type="button"
          onClick={onExport}
          className="no-print flex items-center gap-2 text-sm px-3 py-2 border rounded-lg hover:bg-gray-50"
        >
          <FileSpreadsheet size={16} />
          {exportLabel}
        </button>
      </div>

      {children}
    </section>
  );
}