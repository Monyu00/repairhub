import Link from "next/link";

import { ExternalLink, ShieldCheck, Wrench } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { fetchInternalAnnouncements } from "@/server/announcements";
import { requireDashboardAccess } from "@/server/auth/session";

import { fetchDashboardSummary } from "./_actions/dashboard-summary";
import { DashboardAnnouncementsCard } from "./_components/dashboard-announcements-card";
import { DashboardOpenQueue } from "./_components/dashboard-open-queue";
import { DashboardQuickLinks } from "./_components/dashboard-quick-links";
import { DashboardSummaryCards } from "./_components/dashboard-summary-cards";

export default async function DashboardPage() {
  const session = await requireDashboardAccess();

  const isAdmin = session.role === "admin";
  const roleName = isAdmin ? "系統管理者" : "維修技師";
  const openQueueHref = isAdmin ? "/dashboard/tickets" : "/dashboard/kanban";
  const viewerContext = { role: session.role, userId: session.userId };
  const [summary, internalAnnouncements] = await Promise.all([
    fetchDashboardSummary(session.supabase, viewerContext),
    fetchInternalAnnouncements(5),
  ]);
  const insightQueue = isAdmin
    ? {
        tickets: summary.overdueTickets,
        title: "逾期案件",
        description: "待處理或維修中已逾期案件",
        emptyDescription: "目前沒有逾期報修單",
        totalCount: summary.overdueCount,
        viewAllHref: "/dashboard/tickets?status=pending,in_progress",
        viewAllLabel: "管理逾期單",
      }
    : {
        tickets: summary.claimableTickets,
        title: "可接單案件",
        description: "負責類別中未指派的待處理案件",
        emptyDescription: "目前沒有可接單案件",
        totalCount: summary.claimableCount,
        viewAllHref: "/dashboard/kanban",
        viewAllLabel: "前往看板",
      };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="border-border bg-card flex flex-col gap-4 rounded-xl border p-6 shadow-xs sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <h1 className="font-heading text-foreground text-2xl font-bold tracking-tight">管理後台</h1>
            <Badge variant="secondary" className="gap-1">
              <ShieldCheck className="text-primary size-3.5" />
              {roleName}
            </Badge>
          </div>
          <p className="text-muted-foreground text-sm">
            歡迎回來，<span className="text-foreground font-medium">{session.displayName ?? session.email}</span>
            。以下是目前修繕營運概況。
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button asChild variant="outline" size="sm">
            <Link href="/" className="gap-1.5">
              前台首頁
              <ExternalLink className="size-3.5" />
            </Link>
          </Button>
          <Button asChild size="sm">
            <Link href="/report" className="gap-1.5">
              <Wrench className="size-3.5" />
              新增報修
            </Link>
          </Button>
        </div>
      </div>

      <DashboardSummaryCards summary={summary} isAdmin={isAdmin} />

      <div className="grid gap-4 lg:grid-cols-3">
        <DashboardOpenQueue
          tickets={summary.openTickets}
          viewAllHref={openQueueHref}
          viewAllLabel={isAdmin ? "查看全部" : "前往看板"}
        />
        <DashboardOpenQueue {...insightQueue} />
        <DashboardAnnouncementsCard announcements={internalAnnouncements} isAdmin={isAdmin} />
      </div>

      <DashboardQuickLinks role={session.role} />
    </div>
  );
}
