const number = new Intl.NumberFormat("en-PH", {maximumFractionDigits: 1});
const leaveStatuses = new Set(["VACATION_LEAVE", "SICK_LEAVE"]);
const samplePeople = {
  employee: [{id: "EMP-DEMO-01", name: "Avery Santos"}, {id: "EMP-DEMO-02", name: "Jamie Reyes"}],
  driver: [{id: "DRV-DEMO-01", name: "Alex Rivera"}, {id: "DRV-DEMO-02", name: "Casey Cruz"}]
};

function sampleSeed(date, person) {
  return Number(date.replaceAll("-", "")) + person * 17;
}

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

export function employeeSample(person, from, to) {
  const attendance = [];
  const leaves = [];
  for (const date of dateRange(from, to)) {
    const day = new Date(date + "T00:00:00Z").getUTCDay();
    if (day === 0 || day === 6) continue;
    const seed = sampleSeed(date, person);
    if (seed % 9 === 0) leaves.push({from: date, to: date});
    else attendance.push({
      date, status: seed % 13 === 0 ? "ABSENT" : "PRESENT",
      lateMinutes: seed % 13 !== 0 && seed % 5 === 0 ? 12 : 0,
      undertimeMinutes: seed % 13 !== 0 && seed % 8 === 0 ? 20 : 0,
      overtimeHours: seed % 13 !== 0 && seed % 4 === 0 ? 1.5 : 0
    });
  }
  const totals = attendanceMetrics(attendance, leaves, from, to);
  return {
    metrics: [
      ["Attendance rate", totals.attendanceRate === null ? "\u2014" : number.format(totals.attendanceRate) + "%"],
      ["Days present", totals.present], ["Days absent", totals.absent], ["Late arrivals", totals.late],
      ["Undertime (min)", totals.undertime], ["Overtime (hours)", totals.overtime], ["Leave days", totals.leave]
    ],
    headers: ["Date", "Attendance", "Late (min)", "Undertime (min)", "Overtime (hours)"],
    rows: totals.daily,
    note: "Attendance rate uses recorded present and absent days. Approved leave is counted separately."
  };
}

const hour = 3600000;
const deliveryCategories = [
  ["onTime", "Completed within 3 days", "#168373"],
  ["late", "Completed late", "#5464ad"],
  ["open", "Open within target", "#d69a25"],
  ["overdue", "Open and overdue", "#b6424d"]
];

export function deliveryOutcomes(tickets, cutoffEnd) {
  const counts = Object.fromEntries(deliveryCategories.map(([key]) => [key, 0]));
  for (const {assignedAt, completedAt, count = 1} of tickets) {
    if (!Number.isFinite(assignedAt) || assignedAt > cutoffEnd || count <= 0) continue;
    const deadline = assignedAt + 72 * hour;
    const completed = Number.isFinite(completedAt) && completedAt >= assignedAt && completedAt <= cutoffEnd;
    const status = completed ? (completedAt <= deadline ? "onTime" : "late") : (cutoffEnd <= deadline ? "open" : "overdue");
    counts[status] += count;
  }
  return counts;
}

function sampleDelivery(person, from, to) {
  const tickets = [];
  for (const date of dateRange(from, to)) {
    if (new Date(date + "T00:00:00Z").getUTCDay() === 0) continue;
    const seed = sampleSeed(date, person);
    const assigned = 310 + (seed * 19) % 181;
    const assignedAt = Date.parse(date + "T08:00:00+08:00");
    const onTime = Math.floor(assigned * (person === 0 ? .86 : .78));
    const late = Math.floor(assigned * .09);
    tickets.push(
      {assignedAt, completedAt: assignedAt + (24 + seed % 48) * hour, count: onTime},
      {assignedAt, completedAt: assignedAt + (78 + seed % 25) * hour, count: late},
      {assignedAt, completedAt: null, count: assigned - onTime - late}
    );
  }
  return deliveryOutcomes(tickets, Date.parse(to + "T00:00:00+08:00") + 24 * hour - 1);
}

export function driverSample(person, from, to) {
  const totals = {completed: 0, confirmed: 0, approved: 0, discrepancies: 0};
  const rows = [];
  for (const date of dateRange(from, to)) {
    const day = new Date(date + "T00:00:00Z").getUTCDay();
    if (day === 0) continue;
    const seed = sampleSeed(date, person);
    const recorded = 300 + (seed * 37) % 201;
    const discrepancy = seed % 13 === 0;
    const confirmed = discrepancy || seed % 7 === 0 ? 0 : recorded;
    const approved = seed % 6 === 0 ? 0 : confirmed;
    totals.completed += recorded;
    totals.confirmed += confirmed;
    totals.approved += approved;
    if (discrepancy) totals.discrepancies++;
    rows.push([date, recorded, confirmed, approved, discrepancy ? "Open" : "\u2014"]);
  }
  return {
    metrics: [
      ["Recorded completed tasks", totals.completed], ["Days with completed tasks", rows.length],
      ["Tasks per active day", rows.length ? number.format(totals.completed / rows.length) : "\u2014"],
      ["Driver-confirmed tasks", totals.confirmed], ["Payroll-approved tasks", totals.approved],
      ["Open discrepancies", totals.discrepancies]
    ],
    headers: ["Date", "Recorded", "Driver confirmed", "Payroll approved", "Discrepancy"],
    rows,
    delivery: sampleDelivery(person, from, to),
    note: "Sample counts illustrate the driver-to-payroll confirmation workflow."
  };
}

