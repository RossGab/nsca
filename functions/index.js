const functions = require("firebase-functions");
const admin = require("firebase-admin");
const {isManageTaskActive, projectManageTask, readManageTaskPage} = require("./manage-task-data");

admin.initializeApp();

exports.createTaskViewerUser = functions.https.onCall(async (data, context) => {
  // Support both classic callable data and the newer wrapped request shape.
  const wrappedRequest = data && typeof data === "object" &&
    data.data && typeof data.data === "object" &&
    !data.email && !data.password && !data.role;
  const payload = wrappedRequest ? data.data : (data || {});
  const callableAuth = context?.auth || (wrappedRequest ? data.auth : null);
  const email = String(payload.email || "").trim().toLowerCase();
  const password = String(payload.password || "");
  const role = String(payload.role || "").trim().toLowerCase();
  const ba = [...new Set(
    (Array.isArray(payload.ba) ? payload.ba : [])
      .map(value => String(value).trim())
      .filter(value => value && value.toLowerCase() !== "select all")
  )];

  if (!email || !password || !["admin", "viewer"].includes(role)) {
    throw new functions.https.HttpsError(
      "invalid-argument",
      "Missing email/password/role"
    );
  }

  // 🔐 Require logged-in user
  if (!callableAuth) {
    throw new functions.https.HttpsError(
      "unauthenticated",
      "You must be logged in"
    );
  }

  try {
    // ✅ CREATE AUTH USER
    await admin.auth().createUser({
      email,
      password
    });

    // ✅ SAVE TO DATABASE
    await admin.database().ref(`config/taskviewUsers/${role}`).push({
      email,
      ba,
      active: true,
      createdAt: Date.now()
    });

    return { success: true };

  } catch (err) {
    throw new functions.https.HttpsError(
      "internal",
      err.message
    );
  }
});

const { onRequest } = require("firebase-functions/v2/https");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const { onDocumentWritten } = require("firebase-functions/v2/firestore");
const completionSummaries = require("./driver-completion-summaries");
const { getFirestore, Timestamp, FieldPath, Filter } = require("firebase-admin/firestore");
const sharp = require("sharp");
const ExcelJS = require("exceljs");
const crypto = require("node:crypto");
const zlib = require("node:zlib");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const readline = require("node:readline");
const { once } = require("node:events");

const REPORT_ORIGINS = new Set([
  "https://rossgab.github.io",
  "http://localhost",
  "http://127.0.0.1"
]);
const REPORT_DATABASE_ID = "drver-task";
const REPORT_COLLECTION = "TASK";
const REPORT_MAX_DAYS = 62;
const EXCEL_CELL_LIMIT = 32767;
const REPORT_SNAPSHOT_SCHEMA_VERSION = 2;
const REPORT_LOCK_SCHEMA_VERSION = 3;
const REPORT_LOCK_DURATION_MS = 10 * 60 * 1000;
const REPORT_LOCK_WAIT_LIMIT_MS = 11 * 60 * 1000;
const REPORT_LOCK_POLL_MS = 5000;
const ADMIN_ASSIGNED_SNAPSHOT_SCHEMA_VERSION = 1;
const ADMIN_ASSIGNED_MAX_DAYS = 180;

function setReportCors(req, res) {
  const origin = String(req.get("origin") || "");
  const allowed = REPORT_ORIGINS.has(origin) ||
    origin.startsWith("http://localhost:") ||
    origin.startsWith("http://127.0.0.1:");
  if (allowed) res.set("Access-Control-Allow-Origin", origin);
  res.set("Vary", "Origin");
  res.set("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.set("Access-Control-Expose-Headers", "X-Task-Count, Content-Disposition");
  return allowed;
}

function parseDateOnly(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ""));
  if (!match) return null;
  const [, year, month, day] = match.map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year ||
      date.getUTCMonth() !== month - 1 ||
      date.getUTCDate() !== day) return null;
  return { year, month, day };
}

function reportBounds(from, to) {
  const startParts = parseDateOnly(from);
  const endParts = parseDateOnly(to);
  if (!startParts || !endParts) return null;
  const startMillis = Date.UTC(
    startParts.year, startParts.month - 1, startParts.day, -8, 0, 0, 0
  );
  const endMillis = Date.UTC(
    endParts.year, endParts.month - 1, endParts.day + 1, -8, 0, 0, 0
  ) - 1;
  const days = Math.floor((endMillis - startMillis) / 86400000) + 1;
  if (days < 1 || days > REPORT_MAX_DAYS) return null;
  return { startMillis, endMillis };
}

function normalizedTask(id, raw) {
  const rawStatus = String(raw.status || "").trim().toUpperCase();
  const workStatus = String(raw.workStatus || "").trim().toUpperCase();
  const status = rawStatus === "COMPLETED" || workStatus === "COMPLETED"
    ? "COMPLETED"
    : rawStatus || workStatus || "PENDING";
  const task = {
    TASK_ID: id,
    ...raw,
    driverId: raw.driverId ?? raw.agentId ?? "",
    JOBTYPE: raw.JOBTYPE ?? raw.jobType ?? "",
    BA: raw.BA ?? raw.ba ?? "",
    DMZ: raw.DMZ ?? raw.dmz ?? "",
    status,
    effectiveCompletedAt: raw.correctedCompletedAt ?? raw.completedAt ?? null
  };
  if (raw.correctedCompletedAt) {
    task.originalCompletedAt = raw.completedAt ?? null;
    task.completedAt = raw.correctedCompletedAt;
  }
  return task;
}

function cellValue(value) {
  if (value === undefined || value === null) return "";
  if (value instanceof Timestamp) return value.toDate();
  if (value instanceof Date) return value;
  if (typeof value === "object" && Number.isFinite(value._seconds)) {
    return new Date(value._seconds * 1000 + Math.floor(Number(value._nanoseconds || 0) / 1000000));
  }
  if (typeof value === "object" && Number.isFinite(value.seconds)) {
    return new Date(value.seconds * 1000 + Math.floor(Number(value.nanoseconds || 0) / 1000000));
  }
  let result = value;
  if (typeof value === "object") {
    try { result = JSON.stringify(value); }
    catch { result = String(value); }
  }
  if (typeof result === "string" && result.length > EXCEL_CELL_LIMIT) {
    return `${result.slice(0, 32750)}... [truncated]`;
  }
  return result;
}

