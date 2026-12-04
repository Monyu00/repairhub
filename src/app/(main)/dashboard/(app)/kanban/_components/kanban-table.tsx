"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";

import { ArrowUpDown, ClipboardX } from "lucide-react";

import { toggleTicketSortParam } from "@/app/(main)/dashboard/(app)/tickets/_components/ticket-url-state";
import { TicketStatusBadge } from "@/components/tickets/ticket-status-badge";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatTicketDate, formatTicketLocation } from "@/lib/formatters";
import type { TicketRecord } from "@/server/tickets/query";

import { KanbanCard } from "./kanban-card";

interface KanbanTableViewProps {
  tickets: TicketRecord[];
  canViewReporter: boolean;
  returnTo?: string;
}

export function KanbanTableView({ tickets, canViewReporter, returnTo }: KanbanTableViewProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const createSortUrl = () => {
    const params = new URLSearchParams(searchParams.toString());
    params.set("sort", toggleTicketSortParam(searchParams.get("sort") ?? undefined));
    return `${pathname}?${params.toString()}`;
  };

  const returnToSuffix = returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : "";

  if (tickets.length === 0) {
    return (
      <Empty className="bg-card/40 my-8 border border-dashed py-12">
        <EmptyMedia variant="icon">
          <ClipboardX className="text-muted-foreground size-6" />
        </EmptyMedia>
        <EmptyHeader>
          <EmptyTitle>目前無維修案件</EmptyTitle>
          <EmptyDescription>找不到符合條件的維修案件，請調整搜尋條件。</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  return (
    <>
      {/* Desktop Table View */}
      <div className="bg-card/70 hidden overflow-hidden rounded-xl border shadow-2xs backdrop-blur-xs md:block">
        <Table>
          <TableHeader className="bg-muted/40">
            <TableRow>
              <TableHead className="h-10 w-[110px] text-xs font-semibold">單據編號</TableHead>
              <TableHead className="h-10 w-[100px] text-xs font-semibold">狀態</TableHead>
              <TableHead className="h-10 w-[120px] text-xs font-semibold">類別</TableHead>
              <TableHead className="h-10 text-xs font-semibold">地點</TableHead>
              <TableHead className="h-10 min-w-[200px] text-xs font-semibold">報修描述</TableHead>
              <TableHead className="h-10 w-[130px] text-xs font-semibold">通報人</TableHead>
              <TableHead className="h-10 w-[140px] text-xs font-semibold">
                <Link
                  href={createSortUrl()}
                  aria-label="切換通報時間排序"
                  className="focus-visible:ring-ring text-foreground rounded-sm outline-none hover:underline hover:underline-offset-4 focus-visible:ring-2"
                >
                  通報時間
                  <ArrowUpDown className="ml-0.5 inline size-3" />
                </Link>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {tickets.map((ticket) => {
              const detailHref = `/dashboard/tickets/${ticket.id}${returnToSuffix}`;

              return (
                <TableRow
                  key={ticket.id}
                  className="hover:bg-muted/60 focus-within:bg-muted/70 relative cursor-pointer transition-colors"
                >
                  <TableCell className="py-3 font-mono text-xs font-medium">
                    <Link href={detailHref} className="absolute inset-0 z-0" aria-hidden="true" tabIndex={-1} />
                    <Link
                      href={detailHref}
                      aria-label={`查看報修單 ${ticket.id.slice(0, 8)}`}
                      className="focus-visible:ring-ring relative z-10 rounded-sm outline-none focus-visible:ring-2"
                    >
                      #{ticket.id.slice(0, 8)}
                    </Link>
                  </TableCell>
                  <TableCell className="py-3">
                    <TicketStatusBadge status={ticket.status} />
                  </TableCell>
                  <TableCell className="py-3 text-xs font-medium">{ticket.category.name}</TableCell>
                  <TableCell className="py-3 text-xs">
                    <span>{formatTicketLocation(ticket, { includeFloor: true })}</span>
                  </TableCell>
                  <TableCell className="py-3 text-xs">
                    <p className="text-muted-foreground line-clamp-2">{ticket.description}</p>
                  </TableCell>
                  <TableCell className="py-3 text-xs">
                    {canViewReporter && ticket.reporterName ? (
                      <span className="text-foreground font-medium">{ticket.reporterName}</span>
                    ) : (
                      <span className="text-muted-foreground">-</span>
                    )}
                  </TableCell>
                  <TableCell className="text-muted-foreground py-3 text-xs whitespace-nowrap">
                    {ticket.createdAt ? formatTicketDate(ticket.createdAt) : "-"}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      {/* Mobile List View */}
      <div className="grid gap-3 md:hidden">
        {tickets.map((ticket) => (
          <KanbanCard
            key={ticket.id}
            ticket={ticket}
            canViewReporter={canViewReporter}
            showStatus
            returnTo={returnTo}
          />
        ))}
      </div>
    </>
  );
}
