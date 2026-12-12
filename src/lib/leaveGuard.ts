/**
 * Lets a page with unsaved changes step in before the user leaves it. The page registers a
 * guard while it is dirty; actions that would leave (closing Settings, switching section,
 * starting or opening a chat) go through {@link runGuarded}. The guard either lets the action
 * run now (returns false) or keeps it and runs it later, once the user has chosen to save or
 * discard (returns true).
 */
export type LeaveGuard = (proceed: () => void) => boolean;

let current: LeaveGuard | null = null;

/** Registers `guard` and returns a function that removes it again. */
export function setLeaveGuard(guard: LeaveGuard): () => void {
  current = guard;
  return () => {
    if (current === guard) current = null;
  };
}

/** Runs `action` now, or hands it to the registered guard to run once the user has chosen. */
export function runGuarded(action: () => void) {
  if (current && current(action)) return;
  action();
}