exports.generateTaskReport = onRequest({
  region: "asia-southeast1",
  timeoutSeconds: 3600,
  memory: "2GiB",
  cpu: 2,
  concurrency: 1,
  maxInstances: 1,
  cors: false
}, async (req, res) => {
  const originAllowed = setReportCors(req, res);
  if (req.method === "OPTIONS") {
    res.status(originAllowed ? 204 : 403).end();
    return;
  }
  if (req.method !== "POST" || !originAllowed) {
    res.status(403).json({ error: "Report request is not allowed." });
    return;
  }

  const bounds = reportBounds(req.body?.from, req.body?.to);
  if (!bounds) {
    res.status(400).json({ error: `Select a valid range of ${REPORT_MAX_DAYS} days or less.` });
    return;
  }

  const selected = key => new Set(
    Array.isArray(req.body?.[key]) ? req.body[key].map(value => String(value)) : []
  );
  const statuses = selected("statuses");
  const jobTypes = selected("jobTypes");
  const bas = selected("bas");
  const dmzs = selected("dmzs");
  const db = getFirestore(REPORT_DATABASE_ID);
  const lockRef = db.collection("systemLocks").doc("publicTaskReport");
  const lockToken = crypto.randomUUID();
  const now = Date.now();

  try {
    await db.runTransaction(async transaction => {
      const lock = await transaction.get(lockRef);
      const lockedUntil = Number(lock.data()?.lockedUntil || 0);
      if (lockedUntil > now) throw new Error("REPORT_BUSY");
      transaction.set(lockRef, {
        token: lockToken,
        lockedUntil: now + 60 * 60 * 1000,
        createdAt: Timestamp.now()
      });
    });
  } catch (error) {
    if (error.message === "REPORT_BUSY") {
      res.status(429).json({ error: "Another report is being generated. Please try again later." });
      return;
    }
    throw error;
  }

  try {
    const rows = [];
    const headerSet = new Set(["TASK_ID"]);

    const sourceTasks = await loadHybridReportTasks(
      db,
      String(req.body.from),
      String(req.body.to)
    );
    sourceTasks.forEach(sourceTask => {
      const raw = sourceTask || {};
      if (raw.deleted === true) return;
      const row = normalizedTask(raw._key, raw);
      if (statuses.size && !statuses.has(String(row.status))) return;
      if (jobTypes.size && !jobTypes.has(String(row.JOBTYPE))) return;
      if (bas.size && !bas.has(String(row.BA))) return;
      if (dmzs.size && !dmzs.has(String(row.DMZ))) return;
      Object.keys(row).forEach(key => headerSet.add(key));
      rows.push(row);
    });

    if (!rows.length) {
      res.status(404).json({ error: "No tasks matched the selected report filters." });
      return;
    }

    const headers = [...headerSet]
      .filter(header => header !== "TASK_ID")
      .sort();
    headers.unshift("TASK_ID");
    if (rows.length > 1048575) {
      res.status(413).json({
        error: "The report exceeds Excel's 1,048,575 data-row worksheet limit."
      });
      return;
    }

    const filename = `Task_Report_${req.body.from}_to_${req.body.to}.xlsx`;
    res.status(200);
    res.set("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.set("Content-Disposition", `attachment; filename="${filename}"`);
    res.set("X-Task-Count", String(rows.length));
    res.flushHeaders();

    const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({
      stream: res,
      useStyles: false,
      useSharedStrings: false
    });
    const worksheet = workbook.addWorksheet("Tasks");
    worksheet.addRow(headers).commit();
    worksheet.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: 1, column: headers.length }
    };
    for (const row of rows) {
      worksheet.addRow(headers.map(header => cellValue(row[header]))).commit();
    }
    worksheet.commit();
    await workbook.commit();
  } catch (error) {
    console.error("Public task report failed", error);
    if (!res.headersSent) {
      res.status(500).json({ error: error.message || "Report generation failed." });
    } else {
      res.destroy(error);
    }
  } finally {
    try {
      await db.runTransaction(async transaction => {
        const lock = await transaction.get(lockRef);
        if (lock.data()?.token === lockToken) transaction.delete(lockRef);
      });
    } catch (lockError) {
      console.error("Unable to release report lock", lockError);
    }
  }
});

function snapshotDateIsEligible(dateText) {
  const parsed = parseDateOnly(dateText);
  if (!parsed) return false;
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit"
  });
  const today = formatter.format(new Date());
  const cutoff = new Date(`${today}T00:00:00+08:00`);
  cutoff.setUTCDate(cutoff.getUTCDate() - 2);
  return dateText <= formatter.format(cutoff);
}

function reportDateStrings(from, to) {
  const start = parseDateOnly(from);
  const end = parseDateOnly(to);
  if (!start || !end) return [];
  const dates = [];
  const cursor = new Date(Date.UTC(start.year, start.month - 1, start.day));
  const last = new Date(Date.UTC(end.year, end.month - 1, end.day));
  while (cursor <= last) {
    dates.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
}

function reportDateTimestamps(date) {
  const bounds = reportBounds(date, date);
  if (!bounds) throw new Error(`Invalid report date: ${date}`);
  return {
    start: Timestamp.fromMillis(bounds.startMillis),
    end: Timestamp.fromMillis(bounds.endMillis)
  };
}

function assignedDateBounds(from, to) {
  const start = parseDateOnly(from);
  const end = parseDateOnly(to);
  if (!start || !end) return null;
  const startDate = new Date(Date.UTC(start.year, start.month - 1, start.day));
  const endDate = new Date(Date.UTC(end.year, end.month - 1, end.day));
  const days = Math.floor((endDate - startDate) / 86400000) + 1;
  return days >= 1 && days <= ADMIN_ASSIGNED_MAX_DAYS ? { days } : null;
}

async function refreshAssignedSnapshotForDate(db, date) {
  const manifestRef = db.collection("adminAssignedSnapshotManifests").doc(date);
  const file = admin.storage().bucket().file(`admin-assigned-snapshots/${date}.json.gz`);
  const token = crypto.randomUUID();
  try {
    await acquireSnapshotLock(db, manifestRef, token);
    const checkStartedMillis = Date.now();
    const manifest = (await manifestRef.get()).data() || {};
    let tasksById = new Map();
    let watermarkMillis = Number(manifest.watermarkMillis || 0);
    let fullBuild = !manifest.snapshotExists ||
      Number(manifest.schemaVersion || 0) !== ADMIN_ASSIGNED_SNAPSHOT_SCHEMA_VERSION;

    if (!fullBuild) {
      try {
        const [compressed] = await file.download({ decompress: false });
        const saved = JSON.parse(zlib.gunzipSync(compressed).toString("utf8"));
        tasksById = new Map((saved.tasks || []).map(task => [task._key, task]));
      } catch (error) {
        console.warn(`Assigned-date snapshot ${date} could not be reopened; rebuilding.`, error);
        fullBuild = true;
        tasksById = new Map();
        watermarkMillis = 0;
      }
    }

    let taskQuery = db.collection(REPORT_COLLECTION).where("assignedDate", "==", date);
    if (!fullBuild && watermarkMillis) {
      taskQuery = taskQuery
        .where("updatedAt", ">", Timestamp.fromMillis(watermarkMillis))
        .where("updatedAt", "<=", Timestamp.fromMillis(checkStartedMillis));
    }
    const changes = await taskQuery.get();
    changes.forEach(document => {
      const raw = document.data() || {};
      if (raw.deleted === true || String(raw.assignedDate || "") !== date) tasksById.delete(document.id);
      else tasksById.set(document.id, { ...raw, _key: document.id });
    });

    const tasks = [...tasksById.values()];
    await file.save(zlib.gzipSync(Buffer.from(JSON.stringify({
      date,
      generatedAt: new Date().toISOString(),
      watermarkMillis: checkStartedMillis,
      tasks
    }))), {
      resumable: false,
      metadata: { contentType: "application/json", contentEncoding: "gzip" }
    });
    await manifestRef.set({
      date,
      snapshotExists: true,
      schemaVersion: ADMIN_ASSIGNED_SNAPSHOT_SCHEMA_VERSION,
      taskCount: tasks.length,
      watermarkMillis: checkStartedMillis,
      generatedAt: Timestamp.now(),
      changedTasks: changes.size,
      lockedUntil: 0,
      lockToken: null
    }, { merge: true });
    return {
      date,
      source: "snapshot",
      snapshotWatermark: checkStartedMillis,
      fullBuild,
      changedTasks: changes.size,
      estimatedDocumentReads: Math.max(1, changes.size) + 3,
      snapshotFileReads: fullBuild ? 0 : 1,
      tasks
    };
  } finally {
    try {
      const current = await manifestRef.get();
      if (current.data()?.lockToken === token) {
        await manifestRef.set({ lockedUntil: 0, lockToken: null }, { merge: true });
      }
    } catch (error) {
      console.error("Unable to release assigned-date snapshot lock", date, error);
    }
  }
}

async function loadAssignedAdminDate(db, date) {
  if (snapshotDateIsEligible(date)) return refreshAssignedSnapshotForDate(db, date);
  const live = await db.collection(REPORT_COLLECTION).where("assignedDate", "==", date).get();
  return {
    date,
    source: "live",
    fullBuild: false,
    changedTasks: live.size,
    estimatedDocumentReads: Math.max(1, live.size),
    snapshotFileReads: 0,
    tasks: live.docs.map(document => ({ _key: document.id, ...document.data() }))
  };
}

async function loadAssignedSnapshotTasks(date, expectedWatermark = null) {
  const file = admin.storage().bucket().file(`admin-assigned-snapshots/${date}.json.gz`);
  const [compressed] = await file.download({ decompress: false });
  const saved = JSON.parse(zlib.gunzipSync(compressed).toString("utf8"));
  if (expectedWatermark !== null && Number(saved.watermarkMillis) !== Number(expectedWatermark)) {
    throw new Error("The daily snapshot changed during loading. Retry Load Tasks to retrieve a consistent list.");
  }
  return Array.isArray(saved.tasks) ? saved.tasks : [];
}

function taskCreatedDate(raw) {
  const value = raw?.createdAt;
  const date = value?.toDate?.() ||
    (Number.isFinite(value?._seconds) ? new Date(value._seconds * 1000) : null) ||
    (Number.isFinite(value?.seconds) ? new Date(value.seconds * 1000) : null) ||
    (value ? new Date(value) : null);
  if (!date || Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit"
  }).format(date);
}

