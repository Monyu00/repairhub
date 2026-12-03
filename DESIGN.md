---

name: 南臺校園維修通報系統
description: 現代化、透明高效的校園設施報修與資產履歷管理系統
colors:
primary: "oklch(0.205 0 0)"
primary-foreground: "oklch(0.985 0 0)"
background: "oklch(1 0 0)"
foreground: "oklch(0.145 0 0)"
card: "oklch(1 0 0)"
card-foreground: "oklch(0.145 0 0)"
secondary: "oklch(0.97 0 0)"
secondary-foreground: "oklch(0.205 0 0)"
muted: "oklch(0.97 0 0)"
muted-foreground: "oklch(0.556 0 0)"
accent: "oklch(0.97 0 0)"
accent-foreground: "oklch(0.205 0 0)"
popover: "oklch(1 0 0)"
popover-foreground: "oklch(0.145 0 0)"
destructive: "oklch(0.577 0.245 27.325)"
destructive-foreground: "oklch(0.985 0 0)"
success: "oklch(0.596 0.145 163.225)"
success-foreground: "oklch(1 0 0)"
success-text: "oklch(0.508 0.118 165.612)"
warning: "oklch(0.666 0.179 58.318)"
warning-foreground: "oklch(0.205 0 0)"
warning-text: "oklch(0.555 0.163 48.998)"
info: "oklch(0.546 0.245 262.881)"
info-foreground: "oklch(1 0 0)"
info-text: "oklch(0.488 0.243 264.376)"
border: "oklch(0.922 0 0)"
input: "oklch(0.922 0 0)"
ring: "oklch(0.708 0 0)"
chart-1: "oklch(0.87 0 0)"
chart-2: "oklch(0.556 0 0)"
chart-3: "oklch(0.439 0 0)"
chart-4: "oklch(0.371 0 0)"
chart-5: "oklch(0.269 0 0)"
sidebar: "oklch(0.985 0 0)"
sidebar-foreground: "oklch(0.145 0 0)"
sidebar-primary: "oklch(0.205 0 0)"
sidebar-primary-foreground: "oklch(0.985 0 0)"
sidebar-accent: "oklch(0.97 0 0)"
sidebar-accent-foreground: "oklch(0.205 0 0)"
sidebar-border: "oklch(0.922 0 0)"
sidebar-ring: "oklch(0.708 0 0)"
typography:
display:
fontFamily: "var(--font-geist), system-ui, sans-serif"
fontSize: "1.875rem"
fontWeight: 800
lineHeight: "2.25rem"
letterSpacing: "-0.025em"
headline:
fontFamily: "var(--font-geist), system-ui, sans-serif"
fontSize: "1.5rem"
fontWeight: 700
lineHeight: "2rem"
letterSpacing: "-0.02em"
title:
fontFamily: "var(--font-geist), system-ui, sans-serif"
fontSize: "1rem"
fontWeight: 600
lineHeight: "1.5rem"
body:
fontFamily: "var(--font-geist), system-ui, sans-serif"
fontSize: "0.875rem"
fontWeight: 400
lineHeight: "1.25rem"
label:
fontFamily: "var(--font-geist), system-ui, sans-serif"
fontSize: "0.75rem"
fontWeight: 500
lineHeight: "1rem"
mono:
fontFamily: "var(--font-geist-mono), ui-monospace, monospace"
fontSize: "0.75rem"
fontWeight: 500
lineHeight: "1rem"
rounded:
sm: "6px"
md: "8px"
lg: "10px"
xl: "14px"
2xl: "18px"
3xl: "22px"
4xl: "26px"
pill: "9999px"
spacing:
xs: "4px"
sm: "8px"
md: "16px"
lg: "24px"
xl: "32px"
components:
button-primary:
backgroundColor: "{colors.primary}"
textColor: "{colors.primary-foreground}"
rounded: "{rounded.lg}"
padding: "0 10px"
height: "32px"
button-primary-hover:
backgroundColor: "oklch(0.205 0 0 / 80%)"
button-secondary:
backgroundColor: "{colors.secondary}"
textColor: "{colors.secondary-foreground}"
rounded: "{rounded.lg}"
padding: "0 10px"
height: "32px"
button-outline:
backgroundColor: "transparent"
textColor: "{colors.foreground}"
rounded: "{rounded.lg}"
padding: "0 10px"
height: "32px"
card:
backgroundColor: "{colors.card}"
textColor: "{colors.card-foreground}"
rounded: "{rounded.xl}"
padding: "16px"
input:
backgroundColor: "transparent"
textColor: "{colors.foreground}"
rounded: "{rounded.lg}"
padding: "4px 10px"
height: "32px"
badge:
backgroundColor: "oklch(0.205 0 0 / 10%)"
textColor: "{colors.primary}"
rounded: "{rounded.4xl}"
padding: "0 8px"
height: "20px"
button-destructive:
backgroundColor: "oklch(0.577 0.245 27.325 / 10%)"
textColor: "{colors.destructive}"
rounded: "{rounded.lg}"
padding: "0 10px"
height: "32px"
sidebar-nav-item:
backgroundColor: "transparent"
textColor: "{colors.sidebar-foreground}"
rounded: "{rounded.md}"
padding: "0 8px"
height: "32px"
---

