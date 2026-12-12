// SPDX-License-Identifier: AGPL-3.0-or-later
import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import type { Sample, Stream } from "../engine";
import { StreamEditor } from "./StreamEditor";

const { call } = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("../engine", async (original) => ({
  ...(await original<typeof import("../engine")>()),
  call,
  runJob: async (start: () => Promise<unknown>) => {
    await start();
    return { job: "j1", ok: true };
  },
}));

const stream: Stream = {
  id: "met",
  format: "csv",
  files: ["/raw/met.csv"],
  sampling: "60 s",
  delimiter: ";",
  header_rows: 1,
  timestamp: { column: "at", timezone: "UTC-03:00" },
};
const sample: Sample = {
  path: "/raw/met.csv",
  format_actual: "csv",
  columns: ["at", "u"],
  types: ["Datetime", "Float64"],
  records: [["2025-01-01 00:00:00", "1.25"]],
  raw_lines: ["at;u", "2025-01-01 00:00:00;1.25"],
  issues: [],
  token: "preview-token",
};

beforeEach(() => {
  call.mockReset();
  call.mockImplementation(async (method: string) => {
    if (method === "streams.get") return { station_hash: "station-hash", stream };
    if (method === "streams.preview") return sample;
    if (method === "streams.save") return { job: "j1" };
    throw new Error(method);
  });
});

it("requires a reviewed preview and preserves existing fixed-clock settings", async () => {
  const close = vi.fn();
  const saved = vi.fn().mockResolvedValue(undefined);
  render(
    <MantineProvider env="test">
      <StreamEditor root="/station" streamId="met" onClose={close} onSaved={saved} />
    </MantineProvider>,
  );
  expect(await screen.findByText("1.25", {}, { timeout: 3000 })).toBeTruthy();
  expect(screen.getByRole("combobox", { name: "Recorded clock timezone" })).toHaveProperty(
    "value",
    "UTC-03:00",
  );
  const submit = screen.getByRole("button", { name: "Save reader settings" });
  expect(submit).toHaveProperty("disabled", true);
  fireEvent.click(screen.getByRole("checkbox", { name: /I reviewed this sample/ }));
  fireEvent.click(submit);
  await waitFor(() => expect(close).toHaveBeenCalled());
  expect(saved).toHaveBeenCalledOnce();
  expect(call).toHaveBeenCalledWith(
    "streams.save",
    expect.objectContaining({
      station_hash: "station-hash",
      token: "preview-token",
      confirmed: true,
      create: false,
      stream: expect.objectContaining({
        delimiter: ";",
        header_rows: 1,
        timestamp: expect.objectContaining({ timezone: "UTC-03:00" }),
      }),
    }),
  );
});

it("invalidates confirmation immediately when settings change, before another preview arrives", async () => {
  render(
    <MantineProvider env="test">
      <StreamEditor root="/station" streamId="met" onClose={() => {}} onSaved={async () => {}} />
    </MantineProvider>,
  );
  expect(await screen.findByText("1.25", {}, { timeout: 3000 })).toBeTruthy();
  const confirm = screen.getByRole("checkbox", { name: /I reviewed this sample/ });
  fireEvent.click(confirm);
  const submit = screen.getByRole("button", { name: "Save reader settings" });
  expect(submit).toHaveProperty("disabled", false);
  fireEvent.change(screen.getByRole("textbox", { name: "Timestamp column" }), {
    target: { value: "wrong" },
  });
  expect(submit).toHaveProperty("disabled", true);
  expect(confirm).toHaveProperty("checked", false);
  expect(call.mock.calls.some(([method]) => method === "streams.save")).toBe(false);
});
