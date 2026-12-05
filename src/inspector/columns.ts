// SPDX-License-Identifier: AGPL-3.0-or-later
// Which columns the inspector plots when a file opens: the first few measurements,
// passing over bookkeeping (record and sequence counters, the split clock of GHG files,
// checksums, diagnostic words), which says nothing at a glance.

const BOOKKEEPING = /^(record|rn|seconds|nanoseconds|sequence number|chk)$|diag/i;

export function defaultColumns(names: string[], n = 3): string[] {
  const measured = names.filter((c) => !BOOKKEEPING.test(c));
  return (measured.length > 0 ? measured : names).slice(0, n);
}
