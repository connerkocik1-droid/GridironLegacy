# Front Office free agency against the 2024 market

Written by `npx tsx scripts/front-office/market-check.mts --report`. The sim plays 2023 on the real week-1 rosters, then runs the
new league year and free agency with the staff deciding for every club (3 seeds, averaged). Real outcomes follow each
player whose deal ran out after 2023 to his deal in the 2024 week-1 bundle. Deal sizes are average per year over the real years.

| Metric | Real | Sim | Tolerance | Result |
| --- | --- | --- | --- | --- |
| Deals that ran out after 2023 | 1133 | 1170 | ±25% | pass |
| Re-signed with their club | 27% | 31.6% | ±12 pts | pass |
| Signed with a new club | 30.5% | 19.3% | ±12 pts | pass |
| Starters (75+) who got a deal | 79.5% | 84.7% | ±15 pts | pass |
| Deals of 10% of the cap or more | 3 | 4.0 | ±60%, or 3 | pass |
| Deals of 5% to 10% | 34 | 45.3 | ±50% | pass |
| Deals of 2% to 5% | 70 | 57.3 | ±50% | pass |
| Deals of 1% to 2% | 95 | 80.7 | ±50% | pass |
| Average of the 25 biggest deals (per year) | $21.4M | $22.3M | ±25% | pass |

Also watched (no tolerance): The biggest deal averaged $34.1M a year in the sim (real $40.0M); 49.2% of expiring players were left unsigned (real 42.5%, retirements included).
