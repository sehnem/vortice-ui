# Features

What each part of the app does, in detail. The [README](../README.md) is the overview.

- **Sites:** the initial view keeps a persistent list of sites, with cached stream
  coverage and the last recorded run. **Add data** opens recurring imports for
  that site; **Process data** opens its output and requires an explicit start. A
  site whose folder can't be read only offers removal from the list.
  **New site** creates a project folder and opens the required Sensors → Data files → Map sensors → Review setup;
  **Open existing site** links an existing folder. Removing a site from this list
  removes only its local link. Summaries read the cached index, without scanning
  source files; open Data and scan to refresh coverage.
- **Station settings → Crop and canopy:** register crop names, varieties and field-record sources
  independently of dates. Record sowing, harvest and other management events using
  calendar and crop selectors. Crop IDs remain stable when display details change.
  Canopy height has its own measured-observation flow and interpolation preview;
  LAI and other ancillary properties have separate inputs. Management boundaries
  split interpolation seasons; harvest does not invent a zero-height observation.
  Crop-specific thermal-time base temperatures require explicit values and configured
  low-frequency temperatures. Registering a crop sets no scientific defaults.
- **Processing:** configure saved methods in task sections: periods/inputs, flux
  calculations, quality control, site/ancillary, low frequency data and output.
  Common durations and methods use selectors; all schema options remain available.
  Quality control separates tests, record filters and uncertainty. Each test shows
  its enabled state and opens its thresholds in place. Disabling a test retains
  its settings; fixed two-value ranges use lower/upper bounds. Method selectors
  display readable names while retaining the library's configuration codes.
  New sites and new blank variants start with the reviewed factory
  processing methods and QC tests. Copied variants retain their saved choices;
  opening an existing project does not replace its settings. The exact mapping,
  version scope and source differences are in [the defaults audit](../qa/PROCESSING_DEFAULTS.md).
  **Process data** keeps one published cumulative output per configuration.
  Opening the tab checks for new or changed data and settings, then offers one
  **Update output** or **Rebuild output** button; there is nothing to press when
  the output is up to date.
  Configured dates apply automatically; execution tuning and forced rebuild are
  optional. Matching pre-finalization blocks are reused, while settings changes
  trigger a full rebuild. Shared fits, drift, profiles and non-EC input changes
  conservatively invalidate wider dependencies. Source changes are detected by
  size and modification time. Cross-period output QC is finalized over the whole
  cumulative series every time. Failed, cancelled or period-error executions do
  not replace the last published output. Updates can resume after interruption.
  `processed/<configuration>/current.json` identifies the current immutable
  revision; execution snapshots remain under `runs/` for provenance. Results and
  update history are accessible without creating another run window.
- **Station history:** search and filter dated changes and field records, review
  point/interval dates, sources and compact change summaries. Editing a record
  uses change-type tabs and a target list, with flat recorded fields. Optional
  fields are added explicitly. Cancel discards local edits; Apply record updates
  the draft, and Save configuration persists it. Sorting never reorders the log.
- **Data:** each stream with its files, records, span, coverage strip, column layout
  and step changes, overlaps, unreadable files and sources missing on this machine,
  from a file index (`.vortice-ui/index.parquet`) read once and refreshed only for
  files whose size or mtime changed; any file opens in the viewer.
- **Add data:** choosing files or a folder reviews them at once: byte-confirmed
  format, columns, logger identity and measured sampling. A later datalogger batch
  that matches an existing stream (format, columns, sampling, reader settings and
  recorded clock) is preselected to continue it, keeps its sensor mappings, asks
  nothing else and leads to **Process data**. A new layout asks for the recorded
  clock's timezone and leads to column mapping. Files are read in place or copied
  as verified daily Zstandard Parquet, keeping original names, units and
  source/decoder provenance. LI-COR high-frequency and embedded biomet tables stay
  separate. Unreadable files are quarantined with reasons; interrupted imports can
  resume and repeated sources are not reattached.
