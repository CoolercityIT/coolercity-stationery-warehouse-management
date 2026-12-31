
import React, { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  ShoppingCart,
  Package,
  RefreshCw,
  AlertCircle,
  CheckCircle,
  User,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import api from "../services/api";

const ADMIN_ROLES = ["admin", "superAdmin"];

const CustomerNewOrder = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { t } = useTranslation();
  const { userRole, userData } = useAuth();

  const isAdmin = ADMIN_ROLES.includes(userRole);

  const [items, setItems] = useState([]);
  const [customers, setCustomers] = useState([]);

  const [selectedItem, setSelectedItem] = useState(
    searchParams.get("itemId") || ""
  );

  const [selectedCustomer, setSelectedCustomer] = useState("");
  const [quantity, setQuantity] = useState(1);

  const [loading, setLoading] = useState(true);
  const [customersLoading, setCustomersLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  // Load warehouse materials.
  const fetchItems = async () => {
    try {
      setLoading(true);
      setError("");

      const response = await api.get("/api/warehouse/items");
      const data = response.data;

      const itemList = Array.isArray(data)
        ? data
        : Array.isArray(data?.items)
          ? data.items
          : [];

      // Backend already filters inactive and deleted items
      // for customers. Do not filter using isActive here,
      // because that field is intentionally not returned.
      const activeItems = itemList.filter((item) => {
        if (!item.id || item.isDeleted === true) return false;

        const stock = Number(item.currentStock ?? 0);

        return Number.isFinite(stock) && stock > 0;
      });

      setItems(activeItems);

      const requestedItemId = searchParams.get("itemId");

      if (
        requestedItemId &&
        activeItems.some((item) => item.id === requestedItemId)
      ) {
        setSelectedItem(requestedItemId);
      } else if (
        selectedItem &&
        !activeItems.some((item) => item.id === selectedItem)
      ) {
        setSelectedItem("");
      }
    } catch (err) {
      console.error("Loading customer materials failed:", err);

      setError(
        err.response?.data?.message ||
          t("customerNewOrder.loadMaterialsError")
      );
    } finally {
      setLoading(false);
    }
  };

  // Admin needs to select a customer.
  const fetchCustomers = async () => {
    if (!isAdmin) return;

    try {
      setCustomersLoading(true);

      const response = await api.get("/api/customers");
      const data = response.data;

      const customerList = Array.isArray(data)
        ? data
        : Array.isArray(data?.customers)
          ? data.customers
          : [];

      const activeCustomers = customerList.filter(
        (customer) =>
          customer.isActive === true &&
          customer.isDeleted !== true
      );

      setCustomers(activeCustomers);
    } catch (err) {
      console.error("Loading customers failed:", err);

      setError(
        err.response?.data?.message ||
          t("customerNewOrder.loadCustomersError")
      );
    } finally {
      setCustomersLoading(false);
    }
  };

  useEffect(() => {
    fetchItems();
    fetchCustomers();
  }, [userRole]);

  const selectedMaterial = useMemo(
    () => items.find((item) => item.id === selectedItem),
    [items, selectedItem]
  );

  const selectedCustomerData = useMemo(
    () =>
      customers.find(
        (customer) => customer.id === selectedCustomer
      ),
    [customers, selectedCustomer]
  );

  // Available stock calculation.
  const currentStock = Number(
    selectedMaterial?.currentStock ?? 0
  );

  // The customer-facing API does not return reservedStock.
  // Stock is reserved only after warehouse approval.
  const reservedStock = Number(
    selectedMaterial?.reservedStock ?? 0
  );

  const availableQuantity = Math.max(
    0,
    currentStock - reservedStock
  );

  const sellingPrice = Number(
    selectedMaterial?.sellingPrice ?? 0
  );

  const totalAmount = sellingPrice * Number(quantity || 0);

  const formatPrice = (amount) =>
    `LKR ${Number(amount || 0).toLocaleString("en-LK", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;

  const handleSubmit = async (e) => {
    e.preventDefault();

    setError("");
    setSuccess("");

    if (isAdmin && !selectedCustomer) {
      setError(t("customerNewOrder.selectCustomerError"));
      return;
    }

    if (!isAdmin && !userData?.customerId) {
      setError(t("customerNewOrder.missingCustomerAccount"));
      return;
    }

    if (!selectedMaterial) {
      setError(t("customerNewOrder.selectMaterialError"));
      return;
    }

    if (
      !Number.isInteger(Number(quantity)) ||
      Number(quantity) <= 0
    ) {
      setError(t("customerNewOrder.invalidQuantityError"));
      return;
    }

    if (Number(quantity) > availableQuantity) {
      setError(t("customerNewOrder.exceedsStockError"));
      return;
    }

    try {
      setSubmitting(true);

      const orderPayload = {
        items: [
          {
            itemId: selectedMaterial.id,
            quantity: Number(quantity),
          },
        ],
      };

      if (isAdmin) {
        orderPayload.customerId = selectedCustomer;
      }

      const response = await api.post(
        "/api/customer/orders",
        orderPayload
      );

      if (response.data?.success === false) {
        throw new Error(
          response.data.message ||
            t("customerNewOrder.createOrderError")
        );
      }

      setSuccess(
        t("customerNewOrder.orderSuccess", {
          orderNumber: response.data?.order?.orderNumber || "",
        })
      );

      setTimeout(() => {
        navigate("/customer/orders");
      }, 1200);
    } catch (err) {
      console.error("Customer order submission failed:", err);

      setError(
        err.response?.data?.message ||
          err.message ||
          t("customerNewOrder.submitError")
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="w-full min-h-full px-4 py-6 md:px-8 md:py-8">
      <div className="w-full max-w-3xl mx-auto space-y-5">

        {error && (
          <div className="flex gap-3 rounded-lg bg-red-50 p-4 text-red-700">
            <AlertCircle size={20} className="shrink-0" />
            <p className="text-sm">{error}</p>
          </div>
        )}

        {success && (
          <div className="flex gap-3 rounded-lg bg-green-50 p-4 text-green-700">
            <CheckCircle size={20} className="shrink-0" />
            <p className="text-sm">{success}</p>
          </div>
        )}

        <div className="w-full bg-white border border-gray-200 rounded-xl shadow-sm p-5 md:p-8">

          <div className="flex items-center gap-3 mb-6">
            <div className="p-3 bg-blue-50 text-blue-600 rounded-lg">
              <ShoppingCart size={24} />
            </div>

            <div>
              <h2 className="text-xl font-semibold text-gray-800">
                {t("customerNewOrder.title")}
              </h2>

              <p className="text-sm text-gray-500 mt-1">
                {t("customerNewOrder.subtitle")}
              </p>
            </div>
          </div>

          {loading || (isAdmin && customersLoading) ? (
            <div className="flex items-center justify-center gap-2 py-10 text-gray-500">
              <RefreshCw size={18} className="animate-spin" />
              {t("customerNewOrder.loading")}
            </div>
          ) : items.length === 0 ? (
            <div className="text-center py-10">
              <Package
                size={40}
                className="mx-auto text-gray-300 mb-3"
              />

              <p className="font-medium text-gray-700">
                {t("customerNewOrder.noMaterials")}
              </p>

              <button
                type="button"
                onClick={fetchItems}
                className="mt-4 text-blue-600 hover:underline"
              >
                {t("customerNewOrder.tryAgain")}
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-5">

              {isAdmin && (
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    {t("customerNewOrder.selectCustomer")}
                  </label>

                  <div className="relative">
                    <User
                      size={18}
                      className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
                    />

                    <select
                      value={selectedCustomer}
                      onChange={(e) =>
                        setSelectedCustomer(e.target.value)
                      }
                      required
                      className="w-full border border-gray-300 rounded-lg pl-10 pr-3 py-3 outline-none focus:ring-2 focus:ring-blue-500"
                    >
                      <option value="">
                        {t("customerNewOrder.chooseCustomer")}
                      </option>

                      {customers.map((customer) => (
                        <option key={customer.id} value={customer.id}>
                          {customer.customerCode
                            ? `${customer.customerCode} - `
                            : ""}
                          {customer.customerName}
                          {customer.shopName
                            ? ` (${customer.shopName})`
                            : ""}
                        </option>
                      ))}
                    </select>
                  </div>

                  {customers.length === 0 && (
                    <p className="text-sm text-red-600 mt-2">
                      {t("customerNewOrder.noActiveCustomers")}
                    </p>
                  )}

                  {selectedCustomerData && (
                    <div className="mt-3 rounded-lg bg-blue-50 border border-blue-100 p-3">
                      <p className="text-sm font-medium text-blue-800">
                        {selectedCustomerData.customerName}
                      </p>

                      <p className="text-xs text-blue-600 mt-1">
                        {selectedCustomerData.customerCode || ""}
                        {selectedCustomerData.shopName
                          ? ` | ${selectedCustomerData.shopName}`
                          : ""}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {!isAdmin && (
                <div className="rounded-lg bg-blue-50 border border-blue-100 p-4">
                  <p className="text-sm text-blue-700">
                    {t("customerNewOrder.orderingAs")}
                  </p>

                  <p className="font-semibold text-blue-900 mt-1">
                    {userData?.customerName ||
                      t("customerNewOrder.customer")}
                  </p>

                  {userData?.customerCode && (
                    <p className="text-xs text-blue-600 mt-1">
                      {userData.customerCode}
                    </p>
                  )}
                </div>
              )}

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  {t("customerNewOrder.selectMaterial")}
                </label>

                <select
                  value={selectedItem}
                  onChange={(e) => setSelectedItem(e.target.value)}
                  required
                  className="w-full border border-gray-300 rounded-lg px-3 py-3 outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="">
                    {t("customerNewOrder.chooseMaterial")}
                  </option>

                  {items.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.itemCode ? `${item.itemCode} - ` : ""}
                      {item.name}
                    </option>
                  ))}
                </select>
              </div>

              {selectedMaterial && (
                <div className="rounded-lg bg-gray-50 border border-gray-200 p-4 space-y-3">

                  <div className="flex justify-between gap-3">
                    <span className="text-sm text-gray-500">
                      {t("customerNewOrder.itemName")}
                    </span>
                    <span className="text-sm font-medium text-gray-800 text-right">
                      {selectedMaterial.name}
                    </span>
                  </div>

                  <div className="flex justify-between gap-3">
                    <span className="text-sm text-gray-500">
                      {t("customerNewOrder.currentStock")}
                    </span>
                    <span className="text-sm font-medium text-gray-800">
                      {currentStock} {selectedMaterial.unit || ""}
                    </span>
                  </div>

                  <div className="flex justify-between gap-3">
                    <span className="text-sm text-gray-500">
                      {t("customerNewOrder.reservedStock")}
                    </span>
                    <span className="text-sm font-medium text-orange-600">
                      {reservedStock} {selectedMaterial.unit || ""}
                    </span>
                  </div>

                  <div className="flex justify-between gap-3">
                    <span className="text-sm text-gray-500">
                      {t("customerNewOrder.availableQuantity")}
                    </span>
                    <span className="text-sm font-semibold text-green-700">
                      {availableQuantity} {selectedMaterial.unit || ""}
                    </span>
                  </div>

                  <div className="flex justify-between gap-3">
                    <span className="text-sm text-gray-500">
                      {t("customerNewOrder.sellingPrice")}
                    </span>
                    <span className="text-sm font-medium text-gray-800">
                      {formatPrice(sellingPrice)}
                    </span>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  {t("customerNewOrder.orderQuantity")}
                </label>

                <input
                  type="number"
                  min="1"
                  max={availableQuantity}
                  step="1"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  required
                  className="w-full border border-gray-300 rounded-lg px-3 py-3 outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              {selectedMaterial && (
                <div className="rounded-lg bg-blue-50 p-4">
                  <div className="flex justify-between items-center">
                    <span className="font-medium text-gray-700">
                      {t("customerNewOrder.totalAmount")}
                    </span>

                    <span className="text-xl font-bold text-blue-700">
                      {formatPrice(totalAmount)}
                    </span>
                  </div>
                </div>
              )}

              <div className="rounded-lg bg-amber-50 border border-amber-200 p-4">
                <p className="text-sm font-medium text-amber-800">
                  {t("customerNewOrder.paymentNotice")}
                </p>

                <p className="text-sm text-amber-700 mt-1">
                  {t("customerNewOrder.paymentNoticeDescription")}
                </p>
              </div>

              <div className="flex flex-col sm:flex-row gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => navigate("/customer/materials")}
                  className="flex-1 px-5 py-3 rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50"
                >
                  {t("customerNewOrder.cancel")}
                </button>

                <button
                  type="submit"
                  disabled={
                    submitting ||
                    !selectedMaterial ||
                    availableQuantity <= 0 ||
                    (isAdmin && !selectedCustomer)
                  }
                  className="flex-1 px-5 py-3 rounded-lg bg-blue-600 text-white font-medium hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {submitting
                    ? t("customerNewOrder.submitting")
                    : t("customerNewOrder.submitOrder")}
                </button>
              </div>

            </form>
          )}
        </div>
      </div>
    </div>
  );
};

export default CustomerNewOrder;
