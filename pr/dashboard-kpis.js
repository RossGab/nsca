const number = new Intl.NumberFormat("en-PH", {maximumFractionDigits: 1});
const leaveStatuses = new Set(["VACATION_LEAVE", "SICK_LEAVE"]);
const samplePeople = {
  employee: [{id: "EMP-DEMO-01", name: "Avery Santos"}, {id: "EMP-DEMO-02", name: "Jamie Reyes"}],
  driver: [{id: "DRV-DEMO-01", name: "Alex Rivera"}, {id: "DRV-DEMO-02", name: "Casey Cruz"}]
};

function sampleSeed(date, person) {
  return Number(date.replaceAll("-", "")) + person * 17;
}

export function reportingPeriod(month, period) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error("Select a valid month.");
  const [year, monthNumber] = month.split("-");
  const reference = Number(monthNumber);
  const span = {quarter: 3, semiannual: 6, annual: 12}[period] || 1;
  const startMonth = Math.floor((reference - 1) / span) * span + 1;
  const endMonth = startMonth + span - 1;
  const date = (m, day) => year + "-" + String(m).padStart(2, "0") + "-" + String(day).padStart(2, "0");
  const lastDay = new Date(date(endMonth, 1) + "T00:00:00Z");
  lastDay.setUTCMonth(endMonth, 0);
  return {
    from: date(startMonth, period === "second" ? 16 : 1),
    to: date(endMonth, period === "first" ? 15 : lastDay.getUTCDate())
  };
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
  const totals = {present: 0, absent: 0, late: 0, undertime: 0, overtime: 0, leave: 0, lateMinutes: 0, workedMinutes: 0};
  const daily = [];
  for (const date of dateRange(from, to)) {
    const record = records.get(date);
    const status = record?.status || (leaveDays.has(date) ? "LEAVE" : "");
    if (!status) continue;
    if (status === "PRESENT") totals.present++;
    if (status === "ABSENT") totals.absent++;
    if (status === "LEAVE" || leaveStatuses.has(status)) totals.leave++;
    if (status === "PRESENT" && record?.lateMinutes > 0) {
      totals.late++;
      totals.lateMinutes += Number(record.lateMinutes);
    }
    totals.workedMinutes += Number(record?.workedMinutes) || 0;
    totals.undertime += Number(record?.undertimeMinutes) || 0;
    totals.overtime += Number(record?.overtimeHours) || 0;
    daily.push([date, status.toLowerCase().replaceAll("_", " "), number.format(record?.lateMinutes || 0),
      number.format(record?.undertimeMinutes || 0), number.format(record?.overtimeHours || 0),
      number.format((record?.workedMinutes || 0) / 60)]);
  }
  const tracked = totals.present + totals.absent;
  return {
    ...totals, attendanceRate: tracked ? totals.present / tracked * 100 : null,
    punctualityRate: totals.present ? (totals.present - totals.late) / totals.present * 100 : null,
    averageLateMinutes: totals.late ? totals.lateMinutes / totals.late : null, daily
  };
}

export function employeeSample(person, from, to) {
  const attendance = [];
  const leaves = [];
  for (const date of dateRange(from, to)) {
    const day = new Date(date + "T00:00:00Z").getUTCDay();
    if (day === 0 || day === 6) continue;
    const seed = sampleSeed(date, person);
    if (seed % 9 === 0) leaves.push({from: date, to: date});
    else {
      const absent = seed % 13 === 0;
      const lateMinutes = !absent && seed % 5 === 0 ? 12 : 0;
      const undertimeMinutes = !absent && seed % 8 === 0 ? 20 : 0;
      const overtimeHours = !absent && seed % 4 === 0 ? 1.5 : 0;
      attendance.push({date, status: absent ? "ABSENT" : "PRESENT", lateMinutes, undertimeMinutes, overtimeHours,
        workedMinutes: absent ? 0 : 480 - lateMinutes - undertimeMinutes + overtimeHours * 60});
    }
  }
  const totals = attendanceMetrics(attendance, leaves, from, to);
  return {
    metrics: [
      ["Attendance rate", totals.attendanceRate === null ? "\u2014" : number.format(totals.attendanceRate) + "%"],
      ["Days present", totals.present], ["Days absent", totals.absent], ["Late arrivals", totals.late],
      ["Undertime (min)", totals.undertime], ["Overtime (hours)", totals.overtime], ["Leave days", totals.leave],
      ["Punctuality rate", formatRate(totals.punctualityRate)], ["Worked hours", number.format(totals.workedMinutes / 60)],
      ["Avg. minutes late", totals.averageLateMinutes === null ? "\u2014" : number.format(totals.averageLateMinutes)]
    ],
    headers: ["Date", "Attendance", "Late (min)", "Undertime (min)", "Overtime (hours)", "Worked hours"],
    rows: totals.daily,
    ranking: {attendance: totals.attendanceRate, punctuality: totals.punctualityRate,
      present: totals.present, late: totals.late, averageLate: totals.averageLateMinutes},
    chart: {
      categories: attendanceCategories,
      counts: {onTime: totals.present - totals.late, late: totals.late, absent: totals.absent, leave: totals.leave},
      heading: "Attendance breakdown", rate: totals.attendanceRate, rateLabel: "Attendance rate",
      note: "Sample attendance records for the selected period.",
      formula: "Attendance rate is present days divided by recorded present and absent days. Punctuality uses days present."
    },
    note: "Attendance rate uses recorded present and absent days. Approved leave is counted separately."
  };
}