- **Low frequency data:** **Data → Add low frequency data** imports separate
  meteorological files/folders or GHG biomet tables. Select the recording interval,
  recorded timezone and whether timestamps mark the start, middle or end of each
  interval. The flow opens column mapping after import: map roles and recorded
  units, choose mean/sum/min/max/last aggregation, and optionally link a separate
  weather sensor. Later compatible batches append to the same mapped stream.
  A GHG archive's fast and biomet tables can be attached in either order.
  **Processing → Low frequency data** provides coverage and preferred measurement
  selectors, with source stream, column, unit and aggregation shown. Advanced
  source lists and existing aliases remain editable. Source selection is made
  for the run; another sensor is not substituted for a missing period. Sums need
  every expected record. Hourly observations are assigned by interval end rather
  than distributed over shorter periods; gaps remain missing. Results include
  period values and coverage in the biomet table. Separate weather measurements
  can remain unlinked to equipment; linking sample-level measurements to an EC
  system's installation may instead put them on the sonic's input grid.
  CSV input uses one timestamp column; delimiter, header and timestamp-format
  settings are available in the stream editor. Split date/time columns and native
  spreadsheet files are not supported by this reader. Missing tokens apply to
  text inputs; Parquet missing values should be null/NaN.
- **Stream editor:** create or edit streams, relink sources, and preview the first
  20 records with their configured delimiter, header, timestamp and missing-token
  settings. Saves require a current, reviewed sample; later parse errors appear in
  the full scan. Region timezones and fixed UTC offsets are selectable. Project
  coverage and plots use these same reader settings.
- **Tools → File inspector:** any file vortice reads (TOA5, TOB1/2/3, CSV, GHG,
  Parquet), from a dialog or by drop: format, records, span, sampling, columns with
  units, stated facts, and plots on a shared time axis (drag to zoom).
- **Required setup:** define sensor models and measured mounting details before adding
  data. Each sensor gets its own column/unit review, with unambiguous name matches,
  declared header units and meaningful model defaults. Later steps remain locked
  until their prerequisites are saved. Review lists the source columns nothing
  reads; enter the site location and finish setup. Progress is checkpointed under
  `.vortice-ui` and survives closing the app. External edits require explicit review;
  existing station history and source values are preserved. Complete existing
  projects open directly. Unlinked measurements require an explicit sensor assignment.
- **Mapping columns:** setup and **Map columns** share one guided view. Initial
  mapping boundaries come from the data range in the station clock (or the sensor's
  later installation); they do not infer a physical installation date. A sensor the
  station already maps is not asked again. Header review is incremental and cached.
  Leaving a mapping started on a working site asks to discard it, and the site stays
  as it was saved.
- **Sensors:** searchable sensor inventory with model, serial number, placement,
  system and measurement counts. A guided instrument/installation flow adds and
  installs sensors; detail panels map recorded columns to roles and units.
  **Replace sensor** takes a date and the new model (or a registered spare): the
  new unit takes the old one's position, column mappings stay and earlier data
  keeps the old sensor. **Move or change mounting** and **Remove from tower** record
  the other dated changes. A change applies from the period beginning at it.
- **Station settings:** site details, dated history, crop and canopy, ancillary data
  and equipment models have separate views. Complete record editors remain under
  Advanced. **Equipment models** lists custom
  definitions; supported equipment and custom variants share a grouped model
  selector. Custom specifications inherit a supported base or supply their own
  type, path, response and geometry. A supported base fixes its known path type;
  only a model defined without a known base asks for open/closed path. Model
  revisions use a new identifier.
  Closed-path installations expose tube length/diameter (m or mm), flow and lag
  overrides directly; sonic output settings are available during sensor setup.
  Validated saves retain comments and record before/after receipts. Unsaved edits
  are protected when leaving a configuration tab.
  Searchable choices cover measurement units, gas species, columns, streams,
  positions, variable references and system ids. Unit suggestions follow the
  variable's role and gas quantity; existing spellings are retained.
  Measurements use readable role names by default (for example Air temperature
  or CO₂ concentration). Set an optional **Display name** in a measurement or
  column-mapping editor for a custom label. Names appear in inventories, search
  and measurement reference/source selectors. Original columns and stable IDs
  remain visible; role selectors show readable captions with their code below,
  and accept searches by either. Names are saved in the station's `variable_names`
  and immutable run input snapshots. A name-only edit needs no date or log entry
  and does not change deployment boundaries, processing references or output keys.
  Clearing a name restores the readable default. All names remain available in
  Station settings → Advanced → Measurement display names.
  Passthrough roles offer their expected source scale and state that no conversion
  occurs. Equivalent spellings share one option; existing/header spellings are
  preserved. A single supported scale defaults automatically without a dropdown.
  **Map columns** proposes measurements and editable units for each
  defined device and confirms the group in one action. Existing
  sensors can be reused. Header units take priority, and ambiguous columns stay
  unselected. See [sensor setup](../qa/SENSOR_MAPPING.md) for presets and provenance.
  Multiple source scales still require header evidence or an explicit choice.
  Missing role/quantity prompts for that choice first; changing a role
  preserves the existing unit and flags an unsupported conversion. Custom and
  diagnostic roles accept source-defined units without unrelated suggestions.
  Ancillary and fit files can be selected with Browse.
