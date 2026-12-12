import { openUrl } from "@tauri-apps/plugin-opener";
import { FitAddon } from "@xterm/addon-fit";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { Terminal, type ITheme } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";

import { inTauri, ptyKill, ptyResize, ptyStart, ptyWrite, type PtyKind } from "@/lib/agy";
import { cn } from "@/lib/utils";

export async function openExternalUrl(url: string): Promise<void> {
  if (inTauri) {
    await openUrl(url);
  } else {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}

const TERMINAL_THEME_KEYS = [
  "background", "foreground", "cursor", "cursorAccent", "selectionBackground",
  "black", "red", "green", "yellow", "blue", "magenta", "cyan", "white",
  "brightBlack", "brightRed", "brightGreen", "brightYellow", "brightBlue", "brightMagenta", "brightCyan", "brightWhite",
] as const;

/** The terminal's colours, read from the --terminal-* tokens in tokens.css. */
function terminalTheme(): ITheme {
  const css = getComputedStyle(document.documentElement);
  const theme: ITheme = {};
  for (const key of TERMINAL_THEME_KEYS) {
    const value = css.getPropertyValue(`--terminal-${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`).trim();
    if (value) theme[key] = value;
  }
  return theme;
}

// CSI cursor-forward (\x1b[<n>C) is converted to a space so words rendered via cursor moves stay separated.
const CSI_FORWARD_RE = /\x1b\[\d*C/g;
// Strip remaining ANSI CSI, OSC, and 2-byte escape sequences.
const ANSI_RE = /\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|[@-Z\\-_])/g;

export function stripAnsi(text: string): string {
  return text.replace(CSI_FORWARD_RE, " ").replace(ANSI_RE, "");
}

/**
 * Extracts the OAuth login URL from ANSI-stripped `agy acp --login` output,
 * rejoining lines wrapped by the PTY width only when continuation lines
 * contain no internal whitespace.
 */
export function extractLoginUrl(stripped: string): { url: string; complete: boolean } | null {
  const lines = stripped.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    let startIdx = trimmed.indexOf("https://accounts.google.com/");
    if (startIdx < 0) {
      startIdx = trimmed.search(/https:\/\/[^\s]*(?:oauth|auth|sign[-_]?in|log[-_]?in|consent)/i);
    }
    if (startIdx < 0) continue;

    const tail = trimmed.slice(startIdx);
    const firstPart = tail.split(/\s/)[0];
    let url = firstPart;
    let complete = tail.length > firstPart.length;

    if (!complete) {
      let j = i + 1;
      while (j < lines.length) {
        const nextTrim = lines[j].trim();
        if (!nextTrim) {
          complete = true;
          break;
        }
        // If the next line has spaces (e.g. "Then paste the authorization code..."), stop joining.
        if (/\s/.test(nextTrim)) {
          complete = true;
          break;
        }
        url += nextTrim;
        j++;
      }
    }

    const cleaned = url.replace(/[),.;:!?\]}]+$/, "");
    if (cleaned.startsWith("https://")) {
      return { url: cleaned, complete };
    }
  }
  return null;
}

function resolveMonoFont(): string {
  if (typeof window === "undefined") {
    return "'Geist Mono Variable', ui-monospace, monospace";
  }
  const value = getComputedStyle(document.documentElement).getPropertyValue("--font-mono").trim();
  return value || "'Geist Mono Variable', ui-monospace, monospace";
}

export interface AgyTerminalHandle {
  kill: () => Promise<void>;
  write: (data: string) => Promise<void>;
  focus: () => void;
}

interface AgyTerminalProps {
  kind: PtyKind;
  bin: string;
  autoFocus?: boolean;
  onData?: (chunk: string) => void;
  onExit?: (code: number | null) => void;
  onStartError?: (error: string) => void;
  onAuthUrl?: (url: string) => void;
  className?: string;
}