# Design System: 南臺校園維修通報系統

<!-- impeccable:design-map -->
Name: 南臺校園維修通報系統
Colors: primary: primary oklch(0.205 0 0); neutral: background oklch(1 0 0); destructive: destructive oklch(0.577 0.245 27.325); chart: chart-1 oklch(0.87 0 0); neutral: popover oklch(1 0 0)
North Star: "The Transparent Ledger"
Rules:

- The Ink and Signal Rule. 全站介面除基礎灰階階調外，飽和彩色僅限於明確的工單狀態指示（如信號赤紅代表緊急/故障），嚴禁在非狀態性元件上添加裝飾性彩色背景。
- The Zero-Hardcode Rule. 所有顏色必須使用 Tailwind 語意化類別或 CSS 變數（如 `bg-primary`, `text-muted-foreground`, `border-border`），嚴禁寫死任意十六進位色碼或非主題顏色。
- The Numeric Alignment Rule. 所有工單編號（Ticket Code）、建築空間代碼（Location Code）、金額數字與時間戳記一律使用等寬數字或 Mono 字體，確保表格跨列垂直對齊與掃讀精確度。
- The Tonal-Over-Shadow Rule. 介面元件層次優先以色階差異與 1px 細外框表現，禁止在標準主題下疊加深度模糊的裝飾性陰影。
- The Capsule-for-Status Rule. 狀態指示標籤、角色識別 Badge 與分類 Tag 一律使用全圓膠囊狀（rounded-4xl）；按鈕與卡片則使用結構幾何圓角（rounded-lg / rounded-xl）。嚴禁將可操作之主按鈕設定為膠囊圓角，以明確區隔...
  Elevation:
- Subtle Surface: shadow-xs
- Structural Ring: ring-1 ring-foreground/10
- Brutalist Preset Shadow: 4px 4px 0px 0px hsl(0 0% 0% / 1)
  Don't:
- Don't 寫死任何非主題色彩碼（如 `#2563eb`、`bg-blue-600` 或任意 OKLCH 常數）。
- Don't 使用大半徑高模糊的擴散陰影（如 `shadow-2xl`），破壞平面層疊與公約設計的俐落質感。
- Don't 將操作按鈕設定為全圓膠囊形（Pill shape），造成控制項與狀態標籤的認知混淆。
- Don't 隨意修改 `src/components/ui/` 核心組件代碼，保持 shadcn 組件庫原汁原味；唯一例外是專案明確擴充 Badge 狀態 variants 時，可更新 `badge.tsx`。
- Don't 在無狀態意義的卡片或容器上任意疊加飽和色彩背景。
  Do:
- Do 一律使用系統語意 Token（`bg-background`, `text-primary`, `border-border`），維持多主題預設與暗色模式的相容性。
- (+4 more)
  Map: src/components/ui/
  Full: .impeccable/design-full.md (read a section when you need its detail)
