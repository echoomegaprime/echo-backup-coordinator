# Echo SDK capabilities for echo-backup-coordinator

This page tracks the repository half of the Build Tracker's mandatory SDK gate (plan
`github-echoomegaprime-echo-backup-coordinator-issue-5`). Every action the code exposes is listed in
[`sdk/actions.json`](../sdk/actions.json), with its proposed `echo.<domain>.<action>` capability id.

| Gate step | State |
|---|---|
| SDK1 inventory | Done in the repository. 20 actions: 14 HTTP routes, 4 cron triggers, 2 modes of the local operator tool. No capability is registered yet, so SDK1's "actions == registered caps == passing probes" condition is still open. |
| SDK6 parity in CI | Done for the repository. `tests/sdk-manifest.test.mjs` runs in `npm test`. |
| SDK2 to SDK5 | Not started. They need live changes: `arcanum_sdk.sdk_capabilities` rows, gate handlers, an `echo-workers` restart, and the Worker's API key in each row's server-side `static_headers`. These wait for an authorized registration session. |
| SDK7 | This page. A real registered row and a successful SDK retrieval are added once they exist. |

## What the parity test enforces

`tests/sdk-manifest.test.mjs` reads the code and fails the build when:

- a route in `src/index.ts`, a cron in `wrangler.toml` or a flag of `scripts/local_backup_check.py` is
  missing from `sdk/actions.json`;
- the manifest lists a route, cron or flag that the code does not have;
- a capability id is malformed or duplicated;
- an action has no description, an invalid danger tier, or an unknown status;
- an action is marked `registered` without evidence;
- an id uses `echo.backup.*`.

Statuses:

- `unregistered`: the id is proposed and has no gate row yet.
- `registered`: a gate row exists and passed a real invoke probe. Record the evidence.
- `not_invocable`: there is no caller-invocable surface. The action's `gap` field says why.

## Why `echo.backup_coordinator`, not `echo.backup`

The gate already has `echo.backup.*` capabilities (`list_targets`, `recent_runs`, `verify_run` and
others). They are the FORGE backup surface: `routers/backup_router.py` in echo-worker-server, backed by
the Postgres tables `arcanum_sdk.backup_targets`, `backup_runs` and `restore_points`. This Worker keeps
its jobs in Cloudflare D1 and R2, which is a different system. Reusing those ids would route callers to
the wrong store, so this Worker uses its own domain.

## Actions

| Capability id (proposed) | Source | Auth | Tier | Status |
|---|---|---|---|---|
| `echo.backup_coordinator.service_info` | `GET /` | public | 0 | unregistered |
| `echo.backup_coordinator.health` | `GET /health` | public | 0 | unregistered |
| `echo.backup_coordinator.dashboard` | `GET /dashboard` (HTML) | service token | 0 | unregistered |
| `echo.backup_coordinator.stats` | `GET /stats` | service token | 0 | unregistered |
| `echo.backup_coordinator.list_backups` | `GET /backups` | service token | 0 | unregistered |
| `echo.backup_coordinator.get_backup` | `GET /backups/{id}` | service token | 0 | unregistered |
| `echo.backup_coordinator.trigger_backup` | `POST /backup/trigger` | service token | 2 | unregistered |
| `echo.backup_coordinator.list_fleet` | `GET /fleet` | service token | 0 | unregistered |
| `echo.backup_coordinator.get_fleet_worker` | `GET /fleet/{worker}` | service token | 0 | unregistered |
| `echo.backup_coordinator.list_schedules` | `GET /schedules` | service token | 0 | unregistered |
| `echo.backup_coordinator.create_schedule` | `POST /schedules` | service token | 2 | unregistered |
| `echo.backup_coordinator.list_retention` | `GET /retention` | service token | 0 | unregistered |
| `echo.backup_coordinator.update_retention` | `POST /retention` | service token | 2 | unregistered |
| `echo.backup_coordinator.verify_restore` | `POST /restore/{id}` | service token | 1 | unregistered |
| `echo.backup_coordinator.capacity_trend` | `local_backup_check.py --source [--previous]` | host-local | 0 | unregistered, needs a handler |
| `echo.backup_coordinator.sample_restore_check` | `local_backup_check.py --source --manifest --scratch --expect-device` | host-local | 1 | unregistered, needs a handler |
| (none) | cron `0 */6 * * *`: scheduled-backup check | scheduler | 1 | not invocable |
| (none) | cron `0 2 * * *`: nightly D1 backup | scheduler | 1 | not invocable |
| (none) | cron `0 3 * * 7`: weekly fleet inventory | scheduler | 1 | not invocable |
| (none) | cron `0 4 1 * *`: monthly retention cleanup | scheduler | 1 | not invocable |

Tiers are proposals and are set at registration. `POST /restore/{id}` only reads the R2 object,
checks its SHA-256 against the stored hash and returns it; it writes nothing, hence tier 1 and
`verify_restore`.

## Known gaps

- **Local operator tool.** `scripts/local_backup_check.py` runs on the archive host. A gate capability
  needs a handler that runs the check on that host, for example dispatched through Echo Nexus or ESH,
  and returns the tool's JSON. No such handler exists yet.
- **Cron actions.** They have no caller-invocable route. `trigger_backup` covers an on-demand
  backup. Changing a schedule is live configuration.
- **Weekly inventory never runs.** Cloudflare numbers weekdays 1 = Sunday to 7 = Saturday
  ([Cron Triggers, supported expressions](https://developers.cloudflare.com/workers/configuration/cron-triggers/#supported-cron-expressions)).
  `0 3 * * 7` therefore fires on Saturday at 03:00 UTC. The `scheduled()` handler runs
  `cronWeeklyFleetInventory` only when `getUTCDay() === 0` (Sunday), so the Saturday trigger falls
  through to the scheduled-backup check and the weekly inventory never runs. The fix, `0 3 * * SUN`,
  changes the live schedule and is left for the owner.

## Verify

```sh
node --test tests/sdk-manifest.test.mjs        # parity, no dependencies needed
npm test                                       # tsc + all node tests (CI runs this)
```
