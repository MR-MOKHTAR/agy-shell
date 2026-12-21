import { AttachmentCard } from "@/components/app/AttachmentCard";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import {
  AudioLines,
  Copy,
  File,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Presentation,
  TextQuote,
  Trash2,
  Upload,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";

import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { AUDIO_EXTENSIONS, TEXT_EXTENSIONS, copyText, type FileAttachment } from "@/lib/io";
import { pasteTitle, type TextPaste } from "@/lib/pastes";
import { countWords, fa, formatSize } from "@/lib/rtl";
import { useApp } from "@/lib/store";
import type { TaskPreset } from "@/lib/tasks";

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

const KIND_ICON: Record<Kind, LucideIcon> = {
  audio: AudioLines,
  video: FileVideo,
  image: FileImage,
  sheet: FileSpreadsheet,
  pdf: FileText,
  doc: FileText,
  slides: Presentation,
  other: File,
};

function formatExtensions(exts: string[], sep: string, max = 6): string {
  return exts.slice(0, max).map((e) => e.toUpperCase()).join(sep) + (exts.length > max ? `${sep}…` : "");
}

/** The selected audio file, as a card in the row above the message box's text. */
export function AudioAttachmentCard({
  file,
  disabled = false,
  onRemove,
}: {
  file: FileAttachment;
  disabled?: boolean;
  onRemove: () => void;
}) {
  const { t } = useTranslation();
  const Icon = KIND_ICON[kindOf(file.ext)];
  const size = file.size > 0 ? formatSize(file.size) : "";
  const ext = file.ext.toUpperCase();

  return (
    <AttachmentCard
      icon={<Icon />}
      title={file.name}
      meta={
        <bdi>
          {[ext, size].filter(Boolean).join(" · ")}
        </bdi>
      }
      tooltip={size ? `${file.name} (${size})` : file.name}
      onRemove={onRemove}
      removeLabel={t("composer.attachments.removeAria", { name: file.name })}
      disabled={disabled}
    />
  );
}

/** Long pasted text, as a card above the message box. Clicking it opens the text to read, edit or copy. */
export function PasteAttachmentCard({ paste, disabled = false }: { paste: TextPaste; disabled?: boolean }) {
  const { t } = useTranslation();
  const updatePaste = useApp((s) => s.updatePaste);
  const removePaste = useApp((s) => s.removePaste);
  const [open, setOpen] = useState(false);
  const words = countWords(paste.text);
  const title = pasteTitle(paste.text) || t("composer.attachments.pastedTitle");

  const close = (next: boolean) => {
    setOpen(next);
    // A card emptied in the dialog has nothing to send any more.
    if (!next && !paste.text.trim()) removePaste(paste.id);
  };

  const copy = async () => {
    try {
      await copyText(paste.text);
      toast.success(t("common.copied"));
    } catch (e) {
      toast.error(t("common.toasts.copyFailed"), { description: String(e) });
    }
  };

  return (
    <>
      <AttachmentCard
        icon={<TextQuote />}
        title={title}
        meta={t("composer.attachments.pastedMeta", { words: t("units.word", { count: words, n: fa(words) }) })}
        onOpen={() => setOpen(true)}
        openLabel={t("composer.attachments.openPasteAria")}
        onRemove={() => removePaste(paste.id)}
        removeLabel={t("composer.attachments.removePaste")}
        disabled={disabled}
      />
      <Dialog open={open} onOpenChange={close}>
        <DialogContent size="lg" className="gap-4">
          <DialogHeader>
            <DialogTitle>{t("composer.attachments.pastedTitle")}</DialogTitle>
            <DialogDescription>
              {t("composer.attachments.pasteDialogDescription", {
                words: t("units.word", { count: words, n: fa(words) }),
                chars: t("units.char", { count: paste.text.length, n: fa(paste.text.length) }),
              })}
            </DialogDescription>
          </DialogHeader>
          <Textarea
            value={paste.text}
            onChange={(e) => updatePaste(paste.id, e.target.value)}
            dir="auto"
            spellCheck={false}
            readOnly={disabled}
            aria-label={t("composer.attachments.pastedTitle")}
            className="field-sizing-fixed h-96 resize-none overflow-y-auto text-sm leading-6"
          />
          <DialogFooter className="sm:justify-between">
            <Button
              variant="ghost"
              className="text-destructive hover:text-destructive"
              disabled={disabled}
              onClick={() => {
                removePaste(paste.id);
                setOpen(false);
              }}
            >
              <Trash2 />
              {t("composer.attachments.removePaste")}
            </Button>
            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <Button variant="outline" onClick={() => void copy()}>
                <Copy />
                {t("common.copy")}
              </Button>
              <Button onClick={() => close(false)}>{t("composer.attachments.done")}</Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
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
