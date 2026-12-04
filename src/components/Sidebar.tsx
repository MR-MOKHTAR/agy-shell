import {
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Ellipsis,
  Folder,
  FolderPlus,
  FolderSync,
  Layers,
  LibraryBig,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  Pencil,
  Pin,
  PinOff,
  Search,
  SlidersHorizontal,
  SquarePen,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-react";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";

import { Logo, TaskIcon } from "@/components/TaskIcon";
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
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { isRtlLang } from "@/i18n";
import { fa } from "@/lib/rtl";
import { jobStats, useJobs } from "@/lib/jobs/store";
import type { Job, JobRuntime } from "@/lib/jobs/types";
import { useLibrary } from "@/lib/library/store";
import { useApp, type ChatGroup, type ChatSession, type GroupColor } from "@/lib/store";
import { taskText } from "@/lib/tasks";
import { cn } from "@/lib/utils";

const DAY = 24 * 60 * 60 * 1000;
const SIDEBAR_SECTION_STEP = 25;
const SIDEBAR_JOBS_PREVIEW = 5;

function JobSidebarRow({
  job,
  runtime,
  active,
  onPick,
}: {
  job: Job;
  runtime?: JobRuntime;
  active: boolean;
  onPick: () => void;
}) {
  const { t } = useTranslation();
  const stats = jobStats(job);
  const pct = Math.round(stats.percent);
  const isRunning = job.status === "running";
  const isWaitingQuota = runtime?.phase.kind === "waiting-quota";
  const hasErrors = stats.files.error > 0;

  let statusIcon: React.ReactNode;
  if (isRunning) {
    statusIcon = (
      <span
        className="size-3.5 shrink-0 animate-spin rounded-full border-2 border-primary/25 border-t-primary"
        aria-hidden
      />
    );
  } else if (isWaitingQuota) {
    statusIcon = <Clock className="size-3.5 shrink-0 text-warning" />;
  } else if (job.status === "paused") {
    statusIcon = <Pause className="size-3.5 shrink-0 text-warning" />;
  } else if (job.status === "done" && !hasErrors) {
    statusIcon = <CheckCircle2 className="size-3.5 shrink-0 text-success" />;
  } else {
    statusIcon = <TriangleAlert className="size-3.5 shrink-0 text-warning" />;
  }

  return (
    <button
      type="button"
      onClick={onPick}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group/job flex w-full flex-col gap-1 rounded-xl px-2.5 py-1.5 text-start transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
        active ? "sidebar-item-active" : "text-foreground/85 hover:bg-foreground/5 hover:text-foreground",
      )}
    >
      <div className="flex items-center gap-2">
        {statusIcon}
        <span className="min-w-0 flex-1 truncate text-xs font-medium" dir="auto">
          {job.title}
        </span>
        <span className="shrink-0 text-[0.625rem] text-muted-foreground tabular-nums">
          {t("common.percent", { value: fa(pct) })}
        </span>
      </div>
      <div className="h-1 w-full overflow-hidden rounded-full bg-foreground/10">
        <div
          className={cn(
            "h-full rounded-full transition-[width] duration-300",
            job.status === "done" && !hasErrors
              ? "bg-success"
              : job.status === "canceled" || hasErrors
                ? "bg-warning"
                : "bg-primary",
          )}
          style={{ width: `${Math.max(isRunning ? 4 : 0, Math.min(100, pct))}%` }}
        />
      </div>
    </button>
  );
}

type ArchiveView = "time" | "task" | "group";
type TimeGroupKey = "pinned" | "today" | "yesterday" | "last7Days" | "last30Days" | "older";

const GROUP_COLORS: { id: GroupColor; dot: string; labelKey: `sidebar.colors.${GroupColor}` }[] = [
  { id: "indigo", dot: "bg-indigo-500", labelKey: "sidebar.colors.indigo" },
  { id: "emerald", dot: "bg-emerald-500", labelKey: "sidebar.colors.emerald" },
  { id: "amber", dot: "bg-amber-500", labelKey: "sidebar.colors.amber" },
  { id: "rose", dot: "bg-rose-500", labelKey: "sidebar.colors.rose" },
  { id: "sky", dot: "bg-sky-500", labelKey: "sidebar.colors.sky" },
  { id: "violet", dot: "bg-violet-500", labelKey: "sidebar.colors.violet" },
];