- **Ancillary data:** a property list and observation table replace the generic
  nested form. Enter dated canopy height, LAI, displacement height or roughness
  observations with unit selectors, field notes and sources; paste spreadsheet/CSV
  tables, link an existing CSV, or use a measured variable with an observation
  fallback. A single dated point can represent a constant property within a season.
  Editing creates an immutable CSV revision and retains entered values/units;
  source files are never overwritten. **Add observation** opens a focused entry
  with a blank date/value, the previous unit and latest-measurement context; the
  full history remains under **Edit observations**. Observation dates are available
  as calendar hints. New site series for an existing geometry property are guided
  back to that history. Entry cards fit laptop widths without horizontal scrolling.
  Save the station draft, then explicitly
  apply interpolation to a selected processing variant. Hold, linear and PCHIP
  previews use Vortice's series model; logistic fits need four points per season.
  Thermal-time configuration remains available, with results inspected through a
  configured run. The plot distinguishes observations from estimates; a date
  selector reports the exact value and origin. Record harvest/cutting/other season
  boundaries directly. Empty seasons remain missing unless an explicit processing
  fallback is supplied. Interactive point editing is bounded to 5,000 observations
  and 8 MiB; larger point tables must be edited externally.
- **Dates:** calendar, month/year and time selectors cover installation changes,
  measurement mappings, interval records, processing limits and run windows.
  Suggestions identify indexed first/last samples and recorded station events,
  with source and clock. No installation date is inferred from the data. Hints in
  another clock remain labeled and unavailable rather than being shifted.
- **Processing:** editable variants with schema descriptions, enums, bounds and
  defaults. Controls cover nested settings, ordered priorities, keyed systems and
  lists of records. Scientific values remain unset until supplied or defined by
  the library's defaults.
- **A configuration the run would reject cannot be saved:** every save is first
  planned by the run's own planner (settings resolved per sensor deployment, no data
  read), so the forms and the run can never disagree. A sensor model lacking its
  specifications (path lengths, response time, and for an integrated sonic its analyzer
  head) is refused in the sensor form, with the missing values named. The one state
  allowed is a new system whose columns are still to be mapped; the run refuses
  to start until they are.
- **Output charts:** **View output** opens the published output as charts. A time
  series per variable shows each period coloured by its quality flag (QC 0, 1, 2, with
  their shares), with an optional daily mean and a typical-range or full-range scale.
  The fingerprint lays days against time of day in one colour ramp (diverging for
  signed fluxes). The typical day shows the median, mean and middle half, for the
  whole run or by month. The relationship view plots one variable against another,
  with quality flags kept visible. Hovering reads the exact period; every value is
  also in the Tables view next to it.
- **Instrument status words:** mapping a sonic or an analyzer also offers its
  diagnostic word (no units), found by name and model number. Processing then removes
  the records the instrument marks as bad and reports the flag counts. The station
  check warns when an instrument that uses a status word has none, or when a mapped
  word marks nearly every record as bad.
- **Runs:** preflight findings and stage plans over the configured period range.
  Runs use frozen configurations and input identities, continue outside the UI
  process, support stop/resume, and keep event history. Output tables are paged
  with selectable columns and units.

## Example project

Open `examples/cs120-reference` for a configured project built through the native
UI from the committed CS_120 fixture. It includes recorded data and canopy height.
Each run writes to `runs/<id>/output/`, with its frozen files under `runs/<id>/input/`.
