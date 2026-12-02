import {initializeApp} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js";
import {collection, getDocs, initializeFirestore, query, where} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";
import {taskCompletion} from "./driver-earnings.js";
import {listPeriodDrivers} from "../driver_payroll/local-confirmations.js?v=5";

const number = new Intl.NumberFormat("en-PH", {maximumFractionDigits: 1});
const leaveStatuses = new Set(["VACATION_LEAVE", "SICK_LEAVE"]);
const recordId = value => String(value ?? "").trim().toUpperCase();

export function reportingPeriod(month, half) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error("Select a valid month.");
  const [year, monthNumber] = month.split("-").map(Number);
  const end = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  return {from: month + (half === "second" ? "-16" : "-01"), to: month + "-" + (half === "first" ? 15 : end)};
}

export function dateRange(from, to) {
  const dates = [];
  for (let time = Date.parse(from + "T00:00:00Z"); time <= Date.parse(to + "T00:00:00Z"); time += 86400000) {
    dates.push(new Date(time).toISOString().slice(0, 10));
  }
  return dates;
}

export function attendanceMetrics(attendance, approvedLeave, from, to) {
  const records = new Map(attendance.map(record => [record.date, record]));
  const leaveDays = new Set();
  for (const leave of approvedLeave) {
    for (const date of dateRange(leave.from < from ? from : leave.from, leave.to > to ? to : leave.to)) leaveDays.add(date);
  }
  const totals = {present: 0, absent: 0, late: 0, undertime: 0, overtime: 0, leave: 0};
  const daily = [];
  for (const date of dateRange(from, to)) {
    const record = records.get(date);
    const status = record?.status || (leaveDays.has(date) ? "LEAVE" : "");
    if (!status) continue;
    if (status === "PRESENT") totals.present++;
    if (status === "ABSENT") totals.absent++;
    if (status === "LEAVE" || leaveStatuses.has(status)) totals.leave++;
    if (record?.lateMinutes > 0) totals.late++;
    totals.undertime += Number(record?.undertimeMinutes) || 0;
    totals.overtime += Number(record?.overtimeHours) || 0;
    daily.push([date, status.toLowerCase().replaceAll("_", " "), number.format(record?.lateMinutes || 0),
      number.format(record?.undertimeMinutes || 0), number.format(record?.overtimeHours || 0)]);
  }
  const tracked = totals.present + totals.absent;
  return {...totals, attendanceRate: tracked ? totals.present / tracked * 100 : null, daily};
}

function addCells(row, values, heading = false) {
  for (const value of values) {
    const cell = document.createElement(heading ? "th" : "td");
    if (heading) cell.scope = "col";
    cell.textContent = value;
    row.append(cell);
  }
}