function colorMeta(color?: string) {
  return GROUP_COLORS.find((c) => c.id === color) ?? GROUP_COLORS[0];
}

function groupOf(s: ChatSession, todayStart: number): TimeGroupKey {
  if (s.pinned) return "pinned";
  if (s.updatedAt >= todayStart) return "today";
  if (s.updatedAt >= todayStart - DAY) return "yesterday";
  if (s.updatedAt >= todayStart - 7 * DAY) return "last7Days";
  if (s.updatedAt >= todayStart - 30 * DAY) return "last30Days";
  return "older";
}

const GROUP_ORDER: TimeGroupKey[] = ["pinned", "today", "yesterday", "last7Days", "last30Days", "older"];

const SessionItem = memo(function SessionItem({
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
  const tasks = useApp((s) => s.tasks);
  const groups = useApp((s) => s.settings.groups);
  const live = useApp((s) => s.running?.sessionId === session.id);
  const renameSession = useApp((s) => s.renameSession);
  const togglePin = useApp((s) => s.togglePin);
  const setSessionGroup = useApp((s) => s.setSessionGroup);
  const deleteSession = useApp((s) => s.deleteSession);
  const [renaming, setRenaming] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const task = tasks.find((t) => t.id === session.taskId);
  const group = session.groupId ? groups.find((g) => g.id === session.groupId) : undefined;

  useEffect(() => {
    if (renaming) requestAnimationFrame(() => input.current?.select());
  }, [renaming]);

  const finishRename = (save: boolean) => {
    if (save && input.current) renameSession(session.id, input.current.value);
    setRenaming(false);
  };

  if (renaming) {
    return (
      <div className="flex items-center gap-2 rounded-xl bg-background/70 px-2 py-1.5 ring-2 ring-primary/40">
        <input
          ref={input}
          defaultValue={session.title}
          dir="auto"
          aria-label={t("sidebar.session.nameAria")}
          className="min-w-0 flex-1 bg-transparent text-[0.8125rem] outline-none"
          onKeyDown={(e) => {
            if (e.key === "Enter") finishRename(true);
            if (e.key === "Escape") finishRename(false);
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
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onPick();
        }
        if (e.key === "F2") setRenaming(true);
        if (e.key === "Delete") deleteSession(session.id);
      }}
      onDoubleClick={() => setRenaming(true)}
      className={cn(
        "group/item relative flex cursor-pointer items-center gap-2.5 rounded-xl px-2 py-1.5 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
        active ? "sidebar-item-active" : "text-foreground/80 hover:bg-foreground/5 hover:text-foreground",
      )}
    >
      <span
        className={cn(
          "relative grid size-7 shrink-0 place-items-center rounded-lg",
          active ? "bg-primary-solid text-primary-foreground" : "bg-muted text-muted-foreground",
        )}
      >
        <TaskIcon icon={task?.icon || ""} id={task?.id || ""} className="size-3.5" />
        {live && (
          <span className="absolute -top-0.5 -end-0.5 size-2.5 animate-pulse rounded-full border-2 border-card bg-primary" />
        )}
      </span>
      <span className="min-w-0 flex-1 truncate text-[0.8125rem]" dir="auto">
        {session.title}
      </span>
      {group && <span className={cn("size-2 shrink-0 rounded-full", colorMeta(group.color).dot)} title={group.name} />}
      <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={t("sidebar.session.optionsAria")}
            onClick={(e) => e.stopPropagation()}
            className="grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground opacity-0 transition-opacity outline-none group-hover/item:opacity-100 hover:bg-foreground/8 hover:text-foreground focus-visible:opacity-100 aria-expanded:opacity-100"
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
            <div className="px-2 py-1 text-[0.6875rem] font-semibold text-muted-foreground">
              {t("sidebar.session.moveToGroup")}
            </div>
            {groups.map((g) => (
              <DropdownMenuItem
                key={g.id}
                onSelect={() => setSessionGroup(session.id, session.groupId === g.id ? undefined : g.id)}
              >
                <span className={cn("size-2.5 rounded-full", colorMeta(g.color).dot)} />
                <span className="truncate">{g.name}</span>
                {session.groupId === g.id && <Check className="ms-auto size-3.5 text-primary" />}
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

export function Sidebar() {
  const { t, i18n } = useTranslation();
  const isRtl = isRtlLang(i18n.language);
  const tooltipSide = isRtl ? "left" : "right";
  const CollapseIcon = isRtl ? PanelRightClose : PanelLeftClose;
  const ExpandIcon = isRtl ? PanelRightOpen : PanelLeftOpen;

  const sidebarOpen = useApp((s) => s.sidebarOpen);
  const setSidebarOpen = useApp((s) => s.setSidebarOpen);
  const sessions = useApp((s) => s.sessions);
  const tasks = useApp((s) => s.tasks);
  const groups = useApp((s) => s.settings.groups);
  const activeSessionId = useApp((s) => s.activeSessionId);
  const mainView = useApp((s) => s.mainView);
  const selectSession = useApp((s) => s.selectSession);
  const openBatchWizard = useApp((s) => s.openBatchWizard);
  const openJob = useApp((s) => s.openJob);
  const openLibrary = useApp((s) => s.openLibrary);
  const clearAllSessions = useApp((s) => s.clearAllSessions);
  const createGroup = useApp((s) => s.createGroup);
  const renameGroup = useApp((s) => s.renameGroup);
  const deleteGroup = useApp((s) => s.deleteGroup);
  const setSessionGroup = useApp((s) => s.setSessionGroup);
  const newChat = useApp((s) => s.newChat);
  const narrow = useMediaQuery("(max-width: 899px)");

  const jobs = useJobs((s) => s.jobs);
  const jobRuntime = useJobs((s) => s.runtime);
  const activeJobId = useJobs((s) => s.activeJobId);
  const libraryCount = useLibrary((s) => s.items.length);

  const [query, setQuery] = useState("");
  const [view, setView] = useState<ArchiveView>("time");
  const [taskFilter, setTaskFilter] = useState<string>("all");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [sectionLimits, setSectionLimits] = useState<Record<string, number>>({});
  const [showAllJobs, setShowAllJobs] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  const runningJob = useMemo(() => jobs.find((j) => j.status === "running"), [jobs]);
  const visibleJobs = useMemo(
    () => (showAllJobs ? jobs : jobs.slice(0, SIDEBAR_JOBS_PREVIEW)),
    [jobs, showAllJobs],
  );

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
      const taskItem = tasks.find((t) => t.id === s.taskId);
      const taskName = taskItem ? taskText(taskItem, "name").toLowerCase() : "";
      if (taskName.includes(q) || (taskItem?.name.toLowerCase().includes(q) ?? false)) return true;
      const groupTitle = groups.find((g) => g.id === s.groupId)?.name.toLowerCase() ?? "";
      if (groupTitle.includes(q)) return true;
      return s.messages.some(
        (m) => (m.text ?? "").toLowerCase().includes(q) || (m.file?.name ?? "").toLowerCase().includes(q),
      );
    });
  }, [sessions, query, taskFilter, tasks, groups, t]);

  const sections = useMemo(() => {
    const sorted = [...filtered].sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.updatedAt - a.updatedAt);

    if (view === "task") {
      const map = new Map<string, ChatSession[]>();
      for (const s of sorted) {
        const key = s.taskId || "other";
        map.set(key, [...(map.get(key) ?? []), s]);
      }
      const order = [
        ...tasks.map((t) => t.id),
        ...Array.from(map.keys()).filter((k) => !tasks.some((t) => t.id === k)),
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

    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const map = new Map<TimeGroupKey, ChatSession[]>();
    for (const s of [...filtered].sort((a, b) => b.updatedAt - a.updatedAt)) {
      const g = groupOf(s, start.getTime());
      map.set(g, [...(map.get(g) ?? []), s]);
    }
    return GROUP_ORDER.filter((g) => map.has(g)).map((g) => ({
      key: `time:${g}`,
      label: t(`sidebar.timeGroups.${g}`),
      icon: "",
      taskId: "",
      group: undefined as ChatGroup | undefined,
      items: map.get(g)!,
    }));
  }, [filtered, view, tasks, groups, t]);

  const close = () => setSidebarOpen(false);
  const pick = (id: string) => {
    selectSession(id);
    if (narrow) close();
  };

  const usedTaskIds = Array.from(new Set(sessions.map((s) => s.taskId).filter(Boolean)));
  const activeTaskItem = taskFilter !== "all" ? tasks.find((t) => t.id === taskFilter) : undefined;
  const activeTaskName = activeTaskItem ? taskText(activeTaskItem, "name") : null;
  const hasCustomView = view !== "time" || taskFilter !== "all";

  const panel = (
    <aside
      className={cn(
        "sidebar-panel flex h-full shrink-0 flex-col overflow-hidden select-none transition-[width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]",
        sidebarOpen ? "w-72" : "w-13",
        narrow && sidebarOpen ? "absolute inset-y-0 start-0 z-40 shadow-2xl" : "relative border-e",
      )}
    >
      <div className="flex h-14 shrink-0 items-center justify-between px-2.5">
        <div
          aria-hidden={!sidebarOpen}
          className={cn(
            "flex items-center overflow-hidden transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]",
            sidebarOpen ? "w-10 py-1 ps-0.5 pe-1 opacity-100" : "pointer-events-none w-0 opacity-0",
          )}
        >
          <Tooltip>
            <TooltipTrigger asChild>
              <span
                tabIndex={sidebarOpen ? 0 : -1}
                aria-label={t("sidebar.brandAria")}
                className="inline-flex rounded-[0.65rem] outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                <Logo className="size-8 rounded-[0.65rem]" />
              </span>
            </TooltipTrigger>
            <TooltipContent side="bottom" align="start">
              <span>
                <Trans i18nKey="sidebar.brandTooltip" components={{ brand: <bdi dir="ltr" /> }} />
              </span>
            </TooltipContent>
          </Tooltip>
        </div>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              className="size-8 shrink-0 rounded-lg text-muted-foreground hover:bg-foreground/8 hover:text-foreground"
              onClick={() => setSidebarOpen(!sidebarOpen)}
              aria-label={sidebarOpen ? t("sidebar.collapse") : t("sidebar.expand")}
            >
              {sidebarOpen ? <CollapseIcon className="size-4" /> : <ExpandIcon className="size-4" />}
            </Button>
          </TooltipTrigger>
          <TooltipContent side={tooltipSide}>
            {sidebarOpen ? t("sidebar.collapse") : t("sidebar.expand")} <Kbd dir="ltr">Ctrl+B</Kbd>
          </TooltipContent>
        </Tooltip>
      </div>

      {!sidebarOpen && (
        <div className="flex flex-col items-center gap-2 px-2.5 pt-1">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                size="icon-sm"
                onClick={() => newChat()}
                aria-label={t("sidebar.newChat")}
                className="size-8 rounded-xl shadow-xs"
              >
                <SquarePen className="size-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side={tooltipSide}>
              {t("sidebar.newChat")} <Kbd dir="ltr">Ctrl+N</Kbd>
            </TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant={mainView === "batch-new" ? "secondary" : "ghost"}
                size="icon-sm"
                onClick={() => openBatchWizard()}
                aria-label={t("sidebar.batchWork")}
                className={cn(
                  "size-8 rounded-xl",
                  mainView === "batch-new"
                    ? "bg-primary/14 text-primary hover:bg-primary/20"
                    : "text-muted-foreground hover:bg-foreground/8 hover:text-foreground",
                )}
              >
                <FolderSync className="size-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side={tooltipSide}>
              {t("sidebar.batchWork")} <Kbd dir="ltr">Ctrl+Shift+B</Kbd>
            </TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant={mainView === "library" ? "secondary" : "ghost"}
                size="icon-sm"
                onClick={() => openLibrary()}
                aria-label={t("sidebar.library")}
                className={cn(
                  "relative size-8 rounded-xl",
                  mainView === "library"
                    ? "bg-primary/14 text-primary hover:bg-primary/20"
                    : "text-muted-foreground hover:bg-foreground/8 hover:text-foreground",
                )}
              >
                <LibraryBig className="size-4" />
                {libraryCount > 0 && (
                  <span className="absolute -top-0.5 -end-0.5 grid min-w-4 place-items-center rounded-full bg-primary-solid px-1 text-[0.5625rem] leading-3.5 font-bold text-primary-foreground tabular-nums">
                    {libraryCount > 99 ? fa("99+") : fa(libraryCount)}
                  </span>
                )}
              </Button>
            </TooltipTrigger>
            <TooltipContent side={tooltipSide}>
              {t("sidebar.library")} <Kbd dir="ltr">Ctrl+Shift+L</Kbd>
            </TooltipContent>
          </Tooltip>

          {runningJob && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant={mainView === "job" && activeJobId === runningJob.id ? "secondary" : "ghost"}
                  size="icon-sm"
                  onClick={() => openJob(runningJob.id)}
                  aria-label={t("sidebar.jobsSection.runningTooltip", { title: runningJob.title })}
                  className="relative size-8 rounded-xl text-primary hover:bg-primary/12"
                >
                  <span className="size-4 animate-spin rounded-full border-2 border-primary/25 border-t-primary" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side={tooltipSide}>
                {t("sidebar.jobsSection.runningTooltip", { title: runningJob.title })}
              </TooltipContent>
            </Tooltip>
          )}
        </div>
      )}

      <div
        aria-hidden={!sidebarOpen}
        className={cn(
          "flex min-h-0 w-72 flex-1 flex-col transition-opacity duration-200",
          sidebarOpen ? "opacity-100" : "pointer-events-none opacity-0",
        )}
      >
        <div className="flex flex-col gap-2 px-3 pb-2.5">
          <Button
            onClick={() => {
              newChat();
              if (narrow) close();
            }}
            className="h-10 w-full justify-between rounded-xl px-3 text-[0.8125rem] font-bold shadow-xs"
          >
            <span className="flex items-center gap-2">
              <SquarePen className="size-4" />
              {t("sidebar.newChat")}
            </span>
            <Kbd
              dir="ltr"
              className="border-0 bg-primary-foreground/15 text-[0.625rem] text-primary-foreground"
            >
              Ctrl+N
            </Kbd>
          </Button>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => {
                openBatchWizard();
                if (narrow) close();
              }}
              aria-current={mainView === "batch-new" ? "page" : undefined}
              className={cn(
                "flex h-9 items-center justify-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                mainView === "batch-new"
                  ? "sidebar-item-active border-transparent text-primary"
                  : "border-border/70 bg-background/70 text-foreground/85 hover:bg-foreground/5 hover:text-foreground",
              )}
            >
              <FolderSync className="size-3.5 shrink-0 text-primary" />
              <span className="truncate">{t("sidebar.batchWork")}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                openLibrary();
                if (narrow) close();
              }}
              aria-current={mainView === "library" ? "page" : undefined}
              className={cn(
                "flex h-9 items-center justify-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                mainView === "library"
                  ? "sidebar-item-active border-transparent text-primary"
                  : "border-border/70 bg-background/70 text-foreground/85 hover:bg-foreground/5 hover:text-foreground",
              )}
            >
              <LibraryBig className="size-3.5 shrink-0 text-primary" />
              <span className="truncate">{t("sidebar.library")}</span>
              {libraryCount > 0 && (
                <span className="ms-0.5 rounded-full bg-primary/14 px-1.5 py-0.2 text-[0.625rem] font-bold text-primary tabular-nums">
                  {fa(libraryCount)}
                </span>
              )}
            </button>
          </div>

          {jobs.length > 0 && (
            <div className="mt-0.5 rounded-xl border border-border/60 bg-background/50 p-1.5">
              <div className="flex items-center justify-between px-1.5 pb-1">
                <span className="text-[0.6875rem] font-bold text-muted-foreground">
                  {t("sidebar.jobsSection.title")}
                </span>
                <span className="text-[0.625rem] text-muted-foreground/70 tabular-nums">
                  {fa(jobs.length)}
                </span>
              </div>
              <div className="flex max-h-56 flex-col gap-0.5 overflow-y-auto">
                {visibleJobs.map((job) => (
                  <JobSidebarRow
                    key={job.id}
                    job={job}
                    runtime={jobRuntime[job.id]}
                    active={mainView === "job" && activeJobId === job.id}
                    onPick={() => {
                      openJob(job.id);
                      if (narrow) close();
                    }}
                  />
                ))}
              </div>
              {jobs.length > SIDEBAR_JOBS_PREVIEW && (
                <button
                  type="button"
                  onClick={() => setShowAllJobs((v) => !v)}
                  className="mt-1 w-full rounded-lg px-2 py-1 text-center text-[0.6875rem] font-medium text-muted-foreground transition-colors outline-none hover:bg-foreground/5 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40"
                >
                  {showAllJobs
                    ? t("sidebar.jobsSection.showLess")
                    : t("sidebar.jobsSection.showAll", { n: fa(jobs.length) })}
                </button>
              )}
            </div>
          )}

          {(sessions.length > 0 || groups.length > 0) && (
            <div className="mt-1.5 flex items-center gap-1.5">
              <label className="flex h-8.5 min-w-0 flex-1 items-center gap-2 rounded-xl border border-input bg-background px-2.5 text-muted-foreground focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/40">
                <Search className="size-3.5 shrink-0" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t("sidebar.searchPlaceholder")}
                  dir="auto"
                  className="min-w-0 flex-1 bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground"
                />
                {query && (
                  <button
                    type="button"
                    aria-label={t("sidebar.clearSearch")}
                    onClick={() => setQuery("")}
                    className="rounded p-0.5 hover:text-foreground"
                  >
                    <X className="size-3.5" />
                  </button>
                )}
              </label>

              <DropdownMenu>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        aria-label={t("sidebar.viewOptionsAria")}
                        className={cn(
                          "relative grid size-8.5 shrink-0 place-items-center rounded-xl transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
                          hasCustomView
                            ? "bg-primary/14 text-primary hover:bg-primary/20"
                            : "bg-foreground/5 text-muted-foreground hover:bg-foreground/10 hover:text-foreground",
                        )}
                      >
                        <SlidersHorizontal className="size-3.5" />
                        {hasCustomView && <span className="absolute top-1.5 end-1.5 size-1.5 rounded-full bg-primary" />}
                      </button>
                    </DropdownMenuTrigger>
                  </TooltipTrigger>
                  <TooltipContent>{t("sidebar.viewOptionsTooltip")}</TooltipContent>
                </Tooltip>
                <DropdownMenuContent align="start" className="w-52">
                  <div className="px-2 py-1 text-[0.6875rem] font-semibold text-muted-foreground">
                    {t("sidebar.viewMenu.layoutHeading")}
                  </div>
                  <DropdownMenuItem onSelect={() => setView("time")}>
                    <Clock />
                    {t("sidebar.viewMenu.byTime")}
                    {view === "time" && <Check className="ms-auto size-3.5 text-primary" />}
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setView("task")}>
                    <Layers />
                    {t("sidebar.viewMenu.byTask")}
                    {view === "task" && <Check className="ms-auto size-3.5 text-primary" />}
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setView("group")}>
                    <Folder />
                    {t("sidebar.viewMenu.byGroup")}
                    {view === "group" && <Check className="ms-auto size-3.5 text-primary" />}
                  </DropdownMenuItem>

                  {usedTaskIds.length > 1 && (
                    <>
                      <DropdownMenuSeparator />
                      <div className="px-2 py-1 text-[0.6875rem] font-semibold text-muted-foreground">
                        {t("sidebar.viewMenu.filterHeading")}
                      </div>
                      <DropdownMenuItem onSelect={() => setTaskFilter("all")}>
                        <span>{t("sidebar.viewMenu.allTasks")}</span>
                        {taskFilter === "all" && <Check className="ms-auto size-3.5 text-primary" />}
                      </DropdownMenuItem>
                      {usedTaskIds.map((tid) => {
                        const taskItem = tasks.find((x) => x.id === tid);
                        if (!taskItem) return null;
                        return (
                          <DropdownMenuItem key={tid} onSelect={() => setTaskFilter(tid)}>
                            <TaskIcon icon={taskItem.icon} id={taskItem.id} className="size-3.5" />
                            <span className="truncate">{taskText(taskItem, "name")}</span>
                            {taskFilter === tid && <Check className="ms-auto size-3.5 text-primary" />}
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
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          )}

          {/* Slim active view / filter indicator (only shown when non-default) */}
          {hasCustomView && (
            <div className="flex items-center justify-between gap-1.5 rounded-lg bg-primary/8 px-2.5 py-1 text-[0.6875rem] text-primary">
              <span className="truncate font-medium">
                {view === "group"
                  ? t("sidebar.activeView.groups")
                  : view === "task"
                    ? t("sidebar.activeView.tasks")
                    : t("sidebar.activeView.filter", { name: activeTaskName ?? "" })}
                {view !== "time" && activeTaskName ? ` • ${activeTaskName}` : ""}
              </span>
              <div className="flex shrink-0 items-center gap-1">
                {view === "group" && (
                  <button
                    type="button"
                    onClick={() => openNewGroup()}
                    className="rounded px-1.5 py-0.5 font-semibold hover:bg-primary/15"
                  >
                    {t("sidebar.activeView.addGroup")}
                  </button>
                )}
                <button
                  type="button"
                  aria-label={t("sidebar.activeView.resetAria")}
                  onClick={() => {
                    setView("time");
                    setTaskFilter("all");
                  }}
                  className="rounded p-0.5 hover:bg-primary/15"
                >
                  <X className="size-3" />
                </button>
              </div>
            </div>
          )}
        </div>

        <nav className="min-h-0 flex-1 overflow-y-auto px-2 pb-2" aria-label={t("sidebar.chatsAria")}>
          {sessions.length === 0 && view !== "group" ? (
            <div className="flex h-48 flex-col items-center justify-center px-4 text-center text-muted-foreground/80">
              <MessageSquare className="mb-2 size-8 stroke-1 opacity-40" />
              <p className="text-xs font-medium">{t("sidebar.empty.title")}</p>
              <p className="mt-1 text-[0.6875rem] text-muted-foreground/70">{t("sidebar.empty.hint")}</p>
            </div>
          ) : sections.length === 0 ? (
            <p className="px-3 py-6 text-center text-xs text-muted-foreground">{t("sidebar.empty.noMatches")}</p>
          ) : (
            sections.map((sec) => {
              const isCollapsed = !!collapsed[sec.key];
              return (
                <section key={sec.key} className="mb-2.5">
                  <div className="group/sec flex items-center gap-1 px-2 pt-1.5 pb-1">
                    <button
                      type="button"
                      onClick={() => toggleSection(sec.key)}
                      className="flex min-w-0 flex-1 items-center gap-1.5 text-start text-[0.6875rem] font-bold text-muted-foreground/80 hover:text-foreground"
                    >
                      <ChevronDown
                        className={cn(
                          "size-3 shrink-0 transition-transform",
                          isCollapsed && (isRtl ? "rotate-90" : "-rotate-90"),
                        )}
                      />
                      {sec.group && (
                        <span className={cn("size-2 shrink-0 rounded-full", colorMeta(sec.group.color).dot)} />
                      )}
                      {sec.taskId && (
                        <TaskIcon icon={sec.icon} id={sec.taskId} className="size-3 shrink-0 text-primary" />
                      )}
                      <span className="truncate">{sec.label}</span>
                      <span className="text-[0.625rem] font-normal text-muted-foreground/60 tabular-nums">
                        {fa(sec.items.length)}
                      </span>
                    </button>
                    {sec.group && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button
                            type="button"
                            aria-label={t("sidebar.groupMenu.optionsAria")}
                            className="grid size-5 shrink-0 place-items-center rounded text-muted-foreground opacity-0 transition-opacity group-hover/sec:opacity-100 hover:bg-foreground/8 hover:text-foreground aria-expanded:opacity-100"
                          >
                            <Ellipsis className="size-3.5" />
                          </button>
                        </DropdownMenuTrigger>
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
                    )}
                  </div>

                  {!isCollapsed &&
                    (() => {
                      const limit = sectionLimits[sec.key] ?? SIDEBAR_SECTION_STEP;
                      const shownItems = sec.items.length > limit ? sec.items.slice(0, limit) : sec.items;
                      const remaining = sec.items.length - shownItems.length;
                      return (
                        <div className="flex flex-col gap-0.5">
                          {sec.items.length === 0 ? (
                            <p className="px-6 py-1.5 text-[0.6875rem] text-muted-foreground/65">
                              {t("sidebar.emptyGroup")}
                            </p>
                          ) : (
                            <>
                              {shownItems.map((s) => (
                                <SessionItem
                                  key={s.id}
                                  session={s}
                                  active={mainView === "chat" && s.id === activeSessionId}
                                  onPick={() => pick(s.id)}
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
                                  className="mx-1 mt-0.5 rounded-lg px-2 py-1 text-start text-[0.6875rem] font-medium text-muted-foreground transition-colors outline-none hover:bg-foreground/5 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40"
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

        {sessions.length > 0 && (
          <div className="flex items-center justify-between border-t border-border/50 px-3.5 py-2.5 text-[0.6875rem] text-muted-foreground">
            <span>
              {t("sidebar.chatCount", { count: sessions.length, n: fa(sessions.length) })}
              {groups.length > 0
                ? ` • ${t("sidebar.groupCount", { count: groups.length, n: fa(groups.length) })}`
                : ""}
            </span>
            <button
              type="button"
              onClick={() => setConfirmClearOpen(true)}
              className="rounded px-1 transition-colors outline-none hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              {t("sidebar.clearAll")}
            </button>
          </div>
        )}
      </div>
    </aside>
  );

  return (
    <>
      {narrow && sidebarOpen && (
        <div
          className="absolute inset-0 z-30 bg-black/25 backdrop-blur-[2px] animate-in fade-in-0"
          onClick={close}
          aria-hidden
        />
      )}
      {panel}

      {/* Create / Edit Group Dialog */}
      <Dialog open={groupDialogOpen} onOpenChange={setGroupDialogOpen}>
        <DialogContent className="surface-dialog sm:max-w-sm">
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
              <div className="flex items-center gap-1.5">
                {GROUP_COLORS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    aria-label={t(c.labelKey)}
                    onClick={() => setGroupColor(c.id)}
                    className={cn(
                      "grid size-6 place-items-center rounded-full transition-transform",
                      c.dot,
                      groupColor === c.id
                        ? "scale-110 ring-2 ring-ring ring-offset-2 ring-offset-background"
                        : "opacity-75 hover:opacity-100",
                    )}
                  >
                    {groupColor === c.id && <Check className="size-3.5 text-white" />}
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
        <DialogContent className="surface-dialog sm:max-w-md">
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
