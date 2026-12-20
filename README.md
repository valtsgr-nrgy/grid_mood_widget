# Grid Mood

An iPhone Home and Lock Screen widget that tells you when to use or hold off on electricity in Victoria's part of the NEM (VIC1). It reads AEMO pre-dispatch forecasts (price and renewable share) and shows them as a calm landscape that changes with the generation mix, plus a simple read on the next few hours.

Built for the Claude app's widget runtime (iOS 26.4+). The data comes from a separate feed repo: [nem_widget_feed](https://github.com/valtsgr-nrgy/nem_widget_feed), which turns NEMWEB pre-dispatch into a small JSON file on GitHub Pages every 30 minutes.

![Grid Mood widget in small, medium, large, extra large and dark mode](docs/overview.png)

<sub>Renders from the widget checker using sample forecast data for a summer day in Melbourne.</sub>

## What each size shows

| Size | Shows |
|---|---|
| Small | One decision: "Good now" or "Hold off", a live countdown to when that changes, price and renewables now, and a 12-hour strip with the good hours solid |
| Medium | The same verdict with the clock time it changes, then each appliance with the start of its best window in the next 12 hours |
| Large | Price and renewables now with the appliance icons, then price bars and a grid-mix strip on one 12-hour axis |
| Extra large | The same forecast, larger, plus a lane per appliance marking its best hours in the next 12 |
| StandBy (extra wide) | A one-line summary, price and renewables now, the next washer and dishwasher windows, and a price / grid-mix chart with a toggle |
| Lock Screen | A one-word verdict, price and renewable share |

**Grading (used everywhere):**
- Price is graded against the next 12 hours: the cheapest third of that range is green, the middle amber, the dearest third red. Below 0c is always green and 50c+ is always red. Nothing above 20c is green, nothing at 5c or less is red, and if the 12 hours span less than 4c every hour is amber.
- Mix: green above 60%, amber 40–60%, red below 40% renewable.
- An hour's grade adds the two together. Spikes (50c and up) always say hold off; negative prices always say go.

**Appliance advice is binary:** an icon or lane is solid when its whole run falls in a good window, and grey otherwise. Traffic-light colours are kept for price and mix only.

**Appliance run times:** washer and dishwasher need 2 hours, cooking 1 hour, and air con pre-cooling (hot days only) 2 hours. Each run is graded over its whole length.

## Design notes

- **The landscape is the one decorative element.** Turbines and solar panels show up when renewables lead and chimneys when fossil fuel does, so even the decoration carries data. Everything on the card stays flat and quiet.
- **Decisions are binary, explanations are coloured.** Small, medium and the appliance icons say yes or no (solid or grey). Traffic-light colours appear only where the widget explains *why*: the price bars and the mix strip in large and extra large.
- **Answer "when", not just "now".** Small counts down to the next change. Medium and extra large give each appliance the start of its best window instead of a greyed-out icon.

## How it stays fresh

- A scheduled job on cron-job.org triggers the feed repo's GitHub Action at :07 and :37 past each hour, a few minutes after AEMO publishes pre-dispatch.
- The widget reloads about every 30 minutes, and keeps its half-hourly look ahead of time between reloads. Small's countdown ticks live on its own.

## Files

- `widget/widget.js` – the widget code
- `widget/widget.json` – name, data hosts and the design brief
- `tools/usage_profile.py` – turns your meter export into your own hourly usage profile

## Use your own usage profile

`widget.js` ships with a **generic** household curve in `const USAGE = [...]`. The current layouts don't draw it. It's there for personal nudges, such as flagging when your usual cooking time lands in a bad hour. To swap in your own:

1. Download your interval data as a CSV. Your retailer's app (e.g. OVO) or your distributor's portal (Powercor/CitiPower myEnergy, Jemena, AusNet, United Energy) usually has a half-hourly export.
2. Run `python3 tools/usage_profile.py your_export.csv`. If it can't guess the columns, add `--time-col` and `--kwh-col`.
3. Paste the printed `const USAGE = [...]` line over the one in `widget/widget.js`.

The CSV can contain your NMI and account number, so keep it out of the repo. `.gitignore` skips `*.csv`.

## Data and caveats

- The prices are NEM wholesale forecasts, not your retail tariff, so treat them as a signal rather than your bill.
- The forecasts are AEMO pre-dispatch and can change between runs.
- Temperature for the air con advice comes from [Open-Meteo](https://open-meteo.com).