function wait(milliseconds) {
  return new Promise(resolve => setTimeout(resolve, milliseconds));
}

async function acquireSnapshotLock(db, manifestRef, token) {
  const waitDeadline = Date.now() + REPORT_LOCK_WAIT_LIMIT_MS;
  while (true) {
    let lockedUntil = 0;
    const acquired = await db.runTransaction(async transaction => {
      const manifest = await transaction.get(manifestRef);
      const manifestData = manifest.data() || {};
      lockedUntil = Number(manifestData.lockedUntil || 0);
      const compatibleActiveLock = lockedUntil > Date.now() &&
        Number(manifestData.lockSchemaVersion || 0) === REPORT_LOCK_SCHEMA_VERSION;
      if (compatibleActiveLock) return false;
      transaction.set(manifestRef, {
        lockToken: token,
        lockSchemaVersion: REPORT_LOCK_SCHEMA_VERSION,
        lockedUntil: Date.now() + REPORT_LOCK_DURATION_MS
      }, { merge: true });
      return true;
    });
    if (acquired) return;
    if (Date.now() >= waitDeadline) throw new Error("SNAPSHOT_BUSY");
    const remainingLockTime = Math.max(250, lockedUntil - Date.now());
    await wait(Math.min(REPORT_LOCK_POLL_MS, remainingLockTime));
  }
}

async function refreshSnapshotForDate(db, date) {
  const manifestRef = db.collection("reportSnapshotManifests").doc(date);
  const file = admin.storage().bucket().file(`task-report-snapshots/${date}.json.gz`);
  const token = crypto.randomUUID();
  try {
    await acquireSnapshotLock(db, manifestRef, token);
    const checkStartedMillis = Date.now();
    const manifest = (await manifestRef.get()).data() || {};
    let tasksById = new Map();
    let watermarkMillis = Number(manifest.watermarkMillis || 0);
    let fullBuild = !manifest.snapshotExists ||
      Number(manifest.schemaVersion || 0) !== REPORT_SNAPSHOT_SCHEMA_VERSION;
    if (!fullBuild) {
      try {
        const [compressed] = await file.download({ decompress: false });
        const saved = JSON.parse(zlib.gunzipSync(compressed).toString("utf8"));
        tasksById = new Map((saved.tasks || []).map(task => [task._key, task]));
      } catch (error) {
        console.warn(`Snapshot ${date} could not be reopened; rebuilding it.`, error);
        fullBuild = true; tasksById = new Map(); watermarkMillis = 0;
      }
    }
    const dateBounds = reportDateTimestamps(date);
    let taskQuery = db.collection(REPORT_COLLECTION)
      .where("createdAt", ">=", dateBounds.start)
      .where("createdAt", "<=", dateBounds.end);
    if (!fullBuild && watermarkMillis) {
      taskQuery = taskQuery
        .where("updatedAt", ">", Timestamp.fromMillis(watermarkMillis))
        .where("updatedAt", "<=", Timestamp.fromMillis(checkStartedMillis));
    }
    const changes = await taskQuery.get();
    changes.forEach(document => {
      const raw = document.data() || {};
      if (raw.deleted === true || taskCreatedDate(raw) !== date) tasksById.delete(document.id);
      else tasksById.set(document.id, { _key: document.id, ...raw });
    });
    const payload = { date, generatedAt: new Date().toISOString(), watermarkMillis: checkStartedMillis, tasks: [...tasksById.values()] };
    await file.save(zlib.gzipSync(Buffer.from(JSON.stringify(payload))), {
      resumable: false,
      metadata: { contentType: "application/json", contentEncoding: "gzip" }
    });
    await manifestRef.set({
      date, snapshotExists: true, schemaVersion: REPORT_SNAPSHOT_SCHEMA_VERSION,
      taskCount: tasksById.size,
      watermarkMillis: checkStartedMillis, generatedAt: Timestamp.now(),
      changedTasks: changes.size, lockedUntil: 0, lockToken: null
    }, { merge: true });
    return { date, fullBuild, changedTasks: changes.size, taskCount: tasksById.size, tasks: [...tasksById.values()] };
  } finally {
    try {
      const current = await manifestRef.get();
      if (current.data()?.lockToken === token) await manifestRef.set({ lockedUntil: 0, lockToken: null }, { merge: true });
    } catch (error) {
      console.error("Unable to release snapshot lock", date, error);
    }
  }
}

async function loadSnapshotTasks(date) {
  const file = admin.storage().bucket().file(`task-report-snapshots/${date}.json.gz`);
  const [compressed] = await file.download({ decompress: false });
  const saved = JSON.parse(zlib.gunzipSync(compressed).toString("utf8"));
  return Array.isArray(saved.tasks) ? saved.tasks : [];
}

function createReportPreparationToken(from, to, historicalDates) {
  return Buffer.from(JSON.stringify({
    version: 1,
    from,
    to,
    preparedAt: Date.now(),
    historicalDates
  })).toString("base64url");
}

function readReportPreparationToken(token, from, to) {
  try {
    const parsed = JSON.parse(Buffer.from(String(token || ""), "base64url").toString("utf8"));
    const age = Date.now() - Number(parsed.preparedAt || 0);
    if (
      parsed.version !== 1 || parsed.from !== from || parsed.to !== to ||
      age < 0 || age > 15 * 60 * 1000 || !Array.isArray(parsed.historicalDates)
    ) return new Set();
    return new Set(parsed.historicalDates.filter(snapshotDateIsEligible));
  } catch {
    return new Set();
  }
}

async function forEachHybridReportDate(db, from, to, onDate, options = {}) {
  const dates = reportDateStrings(from, to);
  const preparedDates = options.preparedHistoricalDates || new Set();
  for (let index = 0; index < dates.length; index++) {
    const date = dates[index];
    let dailyTasks;
    if (snapshotDateIsEligible(date)) {
      if (preparedDates.has(date)) {
        try {
          dailyTasks = await loadSnapshotTasks(date);
          if (onDate) await onDate({
            date,
            fullBuild: false,
            preparedReuse: true,
            changedTasks: 0,
            taskCount: dailyTasks.length,
            index,
            totalDates: dates.length,
            source: "snapshot"
          }, dailyTasks);
          continue;
        } catch (error) {
          console.warn(`Prepared snapshot ${date} could not be reused; checking it normally.`, error);
        }
      }
      const result = await refreshSnapshotForDate(db, date);
      dailyTasks = result.tasks;
      if (onDate) await onDate(
        { ...result, tasks: undefined, index, totalDates: dates.length, source: "snapshot" },
        dailyTasks
      );
    } else {
      const dateBounds = reportDateTimestamps(date);
      const live = await db.collection(REPORT_COLLECTION)
        .where("createdAt", ">=", dateBounds.start)
        .where("createdAt", "<=", dateBounds.end)
        .get();
      dailyTasks = live.docs.map(document => ({ _key: document.id, ...document.data() }));
      if (onDate) await onDate(
        { date, changedTasks: live.size, taskCount: live.size, index, totalDates: dates.length, source: "live" },
        dailyTasks
      );
    }
  }
}

async function loadHybridReportTasks(db, from, to, onDate) {
  const rows = [];
  await forEachHybridReportDate(db, from, to, async (info, dailyTasks) => {
    if (onDate) await onDate(info);
    for (const task of dailyTasks) {
      if (task.deleted !== true && taskCreatedDate(task) === info.date) rows.push(task);
    }
  });
  return rows;
}

function storageObjectPathFromUrl(value, bucketName) {
  try {
    const url = new URL(String(value || ""));
    const firebaseMatch = url.pathname.match(/^\/v0\/b\/([^/]+)\/o\/(.+)$/);
    if (firebaseMatch && decodeURIComponent(firebaseMatch[1]) === bucketName) {
      return decodeURIComponent(firebaseMatch[2]);
    }
    const storagePrefix = `/${bucketName}/`;
    if (url.hostname === "storage.googleapis.com" && url.pathname.startsWith(storagePrefix)) {
      return decodeURIComponent(url.pathname.slice(storagePrefix.length));
    }
  } catch {
    return "";
  }
  return "";
}

