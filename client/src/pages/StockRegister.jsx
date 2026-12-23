
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  RefreshCw,
  Search,
  Package,
  ArrowDownToLine,
  ArrowUpFromLine,
  History,
  Wallet,
  TrendingUp,
  X,
} from "lucide-react";
import api from "../services/api";

function StockRegister() {
  const { t, i18n } = useTranslation();

  const [items, setItems] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [search, setSearch] = useState("");
  const [monthlySearch, setMonthlySearch] = useState("");
  const [transactionFilter, setTransactionFilter] = useState("All");

  const today = new Date();

  const todayString = [
    today.getFullYear(),
    String(today.getMonth() + 1).padStart(2, "0"),
    String(today.getDate()).padStart(2, "0"),
  ].join("-");

  const [selectedMonth, setSelectedMonth] = useState(
    todayString.slice(0, 7)
  );

  const [balanceFilterType, setBalanceFilterType] = useState("month");

  const [balanceMonth, setBalanceMonth] = useState(
    todayString.slice(0, 7)
  );

  const [balanceStartDate, setBalanceStartDate] = useState(
    `${today.getFullYear()}-01-01`
  );

  const [balanceEndDate, setBalanceEndDate] = useState(todayString);

  const itemsPerPage = 5;

  const [itemsPage, setItemsPage] = useState(1);
  const [transactionsPage, setTransactionsPage] = useState(1);

  // Convert Firestore Timestamp or date into JavaScript Date
  const toDate = (value) => {
    if (!value) return null;

    let parsed;

    if (value?.toDate) {
      parsed = value.toDate();
    } else if (
      typeof value === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(value)
    ) {
      const [year, month, day] = value.split("-").map(Number);
      parsed = new Date(year, month - 1, day);
    } else {
      parsed = new Date(value);
    }

    return Number.isNaN(parsed.getTime()) ? null : parsed;
  };

  // Fetch stock register data
  const fetchStockRegister = async () => {
    try {
      setLoading(true);
      setError("");

      const response = await api.get("/api/stock-register");

      setItems(response.data.items || []);
      setTransactions(response.data.transactions || []);
    } catch (err) {
      console.error("Stock register error:", err);

      setError(
        err.response?.data?.message ||
          t("stockRegister.errors.load")
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchStockRegister();
  }, []);

  useEffect(() => {
    setItemsPage(1);
    setTransactionsPage(1);
  }, [search]);

  useEffect(() => {
    setTransactionsPage(1);
  }, [transactionFilter]);

  useEffect(() => {
    setMonthlySearch("");
  }, [selectedMonth]);

  useEffect(() => {
    setItemsPage(1);
  }, [
    balanceFilterType,
    balanceMonth,
    balanceStartDate,
    balanceEndDate,
  ]);

  // Get selected inventory date range
  const balanceDateRange = useMemo(() => {
    let startDate;
    let endDate;

    if (balanceFilterType === "month") {
      if (!balanceMonth) return null;

      const [year, month] = balanceMonth.split("-").map(Number);

      if (!year || !month || month < 1 || month > 12) {
        return null;
      }

      startDate = new Date(year, month - 1, 1);
      endDate = new Date(year, month, 1);
    } else {
      if (!balanceStartDate || !balanceEndDate) return null;

      const [startYear, startMonth, startDay] =
        balanceStartDate.split("-").map(Number);

      const [endYear, endMonth, endDay] =
        balanceEndDate.split("-").map(Number);

      startDate = new Date(startYear, startMonth - 1, startDay);
      endDate = new Date(endYear, endMonth - 1, endDay);

      if (endDate < startDate) return null;

      // Include the selected To Date
      endDate.setDate(endDate.getDate() + 1);
    }

    return { startDate, endDate };
  }, [
    balanceFilterType,
    balanceMonth,
    balanceStartDate,
    balanceEndDate,
  ]);

  // Calculate opening, received, issued and closing stock
  const periodStockItems = useMemo(() => {
    if (!balanceDateRange) return [];

    const { startDate, endDate } = balanceDateRange;

    return items.map((item) => {
      let openingStock = Number(item.openingStock || 0);
      let receivedIn = 0;
      let issuedOut = 0;

      const itemTransactions = transactions.filter((transaction) => {
        return (
          transaction.itemId === item.id ||
          (!transaction.itemId &&
            transaction.itemName === item.name)
        );
      });

      itemTransactions.forEach((transaction) => {
        const transactionDate = toDate(
          transaction.transactionDate
        );

        if (!transactionDate) return;

        const quantity = Number(transaction.quantity || 0);

        if (quantity <= 0) return;

        // Transactions before selected period determine opening stock
        if (transactionDate < startDate) {
          if (transaction.transactionType === "IN") {
            openingStock += quantity;
          } else if (transaction.transactionType === "OUT") {
            openingStock -= quantity;
          }
        }

        // Transactions within selected period
        if (
          transactionDate >= startDate &&
          transactionDate < endDate
        ) {
          if (transaction.transactionType === "IN") {
            receivedIn += quantity;
          } else if (transaction.transactionType === "OUT") {
            issuedOut += quantity;
          }
        }
      });

      const balance = openingStock + receivedIn - issuedOut;

      return {
        ...item,
        openingStock,
        receivedIn,
        issuedOut,
        balance,
      };
    });
  }, [items, transactions, balanceDateRange]);

  // Filter inventory items
  const filteredItems = useMemo(() => {
    return periodStockItems.filter((item) =>
      item.name?.toLowerCase().includes(search.toLowerCase())
    );
  }, [periodStockItems, search]);

  // Filter stock transactions
  const filteredTransactions = useMemo(() => {
    return transactions.filter((transaction) => {
      const searchText = search.toLowerCase();

      const matchesSearch =
        transaction.itemName?.toLowerCase().includes(searchText) ||
        transaction.referenceNumber?.toLowerCase().includes(searchText) ||
        transaction.purchaseOrderNumber?.toLowerCase().includes(searchText);

      const matchesType =
        transactionFilter === "All" ||
        transaction.transactionType === transactionFilter;

      return matchesSearch && matchesType;
    });
  }, [transactions, search, transactionFilter]);

  // Inventory pagination
  const totalItemsPages = Math.max(
    1,
    Math.ceil(filteredItems.length / itemsPerPage)
  );

  const itemsStartIndex = (itemsPage - 1) * itemsPerPage;

  const currentItems = filteredItems.slice(
    itemsStartIndex,
    itemsStartIndex + itemsPerPage
  );

  // Transaction pagination
  const totalTransactionPages = Math.max(
    1,
    Math.ceil(filteredTransactions.length / itemsPerPage)
  );

  const transactionsStartIndex =
    (transactionsPage - 1) * itemsPerPage;

  const currentTransactions = filteredTransactions.slice(
    transactionsStartIndex,
    transactionsStartIndex + itemsPerPage
  );

  // Period summary calculations
  const totalItems = items.length;

  const totalOpeningStock = periodStockItems.reduce(
    (total, item) => total + Number(item.openingStock || 0),
    0
  );

  const totalReceived = periodStockItems.reduce(
    (total, item) => total + Number(item.receivedIn || 0),
    0
  );

  const totalIssued = periodStockItems.reduce(
    (total, item) => total + Number(item.issuedOut || 0),
    0
  );

  const totalBalance = periodStockItems.reduce(
    (total, item) => total + Number(item.balance || 0),
    0
  );

  // Currency formatting
  const formatCurrency = (amount) =>
    `Rs. ${Number(amount || 0).toLocaleString("en-LK", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;

  // Convert date to YYYY-MM
  const getMonth = (date) => {
    const parsed = toDate(date);

    if (!parsed) return "";

    const year = parsed.getFullYear();
    const month = String(parsed.getMonth() + 1).padStart(2, "0");

    return `${year}-${month}`;
  };

  // Monthly Purchase and Consumption Report
  const monthlyReport = useMemo(() => {
    const report = {};

    transactions.forEach((transaction) => {
      if (getMonth(transaction.transactionDate) !== selectedMonth) {
        return;
      }

      const item = items.find(
        (i) =>
          i.id === transaction.itemId ||
          (!transaction.itemId &&
            i.name === transaction.itemName)
      );

      const itemId =
        transaction.itemId || item?.id || transaction.itemName;

      if (!itemId) return;

      if (!report[itemId]) {
        report[itemId] = {
          itemName:
            transaction.itemName || item?.name || "Unknown",
          purchaseQuantity: 0,
          purchaseCost: 0,
          usedQuantity: 0,
          consumptionValue: 0,
        };
      }

      const quantity = Number(transaction.quantity || 0);

      const transactionUnitPrice = Number(
        transaction.unitPrice ??
          transaction.itemUnitPrice ??
          transaction.pricePerUnit ??
          0
      );

      const itemUnitPrice = Number(item?.unitPrice || 0);

      const unitPrice =
        transactionUnitPrice > 0
          ? transactionUnitPrice
          : itemUnitPrice;

      const savedTotalCost = Number(transaction.totalCost || 0);

      const transactionCost =
        savedTotalCost > 0
          ? savedTotalCost
          : quantity * unitPrice;

      if (transaction.transactionType === "IN") {
        report[itemId].purchaseQuantity += quantity;
        report[itemId].purchaseCost += transactionCost;
      }

      if (transaction.transactionType === "OUT") {
        report[itemId].usedQuantity += quantity;
        report[itemId].consumptionValue += transactionCost;
      }
    });

    const searchText = monthlySearch.trim().toLowerCase();

    const rows = Object.values(report)
      .filter((row) =>
        row.itemName.toLowerCase().includes(searchText)
      )
      .sort((a, b) =>
        a.itemName.localeCompare(b.itemName)
      );

    return {
      rows,
      totalPurchase: rows.reduce(
        (sum, row) => sum + row.purchaseCost,
        0
      ),
      totalConsumption: rows.reduce(
        (sum, row) => sum + row.consumptionValue,
        0
      ),
    };
  }, [transactions, items, selectedMonth, monthlySearch]);

  // Format date according to selected language
  const formatDate = (date) => {
    const parsedDate = toDate(date);

    if (!parsedDate) return "-";

    const locale = i18n.language?.startsWith("zh")
      ? "zh-CN"
      : "en-GB";

    return parsedDate.toLocaleDateString(locale);
  };

  // Reset balance filters
  const resetBalanceFilters = () => {
    const now = new Date();

    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const day = String(now.getDate()).padStart(2, "0");

    const currentDate = `${year}-${month}-${day}`;

    setBalanceFilterType("month");
    setBalanceMonth(`${year}-${month}`);
    setBalanceStartDate(`${year}-01-01`);
    setBalanceEndDate(currentDate);
    setItemsPage(1);
  };

  // Reusable pagination component
  const renderPagination = (
    currentPage,
    totalPages,
    totalRecords,
    startIndex,
    setPage
  ) => {
    const endIndex = Math.min(
      startIndex + itemsPerPage,
      totalRecords
    );

    return (
      <div className="flex flex-col gap-4 border-t border-gray-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-gray-500">
          {t("stockRegister.pagination.showing")}{" "}
          {totalRecords === 0 ? 0 : startIndex + 1}
          {" "}
          {t("stockRegister.pagination.to")}{" "}
          {endIndex}
          {" "}
          {t("stockRegister.pagination.of")} {totalRecords}{" "}
          {t("stockRegister.pagination.records")}
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setPage((page) => page - 1)}
            disabled={currentPage === 1}
            className="rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-600 hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {t("stockRegister.pagination.previous")}
          </button>

          {Array.from({ length: totalPages }, (_, index) => (
            <button
              type="button"
              key={index + 1}
              onClick={() => setPage(index + 1)}
              className={`rounded-lg px-3 py-2 text-sm font-medium ${
                currentPage === index + 1
                  ? "bg-blue-600 text-white"
                  : "border border-gray-200 text-gray-600 hover:bg-gray-100"
              }`}
            >
              {index + 1}
            </button>
          ))}

          <button
            type="button"
            onClick={() => setPage((page) => page + 1)}
            disabled={
              currentPage === totalPages || totalRecords === 0
            }
            className="rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-600 hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {t("stockRegister.pagination.next")}
          </button>
        </div>
      </div>
    );
  };

  // Summary cards
  const summaryCards = [
    {
      title: t("stockRegister.summary.totalItems"),
      value: totalItems,
      icon: Package,
      color: "bg-blue-100 text-blue-600",
    },
    {
      title: t("stockRegister.summary.openingStock"),
      value: totalOpeningStock,
      icon: Package,
      color: "bg-purple-100 text-purple-600",
    },
    {
      title: t("stockRegister.summary.totalReceived"),
      value: totalReceived,
      icon: ArrowDownToLine,
      color: "bg-green-100 text-green-600",
    },
    {
      title: t("stockRegister.summary.totalIssued"),
      value: totalIssued,
      icon: ArrowUpFromLine,
      color: "bg-orange-100 text-orange-600",
    },
    {
      title: t("stockRegister.summary.currentBalance"),
      value: totalBalance,
      icon: History,
      color: "bg-indigo-100 text-indigo-600",
    },
  ];

  return (
    <div className="space-y-6 p-6">
      {/* PAGE HEADER */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-xl font-bold text-gray-800">
            {t("stockRegister.title")}
          </h1>
          <p className="mt-1 text-sm text-gray-500">
            {t("stockRegister.description")}
          </p>
        </div>

        <button
          type="button"
          onClick={fetchStockRegister}
          disabled={loading}
          className="flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-white hover:bg-blue-700 disabled:opacity-50"
        >
          <RefreshCw size={17} />
          {t("stockRegister.actions.refresh")}
        </button>
      </div>

      {/* ERROR MESSAGE */}
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="rounded-lg bg-white p-10 text-center text-gray-500 shadow-sm">
          {t("stockRegister.loading")}
        </div>
      ) : (
        <>
          {/* SUMMARY CARDS */}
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

                      <h2 className="mt-2 text-2xl font-bold text-gray-800">
                        {card.value.toLocaleString()}
                      </h2>
                    </div>

                    <div className={`rounded-lg p-3 ${card.color}`}>
                      <Icon size={22} />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* MONTHLY STATIONERY EXPENDITURE REPORT */}
          <div className="space-y-5 rounded-xl border border-gray-100 bg-white p-5 shadow-sm">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div>
                <h2 className="text-lg font-semibold text-gray-800">
                  {t("stockRegister.monthly.title")}
                </h2>

                <p className="mt-1 text-sm text-gray-500">
                  {t("stockRegister.monthly.description")}
                </p>
              </div>

              <input
                type="month"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="rounded-lg border px-4 py-2 outline-none focus:border-blue-500"
              />
            </div>

            {/* EXPENDITURE SUMMARY */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-xl bg-green-50 p-5">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium text-green-700">
                    {t("stockRegister.monthly.purchaseExpenditure")}
                  </p>
                  <Wallet className="text-green-600" size={22} />
                </div>

                <h3 className="mt-2 text-2xl font-bold text-green-800">
                  {formatCurrency(monthlyReport.totalPurchase)}
                </h3>

                <p className="mt-1 text-xs text-green-600">
                  {t("stockRegister.monthly.purchaseDescription")}
                </p>
              </div>

              <div className="rounded-xl bg-orange-50 p-5">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium text-orange-700">
                    {t("stockRegister.monthly.consumptionValue")}
                  </p>
                  <TrendingUp className="text-orange-600" size={22} />
                </div>

                <h3 className="mt-2 text-2xl font-bold text-orange-800">
                  {formatCurrency(monthlyReport.totalConsumption)}
                </h3>

                <p className="mt-1 text-xs text-orange-600">
                  {t("stockRegister.monthly.consumptionDescription")}
                </p>
              </div>
            </div>

            {/* ITEM-WISE MONTHLY REPORT */}
            <div>
              <div className="mb-3 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                <h3 className="font-semibold text-gray-800">
                  {t("stockRegister.monthly.itemWiseTitle")}
                </h3>

                <div className="relative">
                  <Search
                    size={18}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
                  />

                  <input
                    type="text"
                    placeholder={t("stockRegister.monthly.searchPlaceholder")}
                    value={monthlySearch}
                    onChange={(e) => setMonthlySearch(e.target.value)}
                    className="w-full rounded-lg border py-2 pl-10 pr-10 text-sm outline-none focus:border-blue-500 sm:w-64"
                  />

                  {monthlySearch && (
                    <button
                      type="button"
                      onClick={() => setMonthlySearch("")}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700"
                      title={t("stockRegister.actions.clearSearch")}
                    >
                      <X size={16} />
                    </button>
                  )}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-gray-50 text-gray-600">
                    <tr>
                      <th className="px-4 py-3">
                        {t("stockRegister.monthly.table.itemName")}
                      </th>
                      <th className="px-4 py-3 text-right">
                        {t("stockRegister.monthly.table.purchaseQty")}
                      </th>
                      <th className="px-4 py-3 text-right">
                        {t("stockRegister.monthly.table.purchaseCost")}
                      </th>
                      <th className="px-4 py-3 text-right">
                        {t("stockRegister.monthly.table.usedQty")}
                      </th>
                      <th className="px-4 py-3 text-right">
                        {t("stockRegister.monthly.table.consumptionValue")}
                      </th>
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-gray-100">
                    {monthlyReport.rows.length > 0 ? (
                      monthlyReport.rows.map((row, index) => (
                        <tr key={index} className="hover:bg-gray-50">
                          <td className="px-4 py-3 font-medium text-gray-800">
                            {row.itemName}
                          </td>

                          <td className="px-4 py-3 text-right">
                            {row.purchaseQuantity.toLocaleString()}
                          </td>

                          <td className="px-4 py-3 text-right font-medium text-green-700">
                            {formatCurrency(row.purchaseCost)}
                          </td>

                          <td className="px-4 py-3 text-right">
                            {row.usedQuantity.toLocaleString()}
                          </td>

                          <td className="px-4 py-3 text-right font-medium text-orange-700">
                            {formatCurrency(row.consumptionValue)}
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td
                          colSpan="5"
                          className="px-4 py-8 text-center text-gray-500"
                        >
                          {monthlySearch
                            ? t("stockRegister.monthly.noMatchingItems")
                            : t("stockRegister.monthly.noTransactions")}
                        </td>
                      </tr>
                    )}
                  </tbody>

                  {monthlyReport.rows.length > 0 && (
                    <tfoot className="border-t-2 bg-gray-50 font-bold">
                      <tr>
                        <td className="px-4 py-3">
                          {t("stockRegister.monthly.total")}
                        </td>
                        <td></td>
                        <td className="px-4 py-3 text-right text-green-700">
                          {formatCurrency(monthlyReport.totalPurchase)}
                        </td>
                        <td></td>
                        <td className="px-4 py-3 text-right text-orange-700">
                          {formatCurrency(monthlyReport.totalConsumption)}
                        </td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>
          </div>

          {/* INVENTORY BALANCE TABLE */}
          <div className="overflow-hidden rounded-xl border border-gray-100 bg-white shadow-sm">
            <div className="space-y-4 border-b p-5">
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                <div>
                  <h2 className="text-lg font-semibold text-gray-800">
                    {t("stockRegister.items.title")}
                  </h2>

                  <p className="mt-1 text-sm text-gray-500">
                    {t("stockRegister.items.description")}
                  </p>
                </div>

                <div className="relative">
                  <Search
                    size={18}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
                  />

                  <input
                    type="text"
                    placeholder={t("stockRegister.items.searchPlaceholder")}
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="w-full rounded-lg border py-2 pl-10 pr-10 outline-none focus:border-blue-500 sm:w-64"
                  />

                  {search && (
                    <button
                      type="button"
                      onClick={() => setSearch("")}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700"
                      title={t("stockRegister.actions.clearSearch")}
                    >
                      <X size={16} />
                    </button>
                  )}
                </div>
              </div>

              {/* BALANCE DATE FILTER */}
              <div className="flex flex-col gap-3 rounded-lg bg-gray-50 p-4 md:flex-row md:items-end">
                <div className="w-full md:w-48">
                  <label className="mb-1 block text-sm font-medium text-gray-700">
                    {t("stockRegister.filters.filterType")}
                  </label>

                  <select
                    value={balanceFilterType}
                    onChange={(e) => setBalanceFilterType(e.target.value)}
                    className="w-full rounded-lg border bg-white px-3 py-2 outline-none focus:border-blue-500"
                  >
                    <option value="month">
                      {t("stockRegister.filters.monthYear")}
                    </option>
                    <option value="range">
                      {t("stockRegister.filters.customRange")}
                    </option>
                  </select>
                </div>

                {balanceFilterType === "month" ? (
                  <div className="w-full md:w-52">
                    <label className="mb-1 block text-sm font-medium text-gray-700">
                      {t("stockRegister.filters.selectMonth")}
                    </label>

                    <input
                      type="month"
                      value={balanceMonth}
                      onChange={(e) => setBalanceMonth(e.target.value)}
                      className="w-full rounded-lg border bg-white px-3 py-2 outline-none focus:border-blue-500"
                    />
                  </div>
                ) : (
                  <>
                    <div className="w-full md:w-48">
                      <label className="mb-1 block text-sm font-medium text-gray-700">
                        {t("stockRegister.filters.fromDate")}
                      </label>

                      <input
                        type="date"
                        value={balanceStartDate}
                        max={balanceEndDate}
                        onChange={(e) => setBalanceStartDate(e.target.value)}
                        className="w-full rounded-lg border bg-white px-3 py-2 outline-none focus:border-blue-500"
                      />
                    </div>

                    <div className="w-full md:w-48">
                      <label className="mb-1 block text-sm font-medium text-gray-700">
                        {t("stockRegister.filters.toDate")}
                      </label>

                      <input
                        type="date"
                        value={balanceEndDate}
                        min={balanceStartDate}
                        onChange={(e) => setBalanceEndDate(e.target.value)}
                        className="w-full rounded-lg border bg-white px-3 py-2 outline-none focus:border-blue-500"
                      />
                    </div>
                  </>
                )}

                <button
                  type="button"
                  onClick={resetBalanceFilters}
                  className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm text-gray-700 hover:bg-gray-100"
                >
                  {t("stockRegister.filters.reset")}
                </button>
              </div>

              {!balanceDateRange && (
                <p className="text-sm text-red-600">
                  {t("stockRegister.filters.invalidRange")}
                </p>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-gray-50 text-gray-600">
                  <tr>
                    <th className="px-5 py-3">
                      {t("stockRegister.items.table.itemName")}
                    </th>

                    <th className="px-5 py-3 text-right">
                      {t("stockRegister.items.table.openingStock")}
                    </th>

                    <th className="px-5 py-3 text-right">
                      {t("stockRegister.items.table.received")}
                    </th>

                    <th className="px-5 py-3 text-right">
                      {t("stockRegister.items.table.issued")}
                    </th>

                    <th className="px-5 py-3 text-right">
                      {t("stockRegister.items.table.closingBalance")}
                    </th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-gray-100">
                  {currentItems.length > 0 ? (
                    currentItems.map((item) => (
                      <tr key={item.id} className="hover:bg-gray-50">
                        <td className="px-5 py-3 font-medium text-gray-800">
                          {item.name}
                        </td>

                        <td className="px-5 py-3 text-right">
                          {item.openingStock.toLocaleString()}
                        </td>

                        <td className="px-5 py-3 text-right text-green-700">
                          {item.receivedIn.toLocaleString()}
                        </td>

                        <td className="px-5 py-3 text-right text-orange-700">
                          {item.issuedOut.toLocaleString()}
                        </td>

                        <td className="px-5 py-3 text-right font-bold text-gray-800">
                          {item.balance.toLocaleString()}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td
                        colSpan="5"
                        className="px-5 py-8 text-center text-gray-500"
                      >
                        {t("stockRegister.items.noItems")}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {renderPagination(
              itemsPage,
              totalItemsPages,
              filteredItems.length,
              itemsStartIndex,
              setItemsPage
            )}
          </div>

          {/* STOCK TRANSACTION HISTORY */}
          <div className="overflow-hidden rounded-xl border border-gray-100 bg-white shadow-sm">
            <div className="flex flex-col justify-between gap-3 border-b p-5 sm:flex-row sm:items-center">
              <div>
                <h2 className="text-lg font-semibold text-gray-800">
                  {t("stockRegister.transactions.title")}
                </h2>

                <p className="mt-1 text-sm text-gray-500">
                  {t("stockRegister.transactions.description")}
                </p>
              </div>

              <select
                value={transactionFilter}
                onChange={(e) => setTransactionFilter(e.target.value)}
                className="rounded-lg border px-3 py-2 outline-none focus:border-blue-500"
              >
                <option value="All">
                  {t("stockRegister.transactions.filters.all")}
                </option>

                <option value="IN">
                  {t("stockRegister.transactions.filters.in")}
                </option>

                <option value="OUT">
                  {t("stockRegister.transactions.filters.out")}
                </option>
              </select>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-gray-50 text-gray-600">
                  <tr>
                    <th className="px-5 py-3">
                      {t("stockRegister.transactions.table.date")}
                    </th>

                    <th className="px-5 py-3">
                      {t("stockRegister.transactions.table.itemName")}
                    </th>

                    <th className="px-5 py-3">
                      {t("stockRegister.transactions.table.type")}
                    </th>

                    <th className="px-5 py-3 text-right">
                      {t("stockRegister.transactions.table.quantity")}
                    </th>

                    <th className="px-5 py-3">
                      {t("stockRegister.transactions.table.reference")}
                    </th>

                    <th className="px-5 py-3 text-right">
                      {t("stockRegister.transactions.table.balanceAfter")}
                    </th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-gray-100">
                  {currentTransactions.length > 0 ? (
                    currentTransactions.map((transaction) => (
                      <tr
                        key={transaction.id}
                        className="hover:bg-gray-50"
                      >
                        <td className="whitespace-nowrap px-5 py-3 text-gray-600">
                          {formatDate(transaction.transactionDate)}
                        </td>

                        <td className="px-5 py-3 font-medium text-gray-800">
                          {transaction.itemName}
                        </td>

                        <td className="px-5 py-3">
                          <span
                            className={`rounded-full px-3 py-1 text-xs font-semibold ${
                              transaction.transactionType === "IN"
                                ? "bg-green-100 text-green-700"
                                : "bg-orange-100 text-orange-700"
                            }`}
                          >
                            {transaction.transactionType === "IN"
                              ? t("stockRegister.transactions.types.in")
                              : t("stockRegister.transactions.types.out")}
                          </span>
                        </td>

                        <td className="px-5 py-3 text-right font-medium">
                          {transaction.quantity}
                        </td>

                        <td className="px-5 py-3 text-gray-600">
                          {transaction.purchaseOrderNumber ||
                            transaction.referenceNumber ||
                            "-"}
                        </td>

                        <td className="px-5 py-3 text-right font-semibold">
                          {transaction.balanceAfter ?? "-"}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td
                        colSpan="6"
                        className="px-5 py-8 text-center text-gray-500"
                      >
                        {t("stockRegister.transactions.noTransactions")}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {renderPagination(
              transactionsPage,
              totalTransactionPages,
              filteredTransactions.length,
              transactionsStartIndex,
              setTransactionsPage
            )}
          </div>
        </>
      )}
    </div>
  );
}

export default StockRegister;
