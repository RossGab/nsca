# Daily driver completion summaries

Database: `drver-task`. Source: `TASK`. No source task or photo is modified.

- `driverDailyCompletionSummaries`: one small total per assigned date, driver, BA and job type. Splitting by BA/job preserves dashboard filters.
- `driverCompletionContributions`: minimal completed-task projections and the last counted contribution. No photos, form answers or full task history.
- `driverCompletionSummaryCoverage`: explicitly completed initial backfills. The dashboard refuses partial historical totals.

Deploy the trigger before backfilling:

```powershell
firebase deploy --only functions:updateDriverCompletionSummary,functions:readDriverCompletionPerformance,firestore:indexes --project driva-pwa
```

Publish `completion-performance.html`, `completion-performance.js`, `admin-daily-performance.js` and the updated admin page through the normal website deployment.

## Agreed initial range

Starting 1 December 2026. A `--since` baseline includes any already-uploaded future assignments, so future dates stay complete through the trigger without daily full scans. Earlier dates are excluded.

With Application Default Credentials available to the operator:

```powershell
# Preview counts only; aggregation reads still incur normal Firestore charges.
node functions/backfill-driver-summaries.js --since 2026-12-01
# Process up to 10 pages of 500 source records; rerun to continue saved checkpoints.
node functions/backfill-driver-summaries.js --since 2026-12-01 --execute
```

Alternatively, pass `--firebase-cli PATH_TO_INSTALLED_FIREBASE_TOOLS_PACKAGE` to use the operator's existing Firebase CLI login. Tokens remain in memory and are never exported by this script. Node must be able to load that CLI installation.

`--pages N` raises the explicit page budget. `--all` scans all source history and should only be used if that larger backfill is authorized. A retry resumes the date cursor and reconciles the ledger without double-counting. Already-ready dates are skipped. The trigger keeps prepared dates accurate after completion, corrections, reassignment, BA/job/date changes, reopening, soft deletion and physical deletion. Background updates are eventually consistent; they can take a moment to appear.

New dates outside bounded per-date coverage must be prepared before being reported. A completed `--since` baseline covers all dates from its start onward. A fully completed, explicitly authorized `--all` backfill marks global coverage, including future trigger-maintained dates. No automatic task scan or paid scheduled job is installed.

## Reads and ongoing cost

Opening the page and changing dates do not query Firestore. **Load daily summaries** pages through small summary documents; local BA/job/driver/rating filters make no requests. Five-minute browser caches reuse summaries and recently opened task pages. **Open tasks** reads up to 50 minimal task projections per page, for only the chosen driver's matching summary groups. No automatic full-TASK fallback exists.

The trigger itself adds function invocations, transaction reads and summary/ledger writes for meaningful task changes. Irrelevant changes are skipped. Source records are read once during initial scanning and eligible completed records are re-read transactionally to prevent races. Costs are reduced for repeated historical viewing, not eliminated.

The read endpoint follows the existing dashboard's allowed-origin/read-access model and validates a Firebase ID token if supplied. CORS is not an authorization boundary; adding stronger organization-wide authorization should be done consistently across existing dashboard endpoints. Summary writes/backfill require backend/IAM credentials.

## Checks

```powershell
node tests/driver-completion-summaries.cjs
node test-admin-daily-performance.mjs
python test-admin-completion-dashboard.py
python test-admin-layout.py
```
