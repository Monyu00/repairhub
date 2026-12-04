import {
  BarChart3,
  ClipboardCheck,
  ClipboardList,
  LayoutDashboard,
  type LucideIcon,
  Megaphone,
  Package,
  QrCode,
  Settings,
  SquareKanban,
} from "lucide-react";

import type { UserRole } from "@/lib/users/projection";

export interface NavChildItem {
  id: string;
  title: string;
  url: string;
  roles?: UserRole[];
}

export interface NavItem {
  id: string;
  title: string;
  url: string;
  icon?: LucideIcon;
  roles?: UserRole[];
  children?: NavChildItem[];
}

export interface NavGroup {
  id: number;
  label?: string;
  roles?: UserRole[];
  items: NavItem[];
}

export const sidebarItems: NavGroup[] = [
  {
    id: 0,
    items: [
      {
        id: "dashboard",
        title: "總覽儀表板",
        url: "/dashboard",
        icon: LayoutDashboard,
      },
    ],
  },
  {
    id: 2,
    label: "維修管理",
    roles: ["admin", "technician"],
    items: [
      {
        id: "kanban",
        title: "維修看板",
        url: "/dashboard/kanban",
        icon: SquareKanban,
        roles: ["technician"],
      },
      {
        id: "tickets",
        title: "報修單管理",
        url: "/dashboard/tickets",
        icon: ClipboardList,
        roles: ["admin", "technician"],
      },
      {
        id: "repair-records",
        title: "維修紀錄",
        url: "/dashboard/repair-records",
        icon: ClipboardCheck,
        roles: ["admin", "technician"],
      },
    ],
  },
  {
    id: 3,
    label: "系統管理",
    roles: ["admin"],
    items: [
      {
        id: "reports",
        title: "統計報表",
        url: "/dashboard/reports",
        icon: BarChart3,
        roles: ["admin"],
      },
      {
        id: "equipment",
        title: "設備管理",
        url: "/dashboard/equipment",
        icon: Package,
        roles: ["admin"],
      },
      {
        id: "qr-codes",
        title: "QR Code 管理",
        url: "/dashboard/qr-codes",
        icon: QrCode,
        roles: ["admin"],
        children: [
          {
            id: "qr-codes-spaces",
            title: "空間 QR Code",
            url: "/dashboard/qr-codes?tab=spaces",
          },
          {
            id: "qr-codes-equipment",
            title: "設備 QR Code",
            url: "/dashboard/qr-codes?tab=equipment",
          },
        ],
      },
      {
        id: "announcements",
        title: "公告管理",
        url: "/dashboard/announcements",
        icon: Megaphone,
        roles: ["admin"],
      },
      {
        id: "settings",
        title: "系統設定",
        url: "/dashboard/settings",
        icon: Settings,
        roles: ["admin"],
        children: [
          {
            id: "settings-categories",
            title: "類別管理",
            url: "/dashboard/settings?tab=categories",
          },
          {
            id: "settings-locations",
            title: "地點管理",
            url: "/dashboard/settings?tab=locations",
          },
          {
            id: "settings-users",
            title: "使用者管理",
            url: "/dashboard/settings?tab=users",
          },
        ],
      },
    ],
  },
];
