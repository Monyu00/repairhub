"use client";

import { Fragment, useCallback, useEffect, useState, useTransition } from "react";

import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { CalendarIcon, FilterX, Search, SlidersHorizontal } from "lucide-react";

import { getTicketStatusPresentation } from "@/components/tickets/ticket-status";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";

import type { FilterOptions, TicketStatusFilter } from "./ticket-types";
import { parseTicketStatusFilterParam, TICKET_STATUS_FILTERS } from "./ticket-url-state";

function getTicketStatusFilterLabel(status: TicketStatusFilter): string {
  return status === "overdue" ? "逾期" : getTicketStatusPresentation(status).label;
}

interface TicketFilterBarProps {
  filterOptions: FilterOptions;
}

export function TicketFilterBar({ filterOptions }: TicketFilterBarProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();

  const searchParamQuery = searchParams.get("q") ?? "";
  const [searchTerm, setSearchTerm] = useState(searchParamQuery);

  const selectedStatuses = parseTicketStatusFilterParam(searchParams.get("status") ?? undefined);
  const selectedCategory = searchParams.get("category") ?? "all";
  const selectedBuilding = searchParams.get("building") ?? "all";
  const fromDateStr = searchParams.get("from") ?? "";
  const toDateStr = searchParams.get("to") ?? "";

  const updateQueryParams = useCallback(
    (updates: Record<string, string | null>) => {
      const params = new URLSearchParams(searchParams.toString());

      // Reset pagination to page 1 on filter change if not updating page directly
      if (!("page" in updates)) {
        params.delete("page");
      }

      for (const [key, value] of Object.entries(updates)) {
        if (value === null || value === "" || value === "all") {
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

  // Sync searchTerm if URL search param changes externally
  useEffect(() => {
    setSearchTerm(searchParams.get("q") ?? "");
  }, [searchParams]);

  // Debounced search query update
  useEffect(() => {
    const currentParam = searchParams.get("q") ?? "";
    if (searchTerm.trim() === currentParam.trim()) {
      return;
    }
    const timer = setTimeout(() => {
      updateQueryParams({ q: searchTerm.trim() || null });
    }, 300);
    return () => clearTimeout(timer);
  }, [searchTerm, searchParams, updateQueryParams]);

  const handleStatusToggle = (status: TicketStatusFilter) => {
    let next: TicketStatusFilter[];
    if (selectedStatuses.includes(status)) {
      next = selectedStatuses.filter((s) => s !== status);
    } else {
      next = [...selectedStatuses, status];
    }
    updateQueryParams({ status: next.length > 0 ? next.join(",") : null });
  };

  const handleCategoryChange = (val: string) => {
    updateQueryParams({ category: val });
  };

  const handleBuildingChange = (val: string) => {
    updateQueryParams({ building: val });
  };

  const handleResetFilters = () => {
    setSearchTerm("");
    startTransition(() => {
      router.push(pathname);
    });
  };

  const activeFilterCount =
    (searchParamQuery ? 1 : 0) +
    (selectedStatuses.length > 0 ? 1 : 0) +
    (selectedCategory !== "all" ? 1 : 0) +
    (selectedBuilding !== "all" ? 1 : 0) +
    (fromDateStr ? 1 : 0) +
    (toDateStr ? 1 : 0);

  return (
    <div className="bg-card/60 flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5 shadow-xs backdrop-blur-xs">
      <div className="flex flex-wrap items-center gap-2.5">
        {/* Search Input */}
        <div className="relative w-full sm:w-56 md:w-64">
          <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2" />
          <Input
            type="search"
            placeholder="搜尋單號、描述、通報人…"
            aria-label="搜尋單號、描述、通報人"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="h-8 pl-8 text-xs"
          />
        </div>

        {/* Status Multi-Select Popover */}
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline" size="sm" className="h-8 gap-1.5 border-dashed">
              <SlidersHorizontal className="text-muted-foreground size-3.5" />
              <span>狀態</span>
              {selectedStatuses.length > 0 && (
                <span className="bg-primary text-primary-foreground ml-1 rounded-full px-1.5 py-0.5 text-xs font-medium">
                  {selectedStatuses.length}
                </span>
              )}
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-48 p-3" align="start">
            <div className="space-y-2">
              <div className="text-muted-foreground border-b pb-1 text-xs font-medium">篩選狀態</div>
              {TICKET_STATUS_FILTERS.map((status) => {
                const isChecked = selectedStatuses.includes(status);
                return (
                  <Fragment key={status}>
                    {status === "pending" && <Separator />}
                    <label
                      htmlFor={`status-${status}`}
                      className="hover:bg-muted flex cursor-pointer items-center gap-2 rounded-md p-1.5 text-xs transition-colors"
                    >
                      <Checkbox
                        checked={isChecked}
                        onCheckedChange={() => handleStatusToggle(status)}
                        id={`status-${status}`}
                      />
                      <span>{getTicketStatusFilterLabel(status)}</span>
                    </label>
                  </Fragment>
                );
              })}
            </div>
          </PopoverContent>
        </Popover>

        {/* Category Dropdown */}
        <Select value={selectedCategory} onValueChange={handleCategoryChange}>
          <SelectTrigger size="sm" className="h-8 min-w-32" aria-label="類別篩選">
            <SelectValue placeholder="所有類別" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">所有類別</SelectItem>
            {filterOptions.categories.map((cat) => (
              <SelectItem key={cat.id} value={cat.id}>
                {cat.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {/* Building Dropdown */}
        <Select value={selectedBuilding} onValueChange={handleBuildingChange}>
          <SelectTrigger size="sm" className="h-8 min-w-32" aria-label="地點篩選">
            <SelectValue placeholder="所有地點" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">所有地點</SelectItem>
            {filterOptions.buildings.map((bldg) => (
              <SelectItem key={bldg.id} value={bldg.id}>
                {bldg.name} ({bldg.code})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {/* Date Filter Popover */}
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline" size="sm" className="h-8 gap-1.5 border-dashed">
              <CalendarIcon className="text-muted-foreground size-3.5" />
              <span>{fromDateStr || toDateStr ? `${fromDateStr || "不限"} ~ ${toDateStr || "不限"}` : "日期區間"}</span>
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-auto p-3" align="start">
            <div className="space-y-3">
              <div className="text-muted-foreground border-b pb-1 text-xs font-medium">日期條件</div>
              <div className="grid gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <span className="text-muted-foreground w-12">起始日:</span>
                  <input
                    type="date"
                    aria-label="起始日期"
                    value={fromDateStr}
                    onChange={(e) => updateQueryParams({ from: e.target.value || null })}
                    className="border-input bg-background rounded border px-2 py-1 text-xs"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-muted-foreground w-12">結束日:</span>
                  <input
                    type="date"
                    aria-label="結束日期"
                    value={toDateStr}
                    onChange={(e) => updateQueryParams({ to: e.target.value || null })}
                    className="border-input bg-background rounded border px-2 py-1 text-xs"
                  />
                </div>
              </div>
              {(fromDateStr || toDateStr) && (
                <Button
                  variant="ghost"
                  size="xs"
                  className="text-muted-foreground hover:text-foreground w-full text-xs"
                  onClick={() => updateQueryParams({ from: null, to: null })}
                >
                  清除日期條件
                </Button>
              )}
            </div>
          </PopoverContent>
        </Popover>

        {/* Clear All Filters Button */}
        {activeFilterCount > 0 && (
          <Button
            variant="ghost"
            size="sm"
            onClick={handleResetFilters}
            className="text-muted-foreground hover:text-foreground h-11 gap-1 px-2 sm:h-8"
          >
            <FilterX className="size-3.5" />
            <span>清除篩選 ({activeFilterCount})</span>
          </Button>
        )}
      </div>

      {isPending && (
        <span role="status" className="text-muted-foreground animate-pulse text-xs">
          更新中…
        </span>
      )}
    </div>
  );
}