function svgText(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function photoTimestampLabels(date) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Manila",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
    hourCycle: "h23"
  }).formatToParts(date).map(part => [part.type, part.value]));
  return {
    long: `${parts.day}/${parts.month}/${parts.year}, ${parts.hour}:${parts.minute}:${parts.second} PH`
  };
}

async function redrawPhotoTimestamp(source, correctedAt, locationLabel) {
  const autoRotated = await sharp(source).rotate().toBuffer({ resolveWithObject: true });
  const { width, height, format } = autoRotated.info;
  if (!width || !height) throw new Error("Photo dimensions could not be read.");
  const labels = photoTimestampLabels(correctedAt);
  const fontSize = Math.max(14, Math.min(34, Math.round(width * 0.018)));
  const lineHeight = Math.max(25, Math.round(fontSize * 1.45));
  const leftHeight = lineHeight * 2;
  const bottom = Math.max(5, Math.round(width * 0.006));
  const stripHeight = Math.max(leftHeight + bottom, Math.round(height * .085));
  const stripY = Math.max(0, height - stripHeight);
  const leftY = stripY + Math.max(0, Math.round((stripHeight - leftHeight) / 2));
  const padding = Math.max(7, Math.round(width * .009));
  const markerSize = Math.max(20, Math.round(fontSize * 1.35));
  const iconY = leftY + Math.round((lineHeight - markerSize) / 2);
  const iconScale = markerSize / 24;
  const contentX = padding + markerSize + Math.max(7, Math.round(fontSize * .45));
  const safeLocation = String(locationLabel || "Location unavailable").slice(0, 80);
  const overlay = Buffer.from(`<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
    <rect x="0" y="${stripY}" width="${width}" height="${stripHeight}" fill="#000000"/>
    <g transform="translate(${padding} ${iconY}) scale(${iconScale})" fill="none" stroke="#ffd54f" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Z"/>
      <circle cx="12" cy="10" r="3"/>
    </g>
    <g transform="translate(${padding} ${iconY + lineHeight}) scale(${iconScale})" fill="none" stroke="#ffd54f" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="12" cy="12" r="9"/>
      <path d="M12 6v6l4 2"/>
    </g>
    <text x="${contentX}" y="${leftY + Math.round(lineHeight * .72)}" fill="white" font-family="Arial,sans-serif" font-size="${fontSize}" font-weight="700">${svgText(safeLocation)}</text>
    <text x="${contentX}" y="${leftY + lineHeight + Math.round(lineHeight * .72)}" fill="white" font-family="Arial,sans-serif" font-size="${fontSize}" font-weight="700">${svgText(labels.long)}</text>
  </svg>`);
  let image = sharp(autoRotated.data).composite([{ input: overlay, top: 0, left: 0 }]);
  let contentType = "image/jpeg";
  if (format === "png") {
    image = image.png({ compressionLevel: 8 });
    contentType = "image/png";
  } else if (format === "webp") {
    image = image.webp({ quality: 90 });
    contentType = "image/webp";
  } else {
    image = image.jpeg({ quality: 90, mozjpeg: true });
  }
  return { buffer: await image.toBuffer(), contentType };
}

async function photoCorrectionRequestUser(req) {
  // Admin Dashboard supports corrections without an account. Verify any supplied
  // token so signed-in audit identities still come from Firebase, not the caller.
  const authorization = String(req.get("authorization") || "");
  if (!authorization) return { uid: "Admin Dashboard (no login)" };
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  if (!match) throw new Error("AUTH_INVALID");
  return admin.auth().verifyIdToken(match[1]);
}

exports.correctBulkPhotoTimestamps = onRequest({
  region: "asia-southeast1",
  timeoutSeconds: 540,
  memory: "2GiB",
  cpu: 2,
  maxInstances: 2,
  concurrency: 1,
  cors: false
}, async (req, res) => {
  const originAllowed = setReportCors(req, res);
  if (req.method === "OPTIONS") return res.status(originAllowed ? 204 : 403).end();
  if (req.method !== "POST" || !originAllowed) {
    res.status(403).json({ error: "Photo correction request is not allowed." });
    return;
  }
  try {
    const user = await photoCorrectionRequestUser(req);
    const corrections = Array.isArray(req.body?.corrections) ? req.body.corrections : [];
    const reason = String(req.body?.reason || "").trim();
    if (!corrections.length || corrections.length > 10 || !reason) {
      res.status(400).json({ error: "Provide 1 to 10 task corrections and a reason." });
      return;
    }
    const db = getFirestore(REPORT_DATABASE_ID);
    const bucket = admin.storage().bucket();
    const results = [];
    for (const correction of corrections) {
      const taskId = String(correction?.taskId || "").trim();
      const correctedAt = new Date(String(correction?.correctedAt || ""));
      if (!taskId || Number.isNaN(correctedAt.getTime())) {
        results.push({ taskId, success: false, error: "Invalid task or correction time." });
        continue;
      }
      try {
        const taskRef = db.collection(REPORT_COLLECTION).doc(taskId);
        const snapshot = await taskRef.get();
        if (!snapshot.exists) throw new Error("Task no longer exists.");
        const task = snapshot.data() || {};
        if (String(task.status || task.workStatus || "").toUpperCase() !== "COMPLETED") {
          throw new Error("Task is no longer completed.");
        }
        const photoFields = Object.keys(task)
          .filter(key => /^photo\d+Url$/i.test(key) && task[key])
          .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
        const auditPaths = [];
        const failures = [];
        const refreshedPhotoUrls = {};
        for (const field of photoFields) {
          const objectPath = storageObjectPathFromUrl(task[field], bucket.name);
          if (!objectPath) {
            failures.push(`${field}: unsupported Storage URL`);
            continue;
          }
          try {
            const file = bucket.file(objectPath);
            const [[source], [metadata]] = await Promise.all([
              file.download({ decompress: false }),
              file.getMetadata()
            ]);
            const auditPath = `audit-originals/${taskId}/${Date.now()}-${crypto.randomUUID()}/${path.basename(objectPath)}`;
            await file.copy(bucket.file(auditPath));
            await bucket.file(auditPath).setMetadata({ metadata: {
              sourceTaskId: taskId,
              sourceObjectPath: objectPath,
              auditRetentionUntil: new Date(Date.now() + 90 * 86400000).toISOString()
            }});
            const latitude = task.LATITUDE ?? task.latitude;
            const longitude = task.LONGITUDE ?? task.longitude;
            const hasLocation = latitude !== undefined && latitude !== null && latitude !== "" &&
              longitude !== undefined && longitude !== null && longitude !== "";
            const locationLabel = hasLocation
              ? `${String(latitude).trim()}, ${String(longitude).trim()}`
              : "Location unavailable";
            const correctedImage = await redrawPhotoTimestamp(source, correctedAt, locationLabel);
            await file.save(correctedImage.buffer, {
              resumable: false,
              metadata: {
                contentType: correctedImage.contentType,
                cacheControl: "private,max-age=0,no-cache",
                metadata: metadata.metadata || {}
              }
            });
            const refreshedUrl = new URL(String(task[field]));
            refreshedUrl.searchParams.set("adminCorrected", String(Date.now()));
            refreshedPhotoUrls[field] = refreshedUrl.toString();
            auditPaths.push(auditPath);
          } catch (error) {
            failures.push(`${field}: ${error.message || error}`);
          }
        }
        const taskUpdate = {
          ...refreshedPhotoUrls,
          photoTimestampCorrectedAt: Timestamp.now(),
          photoTimestampCorrectedBy: user.email || user.uid,
          photoTimestampCorrectionReason: reason,
          photoTimestampCorrectionValue: Timestamp.fromDate(correctedAt),
          photoTimestampCorrectionMarked: true,
          photoTimestampCorrectionFailures: failures,
          updatedAt: Timestamp.now()
        };
        if (auditPaths.length) {
          taskUpdate.photoTimestampAuditPaths = admin.firestore.FieldValue.arrayUnion(...auditPaths);
        }
        await taskRef.set(taskUpdate, { merge: true });
        results.push({ taskId, success: failures.length === 0, correctedPhotos: auditPaths.length, failures });
      } catch (error) {
        results.push({ taskId, success: false, error: error.message || String(error) });
      }
    }
    res.json({ results });
  } catch (error) {
    const authError = error.message === "AUTH_INVALID" || String(error.code || "").startsWith("auth/");
    res.status(authError ? 401 : 500).json({ error: authError ? "The supplied sign-in token is invalid. Refresh the page and try again." : error.message || "Photo correction failed." });
  }
});

