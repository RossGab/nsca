"use strict";
function philippineDate(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {timeZone:"Asia/Manila", year:"numeric",month:"2-digit",day:"2-digit"}).format(now);
}
function canRelease(task, today) {
  return task.workStatus === "scheduled" && task.deleted !== true &&
    String(task.status || "").toUpperCase() !== "COMPLETED" && !task.finalized &&
    /^\d{4}-\d{2}-\d{2}$/.test(task.availableOn || "") && task.availableOn <= today;
}
async function releaseDueTasks(db, timestamp, now = new Date()) {
  const today = philippineDate(now);
  let cursor = null, released = 0;
  while (true) {
    let query = db.collection("TASK").where("workStatus", "==", "scheduled")
      .where("availableOn", "<=", today).orderBy("availableOn").limit(400);
    if (cursor) query = query.startAfter(cursor);
    const page = await query.get();
    if (page.empty) break;
    const writer = db.bulkWriter();
    writer.onWriteError(error => error.code !== 9 && error.failedAttempts < 3);
    const writes = page.docs.filter(doc => canRelease(doc.data(), today)).map(doc =>
      writer.update(doc.ref, {workStatus:"fordownload", releasedAt:timestamp(), updatedAt:timestamp()},
        {lastUpdateTime:doc.updateTime}).then(() => {released++;}).catch(error => {
          // A concurrent transfer/edit is retried on the next scheduled run.
          if (error.code !== 9) throw error;
        }));
    await Promise.all([writer.close(), ...writes]);
    cursor = page.docs[page.docs.length - 1];
    if (page.size < 400) break;
  }
  return released;
}
async function releaseChangedTask(db, snapshot, timestamp, now = new Date()) {
  const today = philippineDate(now);
  if (!canRelease(snapshot.data(), today)) return false;
  return db.runTransaction(async transaction => {
    const fresh = await transaction.get(snapshot.ref);
    if (!fresh.exists || !canRelease(fresh.data(), today)) return false;
    transaction.update(snapshot.ref, {workStatus:"fordownload",releasedAt:timestamp(),updatedAt:timestamp()});
    return true;
  });
}
module.exports = {philippineDate, canRelease, releaseDueTasks, releaseChangedTask};
