import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Button } from "./button";

describe("Button", () => {
  it("renders its single child when asChild is set", () => {
    expect(() =>
      render(
        <Button asChild>
          <a href="#x">x</a>
        </Button>,
      ),
    ).not.toThrow();
    const link = screen.getByRole("link", { name: "x" });
    expect(link.getAttribute("data-slot")).toBe("button");
  });

  it("renders asChild with loading set without throwing", () => {
    expect(() =>
      render(
        <Button asChild loading>
          <a href="#y">y</a>
        </Button>,
      ),
    ).not.toThrow();
    expect(screen.getByRole("link", { name: "y" })).toBeTruthy();
  });

  it("shows a spinner while loading", () => {
    render(<Button loading>Save</Button>);
    const button = screen.getByRole("button", { name: /save/i });
    expect(button.querySelector("svg")).not.toBeNull();
  });
});