const attendanceCategories = [
  ["onTime", "Present on time", "#168373"], ["late", "Present but late", "#d69a25"],
  ["absent", "Absent", "#b6424d"], ["leave", "Leave", "#5464ad"]
];

const formatRate = rate => rate === null ? "\u2014" : number.format(rate) + "%";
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
  const delivery = sampleDelivery(person, from, to);
  return {
    metrics: [
      ["Recorded completed tasks", totals.completed], ["Days with completed tasks", rows.length],
      ["Tasks per active day", rows.length ? number.format(totals.completed / rows.length) : "\u2014"],
      ["Driver-confirmed tasks", totals.confirmed], ["Payroll-approved tasks", totals.approved],
      ["Open discrepancies", totals.discrepancies]
    ],
    headers: ["Date", "Recorded", "Driver confirmed", "Payroll approved", "Discrepancy"],
    rows,
    ranking: {efficiency: deliveryEfficiency(delivery), completed: totals.completed,
      assigned: Object.values(delivery).reduce((total, count) => total + count, 0),
      onTime: delivery.onTime, late: delivery.late, overdue: delivery.overdue},
    chart: {
      categories: deliveryCategories, counts: delivery, heading: "Three-day delivery target",
      rate: deliveryEfficiency(delivery), rateLabel: "Delivery efficiency",
      note: number.format(Object.values(delivery).reduce((total, count) => total + count, 0)) +
        " sample tickets assigned in this period, as of " + to + ". The 72-hour clock starts at assignment.",
      formula: "Efficiency is the share of completed or overdue tickets delivered within 72 hours. Open tickets still within target are excluded."
    },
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

function renderKpiChart(field, {counts, categories, heading, rate, rateLabel, note, formula}) {
  const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
  field("kpiChart").hidden = false;
  field("kpiChartHeading").textContent = heading;
  field("kpiChartNote").textContent = note;
  field("kpiChartFormula").textContent = formula;
  field("kpiChartRate").textContent = formatRate(rate);
  field("kpiChartRateLabel").textContent = rateLabel;
  const ring = field("kpiChartRing");
  ring.removeAttribute("aria-hidden");
  ring.setAttribute("role", "img");
  ring.setAttribute("aria-label", rateLabel + ": " + (rate === null ? "unavailable" : formatRate(rate)));
  const list = field("kpiChartLegend");
  list.replaceChildren();
  const segments = [];
  let position = 0;
  for (const [key, label, color] of categories) {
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
  ring.style.background = segments.length ? "conic-gradient(" + segments.join(", ") + ")" : "#e5ebf1";
}

const rankingMetrics = {
  employee: [["punctuality", "Punctuality rate"], ["attendance", "Attendance rate"]],
  driver: [["efficiency", "Delivery efficiency"], ["completed", "Completed tasks"]]
};

export function rankSamples(type, metric, from, to) {
  const sample = type === "driver" ? driverSample : employeeSample;
  const rows = samplePeople[type].map((person, index) => ({
    ...person, ...sample(index, from, to).ranking
  }));
  rows.sort((a, b) => (b[metric] ?? -Infinity) - (a[metric] ?? -Infinity) || a.name.localeCompare(b.name));
  let rank = 0;
  return rows.map((row, index) => {
    const value = row[metric];
    if (index === 0 || value !== rows[index - 1][metric]) rank = index + 1;
    return {...row, rank: value == null ? null : rank};
  });
}

function renderRankings(field, type, metric, from, to) {
  const driver = type === "driver";
  const head = field("kpiRankingHead");
  const body = field("kpiRankingBody");
  head.replaceChildren();
  body.replaceChildren();
  field("kpiRankingHeading").textContent = driver ? "Driver rankings" : "Attendance and punctuality rankings";
  field("kpiRankingNote").textContent = "Ranked by " + rankingMetrics[type].find(([id]) => id === metric)[1].toLowerCase() +
    ". Equal values share a rank.";
  addCells(head.insertRow(), driver
    ? ["Rank", "Driver", "Delivery efficiency", "Assigned", "On time", "Completed late", "Overdue", "Completed tasks"]
    : ["Rank", "Employee", "Punctuality rate", "Attendance rate", "Days present", "Late arrivals", "Avg. minutes late"], true);
  for (const row of rankSamples(type, metric, from, to)) {
    const values = driver
      ? [formatRate(row.efficiency), row.assigned, row.onTime, row.late, row.overdue, row.completed]
      : [formatRate(row.punctuality), formatRate(row.attendance), row.present, row.late, row.averageLate ?? "\u2014"];
    addCells(body.insertRow(), [row.rank ?? "\u2014", row.name + " (" + row.id + ")",
      ...values.map(value => typeof value === "number" ? number.format(value) : value)]);
  }
  field("kpiRankings").hidden = false;
}

function initDashboardKpis() {
  const field = id => document.getElementById(id);
  const type = field("kpiType");
  const person = field("kpiPerson");
  const currentMonth = new Intl.DateTimeFormat("sv-SE", {year: "numeric", month: "2-digit", timeZone: "Asia/Manila"}).format(new Date());
  const month = currentMonth.slice(0, 7);
  const reference = Number(month.slice(5));
  field("kpiMonth").value = month;
  field("kpiYear").value = month.slice(0, 4);
  field("kpiQuarter").value = String(Math.floor((reference - 1) / 3) * 3 + 1).padStart(2, "0");
  field("kpiHalfYear").value = reference <= 6 ? "01" : "07";

  function updatePeriodFields() {
    const period = field("kpiPeriod").value;
    const useYear = ["quarter", "semiannual", "annual"].includes(period);
    for (const [id, enabled] of [
      ["kpiMonth", !useYear], ["kpiYear", useYear],
      ["kpiQuarter", period === "quarter"], ["kpiHalfYear", period === "semiannual"]
    ]) {
      field(id + "Field").hidden = !enabled;
      field(id).disabled = !enabled;
    }
    reset();
  }

  function selectedMonth(period) {
    if (!["quarter", "semiannual", "annual"].includes(period)) return field("kpiMonth").value;
    const start = period === "quarter" ? field("kpiQuarter").value :
      period === "semiannual" ? field("kpiHalfYear").value : "01";
    return field("kpiYear").value + "-" + start;
  }
  function reset(message = "") {
    field("kpiStatus").textContent = message;
    field("kpiRankings").hidden = true;
    field("kpiMetrics").hidden = true;
    field("kpiDaily").hidden = true;
    field("kpiChart").hidden = true;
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
    field("kpiRankMetric").replaceChildren(...rankingMetrics[type.value].map(([id, label]) => new Option(label, id)));
  }

  field("kpiForm").addEventListener("submit", event => {
    event.preventDefault();
    reset();
    const sample = samplePeople[type.value].findIndex(row => row.id === person.value);
    const rankings = field("kpiMode").value === "rankings";
    if (!rankings && sample < 0) return;
    const period = field("kpiPeriod").value;
    try {
      const {from, to} = reportingPeriod(selectedMonth(period), period);
      if (rankings) {
        renderRankings(field, type.value, field("kpiRankMetric").value, from, to);
        field("kpiStatus").textContent = from + " to " + to + ". Sample rankings.";
        return;
      }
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
      renderKpiChart(field, data.chart);
      field("kpiTotalsEmpty").hidden = true;
      field("kpiDaily").hidden = data.rows.length === 0;
      field("kpiDailyEmpty").hidden = data.rows.length > 0;
      field("kpiDailyEmpty").textContent = "No daily records in this period.";
    } catch (error) {
      reset(error.message);
    }
  });

  function updateMode() {
    const rankings = field("kpiMode").value === "rankings";
    field("kpiPersonField").hidden = rankings;
    person.disabled = rankings;
    field("kpiRankMetricField").hidden = !rankings;
    field("kpiRankMetric").disabled = !rankings;
    field("kpiIndividualResults").hidden = rankings;
    field("kpiLoad").textContent = rankings ? "View rankings" : "View KPIs";
    reset();
  }

  type.addEventListener("change", chooseType);
  field("kpiMode").addEventListener("change", updateMode);
  field("kpiRankMetric").addEventListener("change", () => reset());
  updateMode();
  field("kpiPeriod").addEventListener("change", updatePeriodFields);
  for (const id of ["kpiPerson", "kpiMonth", "kpiYear", "kpiQuarter", "kpiHalfYear"]) {
    field(id).addEventListener("change", () => reset());
  }
  updatePeriodFields();
  chooseType();
}

if (typeof document !== "undefined") initDashboardKpis();
