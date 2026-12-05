// SPDX-License-Identifier: AGPL-3.0-or-later
import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: unknown[]) => invoke(...a) }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));
vi.mock("@tauri-apps/api/webview", () => ({
  getCurrentWebview: () => ({ onDragDropEvent: () => Promise.resolve(() => {}) }),
}));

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

  it("opens the file inspector from Tools once the engine is up", async () => {
    invoke.mockResolvedValue({ engine: "0.1.0", vortice: "0.1.0", tob: "0.3.0", python: "3.12.9" });
    renderApp();
    await screen.findByTestId("versions");
    fireEvent.click(screen.getByRole("button", { name: "Tools" }));
    expect(await screen.findByText("File inspector")).toBeTruthy();
  });

  it("says when the engine fails to start", async () => {
    invoke.mockImplementation(() => Promise.reject("engine exited: no module named vortice"));
    renderApp();
    expect(await screen.findByText("engine exited: no module named vortice")).toBeTruthy();
  });
});
