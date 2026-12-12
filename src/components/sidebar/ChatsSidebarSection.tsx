import {
  Check,
  Clock,
  Ellipsis,
  Folder,
  FolderPlus,
  Layers,
  Pencil,
  Pin,
  PinOff,
  Trash2,
  X,
} from "lucide-react";
import { useReducedMotion } from "motion/react";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { TaskIcon } from "@/components/TaskIcon";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import { isRtlLang } from "@/i18n";
import { fa } from "@/lib/rtl";
import { useApp, type ChatGroup, type ChatSession, type GroupColor } from "@/lib/store";
import { taskText } from "@/lib/tasks";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { SidebarGroupHeader } from "./SidebarGroupHeader";
import { SidebarSectionHeader } from "./SidebarSectionHeader";
import { colorMeta, GROUP_COLORS } from "./types";

const SIDEBAR_SECTION_STEP = 25;

type ArchiveView = "time" | "task" | "group";

const ChatRow = memo(function ChatRow({
  session,
  active,
  onPick,
  onCreateGroupForSession,
}: {
  session: ChatSession;
  active: boolean;
  onPick: () => void;
  onCreateGroupForSession: (sessionId: string) => void;
}) {
  const { t } = useTranslation();
  const reducedMotion = useReducedMotion();
  const groups = useApp((s) => s.settings.groups);
  const live = useApp((s) => s.running?.sessionId === session.id);
  const renameSession = useApp((s) => s.renameSession);
  const togglePin = useApp((s) => s.togglePin);
  const setSessionGroup = useApp((s) => s.setSessionGroup);
  const deleteSession = useApp((s) => s.deleteSession);

  const [renaming, setRenaming] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const canceledRef = useRef(false);

  const group = session.groupId ? groups.find((g) => g.id === session.groupId) : undefined;

  useEffect(() => {
    if (renaming) {
      canceledRef.current = false;
      requestAnimationFrame(() => inputRef.current?.select());
    }
  }, [renaming]);

  const finishRename = (save: boolean) => {
    if (!save) {
      canceledRef.current = true;
      setRenaming(false);
      return;
    }
    if (canceledRef.current) return;
    if (inputRef.current) renameSession(session.id, inputRef.current.value);
    setRenaming(false);
  };

  if (renaming) {
    return (
      <div className="flex h-control items-center rounded-md bg-background px-2 ring-2 ring-ring/40">
        <input
          ref={inputRef}
          defaultValue={session.title}
          dir="auto"
          aria-label={t("sidebar.session.nameAria")}
          className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none"
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              finishRename(true);
            } else if (e.key === "Escape") {
              e.preventDefault();
              finishRename(false);
            }
          }}
          onBlur={() => finishRename(true)}
        />
      </div>
    );
  }

  return (
    <div
      role="button"
      tabIndex={0}
      aria-current={active ? "page" : undefined}
      onClick={onPick}
      onDoubleClick={() => setRenaming(true)}
      onContextMenu={(e) => {
        e.preventDefault();
        setMenuOpen(true);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onPick();
        } else if (e.key === "F2") {
          e.preventDefault();
          setRenaming(true);
        } else if (e.key === "Delete") {
          e.preventDefault();
          deleteSession(session.id);
        }
      }}
      className={cn(
        "group/item relative flex h-control cursor-pointer items-center gap-2 rounded-md px-2 text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
        active
          ? "bg-accent font-medium text-accent-foreground"
          : "font-normal text-foreground hover:bg-accent hover:text-foreground",
      )}
    >
      {live && (
        <span
          className={cn("size-1.5 shrink-0 rounded-full bg-primary", !reducedMotion && "animate-pulse")}
          aria-hidden
        />
      )}
      {session.pinned && <Pin className="size-4 shrink-0 text-muted-foreground" aria-hidden />}
      {group && (
        <span
          className={cn("size-1.5 shrink-0 rounded-full", colorMeta(group.color).dot)}
          title={group.name}
          aria-hidden
        />
      )}

      <span className="min-w-0 flex-1 truncate leading-normal" dir="auto" title={session.title}>
        {session.title}
      </span>

      <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={t("sidebar.session.optionsAria")}
            onClick={(e) => e.stopPropagation()}
            className="grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground opacity-0 transition-opacity outline-none group-hover/item:opacity-100 hover:bg-accent hover:text-foreground focus-visible:opacity-100 aria-expanded:opacity-100"
          >
            <Ellipsis className="size-4" />
          </button>
        </DropdownMenuTrigger>
        {menuOpen && (
          <DropdownMenuContent align="start" className="w-52" onClick={(e) => e.stopPropagation()}>
            <DropdownMenuItem onSelect={() => setRenaming(true)}>
              <Pencil />
              {t("sidebar.session.rename")}
              <Kbd dir="ltr" className="ms-auto bg-transparent">
                F2
              </Kbd>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => togglePin(session.id)}>
              {session.pinned ? <PinOff /> : <Pin />}
              {session.pinned ? t("sidebar.session.unpin") : t("sidebar.session.pin")}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <div className="px-2 py-1 text-xs font-medium text-muted-foreground">
              {t("sidebar.session.moveToGroup")}
            </div>
            {groups.map((g) => (
              <DropdownMenuItem
                key={g.id}
                onSelect={() => setSessionGroup(session.id, session.groupId === g.id ? undefined : g.id)}
              >
                <span className={cn("size-2 rounded-full", colorMeta(g.color).dot)} />
                <span className="truncate">{g.name}</span>
                {session.groupId === g.id && <Check className="ms-auto size-4 text-primary" />}
              </DropdownMenuItem>
            ))}
            {session.groupId && (
              <DropdownMenuItem onSelect={() => setSessionGroup(session.id, undefined)}>
                <X />
                {t("sidebar.session.removeFromGroup")}
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onSelect={() => onCreateGroupForSession(session.id)}>
              <FolderPlus />
              {t("sidebar.session.createGroupEllipsis")}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={() => deleteSession(session.id)}>
              <Trash2 />
              {t("sidebar.session.delete")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        )}
      </DropdownMenu>
    </div>
  );
});

