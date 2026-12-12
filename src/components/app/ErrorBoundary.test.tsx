import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ErrorBoundary, ErrorFallback, MessageErrorCard } from "./ErrorBoundary";

function Boom({ when }: { when: boolean }) {
  if (when) throw new Error("kaboom");
  return <p>fine</p>;
}

describe("ErrorBoundary", () => {
  it("shows the fallback in place of a broken child", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <ErrorBoundary fallback={(caught) => <MessageErrorCard {...caught} />}>
        <Boom when />
      </ErrorBoundary>,
    );
    expect(screen.getByText("This message couldn't be shown.")).toBeTruthy();
  });

  it("renders the children again when a reset key changes", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { rerender } = render(
      <ErrorBoundary resetKeys={[1]} fallback={(caught) => <MessageErrorCard {...caught} />}>
        <Boom when />
      </ErrorBoundary>,
    );
    rerender(
      <ErrorBoundary resetKeys={[2]} fallback={(caught) => <MessageErrorCard {...caught} />}>
        <Boom when={false} />
      </ErrorBoundary>,
    );
    expect(screen.getByText("fine")).toBeTruthy();
  });

  it("offers Reload and Copy details on the full-window fallback", () => {
    render(<ErrorFallback error={new Error("x")} />);
    expect(screen.getByRole("button", { name: "Reload" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Copy details" })).toBeTruthy();
  });
});
