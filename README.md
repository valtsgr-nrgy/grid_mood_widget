# Grid Mood

An iPhone Home and Lock Screen widget that tells you when to use or hold off on electricity in Victoria's part of the NEM (VIC1). It reads AEMO pre-dispatch forecasts (price and renewable share) and shows them as a calm landscape that changes with the generation mix, plus a simple read on the next few hours.

Built for the Claude app's widget runtime (iOS 26.4+). The data comes from a separate feed repo: [nem_widget_feed](https://github.com/valtsgr-nrgy/nem_widget_feed), which turns NEMWEB pre-dispatch into a small JSON file on GitHub Pages every 30 minutes.

![Grid Mood widget in small, medium, large, extra large and dark mode](docs/overview.png)

<sub>Renders from the widget checker, using sample forecasts, not a phone.</sub>

![Small and medium on a sunny afternoon, before a price spike, on a coal-heavy night and at dusk](docs/states.png)

<sub>Sunny afternoon, a hot day before a price spike, a coal-heavy night with a late feed, and dusk.</sub>

## What each size shows

| Size | Shows |
|---|---|
| Small | The answer ("Good now", "Hold off", "Paid to use" or "Price spike"), a live countdown to when it changes, price and renewables now (or the coming spike), and a 12-hour strip with the good hours solid |
| Medium | The same answer with the clock time it changes, price and renewables now, each job as an icon with its best time, and a 12-hour price chart with the good hours solid |
| Large | Price, renewables and job icons in one row, then price bars over a strip of the grid mix for the next 12 hours |
| Extra large | The same forecast, larger, plus a lane for each job under its best hours |
| iPad extra large | The forecast on the left, the answer and the jobs on the right |
| Lock Screen | The same answer, price and renewables, and when to run the washer and dishwasher |

All sizes read one function, `answer()`, so no two can disagree.

**Grading (used everywhere):**
- Price is graded against the next 12 hours: the cheapest third of that range is green, the middle amber, the dearest third red. Below 0c is always green and 50c+ is always red. Nothing above 20c is green, nothing at 5c or less is red, and if the 12 hours span less than 4c every hour is amber.
- Mix: green above 60%, amber 40–60%, red below 40% renewable.
- An hour's grade adds the two together. Spikes (50c and up) always say hold off; negative prices always say go.

**Appliance advice is binary:** an icon or lane is solid when its whole run falls in a good window, and grey otherwise. Traffic-light colours are kept for price and mix only.

**Run times:** washer and dishwasher need 2 hours, cooking 1 hour, pre-cooling 2 hours (only when 30 °C or more is coming in the next 12 hours). The whole run is graded. If a run that starts now is good, the answer is now; otherwise it is the best start on the hour in the next 12 hours. Dishes stay clear of 5–9pm.

## Design notes

- **The landscape is the grid mix.** One turbine is about 7% wind, one row of panels about 5% solar farm, roofs carry panels by the rooftop solar share, and the power station gains towers and steam with everything else. Clouds follow the real cloud cover, and lights come on at night.
- **Decisions are binary, explanations are coloured.** Small, medium and the appliance icons say yes or no (solid or grey). Traffic-light colours appear only where the widget explains *why*: the price bars and the mix strip in large and extra large.
- **Answer "when", not just "now".** Small counts down to the next change. Medium and extra large give each appliance the start of its best window instead of a greyed-out icon.

## How it stays fresh

- A scheduled job on cron-job.org triggers the feed repo's GitHub Action at :07 and :37 past each hour, a few minutes after AEMO publishes pre-dispatch.
- The widget reloads about every 30 minutes and works out its half-hourly look ahead of time between reloads. Small's countdown ticks live on its own.
- If the forecast is more than 90 minutes old, the widget says how old ("As of 2pm").

## Files

- `widget/widget.js` – the widget code
- `widget/widget.json` – name, data hosts and the design brief
- `tools/usage_profile.py` – turns your meter export into your own hourly usage profile

## Use your own usage profile

`widget.js` ships with a **generic** household curve in `const USAGE = [...]`. The widget uses its evening peak to work out when you cook dinner. To swap in your own:

1. Download your interval data as a CSV. Your retailer's app (e.g. OVO) or your distributor's portal (Powercor/CitiPower myEnergy, Jemena, AusNet, United Energy) usually has a half-hourly export.
2. Run `python3 tools/usage_profile.py your_export.csv`. If it can't guess the columns, add `--time-col` and `--kwh-col`.
3. Paste the printed `const USAGE = [...]` line over the one in `widget/widget.js`.

The CSV can contain your NMI and account number, so keep it out of the repo. `.gitignore` skips `*.csv`.

## Data and caveats

- The prices are NEM wholesale forecasts, not your retail tariff, so treat them as a signal rather than your bill.
- The forecasts are AEMO pre-dispatch and can change between runs.
- Renewables means wind, solar farms and rooftop solar. Hydro is not split out in the feed, so it counts as "the rest".
- Temperature and cloud cover come from [Open-Meteo](https://open-meteo.com).
