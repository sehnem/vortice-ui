# Configured reference project

Open the `cs120-reference` folder through **Open project**.

The native acceptance workflow created this station from the recorded data and
metadata in `vortice/tests/data/ci_cs120`. Coordinates, equipment, geometry,
variable mappings, units and processing choices come from that fixture. Input
data and the canopy-height CSV are local to this project; no remote access or
temporary-path links are needed.

Use **Station** to inspect or edit the site and instruments, **Processing** for the
processing choices, and **Runs** to validate and process data. The reference window
is `2025-01-15T12:00:00` through `2025-01-15T13:30:00` (inclusive period starts).
Native acceptance requires all exported flux values to match a direct Vortice run
of the committed reference configuration exactly.

This short reference dataset tests software behavior; it does not establish the
metadata or processing choices for other sites.
