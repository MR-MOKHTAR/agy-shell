import {
  AudioLines,
  File,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Presentation,
  Upload,
  X,
  type LucideIcon,
} from "lucide-react";

import { useTranslation } from "react-i18next";

import { AUDIO_EXTENSIONS, TEXT_EXTENSIONS, type FileAttachment } from "@/lib/io";
import { formatSize } from "@/lib/rtl";
import type { TaskPreset } from "@/lib/tasks";
import { cn } from "@/lib/utils";

const VIDEO_EXTENSIONS = ["mp4", "mkv", "mov", "avi", "wmv", "m4v", "ts"];
const IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "webp", "gif", "bmp", "heic"];
const SHEET_EXTENSIONS = ["xlsx", "xls", "csv"];
const SLIDES_EXTENSIONS = ["ppt", "pptx"];

type Kind = "audio" | "video" | "image" | "sheet" | "pdf" | "doc" | "slides" | "other";

function kindOf(ext: string): Kind {
  const e = ext.toLowerCase();
  if (AUDIO_EXTENSIONS.includes(e)) return "audio";
  if (VIDEO_EXTENSIONS.includes(e)) return "video";
  if (IMAGE_EXTENSIONS.includes(e)) return "image";
  if (SHEET_EXTENSIONS.includes(e)) return "sheet";
  if (e === "pdf") return "pdf";
  if (TEXT_EXTENSIONS.includes(e) || e === "doc" || e === "docx" || e === "rtf") return "doc";
  if (SLIDES_EXTENSIONS.includes(e)) return "slides";
  return "other";
}

const KIND: Record<Kind, { icon: LucideIcon; tone: string }> = {
  audio: { icon: AudioLines, tone: "bg-muted text-muted-foreground" },
  video: { icon: FileVideo, tone: "bg-muted text-muted-foreground" },
  image: { icon: FileImage, tone: "bg-muted text-muted-foreground" },
  sheet: { icon: FileSpreadsheet, tone: "bg-muted text-muted-foreground" },
  pdf: { icon: FileText, tone: "bg-muted text-muted-foreground" },
  doc: { icon: FileText, tone: "bg-muted text-muted-foreground" },
  slides: { icon: Presentation, tone: "bg-muted text-muted-foreground" },
  other: { icon: File, tone: "bg-muted text-muted-foreground" },
};

function formatExtensions(exts: string[], sep: string, max = 6): string {
  return exts.slice(0, max).map((e) => e.toUpperCase()).join(sep) + (exts.length > max ? `${sep}…` : "");
}

/** Compact attached file chip displayed at the inline-end edge of the open composer. */
export function AttachmentChip({
  file,
  disabled = false,
  onRemove,
  className,
}: {
  file: FileAttachment;
  disabled?: boolean;
  onRemove: () => void;
  className?: string;
}) {
  const { t } = useTranslation();
  const kind = kindOf(file.ext);
  const { icon: Icon, tone } = KIND[kind];
  const tooltip = file.size > 0 ? `${file.name} (${formatSize(file.size)})` : file.name;

  return (
    <div
      className={cn(
        "group/chip flex h-8 max-w-48 min-w-0 items-center gap-2 rounded-lg border border-border/65 bg-background/70 ps-2 pe-1 transition-colors hover:border-primary/35 dark:bg-input/25",
        className,
      )}
      title={tooltip}
    >
      <div className={cn("grid size-5.5 shrink-0 place-items-center overflow-hidden rounded-md", tone)}>
        <Icon className="size-3" />
      </div>
      <span className="min-w-0 flex-1 truncate text-xs font-medium text-foreground/90" dir="auto">
        {file.name}
      </span>
      <button
        type="button"
        disabled={disabled}
        onClick={onRemove}
        aria-label={t("composer.attachments.removeAria", { name: file.name })}
        className="grid size-5 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:invisible"
      >
        <X className="size-3" />
      </button>
    </div>
  );
}

/** Visual drop overlay shown over the composer while files are dragged over the window. */
export function DropOverlay({ task }: { task: TaskPreset }) {
  const { t } = useTranslation();
  const isAudio = task.input === "audio";
  const sep = t("common.listSeparator");

  return (
    <div className="pointer-events-none absolute inset-0 z-20 grid place-items-center rounded-lg border-2 border-dashed border-primary bg-card/90 p-3">
      <div className="flex flex-col items-center gap-2 text-center">
        <span className="grid size-10 place-items-center rounded-lg bg-primary/10 text-primary">
          {isAudio ? <AudioLines className="size-5" /> : <Upload className="size-5" />}
        </span>
        <div className="text-sm font-medium">
          {isAudio ? t("composer.attachments.dropAudio") : t("composer.attachments.dropText")}
        </div>
        <div className="max-w-xs text-xs leading-5 text-muted-foreground">
          {isAudio
            ? formatExtensions(AUDIO_EXTENSIONS, sep)
            : t("composer.attachments.dropTextHint", { extensions: formatExtensions(TEXT_EXTENSIONS, sep) })}
        </div>
      </div>
    </div>
  );
}