function addCells(row, values, heading = false) {
  for (const value of values) {
    const cell = document.createElement(heading ? "th" : "td");
    if (heading) cell.scope = "col";
    cell.textContent = value;
    row.append(cell);
  }
}

export function deliveryEfficiency(counts) {
  const accountable = counts.onTime + counts.late + counts.overdue;
  return accountable ? counts.onTime / accountable * 100 : null;
}

function renderDeliveryChart(field, counts, cutoff) {
  const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
  field("kpiDeliveryChart").hidden = false;
  const efficiency = deliveryEfficiency(counts);
  const value = efficiency === null ? "\u2014" : number.format(efficiency) + "%";
  field("kpiDeliveryEfficiency").textContent = value;
  field("kpiDeliveryRing").setAttribute("aria-hidden", "false");
  field("kpiDeliveryRing").setAttribute("role", "img");
  field("kpiDeliveryRing").setAttribute("aria-label", "Delivery efficiency: " +
    (efficiency === null ? "unavailable" : value));
  field("kpiDeliveryNote").textContent = number.format(total) + " sample tickets assigned in this period, as of " + cutoff +
    ". The 72-hour clock starts at assignment.";
  const list = field("kpiDeliveryLegend");
  list.replaceChildren();
  const segments = [];
  let position = 0;
  for (const [key, label, color] of deliveryCategories) {
    const count = counts[key];
    const percent = total ? count / total * 100 : 0;
    if (count) {
      segments.push(color + " " + position + "% " + (position + percent) + "%");
      position += percent;
    }
    const item = document.createElement("li");
    const swatch = document.createElement("span");
    swatch.className = "kpi-delivery-swatch";
    swatch.style.background = color;
    swatch.setAttribute("aria-hidden", "true");
    const name = document.createElement("span");
    name.textContent = label;
    const value = document.createElement("strong");
    value.textContent = number.format(count) + " (" + number.format(percent) + "%)";
    item.append(swatch, name, value);
    list.append(item);
  }
  field("kpiDeliveryRing").style.background = segments.length ? "conic-gradient(" + segments.join(", ") + ")" : "#e5ebf1";
}

function initDashboardKpis() {
  const field = id => document.getElementById(id);
  const type = field("kpiType");
  const person = field("kpiPerson");
  const currentMonth = new Intl.DateTimeFormat("sv-SE", {year: "numeric", month: "2-digit", timeZone: "Asia/Manila"}).format(new Date());
  field("kpiMonth").value = currentMonth.slice(0, 7);
  function reset(message = "") {
    field("kpiStatus").textContent = message;
    field("kpiMetrics").hidden = true;
    field("kpiDaily").hidden = true;
    field("kpiDeliveryChart").hidden = true;
    field("kpiTotalsEmpty").hidden = false;
    field("kpiDailyEmpty").hidden = false;
    field("kpiDailyEmpty").textContent = "Daily records will appear here.";
  }

  function options(rows, placeholder) {
    const previous = person.value;
    person.replaceChildren(new Option(placeholder, ""));
    for (const {id, name} of rows) person.add(new Option(name + " (" + id + ")", id));
    if (rows.some(row => row.id === previous)) person.value = previous;
  }

  function chooseType() {
    reset();
    options(samplePeople[type.value], "Select a sample " + type.value);
  }

  field("kpiForm").addEventListener("submit", event => {
    event.preventDefault();
    reset();
    const sample = samplePeople[type.value].findIndex(row => row.id === person.value);
    if (sample < 0) return;
    const half = field("kpiHalf").value;
    const month = field("kpiMonth").value;
    try {
      const {from, to} = reportingPeriod(month, half);
      const data = (type.value === "driver" ? driverSample : employeeSample)(sample, from, to);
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
      if (data.delivery) renderDeliveryChart(field, data.delivery, to);
      field("kpiTotalsEmpty").hidden = true;
      field("kpiDaily").hidden = data.rows.length === 0;
      field("kpiDailyEmpty").hidden = data.rows.length > 0;
      field("kpiDailyEmpty").textContent = "No daily records in this period.";
    } catch (error) {
      reset(error.message);
    }
  });

  type.addEventListener("change", chooseType);
  for (const id of ["kpiPerson", "kpiMonth", "kpiHalf"]) field(id).addEventListener("change", () => reset());
  chooseType();
}

if (typeof document !== "undefined") initDashboardKpis();