export const AgyTerminal = forwardRef<AgyTerminalHandle, AgyTerminalProps>(function AgyTerminal(
  { kind, bin, autoFocus = true, onData, onExit, onStartError, onAuthUrl, className },
  ref,
) {
  const containerRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const sessionIdRef = useRef<string | null>(null);
  const exitedRef = useRef(false);

  const onDataRef = useRef(onData);
  const onExitRef = useRef(onExit);
  const onStartErrorRef = useRef(onStartError);
  const onAuthUrlRef = useRef(onAuthUrl);
  const autoFocusRef = useRef(autoFocus);
  onDataRef.current = onData;
  onExitRef.current = onExit;
  onStartErrorRef.current = onStartError;
  onAuthUrlRef.current = onAuthUrl;
  autoFocusRef.current = autoFocus;

  useImperativeHandle(ref, () => ({
    kill: async () => {
      const id = sessionIdRef.current;
      if (id && !exitedRef.current) {
        sessionIdRef.current = null;
        await ptyKill(id).catch(() => {});
      }
    },
    write: async (data: string) => {
      const id = sessionIdRef.current;
      if (id && !exitedRef.current) {
        await ptyWrite(id, data).catch(() => {});
      }
    },
    focus: () => {
      termRef.current?.focus();
    },
  }));

  useEffect(() => {
    const host = containerRef.current;
    if (!host) return;

    let disposed = false;
    exitedRef.current = false;
    sessionIdRef.current = null;

    let strippedBuf = "";
    let openedAuthUrl = false;
    let urlFlushTimer: number | undefined;
    let lastCols = 100;
    let lastRows = 28;

    const term = new Terminal({
      cols: lastCols,
      rows: lastRows,
      fontFamily: resolveMonoFont(),
      fontSize: 13,
      lineHeight: 1.35,
      cursorBlink: true,
      cursorStyle: "bar",
      scrollback: 3000,
      theme: terminalTheme(),
    });
    termRef.current = term;

    const fitAddon = new FitAddon();
    const webLinksAddon = new WebLinksAddon((_event, uri) => {
      void openExternalUrl(uri);
    });
    term.loadAddon(fitAddon);
    term.loadAddon(webLinksAddon);
    term.open(host);

    const safeFit = () => {
      if (disposed) return;
      const rect = host.getBoundingClientRect();
      // Keep default PTY dimensions while collapsed so TUI headers/menus don't wrap into tiny columns.
      if (rect.width < 40 || rect.height < 40) return;
      try {
        fitAddon.fit();
        const cols = term.cols;
        const rows = term.rows;
        if (cols > 0 && rows > 0 && (cols !== lastCols || rows !== lastRows)) {
          lastCols = cols;
          lastRows = rows;
          if (sessionIdRef.current && !exitedRef.current) {
            void ptyResize(sessionIdRef.current, cols, rows);
          }
        }
      } catch {
        // Container may be hidden during dialog transition.
      }
    };

    safeFit();
    const focusTimer = window.setTimeout(() => {
      if (!disposed) {
        safeFit();
        if (autoFocusRef.current) {
          term.focus();
        }
      }
    }, 60);

    const dataSub = term.onData((data) => {
      const id = sessionIdRef.current;
      if (id && !exitedRef.current) {
        void ptyWrite(id, data);
      }
    });

    const scanForAuthUrl = (chunk: string) => {
      if (kind !== "login" || openedAuthUrl || !onAuthUrlRef.current) return;
      const clean = stripAnsi(chunk);
      if (!clean) return;
      strippedBuf = (strippedBuf + clean).slice(-12288);
      const found = extractLoginUrl(strippedBuf);
      if (!found) return;

      if (urlFlushTimer !== undefined) {
        window.clearTimeout(urlFlushTimer);
        urlFlushTimer = undefined;
      }

      if (found.complete) {
        openedAuthUrl = true;
        onAuthUrlRef.current(found.url);
      } else {
        urlFlushTimer = window.setTimeout(() => {
          urlFlushTimer = undefined;
          if (disposed || openedAuthUrl || !onAuthUrlRef.current) return;
          const latest = extractLoginUrl(strippedBuf);
          if (latest) {
            openedAuthUrl = true;
            onAuthUrlRef.current(latest.url);
          }
        }, 350);
      }
    };

    let rafResize = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(rafResize);
      rafResize = requestAnimationFrame(safeFit);
    });
    ro.observe(host);

    const initCols = Math.max(term.cols || 100, 80);
    const initRows = Math.max(term.rows || 28, 20);
    lastCols = initCols;
    lastRows = initRows;

    // Start the session on the next tick: React may mount, unmount and remount this effect
    // right away (StrictMode in development, or a quick dialog re-render). Starting
    // synchronously spawned a second agy process each time — for sign-in that meant several
    // browser tabs, each with a different OAuth state, and only the newest one could accept
    // the code. A cancelled tick never spawns anything.
    const startTimer = window.setTimeout(() => {
    if (disposed) return;
    void ptyStart(kind, initCols, initRows, bin, (ev) => {
      if (disposed) return;
      if (ev.type === "data") {
        term.write(ev.data);
        onDataRef.current?.(ev.data);
        scanForAuthUrl(ev.data);
      } else if (ev.type === "exit") {
        exitedRef.current = true;
        sessionIdRef.current = null;
        if (urlFlushTimer !== undefined) {
          window.clearTimeout(urlFlushTimer);
          urlFlushTimer = undefined;
        }
        onExitRef.current?.(ev.code);
      }
    })
      .then((id) => {
        if (disposed) {
          void ptyKill(id);
          return;
        }
        sessionIdRef.current = id;
        const rect = host.getBoundingClientRect();
        if (
          rect.width >= 40 &&
          rect.height >= 40 &&
          term.cols > 0 &&
          term.rows > 0 &&
          (term.cols !== initCols || term.rows !== initRows)
        ) {
          void ptyResize(id, term.cols, term.rows);
        }
      })
      .catch((err) => {
        if (disposed) return;
        const msg = String(err);
        exitedRef.current = true;
        term.writeln(`\x1b[31m${msg}\x1b[0m`);
        onStartErrorRef.current?.(msg);
      });
    }, 0);

    return () => {
      disposed = true;
      window.clearTimeout(startTimer);
      window.clearTimeout(focusTimer);
      if (urlFlushTimer !== undefined) {
        window.clearTimeout(urlFlushTimer);
      }
      cancelAnimationFrame(rafResize);
      ro.disconnect();
      dataSub.dispose();
      const id = sessionIdRef.current;
      sessionIdRef.current = null;
      if (id && !exitedRef.current) {
        void ptyKill(id);
      }
      term.dispose();
      termRef.current = null;
    };
  }, [kind, bin]);

  return (
    <div
      dir="ltr"
      onClick={() => termRef.current?.focus()}
      className={cn(
        "h-72 w-full overflow-hidden rounded-lg border border-terminal-border bg-terminal p-2 text-start text-terminal-foreground select-text sm:h-80",
        className,
      )}
    >
      <div ref={containerRef} className="size-full" />
    </div>
  );
});
