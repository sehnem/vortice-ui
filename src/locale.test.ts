// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, it } from "vitest";
import { validLocale } from "./locale";

it("accepts desktop POSIX locales before the plotting library loads", () => {
  expect(validLocale("C")).toBe("en-US");
  expect(validLocale("C.UTF-8")).toBe("en-US");
  expect(validLocale("pt_BR.UTF-8")).toBe("pt-BR");
  expect(validLocale("en-US")).toBe("en-US");
});
