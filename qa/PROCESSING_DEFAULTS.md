# Factory processing methods

Reviewed 2026-12-09. New desktop sites and new blank processing variants use the
following factory choices of the reference implementation (version 7). They are written explicitly into each new
configuration. Existing files, copied variants and the underlying library's
defaults retain their previous meaning.

The primary factory source is the reference implementation's published GUI project
state (version 7.0.4), whose constructor and Restore Defaults use it; method indices
are resolved against its advanced-options source and the locally available 7.0.9
engine's settings reader. Active QC values also agree with that engine's express
configuration. External links are recorded in the local plans/ notes.


| Choice | New desktop configuration |
|---|---|
| Averaging / maximum missing records | 30 minutes / 10%, counted against recorded rows |
| Rotation | Double rotation |
| Detrending | Block averaging |
| Lag compensation | Covariance maximum with nominal fallback |
| Sonic crosswind / angle-of-attack correction | Model default (R2 on, CSAT3 off) / off |
| Sonic humidity correction | Van Dijk et al. (2004) |
| Gas density correction | Enabled; Vortice's `point_by_point` strategy applies the appropriate open/closed-path treatment |
| Quality scheme | Mauder & Foken (2004) |
| Footprint | Kljun et al. (2004) |
| Random uncertainty / detection limit | Off / off |
| High/low frequency correction | Moncrieff (1997) / analytic high-pass correction |
| LI-7550 block averaging / zero-order hold | Both off, matching the effective 7.0.9 engine settings |
| Storage | Single point |

Five QC tests start enabled: absolute limits, Vickers & Mahrt (1997) spikes,
amplitude resolution, dropouts, and skewness/kurtosis. Filtering of absolute-limit
failures and spikes is enabled. Discontinuities, lag test, angle-of-attack test,
non-steady wind and the three additional Vortice tests start disabled.

Active thresholds match the factory source, including 3 consecutive spikes and
1% accepted spikes; the 3.5/5/8 standard-deviation thresholds; amplitude range 7,
100 bins and 70% empty bins; dropout settings 10/10/6; and hard/soft moment bounds.
Absolute limits retain sonic temperature −40…50 °C, CO₂ 200…900 µmol/mol and
N₂O 0.032…1000 µmol/mol, matching the GUI and 7.0.9 executable.

The reference's published express-defaults table has older absolute limits and a
different description of sonic angle-of-attack
correction. This profile follows the factory source and executable rather than
those conflicting entries. It is a mapping of supported active processing methods
and QC choices, not an import of every output preference or inactive parameter.
Output stays in Vortice's native formats. No measurement units, station geometry,
firmware, canopy observations or other recorded metadata are inferred.

Effective engine settings take precedence over inert GUI switches. In 7.0.9,
`write_processing_project_variables.f90` explicitly forces the two LI-7550
attenuation switches off instead of reading the GUI values. The sonic override
also forces crosswind correction on for R2 and off for CSAT3/CSAT3B; the model's
automatic setting reproduces those defaults. The earlier GUI-only audit missed
these overrides; the profile and regressions now include them.

Source fingerprint: GUI `ecprojectstate.h` Git blob
`36c8e10f4e2a797e015869ba13128655495c6f2d`, SHA-256
`0fe8df154aae9199afb5c18be68630596703ccc19e97f6eace710eaf4baff8dc`.
Local 7.0.9 engine checkout: `3cabe637ca387e10254f1bd4a546341bf9be33b5`.

Regression checks lock the method selection and active QC thresholds, verify new
sites and blank variants agree, and require existing/copy variants to remain
unchanged. Real-data worker runs compare all exported flux columns exactly with
direct processing using the same factory configuration. This verifies the saved
configuration reaches the engine; it does not assert that every numerical result
is identical to a separate reference run.
