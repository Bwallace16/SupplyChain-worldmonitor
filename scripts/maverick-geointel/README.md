# Maverick Global Intelligence Engine - Phase 1 (opt-in)
Date: 2026-12-31. Independent branch based on WorldMonitor main, not the existing supply-chain PR.

## Scope and safety

This is a dependency-free Node 24 research CLI and connector foundation. It is
not a new public web endpoint, dashboard variant, auto-monitor, production
integration, or deployed service. No UI, production configuration, credentials,
user-specific property information or raw licensed imagery is committed.
The default bounding box covers a small public Lake Wylie area. All probe
requests are bounded, read-only and opt-in; no retry storm, redirect-following,
arbitrary user-supplied URLs, or bulk downloading.

The legacy CC API is not used. CC's ccREL RDF registry is discoverable and
normalized into candidate canonical license URLs. Rights for individual assets
must be separately established: a registry match, a provider being open, or
HTTP 200 is not evidence that an individual asset can be redistributed.
The license classifier is advisory: CC0 and CC BY 4.0 require independent
rights approval, NC/ND are blocked, SA and historical or custom terms require
review, and absent licenses are quarantined. A caller-provided `reviewed`
field must never authorize processing. Real or unverified derivatives are
disabled until a separate authenticated approval and execution gate is verified.
Provider-specific public-domain or open-data terms are not automatically
recognized as CC0. Treat provider strings including Wikimedia HTML as untrusted
metadata; never render as raw HTML. No image/music downloads from media catalogs.

## Run locally

From the repository root, using Node 24 (no npm dependencies for this module):

```sh
node scripts/maverick-geointel/cli.mjs list
node scripts/maverick-geointel/cli.mjs probe
node scripts/maverick-geointel/cli.mjs probe --provider sentinel --bbox=-81.1,35.08,-81.02,35.15 --from 2024-06-01 --to 2024-06-30
node scripts/maverick-geointel/cli.mjs timeline --provider landsat --from 2020-06-01 --to 2020-06-30 --aoi area.kml --output timeline.json
node scripts/maverick-geointel/cli.mjs snapshot --from 2020-06-01 --output before.jpg
node scripts/maverick-geointel/cli.mjs snapshot --from 2024-06-01 --output after.jpg
node scripts/maverick-geointel/cli.mjs compare --before scripts/maverick-geointel/fixtures/before.json --after scripts/maverick-geointel/fixtures/after.json --synthetic --output changes.geojson --kml changes.kml
node --test tests/maverick-geointel.test.mjs
```

CLI returns nonzero if any requested probe fails or needs authentication.
Output files must be new: no silent overwrites. AOI input uses a WGS84
bounding box extracted from inline KML coordinates or GeoJSON; it does not
clip to exact polygon, transform CRS, retrieve KML NetworkLinks, or support
cross-antimeridian AOIs. Split antimeridian areas. Timeline returns at most
25 items and marks server pagination when detected. It is scene metadata,
not pixel-derived change. GIBS returns fixed-layer MODIS JPEG browse imagery
and provenance to stdout, not quantitative observations or rights clearance.
Cloud, seasonal conditions and resolution may differ.

Grid comparison accepts north-to-south row-major WGS84 aligned categorical
grids with identical extent, dimensions and classification ID. A null
cell is unknown. It emits GeoJSON polygons, KML, coverage, counts and approximate
spherical area-weighted transition estimates. Inputs need dates, sources,
and asset-level licensing review. In this candidate, only the exact bundled
synthetic fixture pair is accepted with --synthetic. Arbitrary inputs are
rejected even if labeled synthetic or reviewed. This is a temporary safety
restriction, not a verified independent policy/execution gate.
A real production workflow must first create calibrated, cloud-masked,
spatially aligned classified rasters using an approved preprocessing pipeline.
There is no inference that imagery age alone constitutes a physical change.

## Live evidence (2026-12-31 UTC)

Public probe used the default bbox, June 2024 date range and bounded result
limit. Counts mean returned catalog entries/records, not provider totals.
No write calls or production credentials were used.

| Adapter | Result | Observed record count / meaning |
| --- | --- | --- |
| CC ccREL | HTTP 200 | 1266 distinct matched URL strings (not distinct legal licenses) |
| USGS LandsatLook | HTTP 200 | 4 scenes |
| Copernicus Sentinel | HTTP 200 | 5 scenes |
| Microsoft Planetary Computer | HTTP 200 | 4 scenes |
| NASA CMR | HTTP 200 | 66 links |
| NASA GIBS WMS | HTTP 200 | 1614 layer tags |
| OSM Overpass | HTTP 200 | 5 bounded pier/harbour records |
| WorldPop | HTTP 200 | 19 dataset records; direct hub endpoint after public redirect |
| Openverse | HTTP 200 | 5 image metadata records |
| Wikimedia Commons | HTTP 200 | 5 category file metadata records after search service busy |
| NOAA NCEI | HTTP 200 | 30 daily station records (fixed sample station, not AOI-derived) |
| Overture Maps | HTTP 200 | 7 catalog links |
| JRC Global Surface Water | Credential required | Earth Engine asset endpoint |
| Dynamic World | Credential required | Earth Engine asset endpoint |
| Global Forest Watch | Credential required | GFW data catalog |
| Google Earth Engine | Credential required | Earth Engine asset endpoint |

Separate GIBS GetMap tests returned JPEG bytes (6361 for 2020-06-01;
2127 for 2024-06-01) from the same bbox and fixed layer. Response signatures
were checked; no claim is made about visible change, cloud coverage or
suitability for shoreline measurement.

The fixture tests cover all 16 adapters, errors, limits, licensing, AOIs,
grid analysis and JPEG validation. Fixture comparison yields 2 changed of
5 known cells (40% by count) with 1 unknown of 6. Synthetic only.
Full repository preflight reported missing installed dependencies and local
GitHub CLI authentication; focused Node tests and source-attribution check
ran without npm installation. Full CI and independent review remain gates.

## Credential and rollout gates

- Configure a short-lived authorized Earth Engine access token using a project
  eligible for the intended commercial use, as MAVERICK_EE_TOKEN. Do not
  assume free research entitlement covers commercial output. No billing or
  provisioning is performed by this code.
- Configure an authorized GFW read-only API key as MAVERICK_GFW_API_KEY.
- Do not commit tokens or print request headers; do not paste keys into chat.
  The CLI reads only process environment; never reads local environment files.
- Verify authenticated schemas against live responses, quotas and terms.
  JRC and Dynamic World are initially metadata adapters via Earth Engine;
  GFW is catalog discovery, not full forest analytics.
- Next phase: real-data raster retrieval and calibration, collection/item
  attribution/NASA and ODbL rules review, exact polygon clipping, cached
  spatial-temporal processing and confidence/quality masks, MapLibre timeline
  UI, agent-facing API/MCP, monitoring schedules; then integration tests and
  review. Treat all outputs as opt-in metadata or explicitly synthetic until
  individual permissions and analytics are verified.
- No merge, auto-merge or production deployment without Brent's separate
  approval after review and CI.
