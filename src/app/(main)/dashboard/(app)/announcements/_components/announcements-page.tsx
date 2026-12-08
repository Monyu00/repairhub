"use client";

import { useCallback, useEffect, useMemo, useState, useTransition } from "react";

import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { Edit2, Globe, Lock, Pin, Plus, Radio, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatTicketDate } from "@/lib/formatters";
import {
  type AnnouncementAudience,
  type AnnouncementCategory,
  type AnnouncementItem,
  type CreateAnnouncementInput,
  createAnnouncement,
  deleteAnnouncement,
  type UpdateAnnouncementInput,
  updateAnnouncement,
} from "@/server/announcements";

import { AnnouncementDialog } from "./announcement-dialog";
import { DeleteAnnouncementDialog } from "./delete-announcement-dialog";

interface AnnouncementsPageProps {
  initialAnnouncements: AnnouncementItem[];
}

type FilterStatus = "all" | "active" | "expired" | "pinned";

export function AnnouncementsPage({ initialAnnouncements }: AnnouncementsPageProps) {
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>(initialAnnouncements);
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [, startTransition] = useTransition();

  const searchQuery = searchParams.get("q") ?? "";
  const rawStatusFilter = searchParams.get("status");
  const statusFilter: FilterStatus =
    rawStatusFilter === "active" || rawStatusFilter === "expired" || rawStatusFilter === "pinned"
      ? rawStatusFilter
      : "all";
  const categoryFilter = searchParams.get("category") ?? "all";
  const audienceFilter = searchParams.get("audience") ?? "all";
  const [searchInput, setSearchInput] = useState(searchQuery);

  const updateParams = useCallback(
    (updates: Record<string, string | null>) => {
      const params = new URLSearchParams(searchParams.toString());
      for (const [key, value] of Object.entries(updates)) {
        if (value === null || value === "" || value === "all") {
          params.delete(key);
        } else {
          params.set(key, value);
        }
      }

      startTransition(() => router.push(params.size > 0 ? `${pathname}?${params.toString()}` : pathname));
    },
    [pathname, router, searchParams],
  );

  useEffect(() => {
    setSearchInput(searchQuery);
  }, [searchQuery]);

  useEffect(() => {
    const currentQuery = searchQuery.trim();
    if (searchInput.trim() === currentQuery) return;

    const timer = setTimeout(() => updateParams({ q: searchInput.trim() || null }), 300);
    return () => clearTimeout(timer);
  }, [searchInput, searchQuery, updateParams]);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingAnnouncement, setEditingAnnouncement] = useState<AnnouncementItem | null>(null);

  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deletingAnnouncement, setDeletingAnnouncement] = useState<AnnouncementItem | null>(null);

  // Filtered announcements
  const filteredAnnouncements = useMemo(() => {
    const now = Date.now();
    return announcements.filter((a) => {
      // Search query
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase();
        const matchTitle = a.title.toLowerCase().includes(query);
        const matchBody = a.body.toLowerCase().includes(query);
        if (!matchTitle && !matchBody) return false;
      }

      // Category filter
      if (categoryFilter !== "all" && a.category !== categoryFilter) {
        return false;
      }

      // Audience filter
      if (audienceFilter !== "all" && a.audience !== audienceFilter) {
        return false;
      }

      // Status filter
      const isExp = a.expires_at ? new Date(a.expires_at).getTime() <= now : false;
      if (statusFilter === "active" && isExp) return false;
      if (statusFilter === "expired" && !isExp) return false;
      if (statusFilter === "pinned" && !a.is_pinned) return false;

      return true;
    });
  }, [announcements, searchQuery, categoryFilter, audienceFilter, statusFilter]);

  const handleDialogSubmit = async (
    data: CreateAnnouncementInput | UpdateAnnouncementInput,
  ): Promise<{ success: boolean; error?: string | null }> => {
    if (editingAnnouncement) {
      const res = await updateAnnouncement(editingAnnouncement.id, data);
      if (res.success) {
        toast.success("公告已成功更新");
        setAnnouncements((prev) => {
          const next = prev.map((item) =>
            item.id === editingAnnouncement.id
              ? {
                  ...item,
                  ...data,
                  updated_at: new Date().toISOString(),
                }
              : item,
          );
          return next.sort((a, b) => {
            if (a.is_pinned !== b.is_pinned) return a.is_pinned ? -1 : 1;
            return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
          });
        });
        return { success: true };
      }
      return { success: false, error: res.error };
    }

    const res = await createAnnouncement(data as CreateAnnouncementInput);
    if (res.success && res.id) {
      toast.success("公告發佈成功");
      // Add optimistic item
      const newItem: AnnouncementItem = {
        id: res.id,
        title: data.title ?? "",
        body: data.body ?? "",
        category: (data as CreateAnnouncementInput).category ?? "general",
        audience: (data.audience as AnnouncementAudience) ?? "all",
        is_pinned: Boolean(data.is_pinned),
        author_id: null,
        published_at: data.published_at ?? new Date().toISOString(),
        expires_at: data.expires_at ?? null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        author: { display_name: "我" },
      };
      setAnnouncements((prev) => {
        const next = [newItem, ...prev];
        return next.sort((a, b) => {
          if (a.is_pinned !== b.is_pinned) return a.is_pinned ? -1 : 1;
          return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
        });
      });
      return { success: true };
    }
    return { success: false, error: res.error };
  };

  const handleDeleteConfirm = async () => {
    if (!deletingAnnouncement) return;
    const res = await deleteAnnouncement(deletingAnnouncement.id);
    if (res.success) {
      toast.success("公告已刪除");
      setAnnouncements((prev) => prev.filter((item) => item.id !== deletingAnnouncement.id));
    } else {
      toast.error(res.error ?? "刪除失敗");
    }
  };

  const renderAudienceBadge = (audience: AnnouncementAudience) => {
    switch (audience) {
      case "all":
        return (
          <Badge variant="info" className="gap-1">
            <Radio className="size-3" aria-hidden="true" />
            全體對象
          </Badge>
        );
      case "internal":
        return (
          <Badge variant="secondary" className="gap-1">
            <Lock className="size-3" aria-hidden="true" />
            僅內部
          </Badge>
        );
      case "public":
        return (
          <Badge variant="warning" className="gap-1">
            <Globe className="size-3" aria-hidden="true" />
            前台公開
          </Badge>
        );
    }
  };

  const renderCategoryBadge = (category: AnnouncementCategory) => {
    switch (category) {
      case "system_maintenance":
        return (
          <Badge variant="info" className="shrink-0">
            系統維護
          </Badge>
        );
      case "outage":
        return (
          <Badge variant="destructive" className="shrink-0">
            停機通知
          </Badge>
        );
      case "policy":
        return (
          <Badge variant="outline" className="shrink-0">
            政策公告
          </Badge>
        );
      default:
        return (
          <Badge variant="secondary" className="text-muted-foreground shrink-0">
            一般公告
          </Badge>
        );
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-foreground text-2xl font-bold tracking-tight">公告管理</h1>
          <p className="text-muted-foreground text-sm">
            發佈全校修繕營運通知、重要停機提醒，並可自訂可見對象與置頂排程。
          </p>
        </div>

        <Button
          onClick={() => {
            setEditingAnnouncement(null);
            setDialogOpen(true);
          }}
          className="gap-1.5 self-start sm:self-auto"
        >
          <Plus className="size-4" aria-hidden="true" />
          發佈新公告
        </Button>
      </div>

      {/* Filter and Search Bar */}
      <Card className="border-border">
        <CardContent className="p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1">
              <Search
                className="text-muted-foreground absolute top-1/2 left-3 size-4 -translate-y-1/2"
                aria-hidden="true"
              />
              <Input
                placeholder="搜尋公告標題或內容關鍵字…"
                aria-label="搜尋公告標題或內容關鍵字"
                value={searchQuery}
                onChange={(e) => setSearchInput(e.target.value)}
                className="pl-9"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="border-border bg-muted/30 flex rounded-lg border p-1">
                <button
                  type="button"
                  aria-pressed={statusFilter === "all"}
                  onClick={() => updateParams({ status: null })}
                  className={`focus-visible:ring-ring rounded-md px-2.5 py-1 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:outline-hidden ${
                    statusFilter === "all"
                      ? "bg-background text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  全部
                </button>
                <button
                  type="button"
                  aria-pressed={statusFilter === "active"}
                  onClick={() => updateParams({ status: "active" })}
                  className={`focus-visible:ring-ring rounded-md px-2.5 py-1 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:outline-hidden ${
                    statusFilter === "active"
                      ? "bg-background text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  生效中
                </button>
                <button
                  type="button"
                  aria-pressed={statusFilter === "pinned"}
                  onClick={() => updateParams({ status: "pinned" })}
                  className={`focus-visible:ring-ring rounded-md px-2.5 py-1 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:outline-hidden ${
                    statusFilter === "pinned"
                      ? "bg-background text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  置頂
                </button>
                <button
                  type="button"
                  aria-pressed={statusFilter === "expired"}
                  onClick={() => updateParams({ status: "expired" })}
                  className={`focus-visible:ring-ring rounded-md px-2.5 py-1 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:outline-hidden ${
                    statusFilter === "expired"
                      ? "bg-background text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  已到期
                </button>
              </div>

              <select
                value={categoryFilter}
                onChange={(e) => updateParams({ category: e.target.value })}
                aria-label="公告分類篩選"
                className="border-border bg-background text-foreground focus-visible:ring-ring h-8 rounded-lg border px-2.5 text-xs focus-visible:ring-2 focus-visible:outline-hidden"
              >
                <option value="all">所有分類</option>
                <option value="general">一般公告</option>
                <option value="system_maintenance">系統維護</option>
                <option value="outage">停機通知</option>
                <option value="policy">政策公告</option>
              </select>

              <select
                value={audienceFilter}
                onChange={(e) => updateParams({ audience: e.target.value })}
                aria-label="公告受眾篩選"
                className="border-border bg-background text-foreground focus-visible:ring-ring h-8 rounded-lg border px-2.5 text-xs focus-visible:ring-2 focus-visible:outline-hidden"
              >
                <option value="all">所有受眾</option>
                <option value="internal">僅內部</option>
                <option value="public">僅公開</option>
              </select>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Announcements Table */}
      <Card className="border-border">
        <CardHeader className="pb-3">
          <CardTitle className="text-base">公告列表</CardTitle>
          <CardDescription>
            共 {filteredAnnouncements.length} 則公告。置頂公告將依序排在前端，並標示圖示。
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-12 text-center">置頂</TableHead>
                  <TableHead className="min-w-[200px]">標題與內文</TableHead>
                  <TableHead className="w-28">受眾範圍</TableHead>
                  <TableHead className="w-40">發佈時間</TableHead>
                  <TableHead className="w-40">到期時間</TableHead>
                  <TableHead className="w-28">發佈者</TableHead>
                  <TableHead className="w-24 text-right">操作</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredAnnouncements.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="text-muted-foreground h-32 text-center text-sm">
                      <Empty>
                        <EmptyHeader>
                          <EmptyDescription>查無符合條件的公告</EmptyDescription>
                        </EmptyHeader>
                      </Empty>
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredAnnouncements.map((item) => {
                    const isExp = item.expires_at ? new Date(item.expires_at).getTime() <= Date.now() : false;
                    const isEdited = new Date(item.updated_at).getTime() - new Date(item.created_at).getTime() > 1000;

                    return (
                      <TableRow key={item.id} className={isExp ? "bg-muted/20 opacity-60" : ""}>
                        <TableCell className="text-center">
                          {item.is_pinned ? (
                            <Pin className="text-primary inline size-4" aria-hidden="true" />
                          ) : (
                            <span className="text-muted-foreground/30">-</span>
                          )}
                        </TableCell>

                        <TableCell>
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              {renderCategoryBadge(item.category)}
                              <span className="text-foreground font-semibold">{item.title}</span>
                              {isExp && (
                                <Badge variant="secondary" className="text-muted-foreground">
                                  已到期
                                </Badge>
                              )}
                              {isEdited && (
                                <Badge variant="outline" className="text-muted-foreground">
                                  已編輯
                                </Badge>
                              )}
                            </div>
                            <p className="text-muted-foreground line-clamp-2 text-xs leading-relaxed">{item.body}</p>
                          </div>
                        </TableCell>

                        <TableCell>{renderAudienceBadge(item.audience)}</TableCell>

                        <TableCell className="text-muted-foreground text-xs whitespace-nowrap">
                          {formatTicketDate(item.published_at)}
                        </TableCell>

                        <TableCell className="text-muted-foreground text-xs whitespace-nowrap">
                          {item.expires_at ? (
                            <span className={isExp ? "text-destructive/80 font-medium" : ""}>
                              {formatTicketDate(item.expires_at)}
                            </span>
                          ) : (
                            <span className="text-muted-foreground/50">永不過期</span>
                          )}
                        </TableCell>

                        <TableCell className="text-muted-foreground text-xs whitespace-nowrap">
                          {item.author?.display_name || "系統人員"}
                        </TableCell>

                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => {
                                setEditingAnnouncement(item);
                                setDialogOpen(true);
                              }}
                              aria-label="編輯公告"
                              title="編輯"
                            >
                              <Edit2 className="text-muted-foreground size-3.5" aria-hidden="true" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => {
                                setDeletingAnnouncement(item);
                                setDeleteDialogOpen(true);
                              }}
                              aria-label="刪除公告"
                              title="刪除"
                              className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                            >
                              <Trash2 className="size-3.5" aria-hidden="true" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {/* Edit / Create Dialog */}
      <AnnouncementDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        announcement={editingAnnouncement}
        onSubmit={handleDialogSubmit}
      />

      {/* Delete Confirmation Alert Dialog */}
      <DeleteAnnouncementDialog
        open={deleteDialogOpen}
        onOpenChange={setDeleteDialogOpen}
        announcement={deletingAnnouncement}
        onConfirm={handleDeleteConfirm}
      />
    </div>
  );
}
