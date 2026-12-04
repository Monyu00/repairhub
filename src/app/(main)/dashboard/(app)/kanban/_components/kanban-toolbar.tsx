"use client";

import { useCallback, useEffect, useState, useTransition } from "react";

import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { Search, SquareKanban, Table2 } from "lucide-react";

import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

import type { KanbanView } from "./kanban-view-state";

interface KanbanToolbarProps {
  view: KanbanView;
}

export function KanbanToolbar({ view }: KanbanToolbarProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();

  const searchParamQuery = searchParams.get("q") ?? "";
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

      <div className="relative w-full sm:w-64">
        <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2" />
        <Input
          type="search"
          placeholder="搜尋單號、描述、地點、通報人..."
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