exports.cleanupPhotoCorrectionAudits = onSchedule({
  region: "asia-southeast1",
  schedule: "every day 03:15",
  timeZone: "Asia/Manila",
  memory: "512MiB",
  timeoutSeconds: 540
}, async () => {
  const bucket = admin.storage().bucket();
  let pageToken;
  let deleted = 0;
  do {
    const [files, nextQuery] = await bucket.getFiles({
      prefix: "audit-originals/",
      maxResults: 500,
      pageToken,
      autoPaginate: false
    });
    for (const file of files) {
      const [metadata] = await file.getMetadata();
      const expiry = Date.parse(metadata.metadata?.auditRetentionUntil || "");
      if (Number.isFinite(expiry) && expiry <= Date.now()) {
        await file.delete({ ignoreNotFound: true });
        deleted++;
      }
    }
    pageToken = nextQuery?.pageToken;
  } while (pageToken);
  console.log(`Photo correction audit cleanup deleted ${deleted} expired object(s).`);
});

exports.refreshHistoricalTaskSnapshot = onRequest({
  region: "asia-southeast1",
  timeoutSeconds: 540,
  memory: "2GiB",
  maxInstances: 2,
  concurrency: 1,
  cors: false
}, async (req, res) => {
  const originAllowed = setReportCors(req, res);
  if (req.method === "OPTIONS") {
    res.status(originAllowed ? 204 : 403).end();
    return;
  }
  if (req.method !== "POST" || !originAllowed) {
    res.status(403).json({ error: "Snapshot request is not allowed." });
    return;
  }

  const date = String(req.body?.date || "");
  if (!snapshotDateIsEligible(date)) {
    res.status(400).json({ error: "Only dates up to today minus two days can be snapshotted." });
    return;
  }

  const db = getFirestore(REPORT_DATABASE_ID);
  const manifestRef = db.collection("reportSnapshotManifests").doc(date);
  const bucket = admin.storage().bucket();
  const file = bucket.file(`task-report-snapshots/${date}.json.gz`);
  const token = crypto.randomUUID();
  const checkStartedMillis = Date.now();

  try {
    await db.runTransaction(async transaction => {
      const manifest = await transaction.get(manifestRef);
      if (Number(manifest.data()?.lockedUntil || 0) > Date.now()) {
        throw new Error("SNAPSHOT_BUSY");
      }
      transaction.set(manifestRef, {
        ...(manifest.data() || {}),
        lockToken: token,
        lockSchemaVersion: REPORT_LOCK_SCHEMA_VERSION,
        lockedUntil: Date.now() + 10 * 60 * 1000
      }, { merge: true });
    });

    const manifest = (await manifestRef.get()).data() || {};
    let tasksById = new Map();
    let watermarkMillis = Number(manifest.watermarkMillis || 0);
    let fullBuild = !manifest.snapshotExists ||
      Number(manifest.schemaVersion || 0) !== REPORT_SNAPSHOT_SCHEMA_VERSION;

    if (!fullBuild) {
      try {
        const [compressed] = await file.download({ decompress: false });
        const saved = JSON.parse(zlib.gunzipSync(compressed).toString("utf8"));
        tasksById = new Map((saved.tasks || []).map(task => [task._key, task]));
      } catch (error) {
        console.warn(`Snapshot ${date} could not be reopened; rebuilding it.`, error);
        fullBuild = true;
        tasksById = new Map();
        watermarkMillis = 0;
      }
    }

    const dateBounds = reportDateTimestamps(date);
    let query = db.collection(REPORT_COLLECTION)
      .where("createdAt", ">=", dateBounds.start)
      .where("createdAt", "<=", dateBounds.end);
    if (!fullBuild && watermarkMillis) {
      query = query
        .where("updatedAt", ">", Timestamp.fromMillis(watermarkMillis))
        .where("updatedAt", "<=", Timestamp.fromMillis(checkStartedMillis));
    }
    const snapshot = await query.get();
    let latestWatermark = checkStartedMillis;
    snapshot.forEach(document => {
      const raw = document.data() || {};
      const updatedMillis = raw.updatedAt?.toMillis?.() || 0;
      latestWatermark = Math.max(latestWatermark, updatedMillis);
      if (raw.deleted === true || taskCreatedDate(raw) !== date) {
        tasksById.delete(document.id);
      } else {
        tasksById.set(document.id, { _key: document.id, ...raw });
      }
    });

    const payload = {
      date,
      generatedAt: new Date().toISOString(),
      watermarkMillis: latestWatermark,
      tasks: [...tasksById.values()]
    };
    const compressed = zlib.gzipSync(Buffer.from(JSON.stringify(payload)));
    await file.save(compressed, {
      resumable: false,
      metadata: { contentType: "application/json", contentEncoding: "gzip" }
    });
    await manifestRef.set({
      date,
      snapshotExists: true,
      schemaVersion: REPORT_SNAPSHOT_SCHEMA_VERSION,
      taskCount: tasksById.size,
      watermarkMillis: latestWatermark,
      generatedAt: Timestamp.now(),
      changedTasks: snapshot.size,
      lockedUntil: 0,
      lockToken: null
    }, { merge: true });

    res.json({
      date,
      fullBuild,
      changedTasks: snapshot.size,
      taskCount: tasksById.size
    });
  } catch (error) {
    console.error("Historical snapshot refresh failed", date, error);
    if (error.message === "SNAPSHOT_BUSY") {
      res.status(409).json({ error: `${date} is already being checked by another administrator.` });
    } else {
      res.status(500).json({ error: error.message || "Snapshot refresh failed." });
    }
  } finally {
    try {
      const current = await manifestRef.get();
      if (current.data()?.lockToken === token) {
        await manifestRef.set({ lockedUntil: 0, lockToken: null }, { merge: true });
      }
    } catch (error) {
      console.error("Unable to release snapshot lock", date, error);
    }
  }
});

