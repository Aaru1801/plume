# Plume: find the methane leak, pin it, send the nearest truck

Built at **Hack the Ridge 2026**, starting from Unit8's [u8-hacktheclimate](https://github.com/unit8co/u8-hacktheclimate) (TROPOMI methane anomaly detection). Plume turns that idea into a three-tier tip-and-cue system for the Golden Horseshoe, on real infrastructure.

## What it does
- **60-second demo**: one click on the landing page plays the whole story with captions. It scrubs the season, lands on the Milton pipeline leak, tasks the 60 m pass, sends the truck, and drafts the notices. The landing backdrop is the live 3D map, orbiting slowly.
- **In 3D** (MapLibre + deck.gl): the satellite grid becomes a glowing methane landscape under a floating cloud deck, with wind particles, glowing pipelines and facility pillars. The 60 m scene becomes a plume volume over extruded buildings, and the fleet vehicle's readings rise as a wall of bars.
- **Watch**: a TROPOMI-like daily XCH₄ grid (20 × 20 cells of 5.6 km) over 90 days, with clouds, lake masking and wind. Robust background removal, robust z-scores, region growing, and a matched-filter test (Δχ² ≥ 25) to keep false alarms out.
- **Event**: each plume gets a rate (integrated mass enhancement, Q = U_eff · IME / L) and a **Bayesian, wind-aware attribution** over all 124 facilities and every 1.5 km of 1,115 km of pipeline. Then:
  - **Tier 2**: task a 60 m imager pass (EMIT / Carbon Mapper class). A step fit along the plume finds the origin, which is snapped to the nearest asset.
  - **Tier 3**: send the nearest **Geotab-connected vehicle** with a methane sensor on a crosswind road. The peak confirms the leak, and the plume's width ranges the source.
  - **Act**: priority, CO₂e (IPCC AR6 GWP20 = 82.5), people within 3 km, and drafted operator and community (Halton Environmental Network) notices.
- **Facilities**: measured vs reported for every site (three 60 m passes, median), flagging sites whose plumes overlap a neighbour's.
- **Validation**: everything scored against the simulation's hidden ground truth. Add seasons with one click.
- **Brief**: a printable season brief and "Ask Plume", which answers from the data.

## Results (9 simulated seasons, 101 detections)
| | |
|---|---|
| Alerts that were real | 94% |
| Right source: nearest facility (Unit8's rule) | 24% |
| Right source: Bayesian, satellite only | 67% |
| Right source: + 60 m pass | **87%** |
| Median origin error, 60 m pass | 18 m |
| Median measured ÷ true rate, 60 m pass | 0.97× |
| Satellite recall: leaks of 10–20 t/h / over 20 t/h | 73% / 92% |

`npm test` fits U_eff on synthetic plumes (the method of Varon et al. 2018) and checks the scenario end to end.

## Honest limits
Scenes, winds, clouds, leak events and "reported" inventories are **simulated** with a seeded model. Facility names, locations and pipelines are real (OpenStreetMap); no real company's emissions are shown. The plume physics is a Gaussian (Briggs class D) forward model, not large-eddy simulation.

## Sponsors
Geotab (fleet tip-and-cue, GO device telemetry) · Halton Environmental Network (community alerts) · Deloitte (measured-vs-reported disclosure risk) · Art of Problem Solving (the maths: robust statistics, Bayes, IME) · Vue School (Vue 3) · Waterloo / TMU / Brock (remote-sensing research) · .xyz (deploy domain)

## Run
```bash
npm install
npm run dev
npm test
python3 scripts/build_region.py   # re-bake public/region.json from data/*.json
```
Map data © OpenStreetMap contributors (ODbL); tiles by OpenFreeMap. The design system is adapted from Donna and Prove it.