function initDashboardKpis(db) {
  const field = id => document.getElementById(id);
  const type = field("kpiType");
  const person = field("kpiPerson");
  const currentMonth = new Intl.DateTimeFormat("sv-SE", {year: "numeric", month: "2-digit", timeZone: "Asia/Manila"}).format(new Date());
  field("kpiMonth").value = currentMonth.slice(0, 7);
  let employees = [];
  let driverOptions;
  let payrollRuns;
  let version = 0;
  let cachedPeriod;

  function reset(message = "") {
    version++;
    field("kpiStatus").textContent = message;
    field("kpiMetrics").hidden = true;
    field("kpiDaily").hidden = true;
    field("kpiTotalsEmpty").hidden = false;
    field("kpiDailyEmpty").hidden = false;
    field("kpiDailyEmpty").textContent = "Daily records will appear here.";
    field("kpiLoad").disabled = false;
  }

  function options(rows, placeholder) {
    const previous = person.value;
    person.replaceChildren(new Option(placeholder, ""));
    for (const {id, name} of rows) person.add(new Option(name + " (" + id + ")", id));
    if (rows.some(row => row.id === previous)) person.value = previous;
  }

  async function chooseType() {
    reset();
    if (type.value === "employee") {
      options(employees, "Select an employee");
      return;
    }
    const request = version;
    options([], "Loading drivers...");
    try {
      if (!driverOptions) {
        const snapshot = await getDocs(collection(db, "drivers"));
        driverOptions = snapshot.docs.map(record => {
          const data = record.data();
          const id = String(data.driverCode || record.id).trim();
          return {id, name: data.name || data.AGENTNAME || data.agentName || id};
        }).filter(driver => driver.id).sort((a, b) => a.name.localeCompare(b.name));
      }
      if (type.value === "driver") options(driverOptions, driverOptions.length ? "Select a driver" : "No drivers available");
    } catch (error) {
      if (request === version) {
        options([], "Drivers unavailable");
        reset("Could not load drivers. " + error.message);
      }
    }
  }

  async function employeeData(id, from, to) {
    const [attendance, leaves] = await Promise.all([
      getDocs(query(collection(db, "payrollAttendance"), where("date", ">=", from), where("date", "<=", to))),
      getDocs(query(collection(db, "payrollLeaves"), where("employeeId", "==", id)))
    ]);
    const relevant = attendance.docs.map(record => record.data()).filter(record => recordId(record.employeeId) === recordId(id));
    const approved = leaves.docs.map(record => record.data()).filter(leave =>
      leave.status === "APPROVED" && leave.from && leave.to && leave.from <= to && leave.to >= from);
    const totals = attendanceMetrics(relevant, approved, from, to);
    return {
      metrics: [
        ["Attendance rate", totals.attendanceRate === null ? "—" : number.format(totals.attendanceRate) + "%"],
        ["Days present", totals.present], ["Days absent", totals.absent], ["Late arrivals", totals.late],
        ["Undertime (min)", totals.undertime], ["Overtime (hours)", totals.overtime], ["Leave days", totals.leave]
      ],
      headers: ["Date", "Attendance", "Late (min)", "Undertime (min)", "Overtime (hours)"],
      rows: totals.daily,
      note: "Attendance rate uses recorded present and absent days. Approved leave is counted separately."
    };
  }

  async function completedTasks(from, to) {
    const key = from + "|" + to;
    if (cachedPeriod?.key === key) return cachedPeriod.tasks;
    const end = new Date(to + "T00:00:00+08:00");
    end.setTime(end.getTime() + 86400000);
    const snapshot = await getDocs(query(collection(db, "TASK"),
      where("completedAt", ">=", new Date(from + "T00:00:00+08:00")), where("completedAt", "<", end)));
    const tasks = new Map();
    for (const entry of snapshot.docs) {
      const completion = taskCompletion(entry.data());
      if (!completion) continue;
      const id = recordId(completion.driverId);
      if (!tasks.has(id)) tasks.set(id, new Map());
      const days = tasks.get(id);
      days.set(completion.date, (days.get(completion.date) || 0) + 1);
    }
    cachedPeriod = {key, tasks};
    return tasks;
  }

  async function driverData(id, from, to, half, month) {
    const periods = half === "month" ? [reportingPeriod(month, "first"), reportingPeriod(month, "second")] : [{from, to}];
    if (!payrollRuns) {
      payrollRuns = getDocs(collection(db, "payrollRuns")).then(snapshot => snapshot.docs.map(record => record.data()))
        .catch(error => { payrollRuns = undefined; throw error; });
    }
    const [taskMap, local, runs] = await Promise.all([
      completedTasks(from, to),
      Promise.all(periods.map(period => listPeriodDrivers(period.from, period.to))).catch(() => null), payrollRuns
    ]);
    const days = taskMap.get(recordId(id)) || new Map();
    const completed = [...days.values()].reduce((sum, count) => sum + count, 0);
    const posted = new Map();
    for (const run of runs) {
      if (!["FINALIZED", "PAID"].includes(run.status)) continue;
      for (const row of run.rows || []) {
        for (const task of row.driverTasks || []) {
          if (recordId(task.driverId) !== recordId(id) || task.date < from || task.date > to || posted.has(task.taskId)) continue;
          posted.set(task.taskId, task.date);
        }
      }
    }
    const demo = local?.flat().filter(record => recordId(record.driverId) === recordId(id)) || [];
    const metrics = [
      ["Recorded completed tasks", completed], ["Days with completed tasks", days.size],
      ["Tasks per active day", days.size ? number.format(completed / days.size) : "—"],
      ["Tasks in finalized payroll", posted.size]
    ];
    if (demo.length) metrics.push(
      ["Demo confirmed tasks", demo.filter(record => record.driverStatus === "CONFIRMED").reduce((sum, record) => sum + record.count, 0)],
      ["Demo payroll-approved tasks", demo.filter(record => record.payrollStatus === "CONFIRMED").reduce((sum, record) => sum + record.count, 0)],
      ["Demo open discrepancies", demo.reduce((sum, record) => sum + record.openDiscrepancies, 0)]
    );
    const postedDays = new Map();
    for (const date of posted.values()) postedDays.set(date, (postedDays.get(date) || 0) + 1);
    return {
      metrics, headers: ["Date", "Recorded tasks", "In finalized payroll"],
      rows: dateRange(from, to).filter(date => days.has(date) || postedDays.has(date))
        .map(date => [date, days.get(date) || 0, postedDays.get(date) || 0]),
      note: "Recorded tasks come from the driver-task system. Demo confirmations use records in this browser."
    };
  }

  field("kpiForm").addEventListener("submit", async event => {
    event.preventDefault();
    reset("Loading KPIs...");
    const request = version;
    const id = person.value;
    const half = field("kpiHalf").value;
    const month = field("kpiMonth").value;
    field("kpiLoad").disabled = true;
    try {
      const {from, to} = reportingPeriod(month, half);
      const data = await (type.value === "driver" ? driverData(id, from, to, half, month) : employeeData(id, from, to));
      if (request !== version) return;
      const metrics = field("kpiMetrics");
      metrics.replaceChildren();
      for (const [label, value] of data.metrics) {
        const card = document.createElement("div");
        card.className = "summary-card";
        const title = document.createElement("span");
        const amount = document.createElement("strong");
        title.textContent = label;
        amount.textContent = value;
        card.append(title, amount);
        metrics.append(card);
      }
      const header = field("kpiDailyHead");
      const body = field("kpiDailyBody");
      header.replaceChildren();
      body.replaceChildren();
      addCells(header.insertRow(), data.headers, true);
      for (const row of data.rows) addCells(body.insertRow(), row);
      field("kpiStatus").textContent = from + " to " + to + ". " + data.note;
      metrics.hidden = false;
      field("kpiTotalsEmpty").hidden = true;
      field("kpiDaily").hidden = data.rows.length === 0;
      field("kpiDailyEmpty").hidden = data.rows.length > 0;
      field("kpiDailyEmpty").textContent = "No daily records in this period.";
    } catch (error) {
      if (request === version) reset("Could not load KPIs. " + error.message);
    } finally {
      if (request === version) field("kpiLoad").disabled = false;
    }
  });

  type.addEventListener("change", chooseType);
  for (const id of ["kpiPerson", "kpiMonth", "kpiHalf"]) field(id).addEventListener("change", () => reset());
  getDocs(collection(db, "payrollEmployees")).then(snapshot => {
    employees = snapshot.docs.map(record => ({id: String(record.data().employeeId || record.id), name: record.data().name || record.id}))
      .sort((a, b) => a.name.localeCompare(b.name));
    if (type.value === "employee") options(employees, employees.length ? "Select an employee" : "No employees available");
  }).catch(error => {
    if (type.value === "employee") {
      options([], "Employees unavailable");
      reset("Could not load employees. " + error.message);
    }
  });
}

if (typeof document !== "undefined") {
  const app = initializeApp({projectId: "driva-pwa", appId: "1:299138219722:web:623ff6b0a067ea822dfe33"});
  initDashboardKpis(initializeFirestore(app, {}, "drver-task"));
}
