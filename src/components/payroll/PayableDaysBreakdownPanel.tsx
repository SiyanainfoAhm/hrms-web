import type { PayableDayDetail, PayableDaysBreakdown } from "@/lib/payrollPayableDays";

function formatGrossHours(hours: number | null): string {
  if (hours == null) return "—";
  const seconds = Math.floor(hours * 3600 + 0.000001);
  return [Math.floor(seconds / 3600), Math.floor((seconds % 3600) / 60), seconds % 60]
    .map((value) => String(value).padStart(2, "0"))
    .join(":");
}

function dayReason(day: PayableDayDetail): string {
  if (day.kind === "weekend") return "Paid weekend";
  if (day.kind === "holiday") return "Paid holiday";
  if (day.kind === "office_leave") return "Office leave (present)";
  if (day.paidLeaveDays + day.unpaidLeaveDays >= 1) return "Approved leave";
  if (day.attendanceCredit === 1) return "Full-day attendance";
  if (day.attendanceCredit === 0.5) return "Half-day attendance (under 9h)";
  if (day.paidLeaveDays + day.unpaidLeaveDays > 0) return "Leave + missing attendance";
  return "No qualifying attendance";
}

export function PayableDaysBreakdownPanel({
  breakdown: bd,
  fullMonthOverride,
  live,
}: {
  breakdown: Partial<PayableDaysBreakdown>;
  fullMonthOverride?: boolean;
  live?: boolean;
}) {
  if (fullMonthOverride) {
    return <p>Full month override: {bd.payableDays} payable days. Attendance and leave are bypassed.</p>;
  }
  const halfDays = bd.days?.filter((day) => day.kind === "working_day" && day.attendanceCredit === 0.5).length;
  return (
    <div className="space-y-2">
      {live ? <p className="font-medium">Current calculation (saved payroll remains unchanged until recalculation).</p> : null}
      <p>
        Calendar {bd.calendarDays} · Working {bd.workingDays} · Present credit {bd.presentDays} · Paid leave {bd.paidLeaveDays}
        {" · "}Unpaid/LOP {bd.unpaidLeaveDays} · Uncovered absence {bd.absentDays} · Payable {bd.payableDays}
        {typeof bd.weekendDays === "number" ? ` · Weekends ${bd.weekendDays}` : ""}
        {typeof bd.holidayDays === "number" ? ` · Holidays ${bd.holidayDays}` : ""}
        {halfDays != null ? ` · Half-day attendance dates ${halfDays}` : ""}
      </p>
      <p>
        Gross hours use punch-in to punch-out, before break and idle deductions: 9h or more = 1 day;
        greater than 0h and under 9h = 0.5 day; no completed attendance = 0 attendance credit.
        Weekends, applicable paid holidays and approved paid leave remain payable. Office leave counts as present.
        Uncovered absence includes the unpaid half of a short day unless approved leave covers it.
      </p>
      <p>Payable days = calendar days − unpaid leave − uncovered absence. Dates are limited to the employment period and payroll run date.</p>
      {bd.days?.length ? (
        <div className="max-h-80 overflow-auto rounded border border-slate-200">
          <table className="w-full text-left text-[11px]">
            <thead className="sticky top-0 bg-slate-100 text-slate-800">
              <tr>
                {["Date", "Basis", "Gross (HH:MM:SS)", "Attendance credit", "Paid leave", "Unpaid leave", "Uncovered absence", "Payable"].map((label) => (
                  <th key={label} scope="col" className="px-2 py-1">{label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {bd.days.map((day) => (
                <tr key={day.date} className={day.kind === "working_day" && day.attendanceCredit === 0.5 ? "border-t border-slate-200 bg-amber-50" : "border-t border-slate-200"}>
                  <td className="whitespace-nowrap px-2 py-1">{day.date}</td>
                  <td className="px-2 py-1">{dayReason(day)}</td>
                  <td className="px-2 py-1 tabular-nums">{formatGrossHours(day.grossHours)}</td>
                  <td className="px-2 py-1">{day.attendanceCredit}</td>
                  <td className="px-2 py-1">{day.paidLeaveDays}</td>
                  <td className="px-2 py-1">{day.unpaidLeaveDays}</td>
                  <td className="px-2 py-1">{day.absentDays}</td>
                  <td className="px-2 py-1 font-medium">{day.payableDays}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p>Daily detail is available in a fresh preview or recalculation.</p>}
    </div>
  );
}
