import { Layers, LibraryBig, MessagesSquare } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";

import { BatchSidebarSection } from "@/components/sidebar/BatchSidebarSection";
import { ChatsSidebarSection } from "@/components/sidebar/ChatsSidebarSection";
import { LibrarySidebarSection } from "@/components/sidebar/LibrarySidebarSection";
import { RunningJobPill } from "@/components/sidebar/RunningJobPill";
import { SidebarCollapsedRail } from "@/components/sidebar/SidebarCollapsedRail";
import { SidebarHeader } from "@/components/sidebar/SidebarHeader";
import { SidebarNav } from "@/components/sidebar/SidebarNav";
import { sectionOfMainView, type SidebarNavItem, type SidebarSection } from "@/components/sidebar/types";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { isRtlLang } from "@/i18n";
import { jobStats, useJobs } from "@/lib/jobs/store";
import { useLibrary } from "@/lib/library/store";
import { useApp } from "@/lib/store";
import { cn } from "@/lib/utils";

export function Sidebar() {
  const { t, i18n } = useTranslation();
  const isRtl = isRtlLang(i18n.language);
  const reducedMotion = useReducedMotion();
  const tooltipSide = isRtl ? "left" : "right";

  const sidebarOpen = useApp((s) => s.sidebarOpen);
  const setSidebarOpen = useApp((s) => s.setSidebarOpen);
  const sessions = useApp((s) => s.sessions);
  const activeSessionId = useApp((s) => s.activeSessionId);
  const mainView = useApp((s) => s.mainView);
  const selectSession = useApp((s) => s.selectSession);
  const openBatchWizard = useApp((s) => s.openBatchWizard);
  const openJob = useApp((s) => s.openJob);
  const openLibrary = useApp((s) => s.openLibrary);
  const newChat = useApp((s) => s.newChat);
  const narrow = useMediaQuery("(max-width: 899px)");

  const jobs = useJobs((s) => s.jobs);
  const jobRuntime = useJobs((s) => s.runtime);
  const activeJobId = useJobs((s) => s.activeJobId);
  const libraryCount = useLibrary((s) => s.items.length);

  const activeSection = sectionOfMainView(mainView);
  const runningJob = useMemo(() => jobs.find((j) => j.status === "running"), [jobs]);
  const runningJobPct = runningJob ? Math.round(jobStats(runningJob).percent) : 0;

  const close = () => setSidebarOpen(false);
  const closeIfNarrow = () => {
    if (narrow) close();
  };

  const handlePrimaryAction = () => {
    if (activeSection === "chats") {
      newChat();
    } else {
      openBatchWizard();
    }
    closeIfNarrow();
  };

  const navigateSection = (target: SidebarSection) => {
    if (target === "chats") {
      if (activeSessionId && sessions.some((s) => s.id === activeSessionId)) {
        selectSession(activeSessionId);
      } else {
        newChat();
      }
    } else if (target === "batch") {
      const targetJob =
        (activeJobId ? jobs.find((j) => j.id === activeJobId) : undefined) ?? runningJob ?? jobs[0];
      if (targetJob) {
        openJob(targetJob.id);
      } else {
        openBatchWizard();
      }
    } else {
      openLibrary();
    }
  };

  const navItems: SidebarNavItem[] = [
    {
      id: "chats",
      label: t("sidebar.tabs.chats"),
      icon: MessagesSquare,
      count: sessions.length,
    },
    {
      id: "batch",
      label: t("sidebar.tabs.batch"),
      icon: Layers,
      count: jobs.length,
      shortcut: "Ctrl+Shift+B",
      running: !!runningJob,
      runningPercent: runningJobPct,
    },
    {
      id: "library",
      label: t("sidebar.tabs.library"),
      icon: LibraryBig,
      count: libraryCount,
      shortcut: "Ctrl+Shift+L",
    },
  ];

  return (
    <>
      {narrow && sidebarOpen && (
        <div
          className="absolute inset-0 z-30 bg-background/60 backdrop-blur-[2px] animate-in fade-in-0"
          onClick={close}
          aria-hidden
        />
      )}

      <aside
        className={cn(
          "sidebar-panel flex h-full shrink-0 flex-col overflow-hidden select-none",
          !reducedMotion && "transition-[width] duration-200 ease-out",
          sidebarOpen ? "w-68" : "w-14",
          narrow && sidebarOpen ? "absolute inset-y-0 start-0 z-40 shadow-2xl" : "relative border-e",
        )}
      >
        {!sidebarOpen ? (
          <SidebarCollapsedRail
            isRtl={isRtl}
            tooltipSide={tooltipSide}
            activeSection={activeSection}
            items={navItems}
            runningJob={runningJob}
            runningJobPct={runningJobPct}
            onExpand={() => setSidebarOpen(true)}
            onPrimaryAction={handlePrimaryAction}
            onNavigate={navigateSection}
            onOpenRunningJob={(jobId) => openJob(jobId)}
          />
        ) : (
          <div className="flex min-h-0 w-68 flex-1 flex-col overflow-hidden">
            <SidebarHeader
              isRtl={isRtl}
              tooltipSide={tooltipSide}
              onCollapse={() => setSidebarOpen(false)}
            />

            <SidebarNav
              activeSection={activeSection}
              items={navItems}
              tooltipSide={tooltipSide}
              onPrimaryAction={handlePrimaryAction}
              onNavigate={navigateSection}
            />

            <div className="mx-3 mt-4 shrink-0 border-t border-border/60" aria-hidden />

            <div className="mt-3 flex min-h-0 flex-1 flex-col overflow-hidden">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={activeSection}
                  initial={reducedMotion ? false : { opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={reducedMotion ? undefined : { opacity: 0 }}
                  transition={{ duration: reducedMotion ? 0 : 0.14, ease: "easeOut" }}
                  className="flex min-h-0 flex-1 flex-col overflow-hidden"
                >
                  {activeSection === "chats" && <ChatsSidebarSection onNavigate={closeIfNarrow} />}
                  {activeSection === "batch" && <BatchSidebarSection onNavigate={closeIfNarrow} />}
                  {activeSection === "library" && <LibrarySidebarSection onNavigate={closeIfNarrow} />}
                </motion.div>
              </AnimatePresence>
            </div>

            {runningJob && activeSection !== "batch" && (
              <RunningJobPill
                job={runningJob}
                runtime={jobRuntime[runningJob.id]}
                onOpen={() => {
                  openJob(runningJob.id);
                  closeIfNarrow();
                }}
              />
            )}
          </div>
        )}
      </aside>
    </>
  );
}
