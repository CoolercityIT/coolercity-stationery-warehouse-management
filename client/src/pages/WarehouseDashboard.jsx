
import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Package,
  PackageCheck,
  PackageMinus,
  AlertTriangle,
  XCircle,
  RefreshCw,
  ArrowDownCircle,
  ArrowUpCircle,
  Activity,
} from "lucide-react";
import api from "../services/api";

const WarehouseDashboard = () => {
  const { t, i18n } = useTranslation();

  const [items, setItems] = useState([]);
  const [receipts, setReceipts] = useState([]);
  const [issues, setIssues] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // ======================================================
  // DATE HELPERS
  // ======================================================

  function getDateMilliseconds(value) {
    if (!value) return 0;

    if (typeof value.toMillis === "function") {
      return value.toMillis();
    }

    if (typeof value.toDate === "function") {
      return value.toDate().getTime();
    }

    if (value instanceof Date) {
      return value.getTime();
    }

    if (typeof value === "object") {
      if (typeof value._seconds === "number") {
        return value._seconds * 1000;
      }

      if (typeof value.seconds === "number") {
        return value.seconds * 1000;
      }
    }

    const date = new Date(value).getTime();

    return Number.isNaN(date) ? 0 : date;
  }

  const formatDate = (value) => {
    const milliseconds = getDateMilliseconds(value);

    if (!milliseconds) return "-";

    const date = new Date(milliseconds);

    const locale = i18n.language?.startsWith("zh")
      ? "zh-CN"
      : "en-GB";

    return date.toLocaleDateString(locale);
  };

  // ======================================================
  // FETCH DASHBOARD DATA
  // ======================================================

  const fetchDashboardData = async () => {
    try {
      setLoading(true);
      setError("");

      const [itemsRes, receiptsRes, ordersRes] =
        await Promise.all([
          api.get("/api/warehouse/items"),
          api.get("/api/warehouse/receiving"),
          api.get("/api/customer/orders"),
        ]);

      const getArray = (response, key) => {
        const data = response?.data;

        if (Array.isArray(data)) return data;

        if (Array.isArray(data?.[key])) {
          return data[key];
        }

        if (Array.isArray(data?.data?.[key])) {
          return data.data[key];
        }

        return [];
      };

      const warehouseItems = getArray(itemsRes, "items");
      const warehouseReceipts = getArray(receiptsRes, "receipts");
      const customerOrders = getArray(ordersRes, "orders");

      const issuedOrders = customerOrders
        .filter((order) => order.issued === true)
        .map((order) => ({
          ...order,
          issueDate: order.issuedAt || order.updatedAt,
          activityType: "Issuing",
        }));

      setItems(warehouseItems);
      setReceipts(warehouseReceipts);
      setIssues(issuedOrders);
    } catch (err) {
      console.error("Warehouse dashboard error:", err);

      setError(
        err.response?.data?.message ||
          t("warehouseDashboard.loadError")
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDashboardData();
  }, []);

  // ======================================================
  // ACTIVE INVENTORY ITEMS
  // ======================================================

  const activeItems = items.filter(
    (item) =>
      item.isActive !== false &&
      item.isDeleted !== true
  );

  // ======================================================
  // STOCK STATUS
  // ======================================================

  const getStockStatus = (item) => {
    const stock = Number(item.currentStock || 0);
    const reorder = Number(item.reorderLevel || 0);

    if (stock <= 0) return "Out of Stock";

    if (stock <= reorder) {
      return "Reorder Level Reached";
    }

    if (stock <= reorder + 2) {
      return "Low Stock";
    }

    return "In Stock";
  };

  const translateStockStatus = (status) => {
    const statusKeys = {
      "In Stock": "inStock",
      "Low Stock": "lowStock",
      "Reorder Level Reached": "reorderLevelReached",
      "Out of Stock": "outOfStock",
    };

    return statusKeys[status]
      ? t(`warehouseDashboard.${statusKeys[status]}`)
      : status;
  };

  // ======================================================
  // INVENTORY SUMMARY
  // ======================================================

  const stockCounts = {
    total: activeItems.length,

    inStock: activeItems.filter(
      (item) => getStockStatus(item) === "In Stock"
    ).length,

    lowStock: activeItems.filter(
      (item) => getStockStatus(item) === "Low Stock"
    ).length,

    reorder: activeItems.filter(
      (item) =>
        getStockStatus(item) === "Reorder Level Reached"
    ).length,

    outOfStock: activeItems.filter(
      (item) => getStockStatus(item) === "Out of Stock"
    ).length,
  };

  // ======================================================
  // STOCK CALCULATIONS
  // ======================================================

  const totalOpeningStock = activeItems.reduce(
    (sum, item) =>
      sum + Number(item.openingStock || 0),
    0
  );

  const totalReceived = activeItems.reduce(
    (sum, item) =>
      sum +
      Number(item.totalStockIn ?? item.receivedIn ?? 0),
    0
  );

  const totalIssued = activeItems.reduce(
    (sum, item) =>
      sum + Number(item.totalStockOut || 0),
    0
  );

  const currentStock = activeItems.reduce(
    (sum, item) =>
      sum + Number(item.currentStock || 0),
    0
  );

  // ======================================================
  // RECENT WAREHOUSE ACTIVITIES
  // ======================================================

  const recentActivities = [
    ...receipts.map((record) => ({
      ...record,
      activityType: "Receiving",
      activityDate: record.receiptDate || record.createdAt,
      activityNumber:
        record.receiptNumber ||
        record.purchaseOrderNumber ||
        record.id,
    })),

    ...issues.map((record) => ({
      ...record,
      activityType: "Issuing",
      activityDate: record.issuedAt || record.issueDate,
      activityNumber:
        record.orderNumber ||
        record.issueNumber ||
        record.id,
    })),
  ]
    .sort(
      (a, b) =>
        getDateMilliseconds(b.activityDate) -
        getDateMilliseconds(a.activityDate)
    )
    .slice(0, 8);

  // ======================================================
  // SUMMARY CARDS
  // ======================================================

  const summaryCards = [
    {
      title: t("warehouseDashboard.totalItems"),
      value: stockCounts.total,
      icon: Package,
      color: "bg-blue-100 text-blue-600",
    },
    {
      title: t("warehouseDashboard.inStock"),
      value: stockCounts.inStock,
      icon: PackageCheck,
      color: "bg-green-100 text-green-600",
    },
    {
      title: t("warehouseDashboard.lowStock"),
      value: stockCounts.lowStock,
      icon: AlertTriangle,
      color: "bg-yellow-100 text-yellow-600",
    },
    {
      title: t("warehouseDashboard.reorderLevelReached"),
      value: stockCounts.reorder,
      icon: PackageMinus,
      color: "bg-orange-100 text-orange-600",
    },
    {
      title: t("warehouseDashboard.outOfStock"),
      value: stockCounts.outOfStock,
      icon: XCircle,
      color: "bg-red-100 text-red-600",
    },
  ];

  // ======================================================
  // STOCK OVERVIEW CARDS
  // ======================================================

  const stockCards = [
    {
      title: t("warehouseDashboard.openingStock"),
      value: totalOpeningStock,
      icon: Package,
    },
    {
      title: t("warehouseDashboard.stockReceived"),
      value: totalReceived,
      icon: ArrowDownCircle,
    },
    {
      title: t("warehouseDashboard.stockIssued"),
      value: totalIssued,
      icon: ArrowUpCircle,
    },
    {
      title: t("warehouseDashboard.currentStock"),
      value: currentStock,
      icon: Activity,
    },
  ];

  // ======================================================
  // INVENTORY STATUS CHART
  // ======================================================

  const inventoryChartData = [
    {
      label: t("warehouseDashboard.inStock"),
      value: stockCounts.inStock,
      color: "#16a34a",
    },
    {
      label: t("warehouseDashboard.lowStock"),
      value: stockCounts.lowStock,
      color: "#eab308",
    },
    {
      label: t("warehouseDashboard.reorderLevelReached"),
      value: stockCounts.reorder,
      color: "#f97316",
    },
    {
      label: t("warehouseDashboard.outOfStock"),
      value: stockCounts.outOfStock,
      color: "#dc2626",
    },
  ];

  const totalStatusItems = inventoryChartData.reduce(
    (sum, item) => sum + item.value,
    0
  );

  let chartOffset = 0;

  const inventoryGradient = inventoryChartData.map((item) => {
    const percentage =
      totalStatusItems > 0
        ? (item.value / totalStatusItems) * 100
        : 0;

    const start = chartOffset;
    chartOffset += percentage;

    return `${item.color} ${start}% ${chartOffset}%`;
  });

  // ======================================================
  // STOCK MOVEMENT CHART
  // ======================================================

  const stockMovementData = [
    {
      label: t("warehouseDashboard.openingStock"),
      value: totalOpeningStock,
      color: "#6366f1",
    },
    {
      label: t("warehouseDashboard.stockReceived"),
      value: totalReceived,
      color: "#16a34a",
    },
    {
      label: t("warehouseDashboard.stockIssued"),
      value: totalIssued,
      color: "#f97316",
    },
    {
      label: t("warehouseDashboard.currentStock"),
      value: currentStock,
      color: "#0ea5e9",
    },
  ];

  const maxStockValue = Math.max(
    ...stockMovementData.map((item) => item.value),
    1
  );

  // ======================================================
  // TOP SIX STOCK ITEMS
  // ======================================================

  const topStockItems = [...activeItems]
    .sort(
      (a, b) =>
        Number(b.currentStock || 0) -
        Number(a.currentStock || 0)
    )
    .slice(0, 6);

  const maxItemStock = Math.max(
    ...topStockItems.map((item) =>
      Number(item.currentStock || 0)
    ),
    1
  );

  // ======================================================
  // LOADING SCREEN
  // ======================================================

  if (loading) {
    return (
      <div className="flex min-h-[400px] items-center justify-center">
        <RefreshCw
          className="mr-2 animate-spin"
          size={22}
        />
        <span>{t("warehouseDashboard.loading")}</span>
      </div>
    );
  }

  // ======================================================
  // DASHBOARD UI
  // ======================================================

  return (
    <div className="min-h-screen bg-slate-50 p-4 md:p-8">

      {/* HEADER */}
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div></div>

        <button
          onClick={fetchDashboardData}
          className="flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-white transition hover:bg-blue-700"
        >
          <RefreshCw size={17} />
          {t("warehouseDashboard.refresh")}
        </button>
      </div>

      {/* ERROR MESSAGE */}
      {error && (
        <div className="mb-5 rounded-lg bg-red-50 p-4 text-red-700">
          {error}
        </div>
      )}

      {/* INVENTORY SUMMARY */}
      <section>
        <h2 className="mb-3 text-lg font-semibold text-gray-700">
          {t("warehouseDashboard.inventorySummary")}
        </h2>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
          {summaryCards.map((card) => {
            const Icon = card.icon;

            return (
              <div
                key={card.title}
                className="rounded-xl border border-gray-100 bg-white p-5 shadow-sm"
              >
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm text-gray-500">
                      {card.title}
                    </p>

                    <h3 className="mt-2 text-2xl font-bold text-gray-800">
                      {card.value.toLocaleString()}
                    </h3>
                  </div>

                  <div className={`rounded-lg p-3 ${card.color}`}>
                    <Icon size={23} />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* STOCK OVERVIEW */}
      <section>
        <h2 className="mb-5 mt-6 text-lg font-semibold text-gray-700">
          {t("warehouseDashboard.stockOverview")}
        </h2>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {stockCards.map((card) => {
            const Icon = card.icon;

            return (
              <div
                key={card.title}
                className="rounded-xl border border-gray-100 bg-white p-5 shadow-sm"
              >
                <div className="flex items-center gap-3">
                  <div className="rounded-lg bg-indigo-100 p-3 text-indigo-600">
                    <Icon size={23} />
                  </div>

                  <div>
                    <p className="text-sm text-gray-500">
                      {card.title}
                    </p>

                    <h3 className="text-xl font-bold text-gray-800">
                      {card.value.toLocaleString()}
                    </h3>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* WAREHOUSE ANALYTICS */}
      <section className="mt-8">
        <h2 className="mb-5 text-lg font-semibold text-gray-700">
          {t("warehouseDashboard.analytics")}
        </h2>

        <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">

          {/* INVENTORY STATUS DOUGHNUT CHART */}
          <div className="rounded-xl border border-gray-100 bg-white p-6 shadow-sm">
            <h3 className="mb-6 text-base font-semibold text-gray-800">
              {t("warehouseDashboard.inventoryStatusChart")}
            </h3>

            <div className="flex flex-col items-center justify-center gap-8 sm:flex-row">
              <div
                className="flex h-48 w-48 shrink-0 items-center justify-center rounded-full"
                style={{
                  background:
                    totalStatusItems > 0
                      ? `conic-gradient(${inventoryGradient.join(", ")})`
                      : "#e5e7eb",
                }}
              >
                <div className="flex h-28 w-28 flex-col items-center justify-center rounded-full bg-white">
                  <span className="text-3xl font-bold text-gray-800">
                    {totalStatusItems}
                  </span>

                  <span className="text-xs text-gray-500">
                    {t("warehouseDashboard.totalItems")}
                  </span>
                </div>
              </div>

              <div className="w-full space-y-4">
                {inventoryChartData.map((item) => (
                  <div
                    key={item.label}
                    className="flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className="h-3 w-3 rounded-full"
                        style={{
                          backgroundColor: item.color,
                        }}
                      />

                      <span className="text-sm text-gray-600">
                        {item.label}
                      </span>
                    </div>

                    <span className="text-sm font-semibold text-gray-800">
                      {item.value}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* STOCK OVERVIEW BAR CHART */}
          <div className="rounded-xl border border-gray-100 bg-white p-6 shadow-sm">
            <h3 className="mb-6 text-base font-semibold text-gray-800">
              {t("warehouseDashboard.stockMovementChart")}
            </h3>

            <div className="space-y-6">
              {stockMovementData.map((item) => (
                <div key={item.label}>
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-sm text-gray-600">
                      {item.label}
                    </span>

                    <span className="text-sm font-bold text-gray-800">
                      {item.value.toLocaleString()}
                    </span>
                  </div>

                  <div className="h-4 w-full overflow-hidden rounded-full bg-gray-100">
                    <div
                      className="h-full rounded-full transition-all duration-500"
                      style={{
                        width: `${
                          (item.value / maxStockValue) * 100
                        }%`,
                        backgroundColor: item.color,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* TOP STOCK ITEMS CHART */}
          <div className="rounded-xl border border-gray-100 bg-white p-6 shadow-sm xl:col-span-2">
            <h3 className="mb-6 text-base font-semibold text-gray-800">
              {t("warehouseDashboard.topStockItems")}
            </h3>

            {topStockItems.length === 0 ? (
              <p className="py-8 text-center text-gray-500">
                {t("warehouseDashboard.noStockItems")}
              </p>
            ) : (
              <div className="space-y-5">
                {topStockItems.map((item) => {
                  const stock = Number(item.currentStock || 0);

                  return (
                    <div key={item.id || item._id || item.name}>
                      <div className="mb-2 flex items-center justify-between gap-3">
                        <span className="truncate text-sm font-medium text-gray-700">
                          {item.name}
                        </span>

                        <span className="text-sm font-bold text-gray-800">
                          {stock.toLocaleString()}
                        </span>
                      </div>

                      <div className="h-3 w-full overflow-hidden rounded-full bg-gray-100">
                        <div
                          className="h-full rounded-full bg-indigo-500 transition-all duration-500"
                          style={{
                            width: `${
                              (stock / maxItemStock) * 100
                            }%`,
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* RECENT WAREHOUSE ACTIVITIES */}
          <div className="rounded-xl border border-gray-100 bg-white p-6 shadow-sm xl:col-span-2">
            <h3 className="mb-5 text-base font-semibold text-gray-800">
              {t("warehouseDashboard.recentActivities")}
            </h3>

            {recentActivities.length === 0 ? (
              <p className="py-8 text-center text-gray-500">
                {t("warehouseDashboard.noRecentActivities")}
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-gray-50 text-gray-600">
                    <tr>
                      <th className="p-3">
                        {t("warehouseDashboard.activity")}
                      </th>
                      <th className="p-3">
                        {t("warehouseDashboard.reference")}
                      </th>
                      <th className="p-3">
                        {t("warehouseDashboard.date")}
                      </th>
                      <th className="p-3">
                        {t("warehouseDashboard.customerSupplier")}
                      </th>
                    </tr>
                  </thead>

                  <tbody>
                    {recentActivities.map((activity, index) => {
                      const isReceiving =
                        activity.activityType === "Receiving";

                      return (
                        <tr
                          key={
                            activity.id ||
                            activity.orderNumber ||
                            activity.receiptNumber ||
                            index
                          }
                          className="border-t border-gray-100"
                        >
                          <td className="p-3">
                            <span
                              className={`inline-flex items-center gap-2 rounded-md px-2 py-1 ${
                                isReceiving
                                  ? "bg-green-50 text-green-700"
                                  : "bg-blue-50 text-blue-700"
                              }`}
                            >
                              {isReceiving ? (
                                <ArrowDownCircle size={15} />
                              ) : (
                                <ArrowUpCircle size={15} />
                              )}

                              {t(
                                isReceiving
                                  ? "warehouseDashboard.receiving"
                                  : "warehouseDashboard.issuing"
                              )}
                            </span>
                          </td>

                          <td className="p-3 font-medium text-gray-700">
                            {activity.activityNumber || "-"}
                          </td>

                          <td className="p-3 text-gray-600">
                            {formatDate(activity.activityDate)}
                          </td>

                          <td className="p-3 text-gray-600">
                            {activity.customerName ||
                              activity.supplierName ||
                              "-"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

        </div>
      </section>
    </div>
  );
};

export default WarehouseDashboard;
