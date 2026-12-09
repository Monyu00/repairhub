"use client";

import { useTransition } from "react";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { ArrowUpDown, CheckCircle2, ChevronLeftIcon, ChevronRightIcon, ClipboardX } from "lucide-react";

import { getTicketOverdueDays } from "@/components/tickets/ticket-status";
import { TicketStatusBadge } from "@/components/tickets/ticket-status-badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Pagination, PaginationContent, PaginationItem } from "@/components/ui/pagination";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatTicketDate, formatTicketLocation } from "@/lib/formatters";
import type { TicketRecord } from "@/server/tickets/query";

import { KanbanCard, KanbanClaimButton } from "./kanban-card";
import {
  type KanbanSort,
  type KanbanSortField,
  parseKanbanSortParam,
  toggleKanbanSortParam,
} from "./kanban-view-state";

const KANBAN_TABLE_PAGE_SIZE = 10;

function ariaSortFor(sort: KanbanSort, field: KanbanSortField) {
  if (sort.field !== field) return undefined;
  return sort.ascending ? "ascending" : "descending";
}

interface KanbanTableViewProps {
  tickets: TicketRecord[];
  canViewReporter: boolean;
  returnTo?: string;
  onClaim?: (ticket: TicketRecord) => void | Promise<void>;
  onSendCompletion?: (ticket: TicketRecord) => void;
}

export function KanbanTableView({
  tickets,
  canViewReporter,
  returnTo,
  onClaim,
  onSendCompletion,
}: KanbanTableViewProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();
  const sort = parseKanbanSortParam(searchParams.get("sort") ?? undefined);

  const createSortUrl = (field: KanbanSortField) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set("sort", toggleKanbanSortParam(searchParams.get("sort") ?? undefined, field));
    params.delete("page");
    return `${pathname}?${params.toString()}`;
  };

  const returnToSuffix = returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : "";

  const total = tickets.length;
  const totalPages = Math.ceil(total / KANBAN_TABLE_PAGE_SIZE) || 1;
  const requestedPage = Math.max(1, Number.parseInt(searchParams.get("page") ?? "1", 10) || 1);
  const page = Math.min(requestedPage, totalPages);
  const pagedTickets = tickets.slice((page - 1) * KANBAN_TABLE_PAGE_SIZE, page * KANBAN_TABLE_PAGE_SIZE);

  const updatePage = (newPage: number) => {
    if (newPage < 1 || newPage > totalPages || newPage === page) return;

    const params = new URLSearchParams(searchParams.toString());
    params.set("page", newPage.toString());
    startTransition(() => {
      router.push(`${pathname}?${params.toString()}`);
    });
  };

  if (total === 0) {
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
    <div className="space-y-4">
      {/* Desktop Table View */}
      <div className="bg-card/70 hidden overflow-hidden rounded-xl border shadow-2xs backdrop-blur-xs md:block">
        <Table>
          <TableHeader className="bg-muted/40">
            <TableRow>
              <TableHead className="h-10 w-[110px] text-xs font-semibold">單據編號</TableHead>
              <TableHead aria-sort={ariaSortFor(sort, "status")} className="h-10 w-[100px] text-xs font-semibold">
                <Link
                  href={createSortUrl("status")}
                  aria-label="切換狀態排序"
                  className="focus-visible:ring-ring text-foreground rounded-sm outline-none hover:underline hover:underline-offset-4 focus-visible:ring-2"
                >
                  狀態
                  <ArrowUpDown className="ml-0.5 inline size-3" />
                </Link>
              </TableHead>
              <TableHead className="h-10 w-[120px] text-xs font-semibold">類別</TableHead>
              <TableHead className="h-10 text-xs font-semibold">地點</TableHead>
              <TableHead className="h-10 min-w-[200px] text-xs font-semibold">報修描述</TableHead>
              <TableHead className="h-10 w-[130px] text-xs font-semibold">通報人</TableHead>
              <TableHead aria-sort={ariaSortFor(sort, "created_at")} className="h-10 w-[140px] text-xs font-semibold">
                <Link
                  href={createSortUrl("created_at")}
                  aria-label="切換通報時間排序"
                  className="focus-visible:ring-ring text-foreground rounded-sm outline-none hover:underline hover:underline-offset-4 focus-visible:ring-2"
                >
                  通報時間
                  <ArrowUpDown className="ml-0.5 inline size-3" />
                </Link>
              </TableHead>
              <TableHead className="h-10 w-[90px] text-xs font-semibold">操作</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {pagedTickets.map((ticket) => {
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
                    <TicketStatusBadge status={ticket.status} overdueDays={getTicketOverdueDays(ticket)} />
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
                  <TableCell className="py-3">
                    {ticket.status === "pending" && onClaim && <KanbanClaimButton ticket={ticket} onClaim={onClaim} />}
                    {ticket.status === "in_progress" && onSendCompletion && (
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        className="relative z-10 h-6 gap-1 px-2 text-xs"
                        onClick={() => onSendCompletion(ticket)}
                      >
                        <CheckCircle2 className="size-3" />
                        <span>送出完工</span>
                      </Button>
                    )}
                    {ticket.status !== "pending" && ticket.status !== "in_progress" && (
                      <span className="text-muted-foreground text-xs">-</span>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      {/* Mobile List View */}
      <div className="grid gap-3 md:hidden">
        {pagedTickets.map((ticket) => (
          <KanbanCard
            key={ticket.id}
            ticket={ticket}
            canViewReporter={canViewReporter}
            showStatus
            returnTo={returnTo}
            onClaim={onClaim}
            onSendCompletion={onSendCompletion}
          />
        ))}
      </div>

      {/* Pagination & Count */}
      <div className="flex flex-col items-center justify-between gap-3 pt-2 sm:flex-row">
        <div className="text-muted-foreground text-xs">
          顯示第 <span className="text-foreground font-medium">{(page - 1) * KANBAN_TABLE_PAGE_SIZE + 1}</span> 到{" "}
          <span className="text-foreground font-medium">{Math.min(page * KANBAN_TABLE_PAGE_SIZE, total)}</span> 筆，共{" "}
          <span className="text-foreground font-medium">{total}</span> 筆維修案件
        </div>

        {totalPages > 1 && (
          <Pagination className="mx-0 w-auto">
            <PaginationContent>
              <PaginationItem>
                <Button
                  type="button"
                  variant="ghost"
                  size="default"
                  aria-label="上一頁"
                  disabled={page <= 1 || isPending}
                  onClick={() => updatePage(page - 1)}
                  className="pl-1.5!"
                >
                  <ChevronLeftIcon data-icon="inline-start" />
                  <span className="hidden sm:block">上一頁</span>
                </Button>
              </PaginationItem>
              <PaginationItem className="text-muted-foreground px-3 text-xs font-medium">
                頁次 {page} / {totalPages}
              </PaginationItem>
              <PaginationItem>
                <Button
                  type="button"
                  variant="ghost"
                  size="default"
                  aria-label="下一頁"
                  disabled={page >= totalPages || isPending}
                  onClick={() => updatePage(page + 1)}
                  className="pr-1.5!"
                >
                  <span className="hidden sm:block">下一頁</span>
                  <ChevronRightIcon data-icon="inline-end" />
                </Button>
              </PaginationItem>
            </PaginationContent>
          </Pagination>
        )}
      </div>
    </div>
  );
}
