"use client";

import { useCallback, useEffect, useState, useTransition } from "react";

import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { Search, SquareKanban, Table2 } from "lucide-react";

import { getTicketStatusPresentation } from "@/components/tickets/ticket-status";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { KANBAN_COLUMNS } from "./kanban-transitions";
import type { KanbanView } from "./kanban-view-state";
import { parseKanbanStatusFilterParam } from "./kanban-view-state";

interface KanbanToolbarProps {
  view: KanbanView;
}

export function KanbanToolbar({ view }: KanbanToolbarProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();

  const searchParamQuery = searchParams.get("q") ?? "";
  const statusFilter = parseKanbanStatusFilterParam(searchParams.get("status") ?? undefined);
  const [searchTerm, setSearchTerm] = useState(searchParamQuery);

  const updateParams = useCallback(
    (updates: Record<string, string | null>) => {
      const params = new URLSearchParams(searchParams.toString());

      if (!("page" in updates)) {
        params.delete("page");
      }

      for (const [key, value] of Object.entries(updates)) {
        if (value === null || value === "") {
          params.delete(key);
        } else {
          params.set(key, value);
        }
      }

      startTransition(() => {
        router.push(`${pathname}?${params.toString()}`);
      });
    },
    [pathname, router, searchParams],
  );

  useEffect(() => {
    setSearchTerm(searchParams.get("q") ?? "");
  }, [searchParams]);

  useEffect(() => {
    const currentParam = searchParams.get("q") ?? "";
    if (searchTerm.trim() === currentParam.trim()) {
      return;
    }
    const timer = setTimeout(() => {
      updateParams({ q: searchTerm.trim() || null });
    }, 300);
    return () => clearTimeout(timer);
  }, [searchTerm, searchParams, updateParams]);

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-center gap-2">
        <Tabs value={view} onValueChange={(value) => updateParams({ view: value })}>
          <TabsList className="h-9 p-1">
            <TabsTrigger value="board" className="gap-1.5 px-3 text-xs">
              <SquareKanban className="size-3.5" />
              <span>看板</span>
            </TabsTrigger>
            <TabsTrigger value="table" className="gap-1.5 px-3 text-xs">
              <Table2 className="size-3.5" />
              <span>表格</span>
            </TabsTrigger>
          </TabsList>
        </Tabs>

        {view === "table" && (
          <Select
            value={statusFilter}
            onValueChange={(value) => updateParams({ status: value === "all" ? null : value })}
            disabled={isPending}
          >
            <SelectTrigger aria-label="狀態篩選" className="h-9 min-w-28 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value="all">全部</SelectItem>
                {KANBAN_COLUMNS.map((status) => (
                  <SelectItem key={status} value={status}>
                    {getTicketStatusPresentation(status).label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        )}
      </div>

      <div className="relative w-full sm:w-64">
        <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2" />
        <Input
          type="search"
          placeholder="搜尋單號、描述、地點、通報人…"
          aria-label="搜尋維修案件"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          disabled={isPending}
          className="h-9 pl-8 text-xs"
        />
      </div>
    </div>
  );
}
