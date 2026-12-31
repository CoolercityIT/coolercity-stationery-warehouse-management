
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  Search,
  Package,
  RefreshCw,
  ShoppingCart,
  AlertCircle,
  X,
  Boxes,
} from "lucide-react";
import api from "../services/api";

export default function CustomerMaterials() {
  const navigate = useNavigate();
  const { t } = useTranslation();

  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");

  // Use shared currentStock only.
  // Do not subtract reservedStock here.
  const getStock = (item) => {
    const stock = Number(item.currentStock ?? 0);

    return Number.isFinite(stock) ? Math.max(0, stock) : 0;
  };

  // Get selling price.
  const getSellingPrice = (item) => {
    const price = Number(item.sellingPrice ?? 0);

    return Number.isFinite(price) ? Math.max(0, price) : 0;
  };

  // Fetch customer-orderable materials.
  const fetchItems = useCallback(async (showRefresh = false) => {
    try {
      setError("");

      if (showRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }

      const response = await api.get("/api/warehouse/items");

      const allItems = Array.isArray(response.data?.items)
        ? response.data.items
        : [];

      // Backend already filters inactive and deleted items
      // before returning customer-facing warehouse records.
      // Therefore, do not check item.isActive here.
      const availableItems = allItems.filter((item) => {
        const availableStock = getStock(item);

        return (
          Boolean(item.id) &&
          item.isDeleted !== true &&
          availableStock > 0
        );
      });

      setItems(availableItems);
    } catch (err) {
      console.error("Customer materials loading error:", err);

      setError(
        err.response?.data?.message ||
          t("customerMaterials.loadError")
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [t]);

  useEffect(() => {
    fetchItems();
  }, [fetchItems]);

  // Search materials by name or item code.
  const filteredItems = useMemo(() => {
    const searchText = search.trim().toLowerCase();

    if (!searchText) return items;

    return items.filter((item) => {
      const itemName = String(item.name || "").toLowerCase();
      const itemCode = String(item.itemCode || "").toLowerCase();

      return (
        itemName.includes(searchText) ||
        itemCode.includes(searchText)
      );
    });
  }, [items, search]);

  // Navigate to customer order creation page.
  const handleOrder = (item) => {
    if (getStock(item) <= 0) {
      setError(t("customerMaterials.outOfStockError"));
      return;
    }

    navigate(
      `/customer/orders/new?itemId=${encodeURIComponent(item.id)}`
    );
  };

  return (
    <div className="min-h-screen bg-slate-50 p-4 md:p-8">
      <div className="mx-auto max-w-7xl">

        {/* Page Header */}
        <div className="mb-7">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-blue-100">
              <Boxes size={25} className="text-blue-600" />
            </div>

            <div>
              <h1 className="text-2xl font-bold text-slate-800">
                {t("customerMaterials.title")}
              </h1>

              <p className="mt-1 text-sm text-slate-500">
                {t("customerMaterials.subtitle")}
              </p>
            </div>
          </div>
        </div>

        {/* Search and Refresh */}
        <div className="mb-6 flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search
              size={19}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
            />

            <input
              type="text"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={t("customerMaterials.searchPlaceholder")}
              className="w-full rounded-lg border border-slate-200 bg-white py-3 pl-10 pr-4 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            />
          </div>

          <button
            type="button"
            onClick={() => fetchItems(true)}
            disabled={loading || refreshing}
            className="flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-5 py-3 font-medium text-slate-600 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RefreshCw
              size={17}
              className={refreshing ? "animate-spin" : ""}
            />

            {refreshing
              ? t("customerMaterials.refreshing")
              : t("customerMaterials.refresh")}
          </button>
        </div>

        {/* Error Message */}
        {error && (
          <div className="mb-5 flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            <AlertCircle size={19} className="mt-0.5 shrink-0" />

            <span className="flex-1">{error}</span>

            <button
              type="button"
              onClick={() => setError("")}
              className="shrink-0 rounded p-1 hover:bg-red-100"
              aria-label={t("customerMaterials.closeError")}
            >
              <X size={17} />
            </button>
          </div>
        )}

        {/* Loading */}
        {loading ? (
          <div className="rounded-xl border border-slate-200 bg-white py-16 text-center">
            <RefreshCw
              size={30}
              className="mx-auto animate-spin text-blue-500"
            />

            <p className="mt-3 text-sm text-slate-500">
              {t("customerMaterials.loading")}
            </p>
          </div>
        ) : filteredItems.length === 0 ? (

          /* Empty State */
          <div className="rounded-xl border border-slate-200 bg-white py-16 text-center">
            <Package
              size={45}
              className="mx-auto mb-3 text-slate-300"
            />

            <h3 className="font-semibold text-slate-700">
              {t("customerMaterials.noMaterials")}
            </h3>

            <p className="mt-2 text-sm text-slate-500">
              {items.length === 0
                ? t("customerMaterials.noAvailableMaterials")
                : t("customerMaterials.noSearchResults")}
            </p>

            {items.length === 0 && (
              <button
                type="button"
                onClick={() => fetchItems(true)}
                disabled={refreshing}
                className="mt-5 inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                <RefreshCw size={16} />
                {t("customerMaterials.refreshMaterials")}
              </button>
            )}
          </div>
        ) : (

          /* Materials Grid */
          <div className="grid grid-cols-1 items-stretch gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {filteredItems.map((item) => {
              const availableStock = getStock(item);
              const sellingPrice = getSellingPrice(item);

              return (
                <div
                  key={item.id}
                  className="flex h-full flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm transition duration-200 hover:-translate-y-1 hover:shadow-md"
                >
                  {/* Item Icon */}
                  <div className="flex h-36 shrink-0 items-center justify-center bg-slate-100">
                    <Package
                      size={55}
                      className="text-slate-300"
                    />
                  </div>

                  {/* Item Details */}
                  <div className="flex flex-1 flex-col p-5">

                    {/* Item Name */}
                    <h3 className="min-h-[56px] break-words text-lg font-bold leading-6 text-slate-800">
                      {item.name || t("customerMaterials.unnamedItem")}
                    </h3>

                    {/* Item Code */}
                    {item.itemCode && (
                      <p className="mb-4 text-xs text-slate-400">
                        {t("customerMaterials.itemCode")}: {item.itemCode}
                      </p>
                    )}

                    {/* Available Stock */}
                    <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
                      <span className="text-sm text-slate-500">
                        {t("customerMaterials.availableQuantity")}
                      </span>

                      <span className="font-semibold text-slate-800">
                        {availableStock.toLocaleString("en-LK")}{" "}
                        {item.unit || ""}
                      </span>
                    </div>

                    {/* Stock Availability */}
                    <div className="mt-3">
                      <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700">
                        {t("customerMaterials.inStock")}
                      </span>
                    </div>

                    {/* Selling Price */}
                    <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
                      <span className="text-sm text-slate-500">
                        {t("customerMaterials.sellingPrice")}
                      </span>

                      <span className="text-lg font-bold text-blue-600">
                        LKR{" "}
                        {sellingPrice.toLocaleString("en-LK", {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                      </span>
                    </div>

                    {/* Order Button */}
                    <button
                      type="button"
                      onClick={() => handleOrder(item)}
                      disabled={availableStock <= 0}
                      className="mt-auto flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300"
                    >
                      <ShoppingCart size={17} />
                      {t("customerMaterials.orderThisItem")}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Result Count */}
        {!loading && filteredItems.length > 0 && (
          <p className="mt-5 text-sm text-slate-500">
            {t("customerMaterials.showingResults", {
              filtered: filteredItems.length,
              total: items.length,
            })}
          </p>
        )}
      </div>
    </div>
  );
}
