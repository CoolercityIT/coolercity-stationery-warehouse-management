
import { useNavigate } from "react-router-dom";
import {
  Package,
  ShoppingCart,
  CreditCard,
  ClipboardList,
  ArrowRight,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useTranslation } from "react-i18next";

export default function CustomerDashboard() {
  const navigate = useNavigate();
  const { userData } = useAuth();
  const { t } = useTranslation();

  const menuItems = [
    {
      title: t("customerDashboard.browseMaterials"),
      description: t("customerDashboard.browseMaterialsDescription"),
      icon: Package,
      path: "/customer/materials",
      color: "bg-blue-100 text-blue-600",
    },
    {
      title: t("customerDashboard.placeOrder"),
      description: t("customerDashboard.placeOrderDescription"),
      icon: ShoppingCart,
      path: "/customer/orders/new",
      color: "bg-green-100 text-green-600",
    },
    {
      title: t("customerDashboard.myOrders"),
      description: t("customerDashboard.myOrdersDescription"),
      icon: ClipboardList,
      path: "/customer/orders",
      color: "bg-purple-100 text-purple-600",
    },
    {
      title: t("customerDashboard.payments"),
      description: t("customerDashboard.paymentsDescription"),
      icon: CreditCard,
      path: "/customer/payments",
      color: "bg-orange-100 text-orange-600",
    },
  ];

  return (
    <div className="min-h-screen bg-slate-50 p-4 md:p-8">
      <div className="mx-auto max-w-7xl">

        {/* Welcome Header */}
        <div className="mb-8 rounded-2xl bg-blue-600 p-6 text-white md:p-8">
          <h1 className="text-2xl font-bold md:text-3xl">
            {t("customerDashboard.welcome", {
              name: userData?.name || t("customerDashboard.customer"),
            })}
          </h1>

          <p className="mt-3 text-sm text-blue-100 md:text-base">
            {t("customerDashboard.welcomeDescription")}
          </p>
        </div>

        {/* Dashboard Menu */}
        <div className="mb-6">
          <h2 className="text-xl font-bold text-slate-800">
            {t("customerDashboard.portalTitle")}
          </h2>

          <p className="mt-2 text-sm text-slate-500">
            {t("customerDashboard.selectOption")}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {menuItems.map((item) => {
            const Icon = item.icon;

            return (
              <button
                key={item.path}
                onClick={() => navigate(item.path)}
                className="group rounded-xl border border-slate-200 bg-white p-6 text-left shadow-sm transition hover:-translate-y-1 hover:shadow-md"
              >
                <div
                  className={`mb-5 inline-flex rounded-xl p-3 ${item.color}`}
                >
                  <Icon size={26} />
                </div>

                <h3 className="text-lg font-bold text-slate-800">
                  {item.title}
                </h3>

                <p className="mt-2 min-h-12 text-sm text-slate-500">
                  {item.description}
                </p>

                <div className="mt-5 flex items-center gap-2 text-sm font-semibold text-blue-600">
                  {t("customerDashboard.open")}
                  <ArrowRight
                    size={17}
                    className="transition group-hover:translate-x-1"
                  />
                </div>
              </button>
            );
          })}
        </div>

      </div>
    </div>
  );
}
