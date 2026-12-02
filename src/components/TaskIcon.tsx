import {
  AudioLines,
  BookOpen,
  Brain,
  FileText,
  Languages,
  Lightbulb,
  ListChecks,
  Mail,
  MessageCircle,
  Mic,
  NotebookPen,
  PenLine,
  Scale,
  ScrollText,
  Sparkles,
  SpellCheck,
  type LucideIcon,
} from "lucide-react"

import type { TaskIconName } from "@/lib/tasks"
import { cn } from "@/lib/utils"

// `icon` in task presets may be one of these names, or any emoji / short text.
const ICONS: Record<TaskIconName, LucideIcon> = {
  "spell-check": SpellCheck,
  "pen-line": PenLine,
  languages: Languages,
  mic: Mic,
  "audio-lines": AudioLines,
  "file-text": FileText,
  "scroll-text": ScrollText,
  "message-circle": MessageCircle,
  sparkles: Sparkles,
  "list-checks": ListChecks,
  "notebook-pen": NotebookPen,
  "book-open": BookOpen,
  mail: Mail,
  brain: Brain,
  lightbulb: Lightbulb,
  scale: Scale,
}

export const TASK_ICON_LIST = Object.keys(ICONS) as TaskIconName[]

// sensible defaults for the built-in task ids
const BY_TASK: Record<string, LucideIcon> = {
  correct: NotebookPen,
  translate: Languages,
  transcribe: AudioLines,
  summarize: ScrollText,
  free: MessageCircle,
}

export function TaskIcon({
  icon = "",
  id = "",
  className,
}: {
  icon?: string
  id?: string
  className?: string
}) {
  const Icon = (ICONS as Record<string, LucideIcon | undefined>)[icon] ?? (icon ? undefined : BY_TASK[id])
  if (Icon) return <Icon className={className} />
  if (icon) return <span className="text-[1.05em] leading-none">{icon}</span>
  return <Sparkles className={className} />
}

export function Logo({ className = "size-9" }: { className?: string }) {
  return (
    <div
      className={cn(
        "relative grid shrink-0 place-items-center overflow-hidden rounded-xl shadow-sm shadow-black/15 dark:shadow-black/30",
        className,
      )}
    >
      <img src="/icon.svg" alt="AgyShell" draggable={false} className="size-full scale-[1.145]" />
    </div>
  )
}
