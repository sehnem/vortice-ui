// SPDX-License-Identifier: AGPL-3.0-or-later
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { prose } from "./SchemaForm";

describe("schema descriptions", () => {
  it("shows backticked names as inline code, without the backticks", () => {
    const { container } = render(
      <p>{prose("`time_constant_s` is the window; `none` disables.")}</p>,
    );
    expect([...container.querySelectorAll("code")].map((c) => c.textContent)).toEqual([
      "time_constant_s",
      "none",
    ]);
    expect(container.textContent).toBe("time_constant_s is the window; none disables.");
  });

  it("leaves plain text alone", () => {
    expect(prose("plain")).toBe("plain");
    expect(prose(undefined)).toBeUndefined();
  });
});
