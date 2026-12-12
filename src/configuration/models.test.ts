// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, test } from "vitest";
import { modelProblems } from "./models";

const catalog = {
  csat3: { kind: "sonic", path_length_vertical_m: 0.115, time_constant_hz: 60 },
  li7500: {
    kind: "gas_analyzer",
    path_length_vertical_m: 0.127,
    path_length_horizontal_m: 0.0095,
    time_constant_s: 0.1,
  },
  irgason: {
    kind: "sonic",
    path_length_vertical_m: 0.115,
    time_constant_hz: 60,
    gas_head: "irgason_ga",
  },
  irgason_ga: { kind: "gas_analyzer", path_type: "open" },
};

test("complete models have no problems", () => {
  expect(modelProblems(catalog, "csat3")).toEqual([]);
  expect(modelProblems(catalog, "li7500")).toEqual([]);
  expect(modelProblems(catalog, "nothing")).toEqual([]);
});

test("an integrated sonic reports its analyzer head's missing optics", () => {
  expect(modelProblems(catalog, "irgason")).toEqual([
    "its gas analyzer head irgason_ga lacks its vertical path length, horizontal path length, response time",
  ]);
});

test("declaring the head and pointing the sonic at it clears the problem", () => {
  const declared = {
    ...catalog,
    my_head: {
      ...catalog.irgason_ga,
      path_length_vertical_m: 0.1537,
      path_length_horizontal_m: 0.0095,
      time_constant_s: 0.1,
    },
    my_irgason: { ...catalog.irgason, gas_head: "my_head" },
  };
  expect(modelProblems(declared, "my_irgason")).toEqual([]);
});