export function ChatsSidebarSection({ onNavigate }: { onNavigate?: () => void }) {
  const { t, i18n } = useTranslation();
  const isRtl = isRtlLang(i18n.language);

  const sessions = useApp((s) => s.sessions);
  const tasks = useApp((s) => s.tasks);
  const groups = useApp((s) => s.settings.groups);
  const activeSessionId = useApp((s) => s.activeSessionId);
  const selectSession = useApp((s) => s.selectSession);
  const newChat = useApp((s) => s.newChat);
  const clearAllSessions = useApp((s) => s.clearAllSessions);
  const createGroup = useApp((s) => s.createGroup);
  const renameGroup = useApp((s) => s.renameGroup);
  const deleteGroup = useApp((s) => s.deleteGroup);
  const setSessionGroup = useApp((s) => s.setSessionGroup);

  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [view, setView] = useState<ArchiveView>("time");
  const [taskFilter, setTaskFilter] = useState<string>("all");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [sectionLimits, setSectionLimits] = useState<Record<string, number>>({});
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  // Group create / edit dialog
  const [groupDialogOpen, setGroupDialogOpen] = useState(false);
  const [editingGroup, setEditingGroup] = useState<ChatGroup | null>(null);
  const [pendingSessionForGroup, setPendingSessionForGroup] = useState<string | null>(null);
  const [groupName, setGroupName] = useState("");
  const [groupColor, setGroupColor] = useState<GroupColor>("indigo");

  const openNewGroup = (assignSessionId?: string) => {
    setEditingGroup(null);
    setPendingSessionForGroup(assignSessionId ?? null);
    setGroupName("");
    setGroupColor("indigo");
    setGroupDialogOpen(true);
  };

  const openEditGroup = (g: ChatGroup) => {
    setEditingGroup(g);
    setPendingSessionForGroup(null);
    setGroupName(g.name);
    setGroupColor(g.color);
    setGroupDialogOpen(true);
  };

  const submitGroup = () => {
    const trimmed = groupName.trim();
    if (!trimmed) return;
    if (editingGroup) {
      renameGroup(editingGroup.id, trimmed, groupColor);
    } else {
      const created = createGroup(trimmed, groupColor);
      if (created && pendingSessionForGroup) {
        setSessionGroup(pendingSessionForGroup, created.id);
      }
    }
    setGroupDialogOpen(false);
  };

  const toggleSection = (key: string) => setCollapsed((c) => ({ ...c, [key]: !c[key] }));

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sessions.filter((s) => {
      if (taskFilter !== "all" && s.taskId !== taskFilter) return false;
      if (!q) return true;
      if (s.title.toLowerCase().includes(q)) return true;
      const taskItem = tasks.find((tk) => tk.id === s.taskId);
      const taskName = taskItem ? taskText(taskItem, "name").toLowerCase() : "";
      if (taskName.includes(q) || (taskItem?.name.toLowerCase().includes(q) ?? false)) return true;
      const groupTitle = groups.find((g) => g.id === s.groupId)?.name.toLowerCase() ?? "";
      if (groupTitle.includes(q)) return true;
      return s.messages.some(
        (m) => (m.text ?? "").toLowerCase().includes(q) || (m.file?.name ?? "").toLowerCase().includes(q),
      );
    });
  }, [sessions, query, taskFilter, tasks, groups]);

  const sections = useMemo(() => {
    const sorted = [...filtered].sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.updatedAt - a.updatedAt);

    if (view === "task") {
      const map = new Map<string, ChatSession[]>();
      for (const s of sorted) {
        const key = s.taskId || "other";
        map.set(key, [...(map.get(key) ?? []), s]);
      }
      const order = [
        ...tasks.map((tk) => tk.id),
        ...Array.from(map.keys()).filter((k) => !tasks.some((tk) => tk.id === k)),
      ];
      return order
        .filter((k) => map.has(k))
        .map((k) => {
          const taskItem = tasks.find((x) => x.id === k);
          return {
            key: `task:${k}`,
            label: taskItem ? taskText(taskItem, "name") : t("sidebar.otherTasks"),
            icon: taskItem?.icon ?? "",
            taskId: taskItem?.id ?? "",
            group: undefined as ChatGroup | undefined,
            items: map.get(k)!,
          };
        });
    }

    if (view === "group") {
      const result: {
        key: string;
        label: string;
        icon: string;
        taskId: string;
        group?: ChatGroup;
        items: ChatSession[];
      }[] = [];
      for (const g of groups) {
        const items = sorted.filter((s) => s.groupId === g.id);
        result.push({ key: `grp:${g.id}`, label: g.name, icon: "", taskId: "", group: g, items });
      }
      const ungrouped = sorted.filter((s) => !s.groupId || !groups.some((g) => g.id === s.groupId));
      if (ungrouped.length > 0 || groups.length === 0) {
        result.push({ key: "grp:__none", label: t("sidebar.ungrouped"), icon: "", taskId: "", items: ungrouped });
      }
      return result;
    }

    // One plain list, newest edit first; pinned chats stay on top, as pinning asks.
    const items = [...filtered].sort(
      (a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.updatedAt - a.updatedAt,
    );
    return items.length === 0
      ? []
      : [
          {
            key: "time:all",
            label: "",
            icon: "",
            taskId: "",
            group: undefined as ChatGroup | undefined,
            items,
          },
        ];
  }, [filtered, view, tasks, groups, t]);

  const usedTaskIds = Array.from(new Set(sessions.map((s) => s.taskId).filter(Boolean)));
  const activeTaskItem = taskFilter !== "all" ? tasks.find((tk) => tk.id === taskFilter) : undefined;
  const activeTaskName = activeTaskItem ? taskText(activeTaskItem, "name") : null;
  const hasCustomView = view !== "time" || taskFilter !== "all";

  const resetAllFilters = () => {
    setQuery("");
    setSearchOpen(false);
    setView("time");
    setTaskFilter("all");
  };

  const menuContent = (
    <>
      <div className="px-2 py-1 text-xs font-medium text-muted-foreground">
        {t("sidebar.viewMenu.layoutHeading")}
      </div>
      <DropdownMenuItem onSelect={() => setView("time")}>
        <Clock />
        {t("sidebar.viewMenu.byTime")}
        {view === "time" && <Check className="ms-auto size-4 text-primary" />}
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={() => setView("task")}>
        <Layers />
        {t("sidebar.viewMenu.byTask")}
        {view === "task" && <Check className="ms-auto size-4 text-primary" />}
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={() => setView("group")}>
        <Folder />
        {t("sidebar.viewMenu.byGroup")}
        {view === "group" && <Check className="ms-auto size-4 text-primary" />}
      </DropdownMenuItem>

      {usedTaskIds.length > 1 && (
        <>
          <DropdownMenuSeparator />
          <div className="px-2 py-1 text-xs font-medium text-muted-foreground">
            {t("sidebar.viewMenu.filterHeading")}
          </div>
          <DropdownMenuItem onSelect={() => setTaskFilter("all")}>
            <span>{t("sidebar.viewMenu.allTasks")}</span>
            {taskFilter === "all" && <Check className="ms-auto size-4 text-primary" />}
          </DropdownMenuItem>
          {usedTaskIds.map((tid) => {
            const taskItem = tasks.find((x) => x.id === tid);
            if (!taskItem) return null;
            return (
              <DropdownMenuItem key={tid} onSelect={() => setTaskFilter(tid)}>
                <TaskIcon icon={taskItem.icon} id={taskItem.id} className="size-4" />
                <span className="truncate">{taskText(taskItem, "name")}</span>
                {taskFilter === tid && <Check className="ms-auto size-4 text-primary" />}
              </DropdownMenuItem>
            );
          })}
        </>
      )}

      <DropdownMenuSeparator />
      <DropdownMenuItem onSelect={() => openNewGroup()}>
        <FolderPlus />
        {t("sidebar.viewMenu.createCustomGroup")}
      </DropdownMenuItem>

      {sessions.length > 0 && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => setConfirmClearOpen(true)}>
            <Trash2 />
            {t("sidebar.clearAllChats")}
          </DropdownMenuItem>
        </>
      )}
    </>
  );

  const activeBanner = hasCustomView ? (
    <div className="flex items-center justify-between gap-2 rounded-md bg-accent px-2 py-1 text-xs text-accent-foreground">
      <span className="truncate font-medium">
        {view === "group"
          ? t("sidebar.activeView.groups")
          : view === "task"
            ? t("sidebar.activeView.tasks")
            : t("sidebar.activeView.filter", { name: activeTaskName ?? "" })}
        {view !== "time" && activeTaskName ? ` · ${activeTaskName}` : ""}
      </span>
      <div className="flex shrink-0 items-center gap-1">
        {view === "group" && (
          <button
            type="button"
            onClick={() => openNewGroup()}
            className="rounded-sm px-2 py-0.5 text-xs font-medium text-primary hover:bg-accent outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {t("sidebar.activeView.addGroup")}
          </button>
        )}
        <Tooltip>
          <TooltipTrigger asChild>
          <button
            type="button"
            aria-label={t("sidebar.activeView.resetAria")}
            onClick={() => {
              setView("time");
              setTaskFilter("all");
            }}
            className="grid size-5 place-items-center rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="size-3" />
          </button>
          </TooltipTrigger>
          <TooltipContent>{t("sidebar.activeView.resetAria")}</TooltipContent>
        </Tooltip>
      </div>
    </div>
  ) : undefined;

  return (
    <>
      <SidebarSectionHeader
        title={t("sidebar.sectionHeaders.chats")}
        query={query}
        searchOpen={searchOpen}
        searchPlaceholder={t("sidebar.searchPlaceholder")}
        showSearch={sessions.length > 0}
        hasActiveMenuFilter={hasCustomView}
        menuContent={menuContent}
        activeBanner={activeBanner}
        onQueryChange={setQuery}
        onSearchOpenChange={setSearchOpen}
      />

      <nav className="min-h-0 flex-1 overflow-y-auto px-3 pb-3" aria-label={t("sidebar.chatsAria")}>
        {sessions.length === 0 && view !== "group" ? (
          <div className="flex flex-col items-center gap-2 px-3 py-6 text-center">
            <p className="text-xs text-muted-foreground">{t("sidebar.empty.title")}</p>
            <button
              type="button"
              onClick={() => {
                newChat();
                onNavigate?.();
              }}
              className="text-xs font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
            >
              {t("sidebar.newChat")}
            </button>
          </div>
        ) : sections.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-3 py-6 text-center">
            <p className="text-xs text-muted-foreground">{t("sidebar.empty.noMatches")}</p>
            <button
              type="button"
              onClick={resetAllFilters}
              className="text-xs font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
            >
              {t("sidebar.resetFilters")}
            </button>
          </div>
        ) : (
          sections.map((sec) => {
            const isCollapsed = !!collapsed[sec.key];
            return (
              <section key={sec.key} className="mt-2">
                {sec.label && (
                <SidebarGroupHeader
                  label={sec.label}
                  collapsed={isCollapsed}
                  isRtl={isRtl}
                  onToggle={() => toggleSection(sec.key)}
                  leading={
                    sec.group ? (
                      <span className={cn("size-1.5 shrink-0 rounded-full", colorMeta(sec.group.color).dot)} />
                    ) : sec.taskId ? (
                      <TaskIcon icon={sec.icon} id={sec.taskId} className="size-3 shrink-0 text-muted-foreground" />
                    ) : undefined
                  }
                  trailing={
                    sec.group ? (
                      <DropdownMenu>
                        <Tooltip>
                          <TooltipTrigger asChild>
                          <DropdownMenuTrigger asChild>
                            <button
                              type="button"
                              aria-label={t("sidebar.groupMenu.optionsAria")}
                              className="grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground opacity-0 transition-opacity group-hover/sec:opacity-100 hover:bg-accent hover:text-foreground focus-visible:opacity-100 aria-expanded:opacity-100 outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              <Ellipsis className="size-4" />
                            </button>
                          </DropdownMenuTrigger>
                          </TooltipTrigger>
                          <TooltipContent>{t("sidebar.groupMenu.optionsAria")}</TooltipContent>
                        </Tooltip>
                        <DropdownMenuContent align="start" className="w-40">
                          <DropdownMenuItem onSelect={() => openEditGroup(sec.group!)}>
                            <Pencil />
                            {t("sidebar.groupMenu.edit")}
                          </DropdownMenuItem>
                          <DropdownMenuItem variant="destructive" onSelect={() => deleteGroup(sec.group!.id)}>
                            <Trash2 />
                            {t("sidebar.groupMenu.delete")}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    ) : undefined
                  }
                />
                )}

                {!isCollapsed &&
                  (() => {
                    const limit = sectionLimits[sec.key] ?? SIDEBAR_SECTION_STEP;
                    const shownItems = sec.items.length > limit ? sec.items.slice(0, limit) : sec.items;
                    const remaining = sec.items.length - shownItems.length;
                    return (
                      <div className="flex flex-col gap-1">
                        {sec.items.length === 0 ? (
                          <p className="px-2 py-1 text-xs text-muted-foreground">{t("sidebar.emptyGroup")}</p>
                        ) : (
                          <>
                            {shownItems.map((s) => (
                              <ChatRow
                                key={s.id}
                                session={s}
                                active={s.id === activeSessionId}
                                onPick={() => {
                                  selectSession(s.id);
                                  onNavigate?.();
                                }}
                                onCreateGroupForSession={(sid) => openNewGroup(sid)}
                              />
                            ))}
                            {remaining > 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setSectionLimits((cur) => ({
                                    ...cur,
                                    [sec.key]: (cur[sec.key] ?? SIDEBAR_SECTION_STEP) + SIDEBAR_SECTION_STEP,
                                  }))
                                }
                                className="flex h-8 items-center rounded-md px-2 text-start text-xs font-medium text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                              >
                                {t("sidebar.showMore", { count: remaining, n: fa(remaining) })}
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    );
                  })()}
              </section>
            );
          })
        )}
      </nav>

      {/* Create / Edit Group Dialog */}
      <Dialog open={groupDialogOpen} onOpenChange={setGroupDialogOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>
              {editingGroup ? t("sidebar.groupDialog.editTitle") : t("sidebar.groupDialog.createTitle")}
            </DialogTitle>
            <DialogDescription>{t("sidebar.groupDialog.description")}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3 py-1">
            <Input
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              placeholder={t("sidebar.groupDialog.namePlaceholder")}
              dir="auto"
              autoFocus
              onKeyDown={(e) => {
                if (e.key === "Enter") submitGroup();
              }}
            />
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground">{t("sidebar.groupDialog.colorLabel")}</span>
              <div className="flex items-center gap-2">
                {GROUP_COLORS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    aria-label={t(c.labelKey)}
                    onClick={() => setGroupColor(c.id)}
                    className={cn(
                      "grid size-6 place-items-center rounded-full transition-transform outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-popover",
                      c.dot,
                      groupColor === c.id
                        ? "scale-110 ring-2 ring-ring ring-offset-2 ring-offset-background"
                        : "opacity-75 hover:opacity-100",
                    )}
                  >
                    {groupColor === c.id && <span className="size-2 rounded-full bg-background" aria-hidden />}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <DialogFooter className="gap-2 sm:justify-start">
            <Button onClick={submitGroup} disabled={!groupName.trim()}>
              {editingGroup ? t("sidebar.groupDialog.save") : t("sidebar.groupDialog.create")}
            </Button>
            <Button variant="ghost" onClick={() => setGroupDialogOpen(false)}>
              {t("common.cancel")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirm Clear All Dialog */}
      <Dialog open={confirmClearOpen} onOpenChange={setConfirmClearOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("sidebar.clearAllDialog.title")}</DialogTitle>
            <DialogDescription className="leading-7">
              {t("sidebar.clearAllDialog.description", { count: sessions.length, n: fa(sessions.length) })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:justify-start">
            <Button
              variant="destructive"
              onClick={() => {
                clearAllSessions();
                setConfirmClearOpen(false);
              }}
            >
              {t("sidebar.clearAllDialog.confirm")}
            </Button>
            <Button variant="ghost" onClick={() => setConfirmClearOpen(false)}>
              {t("common.cancel")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
