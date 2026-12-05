// SPDX-License-Identifier: LicenseRef-Proprietary
import { MantineProvider } from "@mantine/core";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: unknown[]) => invoke(...a) }));

const { App } = await import("./App");

function renderApp() {
  return render(
    <MantineProvider>
      <App />
    </MantineProvider>,
  );
}

describe("Start", () => {
  beforeEach(() => {
    invoke.mockReset();
  });

  it("shows the versions the engine reports", async () => {
    invoke.mockResolvedValue({ engine: "0.1.0", vortice: "0.1.0", tob: null, python: "3.12.9" });
    renderApp();
    expect(await screen.findByTestId("versions")).toHaveProperty(
      "textContent",
      "Engine 0.1.0 · vortice 0.1.0 · tob not installed · Python 3.12.9",
    );
    expect(invoke).toHaveBeenCalledWith("engine_call", { method: "app.hello", params: {} });
  });

  it("says when the engine fails to start", async () => {
    invoke.mockImplementation(() => Promise.reject("engine exited: no module named vortice"));
    renderApp();
    expect(await screen.findByText("engine exited: no module named vortice")).toBeTruthy();
  });
});
