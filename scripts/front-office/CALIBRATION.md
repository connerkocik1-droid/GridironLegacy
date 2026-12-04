# Front Office sim calibration

Written by `npx tsx scripts/front-office/calibrate.mts --report`. Real figures come from nflverse play-by-play and schedules
(`scripts/front-office/league-metrics.mts`); the tuning knobs are in `src/lib/front-office/sim/calibration.ts`.

## 2015

10 simulated seasons on the real week-1 rosters, 75 ms per season on the build machine.

| Metric | Real | Sim | Tolerance | Result |
| --- | --- | --- | --- | --- |
| Points per team per game | 22.81 | 23.16 | ±1 | pass |
| Plays per team per game | 64.4 | 62.96 | ±2 | pass |
| Completion rate | 62.99 | 63.48 | ±1.5 pts | pass |
| Yards per pass attempt | 7.25 | 7.46 | ±0.3 | pass |
| Sack rate | 6.09 | 6.06 | ±0.8 pts | pass |
| Interception rate | 2.38 | 2.49 | ±0.4 pts | pass |
| Rush yards per carry | 4.13 | 4.2 | ±0.2 | pass |
| Fourth-down go rate | 12.38 | 12.34 | ±3 pts | pass |
| FG rate, under 30 yards | 97.6 | 96.15 | ±4 pts | pass |
| FG rate, 30 to 39 | 94.1 | 93.09 | ±4 pts | pass |
| FG rate, 40 to 49 | 75.7 | 75.17 | ±4 pts | pass |
| FG rate, 50 and over | 65 | 66.23 | ±4 pts | pass |
| Penalties per team per game | 6.91 | 6.63 | ±1 | pass |
| Passing leader yards | 4641 to 5303 | 5080 | 10th to 90th percentile of real leaders | pass |
| Team wins vs real (correlation, hindsight ratings) | at least 0.5 | 0.75 | at least 0.5 | pass |

Also watched (no tolerance): home teams won 55.29% (real 53.9%); 4.38% of games went to overtime and 0.04% ended tied; the spread of team wins was 3.08 (real 3). On the preseason ratings a new save starts from, sim wins correlated 0.46 with real wins.

## 2019

10 simulated seasons on the real week-1 rosters, 59 ms per season on the build machine.

| Metric | Real | Sim | Tolerance | Result |
| --- | --- | --- | --- | --- |
| Points per team per game | 22.81 | 22.45 | ±1 | pass |
| Plays per team per game | 63.51 | 63.14 | ±2 | pass |
| Completion rate | 63.47 | 63.59 | ±1.5 pts | pass |
| Yards per pass attempt | 7.22 | 7.16 | ±0.3 | pass |
| Sack rate | 6.67 | 6.82 | ±0.8 pts | pass |
| Interception rate | 2.3 | 2.4 | ±0.4 pts | pass |
| Rush yards per carry | 4.32 | 4.38 | ±0.2 | pass |
| Fourth-down go rate | 16.19 | 16.08 | ±3 pts | pass |
| FG rate, under 30 yards | 98.4 | 97.22 | ±4 pts | pass |
| FG rate, 30 to 39 | 91.3 | 90.63 | ±4 pts | pass |
| FG rate, 40 to 49 | 71.4 | 71.65 | ±4 pts | pass |
| FG rate, 50 and over | 57.9 | 58.13 | ±4 pts | pass |
| Penalties per team per game | 6.73 | 6.58 | ±1 | pass |
| Passing leader yards | 4641 to 5303 | 4889 | 10th to 90th percentile of real leaders | pass |
| Team wins vs real (correlation, hindsight ratings) | at least 0.5 | 0.66 | at least 0.5 | pass |

Also watched (no tolerance): home teams won 54.32% (real 51.8%); 3.52% of games went to overtime and 0.2% ended tied; the spread of team wins was 2.98 (real 3.12). On the preseason ratings a new save starts from, sim wins correlated 0.23 with real wins.

## 2023

10 simulated seasons on the real week-1 rosters, 66 ms per season on the build machine.

| Metric | Real | Sim | Tolerance | Result |
| --- | --- | --- | --- | --- |
| Points per team per game | 21.77 | 22.09 | ±1 | pass |
| Plays per team per game | 63.11 | 63.66 | ±2 | pass |
| Completion rate | 64.47 | 64.45 | ±1.5 pts | pass |
| Yards per pass attempt | 7.02 | 6.96 | ±0.3 | pass |
| Sack rate | 7.15 | 7.27 | ±0.8 pts | pass |
| Interception rate | 2.35 | 2.5 | ±0.4 pts | pass |
| Rush yards per carry | 4.2 | 4.27 | ±0.2 | pass |
| Fourth-down go rate | 19.59 | 19.15 | ±3 pts | pass |
| FG rate, under 30 yards | 98.4 | 97.72 | ±4 pts | pass |
| FG rate, 30 to 39 | 94.5 | 93.83 | ±4 pts | pass |
| FG rate, 40 to 49 | 79.6 | 79.35 | ±4 pts | pass |
| FG rate, 50 and over | 68.7 | 68.68 | ±4 pts | pass |
| Penalties per team per game | 5.71 | 5.74 | ±1 | pass |
| Passing leader yards | 4641 to 5303 | 4931 | 10th to 90th percentile of real leaders | pass |
| Team wins vs real (correlation, hindsight ratings) | at least 0.5 | 0.75 | at least 0.5 | pass |

Also watched (no tolerance): home teams won 55.46% (real 55.5%); 3.57% of games went to overtime and 0.33% ended tied; the spread of team wins was 2.88 (real 2.7). On the preseason ratings a new save starts from, sim wins correlated 0.34 with real wins.
