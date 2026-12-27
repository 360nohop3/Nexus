# Chart test prompts — copy one, paste it in the chat

Ten prompts, each covering two chart kinds: paste the first line, then the
follow-up. Between them they exercise all twenty kinds, the versus colours, the
palette switch, the table view and the full-screen panel.

---

## 1. Line, two series against each other (versus)

```
Line chart: my traffic this week vs last week. This week 4812, 4690, 4903, 5010, 4755, 3120, 2870. Last week 4210, 4402, 4610, 4380, 4905, 3410, 3010. Mon to Sun.
```

Then:

```
Now the same numbers as a stacked area so I can see the combined total.
```

**Check:** two colours, `VS` in the cover line, dots with values on hover, one
legend swatch per series, smooth curves.

## 2. Area, one series

```
Area chart of storage used over the last seven days: 42, 48, 51, 58, 61, 66, 72 GB.
```

**Check:** gradient glass fill fading to nothing at the baseline, the line
glowing, axis in GB.

## 3. Bar, then a stacked bar

```
Bar chart of queue depth by hour: 09h 12, 10h 28, 11h 41, 12h 33, 13h 19, 14h 9.
```

Then:

```
Now break the same week into where my time went — build, review, writing — as a stacked bar, Mon to Fri.
```

**Check:** bars rise from zero with rounded tops; the stacked version stacks
without gaps and keeps each series in its own colour.

## 4. Pie, one slice each

```
Pie chart of run outcomes: done 412, failed 38, cancelled 21, queued 9.
```

Then:

```
Same numbers as a donut with the total in the middle.
```

**Check:** slices separated by hairline glass edges, slice tooltips with the
percentage, and in the donut the summed total in the hole.

## 5. Histogram — let it bin the data

```
Histogram of these reply times in ms: 180, 210, 240, 260, 290, 310, 330, 355, 380, 410, 430, 470, 510, 560, 610, 650, 720, 780, 840, 910, 1020, 1180, 1360, 1520.
```

**Check:** it chooses its own bins (about five), draws them touching, and lays a
density curve over the top. No table of ranges is invented beyond the bins.

## 6. Scatter, then bubble

```
Scatter plot: ad spend against signups. Spend 120/240/310/480/520/610/700/880, signups 18/31/29/52/49/61/58/74.
```

Then:

```
Now as a bubble chart, sizing each point by revenue: 900, 1600, 1400, 2600, 2400, 3100, 2900, 3800.
```

**Check:** a numeric x axis (not categories), dots with glow; bubbles grow with
the third value and stay inside the plot.

## 7. Box plot, then violin

```
Box plot comparing reply length for three models. fast: 120, 160, 140, 190, 145, 210, 132, 168, 155, 149, 300. balanced: 210, 260, 240, 330, 280, 250, 300, 225, 245, 275. deep: 380, 520, 460, 610, 490, 560, 430, 700, 480, 540.
```

Then:

```
Same samples as a violin plot so I can see the shape of each distribution.
```

**Check:** whiskers at 1.5×IQR, the 300 in `fast` drawn as a separate outlier dot,
medians marked; the violin mirrors a real density and keeps the quartile marks.

## 8. Heatmap, then recolour it

```
Heatmap of errors by service and hour. auth 0,1,4,9,5,2. chat 1,0,6,12,7,3. files 0,0,2,3,1,0. Hours 00, 04, 08, 12, 16, 20.
```

Then:

```
Switch that to the ember palette.
```

**Check:** low cells cool, high cells hot, values printed inside each cell, row
and column labels; switching the swatch recolours the chart *and* the card's
glow without regenerating the reply.

## 9. Waterfall, then Pareto

```
Waterfall of this month's cost: start 120, hosting +40, database −15, refunds −22, growth +35.
```

Then:

```
Pareto of what actually breaks: timeouts 42, auth 24, network 13, quota 6, other 3.
```

**Check:** waterfall bars float from the running total with dashed connectors
and a final total bar; the Pareto sorts descending and adds a cumulative line
with a right-hand percentage axis.

## 10. Funnel, Gantt, treemap and sunburst

```
Funnel of my signup: visited 4820, started 1910, verified 1240, activated 860, paid 240.
```

Then:

```
Gantt of the ship plan: design 0–4, build 3–11, tests 9–13, docs 11–15, launch 15–16 (weeks).
```

Then:

```
Treemap of requests by surface: web 46 (landing 21, app 25), mobile 31 (iOS 19, Android 12), docs 18, api 11.
```

Then:

```
Same data as a sunburst.
```

**Check:** funnel stages keep their width proportional with names on the left
rail and share on the right; Gantt rows are banded with one time axis for all
bars; treemap parents get a header strip and their children sit under it;
sunburst is the same hierarchy as rings with the total in the centre.

---

## Also worth one tap each

- **Candlestick:** `Candlestick of p95 latency: Mon 210/268/198/254, Tue 254/271/232/238, Wed 238/249/201/208, Thu 208/236/205/231, Fri 231/296/228/288 (open/high/low/close).`
- **Full screen:** tap any chart — it fills the screen; Escape, the backdrop, ✕
  or a second tap closes it and the page scrolls normally again.
- **Table view:** the "Table" button under any chart shows the exact numbers.
- **Radar:** `Radar chart of a model profile — speed 9, reasoning 5, code 6, cost 9, context 4 against deep 4, 9, 9, 3, 8.`
- **Pie without a title:** `just give me a pie of 3/5/2` — it should still draw,
  with generic labels rather than an empty card.
