# Sensor-first column setup

Initial setup requires **Sensors → Data files → Map sensors → Review**. Define
models and measured geometry first, review the suggested columns and units of each
sensor, then confirm that group. A configured site opens the same mapping view from
**Map columns**, on the Data tab or on a sensor that has no measurements yet.

Defaults are editable proposals. A complete, consistent header review supplies
the recorded unit instead of a preset. Equivalent spellings such as `m/s` and
`m s-1` are accepted together while retaining the first recorded spelling.
Different scales, such as `m/s` and `cm/s`, remain a conflict. Saved mappings retain
their IDs, units, scaling and other fields. Columns attached to another sensor
are excluded. Clearing a row does not remove its existing mapping.

| Preset | Proposed units and quantity | Manufacturer evidence |
|---|---|---|
| Sonic wind and temperature | u/v/w `m s-1`; temperature `degC` | [CSAT3B](https://www.campbellsci.com/products/csat3b) |
| LI-7500 family density | CO₂/H₂O `mmol m-3`, `molar_density` | [LI-COR data files](https://www.licor.com/support/LI-7500RS/topics/data-files.html) |
| IRGASON gas head | CO₂ `mg m-3`; H₂O `g m-3`, `molar_density` | [Campbell IRGASON](https://www.campbellsci.eu/irgason) |
| LI-7200 wet fractions | CO₂ `ppm`; H₂O `mmol mol-1`, `mole_fraction` | [LI-COR data files](https://www.licor.com/support/LI-7200RS/topics/data-files.html) |
| LI-7200 dry fractions | Same units, `mixing_ratio` | [LI-COR data files](https://www.licor.com/support/LI-7200RS/topics/data-files.html) |
| LI-7200 density | CO₂/H₂O `mmol m-3`, `molar_density` | [LI-COR data files](https://www.licor.com/support/LI-7200RS/topics/data-files.html) |
| LI-7700 mole fraction or density | CH₄ `ppm`, `mole_fraction`, or `mmol m-3`, `molar_density` | [LI-COR data files](https://www.licor.com/support/LI-7700/topics/data-files.html) |

LI-7200 and LI-7700 require choosing the recorded output type. Units alone cannot
identify a wet mole fraction versus a dry mixing ratio. A header specifying a
density unit identifies density; a fraction unit does not establish wet/dry basis.
Generic gas models leave species, quantity and units unset. Diagnostics and signal
strength have source-defined units. Custom models inherit their base model's
available presets. Users can add measurements outside the suggested group.

IRGASON wind and gas use separate sensor links under the same equipment record;
mixing both heads into one link is rejected. A new link has no inferred height,
orientation, separation, firmware or serial number. The displayed mapping date
establishes when the declared source association applies; no physical installation
date is inferred. Existing links keep their mounting details. Cancellation leaves
the draft unchanged, including sensor inventory. Returning to the sensor step
retains edited units for the same model/output/link.
