// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useState } from "react";
import { call, errorMessage, type SeriesData } from "../../engine";

/** The values of some output columns. While others load, the previous ones stay (`stale`), so a
 *  chart keeps its frame instead of flashing empty. */
export function useSeries(root: string, runId: string, system: string | null, columns: string[]) {
  const key = JSON.stringify([root, runId, system, columns]);
  const [loaded, setLoaded] = useState<{ key: string; data: SeriesData } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` stands for the four inputs it is made of.
  useEffect(() => {
    if (!columns.length) return;
    let active = true;
    setError(null);
    call("runs.series", { path: root, run_id: runId, columns, system })
      .then((data) => active && setLoaded({ key, data }))
      .catch((e) => active && setError(errorMessage(e)));
    return () => {
      active = false;
    };
  }, [key]);
  const complete = loaded && columns.every((c) => c in loaded.data.values);
  return {
    data: complete ? loaded.data : null,
    stale: !!loaded && loaded.key !== key,
    error,
  };
}