exports.prepareTaskReport = onRequest({
  region: "asia-southeast1",
  timeoutSeconds: 1800,
  memory: "4GiB",
  cpu: 2,
  maxInstances: 2,
  concurrency: 1,
  cors: false
}, async (req, res) => {
  const originAllowed = setReportCors(req, res);
  if (req.method === "OPTIONS") {
    res.status(originAllowed ? 204 : 403).end();
    return;
  }
  if (req.method !== "POST" || !originAllowed) {
    res.status(403).json({ error: "Report preparation request is not allowed." });
    return;
  }
  if (!reportBounds(req.body?.from, req.body?.to)) {
    res.status(400).json({ error: `Select a valid range of ${REPORT_MAX_DAYS} days or less.` });
    return;
  }
  try {
    const db = getFirestore(REPORT_DATABASE_ID);
    const sourceStats = { snapshotDates: 0, liveDates: 0, changedTasks: 0 };
    const dateStats = [];
    const statusValues = new Set();
    const jobTypeValues = new Set();
    const baValues = new Set();
    const dmzValues = new Set();
    const includeDriverHeatmap = req.body?.includeDriverHeatmap === true;
    const requestedBAs = new Set(
      (Array.isArray(req.body?.bas) ? req.body.bas : []).map(value => String(value).trim()).filter(Boolean)
    );
    const requestedJobTypes = new Set(
      (Array.isArray(req.body?.jobTypes) ? req.body.jobTypes : []).map(value => String(value).trim()).filter(Boolean)
    );
    const driverHeatmap = new Map();
    let taskCount = 0;
    await forEachHybridReportDate(
      db,
      String(req.body.from),
      String(req.body.to),
      (info, dailyTasks) => {
        if (info.source === "snapshot") sourceStats.snapshotDates++;
        else sourceStats.liveDates++;
        sourceStats.changedTasks += Number(info.changedTasks || 0);
        dateStats.push({
          date: info.date,
          source: info.source,
          mode: info.source === "live"
            ? "Live"
            : info.fullBuild ? "New snapshot" : "Snapshot update",
          taskReads: Number(info.changedTasks || 0),
          taskCount: Number(info.taskCount || 0),
          estimatedDocumentReads: info.source === "snapshot"
            ? Math.max(1, Number(info.changedTasks || 0)) + 3
            : Math.max(1, Number(info.changedTasks || 0))
        });
        dailyTasks.forEach(raw => {
          if (raw?.deleted === true || taskCreatedDate(raw) !== info.date) return;
          const task = normalizedTask(raw._key, raw);
          taskCount++;
          if (task.status) statusValues.add(String(task.status));
          if (task.JOBTYPE) jobTypeValues.add(String(task.JOBTYPE));
          if (task.BA) baValues.add(String(task.BA));
          if (task.DMZ) dmzValues.add(String(task.DMZ));
          if (includeDriverHeatmap &&
              (!requestedBAs.size || requestedBAs.has(String(task.BA))) &&
              (!requestedJobTypes.size || requestedJobTypes.has(String(task.JOBTYPE)))) {
            const driver = String(task.driverId || "Unassigned").trim() || "Unassigned";
            const key = `${driver}\u0000${info.date}`;
            const counts = driverHeatmap.get(key) || {
              driver, date: info.date, total: 0, completed: 0, pending: 0, fordownload: 0
            };
            counts.total++;
            const workStatus = String(task.workStatus || "").trim().toUpperCase();
            if (task.status === "COMPLETED" || workStatus === "COMPLETED") counts.completed++;
            else if (workStatus === "FORDOWNLOAD") counts.fordownload++;
            else counts.pending++;
            driverHeatmap.set(key, counts);
          }
        });
      }
    );
    const values = set => [...set].sort((a, b) => a.localeCompare(b, undefined, {
      numeric: true,
      sensitivity: "base"
    }));
    const from = String(req.body.from);
    const to = String(req.body.to);
    const historicalDates = dateStats
      .filter(item => item.source === "snapshot")
      .map(item => item.date);
    res.json({
      taskCount,
      statuses: values(statusValues),
      jobTypes: values(jobTypeValues),
      bas: values(baValues),
      dmzs: values(dmzValues),
      dateStats,
      driverHeatmap: includeDriverHeatmap ? [...driverHeatmap.values()] : undefined,
      preparationToken: createReportPreparationToken(from, to, historicalDates),
      ...sourceStats
    });
  } catch (error) {
    console.error("Task report preparation failed", error);
    if (error.message === "SNAPSHOT_BUSY") {
      res.status(409).json({ error: "A historical snapshot is already being refreshed. Please retry shortly." });
    } else {
      res.status(500).json({ error: error.message || "Report preparation failed." });
    }
  }
});

exports.prepareAdminAssignedTasks = onRequest({
  region: "asia-southeast1",
  timeoutSeconds: 1800,
  memory: "4GiB",
  cpu: 2,
  maxInstances: 2,
  concurrency: 1,
  cors: false
}, async (req, res) => {
  const originAllowed = setReportCors(req, res);
  if (req.method === "OPTIONS") {
    res.status(originAllowed ? 204 : 403).end();
    return;
  }
  if (req.method !== "POST" || !originAllowed) {
    res.status(403).json({ error: "Admin task preparation request is not allowed." });
    return;
  }
  const from = String(req.body?.from || "");
  const to = String(req.body?.to || "");
  if (!assignedDateBounds(from, to)) {
    res.status(400).json({ error: `Select a valid assigned-date range of ${ADMIN_ASSIGNED_MAX_DAYS} days or less.` });
    return;
  }
  if (from !== to) {
    res.status(400).json({ error: "Assigned-date task batches must request one date at a time." });
    return;
  }
  const requestedBAs = new Set(
    (Array.isArray(req.body?.bas) ? req.body.bas : [])
      .map(value => String(value).trim())
      .filter(Boolean)
  );
  const directManageTasks = req.body?.purpose === "manage-tasks-v2";
  const manageTasks = directManageTasks || req.body?.purpose === "manage-tasks-v1";
  if (!manageTasks && !requestedBAs.size) {
    res.status(400).json({ error: "Select at least one BA in Admin BA Scope." });
    return;
  }

  try {
    const db = getFirestore(REPORT_DATABASE_ID);
    if (directManageTasks) {
      const result = await readManageTaskPage(db, {
        date:from, cursor:String(req.body?.cursor || ""), pageSize:req.body?.pageSize || 1000
      }, {Filter, FieldPath});
      res.set("Server-Timing", `firestore;dur=${result.timings.queryMs}, processing;dur=${result.timings.processingMs}`);
      res.json({purpose:"manage-tasks-v2", dateBasis:"assignedDate", from, to,
        tasks:result.tasks, hasMore:result.hasMore, nextCursor:result.nextCursor,
        timings:result.timings,
        dateStats:[{date:from, source:"direct", estimatedDocumentReads:result.estimatedDocumentReads,
          tasksAvailable:result.tasks.length, snapshotFileReads:0}]});
      return;
    }
    const date = from;
    const pageSize = Math.max(100, Math.min(5000, Number(req.body?.pageSize || (manageTasks ? 1000 : 5000))));
    const eligibleForSnapshot = manageTasks || snapshotDateIsEligible(date);
    let result;
    let pageTasks;
    let hasMore;
    let nextOffset = 0;
    let nextCursor = "";

    if (eligibleForSnapshot) {
      const offset = Math.max(0, Number(req.body?.offset || 0));
      const reuseSnapshot = req.body?.reuseSnapshot === true && offset > 0;
      if (reuseSnapshot) {
        const tasks = await loadAssignedSnapshotTasks(date, manageTasks ? Number(req.body?.snapshotWatermark) : null);
        result = {
          date,
          source: "snapshot",
          snapshotWatermark: manageTasks ? Number(req.body.snapshotWatermark) : 0,
          fullBuild: false,
          changedTasks: 0,
          estimatedDocumentReads: 0,
          snapshotFileReads: 1,
          tasks
        };
      } else {
        result = await refreshAssignedSnapshotForDate(db, date);
      }
      const matchingTasks = result.tasks.filter(task => {
        if (manageTasks) return isManageTaskActive(task);
        if (task?.deleted === true) return false;
        const ba = String(task.ba ?? task.BA ?? "").trim();
        return requestedBAs.has(ba);
      });
      pageTasks = matchingTasks.slice(offset, offset + pageSize);
      if (manageTasks) pageTasks = pageTasks.map(projectManageTask);
      nextOffset = offset + pageTasks.length;
      hasMore = nextOffset < matchingTasks.length;
    } else {
      const cursor = String(req.body?.cursor || "");
      let liveQuery = db.collection(REPORT_COLLECTION)
        .where("assignedDate", "==", date)
        .orderBy(FieldPath.documentId())
        .limit(pageSize);
      if (cursor) liveQuery = liveQuery.startAfter(cursor);
      const live = await liveQuery.get();
      const rawTasks = live.docs.map(document => ({ _key: document.id, ...document.data() }));
      pageTasks = rawTasks.filter(task => {
        if (task?.deleted === true) return false;
        const ba = String(task.ba ?? task.BA ?? "").trim();
        return requestedBAs.has(ba);
      });
      nextCursor = live.docs.at(-1)?.id || "";
      hasMore = live.size === pageSize && Boolean(nextCursor);
      result = {
        date,
        source: "live",
        fullBuild: false,
        changedTasks: live.size,
        estimatedDocumentReads: Math.max(1, live.size),
        snapshotFileReads: 0,
        tasks: rawTasks
      };
    }

    res.json({
      purpose: manageTasks ? "manage-tasks-v1" : "admin-assigned",
      snapshotWatermark: result.snapshotWatermark || 0,
      dateBasis: "assignedDate",
      from,
      to,
      tasks: pageTasks,
      hasMore,
      nextOffset,
      nextCursor,
      dateStats: [{
        date,
        source: result.source,
        mode: result.source === "live" ? "Live" : result.fullBuild ? "New snapshot" : "Snapshot update",
        changedTasks: Number(result.changedTasks || 0),
        estimatedDocumentReads: Number(result.estimatedDocumentReads || 0),
        snapshotFileReads: Number(result.snapshotFileReads || 0),
        taskCount: result.tasks.length,
        tasksAvailable: pageTasks.length
      }]
    });
  } catch (error) {
    console.error("Admin assigned-date preparation failed", error);
    if (error.message === "SNAPSHOT_BUSY") {
      res.status(409).json({ error: "An assigned-date snapshot is already being refreshed. Please retry shortly." });
    } else {
      res.status(500).json({ error: error.message || "Admin task preparation failed." });
    }
  }
});

const csvPhilippineDateFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone:"Asia/Manila",year:"numeric",month:"2-digit",day:"2-digit",
  hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"
});
function csvReportValue(value, field = "") {
  const normalized = cellValue(value);
  const date = normalized instanceof Date ? normalized
    : typeof field === "string" && /At$/i.test(field) && typeof normalized === "string" && /^\d{4}-\d{2}-\d{2}T/.test(normalized)
      ? new Date(normalized) : null;
  let text = String(normalized ?? "");
  if(date && Number.isFinite(date.getTime())) {
    const parts=Object.fromEntries(csvPhilippineDateFormat.formatToParts(date).map(part=>[part.type,part.value]));
    text=`${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`;
  }
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

exports.generateTaskCsvReport = onRequest({
  region: "asia-southeast1",
  timeoutSeconds: 1800,
  memory: "4GiB",
  cpu: 2,
  maxInstances: 2,
  concurrency: 1,
  cors: false
}, async (req, res) => {
  const originAllowed = setReportCors(req, res);
  if (req.method === "OPTIONS") {
    res.status(originAllowed ? 204 : 403).end();
    return;
  }
  if (req.method !== "POST" || !originAllowed) {
    res.status(403).json({ error: "Report request is not allowed." });
    return;
  }
  if (!reportBounds(req.body?.from, req.body?.to)) {
    res.status(400).json({ error: `Select a valid range of ${REPORT_MAX_DAYS} days or less.` });
    return;
  }

  const selected = key => new Set(
    Array.isArray(req.body?.[key]) ? req.body[key].map(value => String(value)) : []
  );
  const statuses = selected("statuses");
  const jobTypes = selected("jobTypes");
  const bas = selected("bas");
  const dmzs = selected("dmzs");
  const preparedHistoricalDates = readReportPreparationToken(
    req.body?.preparationToken,
    String(req.body.from),
    String(req.body.to)
  );
  const temporaryPath = path.join(os.tmpdir(), `task-report-${crypto.randomUUID()}.jsonl`);

  try {
    const db = getFirestore(REPORT_DATABASE_ID);
    const headerSet = new Set(["TASK_ID"]);
    const spool = fs.createWriteStream(temporaryPath, { encoding: "utf8" });
    let rowCount = 0;
    await forEachHybridReportDate(
      db,
      String(req.body.from),
      String(req.body.to),
      async (info, dailyTasks) => {
        for (const sourceTask of dailyTasks) {
          if (sourceTask?.deleted === true || taskCreatedDate(sourceTask) !== info.date) continue;
          const row = normalizedTask(sourceTask._key, sourceTask);
          if (statuses.size && !statuses.has(String(row.status))) continue;
          if (jobTypes.size && !jobTypes.has(String(row.JOBTYPE))) continue;
          if (bas.size && !bas.has(String(row.BA))) continue;
          if (dmzs.size && !dmzs.has(String(row.DMZ))) continue;
          Object.keys(row).forEach(key => headerSet.add(key));
          rowCount++;
          if (!spool.write(`${JSON.stringify(row)}\n`)) await once(spool, "drain");
        }
      },
      { preparedHistoricalDates }
    );
    spool.end();
    await once(spool, "finish");

    if (!rowCount) {
      res.status(404).json({ error: "No tasks matched the selected report filters." });
      return;
    }

    const headers = [...headerSet]
      .filter(header => header !== "TASK_ID")
      .sort();
    headers.unshift("TASK_ID");
    const filename = `Task_Report_${req.body.from}_to_${req.body.to}.csv`;
    res.status(200);
    res.set("Content-Type", "text/csv; charset=utf-8");
    res.set("Content-Disposition", `attachment; filename="${filename}"`);
    res.set("X-Task-Count", String(rowCount));
    res.flushHeaders();
    res.write("\uFEFF");
    res.write(`${headers.map(csvReportValue).join(",")}\r\n`);
    const lines = readline.createInterface({
      input: fs.createReadStream(temporaryPath, { encoding: "utf8" }),
      crlfDelay: Infinity
    });
    for await (const line of lines) {
      if (!line) continue;
      const row = JSON.parse(line);
      const csvLine = `${headers.map(header => csvReportValue(row[header],header)).join(",")}\r\n`;
      if (!res.write(csvLine)) await once(res, "drain");
    }
    res.end();
  } catch (error) {
    console.error("Task CSV report failed", error);
    if (!res.headersSent) {
      const status = error.message === "SNAPSHOT_BUSY" ? 409 : 500;
      res.status(status).json({
        error: error.message === "SNAPSHOT_BUSY"
          ? "A historical snapshot is already being refreshed. Please retry shortly."
          : error.message || "CSV report generation failed."
      });
    } else {
      res.destroy(error);
    }
  } finally {
    try { await fs.promises.unlink(temporaryPath); }
    catch (error) {
      if (error.code !== "ENOENT") console.error("Unable to remove temporary CSV spool", error);
    }
  }
});

const VIEWER_PAGE_SIZE = 100;
const VIEWER_SNAPSHOT_BASE =
  "https://raw.githubusercontent.com/RossGab/driva-task-snapshots/main/snapshots";

function normalizeViewerBA(value) {
  return String(value || "").trim().toUpperCase();
}

function viewerTask(raw, id, allowedBAs) {
  const ba = raw.BA ?? raw.ba;
  if (raw.deleted === true || String(raw.status || "").toUpperCase() !== "COMPLETED" ||
      normalizeViewerBA(ba) === "TEST" || !allowedBAs.has(normalizeViewerBA(ba))) return null;

  const task = {
    ...raw,
    _key: String(raw.taskId ?? raw._key ?? raw.id ?? id),
    driverId: raw.driverId ?? raw.agentId ?? "",
    BA: ba,
    deliveryType: raw.deliveryType ?? raw.DELIVERYTYPE ?? ""
  };
  const fields = {
    JOBTYPE: "jobType", DMZ: "dmz", MRU: "mru", BG: "bg", SEQUENCE: "sequence",
    METERNUMBER: "meterNumber", ACCOUNTNUMBER: "accountNumber", CUSTOMERNAME: "customerName",
    ADDRESS: "address", ZIPCODE: "zipCode", LATITUDE: "latitude", LONGITUDE: "longitude"
  };
  for (const [legacy, current] of Object.entries(fields)) {
    task[legacy] = raw[legacy] ?? raw[current] ?? "";
  }
  return task._key ? task : null;
}

async function readViewerDay(db, date, allowedBAs, queryValues) {
  const liveReads = [];
  for (let i = 0; i < queryValues.length; i += 30) {
    for (const field of ["ba", "BA"]) {
      liveReads.push(db.collection(REPORT_COLLECTION)
        .where("assignedDate", "==", date)
        .where("status", "==", "COMPLETED")
        .where(field, "in", queryValues.slice(i, i + 30)).get());
    }
  }

  const archiveRead = fetch(
    VIEWER_SNAPSHOT_BASE + "/" + date.replaceAll("-", "") + ".json",
    { signal: AbortSignal.timeout(15000) }
  ).then(response => {
    if (response.status === 404) return {};
    if (!response.ok) throw new Error("Historical snapshot could not be loaded.");
    return response.json();
  });

  const [archive, live] = await Promise.all([archiveRead, Promise.all(liveReads)]);
  const tasks = new Map();
  const merge = (raw, id) => {
    if (!raw) return;
    const task = viewerTask(raw, id, allowedBAs);
    if (task) tasks.set(task._key, task);
  };

  for (const [id, task] of Object.entries(archive || {})) {
    merge(task, Array.isArray(archive) ? "" : id);
  }
  for (const result of live) {
    for (const doc of result.docs) {
      const raw = doc.data();
      tasks.delete(String(raw.taskId ?? raw._key ?? raw.id ?? doc.id));
      merge(raw, doc.id);
    }
  }
  return { tasks: [...tasks.values()], reads: live.reduce((sum, result) => sum + Math.max(1, result.size), 0) };
}

function viewerCompletionTime(task) {
  const value = task.correctedCompletedAt || task.completedAt || task.uploadedAt || task.updatedAt;
  const seconds = value?.seconds ?? value?._seconds;
  return (Number.isFinite(seconds) ? seconds * 1000 : new Date(value).getTime()) || 0;
}

function viewerTaskMatches(task, term) {
  if (Array.isArray(task)) return task.some(value => viewerTaskMatches(value, term));
  if (task && typeof task === "object") {
    return Object.values(task).some(value => viewerTaskMatches(value, term));
  }
  return String(task ?? "").toLowerCase().includes(term);
}

exports.listCompletedViewerTasks = onRequest({
  region: "asia-southeast1",
  timeoutSeconds: 120,
  memory: "1GiB",
  concurrency: 1,
  cors: false
}, async (req, res) => {
  const allowedOrigin = setReportCors(req, res);
  res.set("Cache-Control", "no-store");
  if (req.method === "OPTIONS") return res.status(allowedOrigin ? 204 : 403).end();
  if (req.method !== "POST" || !allowedOrigin) return res.status(403).end();

  const { from, to, cursor, search, bas, pageSize } = req.body || {};
  const validCursor = !cursor || (parseDateOnly(cursor.date) && cursor.date >= from &&
    cursor.date <= to && (cursor.after === null || (
      Number.isFinite(cursor.after?.time) && typeof cursor.after?.id === "string"
    )));
  if (!parseDateOnly(from) || !parseDateOnly(to) || from > to || !validCursor ||
      typeof search !== "string" || !Array.isArray(bas) ||
      !Number.isInteger(pageSize) || pageSize < 1 || pageSize > VIEWER_PAGE_SIZE) {
    return res.status(400).json({ error: "Choose a valid date range." });
  }

  const token = /^Bearer (\S+)$/.exec(req.get("authorization") || "")?.[1];
  const user = token && await admin.auth().verifyIdToken(token).catch(() => null);
  if (!user?.email) return res.status(401).json({ error: "Please sign in again." });

  try {
    const [users, config] = await Promise.all([
      admin.database().ref("config/taskviewUsers").get(),
      admin.database().ref("config/baList").get()
    ]);
    const email = user.email.toLowerCase();
    const accounts = users.val() || {};
    const access = ["admin", "viewer"].flatMap(role => Object.values(accounts[role] || {}).map(account => ({ account, role })))
      .filter(({ account }) => account?.active && String(account.email || "").toLowerCase() === email)
      .at(-1);
    if (!access) return res.status(403).json({ error: "Task Viewer access is unavailable." });
    const viewer = access.account;
    let estimatedReads = 0;
    const sendPage = (tasks, cursor) => res.json({
      tasks, cursor,
      ...(access.role === "admin" ? { estimatedReads } : {})
    });

    const configured = Object.keys(config.val() || {});
    const configuredBAs = new Set(configured.map(normalizeViewerBA));
    const requestedBAs = new Set(bas.map(normalizeViewerBA));
    const allowedBAs = new Set((Array.isArray(viewer.ba) ? viewer.ba : [])
      .map(normalizeViewerBA)
      .filter(ba => ba && ba !== "TEST" && (!configuredBAs.size || configuredBAs.has(ba)) &&
        (!requestedBAs.size || requestedBAs.has(ba))));
    if (!allowedBAs.size) return sendPage([], null);

    const queryValues = [...new Set([...configured, ...viewer.ba, ...allowedBAs]
      .filter(ba => typeof ba === "string" && allowedBAs.has(normalizeViewerBA(ba))))];
    const db = getFirestore(REPORT_DATABASE_ID);
    const term = search.trim().toLowerCase();
    const tasks = [];
    let date = cursor?.date ?? to;
    let after = cursor?.after ?? null;

    // Bound each request even when a wide search finds few matches.
    for (let days = 0; days < 7 && date >= from; days++) {
      const day = await readViewerDay(db, date, allowedBAs, queryValues);
      estimatedReads += day.reads;
      const dayTasks = day.tasks
        .filter(task => {
          if (!term || viewerTaskMatches(task, term)) return true;
          const time = viewerCompletionTime(task);
          return time && new Date(time).toLocaleString("en-PH", {
            timeZone: "Asia/Manila", year: "numeric", month: "short",
            day: "2-digit", hour: "2-digit", minute: "2-digit"
          }).toLowerCase().includes(term);
        })
        .map(task => ({ task, time: viewerCompletionTime(task) }))
        .sort((a, b) => b.time - a.time || (a.task._key < b.task._key ? -1 : 1));

      for (const [index, { task, time }] of dayTasks.entries()) {
        if (after && (time > after.time || (time === after.time && task._key <= after.id))) continue;
        tasks.push(task);
        if (tasks.length === pageSize) {
          const hasMore = index + 1 < dayTasks.length || date > from;
          return sendPage(tasks, hasMore ? { date, after: { time, id: task._key } } : null);
        }
      }
      const previous = new Date(date + "T00:00:00Z");
      previous.setUTCDate(previous.getUTCDate() - 1);
      date = previous.toISOString().slice(0, 10);
      after = null;
    }

    return sendPage(tasks, date >= from ? { date, after: null } : null);
  } catch (error) {
    console.error("Completed Task Viewer request failed", error);
    return res.status(502).json({ error: "Could not load completed tasks. Please try again." });
  }
});

// Named database: release due held tasks and maintain the retry-safe completion ledger.
exports.updateDriverCompletionSummary = onDocumentWritten({
  document:'TASK/{taskId}',database:REPORT_DATABASE_ID,region:'asia-southeast1',
  retry:true,maxInstances:10,concurrency:10,timeoutSeconds:120,memory:'256MiB'
},async event=> {
  if(!event.data) return;
  if (event.data.after.exists) {
    const {releaseChangedTask} = require('./scheduled-task-release');
    await releaseChangedTask(getFirestore(REPORT_DATABASE_ID), event.data.after,
      () => admin.firestore.FieldValue.serverTimestamp());
  }
  const before=completionSummaries.project(event.params.taskId,event.data.before.exists ? event.data.before.data() : null);
  const after=completionSummaries.project(event.params.taskId,event.data.after.exists ? event.data.after.data() : null);
  if(completionSummaries.same(before,after)) return;
  await completionSummaries.reconcile(getFirestore(REPORT_DATABASE_ID),event.params.taskId);
});

exports.readDriverCompletionPerformance = onRequest({
  region:'asia-southeast1',cors:false,maxInstances:5,concurrency:20,timeoutSeconds:120,memory:'256MiB'
},async (req,res)=> {
  const allowed=setReportCors(req,res);
  if(req.method==='OPTIONS') {res.status(allowed ? 204 : 403).end();return;}
  if(req.method!=='POST'||!allowed) {res.status(403).json({error:'Request not allowed.'});return;}
  try {
    // Match the existing read-only dashboard access model. Validate a token when supplied.
    if(req.get('authorization')) await photoCorrectionRequestUser(req);
    const db=getFirestore(REPORT_DATABASE_ID),body=req.body||{};
    const result=body.mode==='search'
      ? await require('./completion-search').searchCompletedTasks(db,body,FieldPath)
      : body.mode==='details'
      ? await completionSummaries.readDetails(db,body,FieldPath)
      : await completionSummaries.readSummaries(db,body,FieldPath);
    res.set('Cache-Control','no-store');res.json(result);
  } catch(error) {
    console.error('Completion performance read failed',error);
    const authError=String(error.code||'').startsWith('auth/') || error.message==='AUTH_INVALID';
    res.status(authError ? 401 : 400).json({error:authError ? 'Your sign-in expired. Sign in again.' : error.message||'Unable to load summaries.'});
  }
});

// Server time controls availability; phone calendars cannot release future work.
exports.releaseScheduledDriverTasks = onSchedule({
  region: "asia-southeast1", schedule: "0 * * * *", timeZone: "Asia/Manila",
  timeoutSeconds: 540, memory: "256MiB", maxInstances: 1
}, async () => {
  const {releaseDueTasks} = require("./scheduled-task-release");
  const released = await releaseDueTasks(getFirestore(REPORT_DATABASE_ID), () => admin.firestore.FieldValue.serverTimestamp());
  console.log("Scheduled driver tasks released:", released);
});
