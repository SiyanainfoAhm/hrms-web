"use client";

import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { useHrmsSession } from "@/hooks/useHrmsSession";
import { FormEvent, useEffect, useMemo, useState } from "react";
import { PaginationBar } from "@/components/common/PaginationBar";
import { DatePickerField } from "@/components/ui/DatePickerField";
import { useResponsivePageSize } from "@/hooks/useResponsivePageSize";
import { fmtDmy } from "@/lib/dateFormat";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { validateIsoDateRequired, validatePositiveNumber, validateRequired } from "@/lib/validationMaster";
import { computeLeaveBookingSummary, type HolidayRow, type ExistingLeaveRow } from "@/lib/leaveBookingDays";
import { istTodayYmd } from "@/lib/istCalendar";

function payrollHintFromClaimDate(claimDate: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(claimDate)) return null;
  const [y, m] = claimDate.split("-").map((x) => parseInt(x, 10));
  if (!y || !m || m < 1 || m > 12) return null;
  const label = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1];
  return `${label} ${y}`;
}

/** Prefer calendar month/year from claim_date so the table matches the expense date. */
function payrollPeriodLabel(claimDate: string | null | undefined, payrollYear: number | null | undefined, payrollMonth: number | null | undefined) {
  const raw = claimDate != null ? String(claimDate).slice(0, 10) : "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const [y, m] = raw.split("-").map((x) => parseInt(x, 10));
    if (y && m >= 1 && m <= 12) {
      const label = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1];
      return `${label} ${y}`;
    }
  }
  const m = payrollMonth ?? 1;
  const label = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1];
  return `${label} ${payrollYear ?? "—"}`;
}
import { useToast } from "@/components/common/ToastProvider";

const REIMB_MAX_BYTES = 8 * 1024 * 1024;

export function ApprovalsContent() {
  const { role, id: sessionUserId } = useHrmsSession();
  const { showToast } = useToast();
  const params = useSearchParams();
  const tab = params.get("tab") || "leave";

  const canApprove = useMemo(
    () => role === "super_admin" || role === "admin" || role === "hr",
    [role]
  );
  const isSuperAdmin = role === "super_admin";

  const [types, setTypes] = useState<{ id: string; name: string }[]>([]);
  const [typeRows, setTypeRows] = useState<any[]>([]);
  const [requests, setRequests] = useState<
    {
      id: string;
      leaveTypeId: string;
      leaveTypeName: string;
      employeeUserId?: string | null;
      employeeName?: string | null;
      employeeEmail?: string | null;
      startDate: string;
      endDate: string;
      totalDays: any;
      reason: string | null;
      status: string;
      createdAt: string;
    }[]
  >([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [leaveTypeId, setLeaveTypeId] = useState("");
  const [selectedEmployeeId, setSelectedEmployeeId] = useState("");
  const [currentEmployees, setCurrentEmployees] = useState<
    { id: string; name: string | null; email: string; divisionId: string | null }[]
  >([]);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  /** Single calendar day (non–Half-Leave type): user can request 0.5 instead of 1. */
  const [singleDayHalfDay, setSingleDayHalfDay] = useState(false);
  const [reason, setReason] = useState("");
  const [leaveFile, setLeaveFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null);
  const [rejectDialog, setRejectDialog] = useState<null | { id: string; reason: string }>(null);
  const [leaveDialogOpen, setLeaveDialogOpen] = useState(false);
  const [balancePreview, setBalancePreview] = useState<{ paidDays: number; unpaidDays: number } | null>(null);
  const [leaveHolidays, setLeaveHolidays] = useState<HolidayRow[]>([]);
  const [leaveOverlapState, setLeaveOverlapState] = useState<{
    rows: ExistingLeaveRow[];
    employeeDivisionId: string | null;
  }>({ rows: [], employeeDivisionId: null });

  const [manageTypesOpen, setManageTypesOpen] = useState(false);
  const [newTypeName, setNewTypeName] = useState("");
  const [newTypeIsPaid, setNewTypeIsPaid] = useState(true);
  const [newShowToEmployee, setNewShowToEmployee] = useState(true);
  const [newAccrualMethod, setNewAccrualMethod] = useState<"monthly" | "annual" | "none">("monthly");
  const [newMonthlyRate, setNewMonthlyRate] = useState("1");
  const [newAnnualQuota, setNewAnnualQuota] = useState("12");
  const [newProrateOnJoin, setNewProrateOnJoin] = useState(true);
  const [newPayslipSlot, setNewPayslipSlot] = useState("");
  const [creatingType, setCreatingType] = useState(false);

  const [editPolicyFor, setEditPolicyFor] = useState<null | { leaveTypeId: string; name: string }>(null);
  const [editTypeName, setEditTypeName] = useState("");
  const [editPayslipSlot, setEditPayslipSlot] = useState("");
  const [editAccrualMethod, setEditAccrualMethod] = useState<"monthly" | "annual" | "none">("monthly");
  const [editMonthlyRate, setEditMonthlyRate] = useState("1");
  const [editAnnualQuota, setEditAnnualQuota] = useState("12");
  const [editProrateOnJoin, setEditProrateOnJoin] = useState(true);
  const [editEffectiveFrom, setEditEffectiveFrom] = useState("");
  const [editEffectiveTo, setEditEffectiveTo] = useState("");
  const [editRequestEnabled, setEditRequestEnabled] = useState(true);
  const [editShowToEmployee, setEditShowToEmployee] = useState(true);
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [policyHistoryFor, setPolicyHistoryFor] = useState<null | { leaveTypeId: string; name: string }>(null);
  const [policyHistoryRows, setPolicyHistoryRows] = useState<any[]>([]);
  const [policyHistoryLoading, setPolicyHistoryLoading] = useState(false);

  const [deleteTypeFor, setDeleteTypeFor] = useState<null | { leaveTypeId: string; name: string }>(null);
  const [deletingType, setDeletingType] = useState(false);

  const [adjustDialogOpen, setAdjustDialogOpen] = useState(false);
  const [adjustEmployeeId, setAdjustEmployeeId] = useState("");
  const [adjustLeaveTypeId, setAdjustLeaveTypeId] = useState("");
  const [adjustDays, setAdjustDays] = useState("");
  const [adjustReason, setAdjustReason] = useState("");
  const [adjustEffectiveFrom, setAdjustEffectiveFrom] = useState(() => istTodayYmd());
  const [adjustEmployees, setAdjustEmployees] = useState<{ id: string; name: string | null; email: string }[]>([]);
  const [adjustBalances, setAdjustBalances] = useState<
    { leaveTypeId: string; leaveTypeName: string; payslipSlot: string | null; remaining: number | null }[]
  >([]);
  const [adjustBalancesLoading, setAdjustBalancesLoading] = useState(false);
  const [adjustSaving, setAdjustSaving] = useState(false);

  const [reimbClaims, setReimbClaims] = useState<any[]>([]);
  const [reimbLoading, setReimbLoading] = useState(false);
  const [reimbEmployeeUserId, setReimbEmployeeUserId] = useState("");
  const [reimbEmployees, setReimbEmployees] = useState<{ id: string; name: string | null; email: string }[]>([]);
  const [reimbCat, setReimbCat] = useState("");
  const [reimbAmount, setReimbAmount] = useState("");
  const [reimbClaimDate, setReimbClaimDate] = useState("");
  const [reimbDesc, setReimbDesc] = useState("");
  const [reimbFile, setReimbFile] = useState<File | null>(null);
  const [reimbSubmitting, setReimbSubmitting] = useState(false);
  const [reimbActionId, setReimbActionId] = useState<string | null>(null);
  const [reimbRejectDialog, setReimbRejectDialog] = useState<null | { id: string; reason: string }>(null);
  const [reimbDialogOpen, setReimbDialogOpen] = useState(false);
  const [leaveTouched, setLeaveTouched] = useState<Record<string, boolean>>({});
  const [leaveSubmitted, setLeaveSubmitted] = useState(false);
  const [leaveTypeTouched, setLeaveTypeTouched] = useState<Record<string, boolean>>({});
  const [leaveTypeSubmitted, setLeaveTypeSubmitted] = useState(false);
  const [reimbTouched, setReimbTouched] = useState<Record<string, boolean>>({});
  const [reimbSubmitted, setReimbSubmitted] = useState(false);

  const listPageSize = useResponsivePageSize();
  const [leaveListPage, setLeaveListPage] = useState(1);
  const [reimbListPage, setReimbListPage] = useState(1);
  const [leaveRequestsTotal, setLeaveRequestsTotal] = useState(0);
  const [reimbClaimsTotal, setReimbClaimsTotal] = useState(0);

  function diffDaysInclusive(start: string, end: string): number {
    if (!start || !end) return 0;
    const s = new Date(start + "T00:00:00Z").getTime();
    const e = new Date(end + "T00:00:00Z").getTime();
    if (Number.isNaN(s) || Number.isNaN(e) || e < s) return 0;
    return Math.floor((e - s) / (24 * 60 * 60 * 1000)) + 1;
  }

  function fmtDays(n: number): string {
    if (!Number.isFinite(n)) return "0";
    const rounded = Math.round(n * 2) / 2; // show in 0.5 steps
    return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  }

  const selectedLeaveType = typeRows.find((t: any) => t.id === leaveTypeId);
  const calendarSpanDays = diffDaysInclusive(startDate, endDate);
  const isHalfLeave = String(selectedLeaveType?.code ?? "").toUpperCase() === "HL";
  const isOfficeLeave = String(selectedLeaveType?.code ?? "").toUpperCase() === "OL";
  const isSingleCalendarDay = Boolean(startDate && endDate && startDate === endDate && calendarSpanDays === 1);
  const singleDayHalfDayEligible = Boolean(
    selectedLeaveType && isSingleCalendarDay && !isHalfLeave && !isOfficeLeave,
  );

  const leaveBookingSummary = useMemo(() => {
    if (!startDate || !endDate) {
      return {
        calendarSpanDays: 0,
        weekendDaysExcluded: 0,
        holidayDaysExcluded: 0,
        workingDaysInRange: 0,
        chargeableDays: 0,
        overlapError: null as string | null,
      };
    }
    const codeUpper = String(selectedLeaveType?.code ?? "").toUpperCase();
    return computeLeaveBookingSummary({
      startYmd: startDate,
      endYmd: endDate,
      holidays: leaveHolidays,
      employeeDivisionId: leaveOverlapState.employeeDivisionId,
      existingLeaves: leaveOverlapState.rows,
      leaveTypeCodeUpper: codeUpper,
      isHalfDay: Boolean(singleDayHalfDayEligible && singleDayHalfDay && codeUpper !== "HL"),
    });
  }, [
    startDate,
    endDate,
    leaveHolidays,
    leaveOverlapState,
    selectedLeaveType,
    singleDayHalfDayEligible,
    singleDayHalfDay,
  ]);

  const totalDays = leaveBookingSummary.chargeableDays;
  const reimbPayrollHint = useMemo(() => payrollHintFromClaimDate(reimbClaimDate), [reimbClaimDate]);

  function markTouched(setter: (fn: any) => void, key: string) {
    setter((t: Record<string, boolean>) => (t[key] ? t : { ...t, [key]: true }));
  }

  const leaveErrors = useMemo(() => {
    const errs: Record<string, string | null> = {};
    if (canApprove) errs.employee = validateRequired(selectedEmployeeId, "Employee");
    errs.type = validateRequired(leaveTypeId, "Type");
    errs.startDate = validateIsoDateRequired(startDate, "Start date");
    errs.endDate = validateIsoDateRequired(endDate, "End date");
    if (!errs.startDate && !errs.endDate && startDate && endDate && endDate < startDate) {
      errs.endDate = "End date must be on/after start date";
    }
    if (!errs.startDate && !errs.endDate && calendarSpanDays <= 0) {
      errs.endDate = "Select valid dates";
    }
    if (!errs.employee && !errs.type && !errs.startDate && !errs.endDate && startDate && endDate && (canApprove ? selectedEmployeeId : true)) {
      if (isOfficeLeave && !leaveFile) {
        errs.attachment = "Attachment is required for Office Leave (PDF or image, max 8 MB)";
      } else if (isOfficeLeave && leaveFile && leaveFile.size > REIMB_MAX_BYTES) {
        errs.attachment = "Attachment must be 8 MB or smaller";
      }
      if (leaveBookingSummary.overlapError) errs.booking = leaveBookingSummary.overlapError;
      else if (leaveBookingSummary.calendarSpanDays > 0 && leaveBookingSummary.workingDaysInRange <= 0) {
        errs.booking = "No chargeable leave days in this range (weekends and holidays are excluded).";
      } else if (singleDayHalfDayEligible && singleDayHalfDay && leaveBookingSummary.workingDaysInRange !== 1) {
        errs.booking = "Half day is only available on a single working day (not on a weekend or holiday).";
      }
    }
    return errs;
  }, [
    canApprove,
    selectedEmployeeId,
    leaveTypeId,
    startDate,
    endDate,
    calendarSpanDays,
    leaveBookingSummary,
    singleDayHalfDayEligible,
    singleDayHalfDay,
    isOfficeLeave,
    leaveFile,
  ]);

  const leaveHasErrors = useMemo(() => Object.values(leaveErrors).some(Boolean), [leaveErrors]);

  const leaveTypeErrors = useMemo(() => {
    const errs: Record<string, string | null> = {};
    errs.name = validateRequired(newTypeName, "Name");
    if (newAccrualMethod === "monthly") errs.monthly = validatePositiveNumber(newMonthlyRate, "Monthly accrual rate");
    if (newAccrualMethod !== "none") errs.annual = validatePositiveNumber(newAnnualQuota, "Annual quota");
    return errs;
  }, [newTypeName, newAccrualMethod, newMonthlyRate, newAnnualQuota]);

  const leaveTypeHasErrors = useMemo(() => Object.values(leaveTypeErrors).some(Boolean), [leaveTypeErrors]);

  const reimbErrors = useMemo(() => {
    const errs: Record<string, string | null> = {};
    if (canApprove) errs.employee = validateRequired(reimbEmployeeUserId, "Employee");
    errs.category = validateRequired(reimbCat, "Category");
    errs.amount = validatePositiveNumber(reimbAmount, "Amount");
    errs.claimDate = validateIsoDateRequired(reimbClaimDate, "Expense / claim date");
    errs.description = validateRequired(reimbDesc, "Description");
    if (!reimbFile) errs.attachment = "Attachment is required (PDF or image, max 8 MB)";
    else if (reimbFile.size <= 0) errs.attachment = "Choose a valid attachment file";
    else if (reimbFile.size > REIMB_MAX_BYTES) errs.attachment = "Attachment must be 8 MB or smaller";
    return errs;
  }, [canApprove, reimbEmployeeUserId, reimbCat, reimbAmount, reimbClaimDate, reimbDesc, reimbFile]);

  const reimbHasErrors = useMemo(() => Object.values(reimbErrors).some(Boolean), [reimbErrors]);

  useEffect(() => {
    if (tab !== "leave") return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({
          page: String(leaveListPage),
          pageSize: String(listPageSize),
        });
        const [typesRes, reqRes] = await Promise.all([
          fetch("/api/leave/types"),
          fetch(`/api/leave/requests?${params}`),
        ]);
        const typesData = await typesRes.json();
        const reqData = await reqRes.json();
        if (!typesRes.ok) throw new Error(typesData?.error || "Failed to load leave types");
        if (!reqRes.ok) throw new Error(reqData?.error || "Failed to load leave requests");
        if (cancelled) return;
        setTypeRows(typesData.types || []);
        setTypes((typesData.types || []).map((t: any) => ({ id: t.id, name: t.name })));
        setRequests(reqData.requests || []);
        setLeaveRequestsTotal(typeof reqData.total === "number" ? reqData.total : (reqData.requests?.length ?? 0));
        if (!leaveTypeId && (typesData.types || []).length) setLeaveTypeId(typesData.types[0].id);
      } catch (e: any) {
        if (!cancelled) setError(e?.message || "Failed to load leave data");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, leaveListPage, listPageSize]);

  useEffect(() => {
    if (tab !== "reimbursement") return;
    let cancelled = false;
    (async () => {
      setReimbLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({
          page: String(reimbListPage),
          pageSize: String(listPageSize),
        });
        const res = await fetch(`/api/reimbursements?${params}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || "Failed to load reimbursement claims");
        if (cancelled) return;
        setReimbClaims(data.claims || []);
        setReimbClaimsTotal(typeof data.total === "number" ? data.total : (data.claims?.length ?? 0));
      } catch (e: any) {
        if (!cancelled) setError(e?.message || "Failed to load reimbursements");
      } finally {
        if (!cancelled) setReimbLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [tab, reimbListPage, listPageSize]);

  useEffect(() => {
    if (!reimbDialogOpen || !canApprove) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/employees");
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || "Failed to load employees");
        if (cancelled) return;
        const current = (data.employees || []).filter((e: any) => e.employmentStatus === "current");
        const mapped = current
          .map((e: any) => ({
            id: e.id ?? null,
            name: e.name ?? null,
            email: e.email,
          }))
          .filter((e: any) => e.id);
        setReimbEmployees(mapped);
        if (!reimbEmployeeUserId && mapped.length) setReimbEmployeeUserId(mapped[0].id);
      } catch {
        if (!cancelled) setReimbEmployees([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [reimbDialogOpen, canApprove, reimbEmployeeUserId]);

  useEffect(() => {
    if (!leaveDialogOpen || !canApprove) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/employees");
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || "Failed to load employees");
        if (cancelled) return;
        const current = (data.employees || []).filter((e: any) => e.employmentStatus === "current");
        setCurrentEmployees(
          current.map((e: any) => ({
            id: e.id,
            name: e.name,
            email: e.email,
            divisionId: e.divisionId ?? null,
          })),
        );
        if (!selectedEmployeeId && current.length) setSelectedEmployeeId(current[0].id);
      } catch {
        if (!cancelled) setCurrentEmployees([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [leaveDialogOpen, canApprove, selectedEmployeeId]);

  useEffect(() => {
    if (!leaveDialogOpen || totalDays <= 0) {
      setBalancePreview(null);
      return;
    }
    if (canApprove && !selectedEmployeeId) {
      setBalancePreview(null);
      return;
    }
    const userId = canApprove ? selectedEmployeeId : undefined;
    let cancelled = false;
    (async () => {
      try {
        const params = new URLSearchParams();
        if (leaveTypeId) params.set("leaveTypeId", leaveTypeId);
        if (startDate) params.set("asOf", startDate);
        if (userId) params.set("userId", userId);
        const res = await fetch(`/api/leave/balance?${params.toString()}`);
        const data = await res.json();
        if (!res.ok || cancelled) return;
        const bal = Array.isArray(data.balances) ? data.balances[0] : null;
        if (!selectedLeaveType) {
          setBalancePreview(null);
          return;
        }
        if (selectedLeaveType.is_paid === false) {
          setBalancePreview({ paidDays: 0, unpaidDays: totalDays });
          return;
        }
        const remaining = bal?.remaining;
        const paid = remaining == null ? totalDays : Math.min(totalDays, Math.max(0, remaining));
        const unpaid = totalDays - paid;
        setBalancePreview({ paidDays: paid, unpaidDays: unpaid });
      } catch {
        if (!cancelled) setBalancePreview(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [leaveDialogOpen, totalDays, leaveTypeId, startDate, selectedEmployeeId, canApprove, selectedLeaveType]);

  useEffect(() => {
    if (!leaveDialogOpen) {
      setLeaveHolidays([]);
      setLeaveOverlapState({ rows: [], employeeDivisionId: null });
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const hRes = await fetch("/api/holidays");
        const hData = await hRes.json();
        if (!hRes.ok || cancelled) return;
        setLeaveHolidays(hData.holidays || []);
      } catch {
        if (!cancelled) setLeaveHolidays([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [leaveDialogOpen]);

  useEffect(() => {
    if (!leaveDialogOpen) return;
    const uid = canApprove ? selectedEmployeeId : sessionUserId;
    if (!uid) {
      setLeaveOverlapState({ rows: [], employeeDivisionId: null });
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/leave/requests?overlapFor=${encodeURIComponent(uid)}`);
        const data = await res.json();
        if (!res.ok || cancelled) return;
        setLeaveOverlapState({
          rows: (data.requests || []) as ExistingLeaveRow[],
          employeeDivisionId: typeof data.employeeDivisionId === "string" ? data.employeeDivisionId : null,
        });
      } catch {
        if (!cancelled) setLeaveOverlapState({ rows: [], employeeDivisionId: null });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [leaveDialogOpen, canApprove, selectedEmployeeId, sessionUserId]);

  useEffect(() => {
    if (!adjustDialogOpen || !canApprove) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/employees");
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || "Failed to load employees");
        if (cancelled) return;
        const current = (data.employees || []).filter((e: any) => e.employmentStatus === "current");
        const mapped = current
          .map((e: any) => ({
            id: e.id,
            name: e.name ?? null,
            email: e.email,
          }))
          .filter((e: any) => e.id);
        setAdjustEmployees(mapped);
        if (!adjustEmployeeId && mapped.length) setAdjustEmployeeId(mapped[0].id);
      } catch {
        if (!cancelled) setAdjustEmployees([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [adjustDialogOpen, canApprove, adjustEmployeeId]);

  useEffect(() => {
    if (!adjustDialogOpen || !adjustEmployeeId) {
      setAdjustBalances([]);
      return;
    }
    let cancelled = false;
    setAdjustBalancesLoading(true);
    (async () => {
      try {
        const params = new URLSearchParams({ userId: adjustEmployeeId });
        if (adjustEffectiveFrom) params.set("asOf", adjustEffectiveFrom);
        const res = await fetch(`/api/leave/balance?${params.toString()}`);
        const data = await res.json();
        if (cancelled) return;
        if (!res.ok) throw new Error(data?.error || "Failed to load balance");
        setAdjustBalances(
          (data.balances || []).map((b: any) => ({
            leaveTypeId: b.leaveTypeId,
            leaveTypeName: b.leaveTypeName,
            payslipSlot: b.payslipSlot ?? null,
            remaining: b.remaining,
          })),
        );
      } catch {
        if (!cancelled) setAdjustBalances([]);
      } finally {
        if (!cancelled) setAdjustBalancesLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [adjustDialogOpen, adjustEmployeeId, adjustEffectiveFrom]);

  useEffect(() => {
    if (!singleDayHalfDayEligible && singleDayHalfDay) setSingleDayHalfDay(false);
  }, [singleDayHalfDayEligible, singleDayHalfDay]);

  useEffect(() => {
    setLeaveListPage(1);
    setReimbListPage(1);
  }, [tab]);

  useEffect(() => {
    setLeaveListPage(1);
    setReimbListPage(1);
  }, [listPageSize]);

  useEffect(() => {
    const tp = Math.max(1, Math.ceil(leaveRequestsTotal / listPageSize));
    setLeaveListPage((p) => Math.min(p, tp));
  }, [leaveRequestsTotal, listPageSize]);

  useEffect(() => {
    const tp = Math.max(1, Math.ceil(reimbClaimsTotal / listPageSize));
    setReimbListPage((p) => Math.min(p, tp));
  }, [reimbClaimsTotal, listPageSize]);

  async function refreshLeaveData() {
    const params = new URLSearchParams({
      page: String(leaveListPage),
      pageSize: String(listPageSize),
    });
    const [typesRes, reqRes] = await Promise.all([
      fetch("/api/leave/types"),
      fetch(`/api/leave/requests?${params}`),
    ]);
    const typesData = await typesRes.json();
    const reqData = await reqRes.json();
    if (!typesRes.ok) throw new Error(typesData?.error || "Failed to load leave types");
    if (!reqRes.ok) throw new Error(reqData?.error || "Failed to load leave requests");
    setTypeRows(typesData.types || []);
    setTypes((typesData.types || []).map((t: any) => ({ id: t.id, name: t.name })));
    setRequests(reqData.requests || []);
    setLeaveRequestsTotal(typeof reqData.total === "number" ? reqData.total : (reqData.requests?.length ?? 0));
  }

  async function confirmDeleteLeaveType() {
    if (!deleteTypeFor) return;
    setDeletingType(true);
    try {
      const res = await fetch(`/api/leave/types?leaveTypeId=${encodeURIComponent(deleteTypeFor.leaveTypeId)}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((data as any)?.error || "Failed to delete leave type");
      await refreshLeaveData();
      showToast("success", "Leave type deleted");
      setDeleteTypeFor(null);
    } catch (e: any) {
      showToast("error", e?.message || "Failed to delete leave type");
    } finally {
      setDeletingType(false);
    }
  }

  async function submitLeave(e: FormEvent) {
    e.preventDefault();
    setLeaveSubmitted(true);
    setSubmitting(true);
    setError(null);
    if (leaveHasErrors) {
      setSubmitting(false);
      const msg =
        leaveErrors.employee ||
        leaveErrors.type ||
        leaveErrors.startDate ||
        leaveErrors.endDate ||
        leaveErrors.booking ||
        leaveErrors.attachment ||
        "Fix validation errors";
      setError(msg);
      showToast("error", msg);
      return;
    }
    try {
      let attachmentUrl: string | undefined;
      if (isOfficeLeave) {
        if (!leaveFile) throw new Error("Attachment is required for Office Leave");
        const fd = new FormData();
        fd.append("file", leaveFile);
        const upRes = await fetch("/api/leave/upload", { method: "POST", body: fd });
        const upData = await upRes.json();
        if (!upRes.ok) throw new Error(upData?.error || "Failed to upload attachment");
        attachmentUrl = String(upData.url || "");
        if (!attachmentUrl) throw new Error("Upload did not return a file URL");
      }

      const res = await fetch("/api/leave/requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
        leaveTypeId,
        startDate,
        endDate,
        reason: reason.trim() || undefined,
        ...(attachmentUrl ? { attachmentUrl } : {}),
        ...(singleDayHalfDayEligible && singleDayHalfDay ? { isHalfDay: true } : {}),
        ...(canApprove ? { employeeUserId: selectedEmployeeId } : {}),
      }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Failed to submit request");
      setLeaveListPage(1);
      const reqParams = new URLSearchParams({ page: "1", pageSize: String(listPageSize) });
      const reqRes = await fetch(`/api/leave/requests?${reqParams}`);
      const reqData = await reqRes.json();
      if (!reqRes.ok) throw new Error(reqData?.error || "Failed to refresh requests");
      setRequests(reqData.requests || []);
      setLeaveRequestsTotal(typeof reqData.total === "number" ? reqData.total : (reqData.requests?.length ?? 0));
      setStartDate("");
      setEndDate("");
      setSingleDayHalfDay(false);
      setReason("");
      setLeaveFile(null);
      setLeaveDialogOpen(false);
      showToast("success", canApprove ? "Leave added" : "Request submitted");
    } catch (e: any) {
      setError(e?.message || "Failed to submit request");
      showToast("error", e?.message || "Failed to submit request");
    } finally {
      setSubmitting(false);
    }
  }

  async function createLeaveTypeWithPolicy(e: FormEvent) {
    e.preventDefault();
    setLeaveTypeSubmitted(true);
    setCreatingType(true);
    setError(null);
    try {
      const name = newTypeName.trim();
      if (leaveTypeHasErrors) throw new Error(leaveTypeErrors.name || leaveTypeErrors.monthly || leaveTypeErrors.annual || "Fix validation errors");

      const typeRes = await fetch("/api/leave/types", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          isPaid: Boolean(newTypeIsPaid),
          code: name.toUpperCase().replace(/[^A-Z0-9]+/g, "_").slice(0, 16) || undefined,
          payslipSlot: newPayslipSlot || null,
        }),
      });
      const typeData = await typeRes.json();
      if (!typeRes.ok) throw new Error(typeData?.error || "Failed to create leave type");

      const leaveTypeId = typeData?.type?.id as string;
      if (!leaveTypeId) throw new Error("Leave type created but missing id");

      const policyRes = await fetch("/api/leave/policies", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          leaveTypeId,
          accrualMethod: newAccrualMethod,
          monthlyAccrualRate: newAccrualMethod === "monthly" ? Number(newMonthlyRate) : null,
          annualQuota: newAccrualMethod === "none" ? null : Number(newAnnualQuota),
          prorateOnJoin: Boolean(newProrateOnJoin),
          resetMonth: 1,
          resetDay: 1,
          effectiveFrom: "2000-01-01",
          requestEnabled: true,
          showToEmployee: newShowToEmployee,
        }),
      });
      const policyData = await policyRes.json();
      if (!policyRes.ok) throw new Error(policyData?.error || "Failed to save leave policy");

      await refreshLeaveData();
      setNewTypeName("");
      setNewTypeIsPaid(true);
      setNewShowToEmployee(true);
      setNewAccrualMethod("monthly");
      setNewMonthlyRate("1");
      setNewAnnualQuota("12");
      setNewProrateOnJoin(true);
      setNewPayslipSlot("");
      setManageTypesOpen(false);
      showToast("success", "Leave type created");
    } catch (e: any) {
      setError(e?.message || "Failed to create leave type");
      showToast("error", e?.message || "Failed to create leave type");
    } finally {
      setCreatingType(false);
    }
  }

  function currentPolicyForType(t: any): any | null {
    const list = Array.isArray(t?.HRMS_leave_policies)
      ? t.HRMS_leave_policies
      : t?.HRMS_leave_policies
        ? [t.HRMS_leave_policies]
        : [];
    if (!list.length) return null;
    const today = new Date().toISOString().slice(0, 10);
    const active = list.filter((p: any) => {
      const from = String(p.effective_from ?? "2000-01-01").slice(0, 10);
      const to = p.effective_to != null ? String(p.effective_to).slice(0, 10) : null;
      return from <= today && (to == null || to >= today);
    });
    const pool = active.length ? active : list;
    return [...pool].sort((a: any, b: any) =>
      String(b.effective_from ?? "").localeCompare(String(a.effective_from ?? "")),
    )[0];
  }

  function openEditPolicy(t: any) {
    const p = currentPolicyForType(t);
    setEditPolicyFor({ leaveTypeId: t.id, name: t.name });
    setEditTypeName(String(t.name ?? ""));
    const ps = t.payslip_slot != null && String(t.payslip_slot).trim() ? String(t.payslip_slot).trim().toUpperCase() : "";
    const normalized = ps === "EL" ? "PL" : ps;
    setEditPayslipSlot(["CL", "PL", "SL"].includes(normalized) ? normalized : "");
    setEditAccrualMethod((p?.accrual_method as any) || "monthly");
    setEditMonthlyRate(String(p?.monthly_accrual_rate ?? "1"));
    setEditAnnualQuota(String(p?.annual_quota ?? "12"));
    setEditProrateOnJoin(Boolean(p?.prorate_on_join ?? true));
    setEditEffectiveFrom(new Date().toISOString().slice(0, 10));
    setEditEffectiveTo("");
    setEditRequestEnabled(p?.request_enabled !== false);
    setEditShowToEmployee(p?.show_to_employee !== false);
  }

  async function openPolicyHistory(t: any) {
    setPolicyHistoryFor({ leaveTypeId: t.id, name: t.name });
    setPolicyHistoryLoading(true);
    setPolicyHistoryRows([]);
    try {
      const res = await fetch(
        `/api/leave/policies?leaveTypeId=${encodeURIComponent(t.id)}&history=1`,
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Failed to load policy history");
      setPolicyHistoryRows(data.policies ?? []);
    } catch (e: any) {
      showToast("error", e?.message || "Failed to load policy history");
      setPolicyHistoryFor(null);
    } finally {
      setPolicyHistoryLoading(false);
    }
  }

  async function savePolicy() {
    if (!editPolicyFor) return;
    setSavingPolicy(true);
    setError(null);
    try {
      const typeName = editTypeName.trim();
      if (!typeName) throw new Error("Display name is required");

      const typeRes = await fetch("/api/leave/types", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: editPolicyFor.leaveTypeId,
          name: typeName,
          payslipSlot: editPayslipSlot || null,
        }),
      });
      const typeData = await typeRes.json();
      if (!typeRes.ok) throw new Error(typeData?.error || "Failed to update leave type");

      const res = await fetch("/api/leave/policies", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          leaveTypeId: editPolicyFor.leaveTypeId,
          accrualMethod: editAccrualMethod,
          monthlyAccrualRate: editAccrualMethod === "monthly" ? Number(editMonthlyRate) : null,
          annualQuota: editAccrualMethod === "none" ? null : Number(editAnnualQuota),
          prorateOnJoin: Boolean(editProrateOnJoin),
          resetMonth: 1,
          resetDay: 1,
          effectiveFrom: editEffectiveFrom,
          effectiveTo: editEffectiveTo.trim() ? editEffectiveTo.trim() : null,
          requestEnabled: Boolean(editRequestEnabled),
          showToEmployee: editShowToEmployee,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Failed to save policy");
      await refreshLeaveData();
      setEditPolicyFor(null);
      showToast("success", "New policy version saved");
    } catch (e: any) {
      setError(e?.message || "Failed to save policy");
      showToast("error", e?.message || "Failed to save policy");
    } finally {
      setSavingPolicy(false);
    }
  }

  async function act(id: string, action: "approve" | "reject") {
    if (action === "reject") {
      setRejectDialog({ id, reason: "" });
      return;
    }
    setActionLoadingId(id);
    setError(null);
    try {
      const res = await fetch("/api/leave/requests", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, action }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Failed to update request");
      const reqParams = new URLSearchParams({
        page: String(leaveListPage),
        pageSize: String(listPageSize),
      });
      const reqRes = await fetch(`/api/leave/requests?${reqParams}`);
      const reqData = await reqRes.json();
      if (!reqRes.ok) throw new Error(reqData?.error || "Failed to refresh requests");
      setRequests(reqData.requests || []);
      setLeaveRequestsTotal(typeof reqData.total === "number" ? reqData.total : (reqData.requests?.length ?? 0));
      showToast("success", "Updated successfully");
    } catch (e: any) {
      setError(e?.message || "Failed to update request");
      showToast("error", e?.message || "Failed to update request");
    } finally {
      setActionLoadingId(null);
    }
  }

  async function submitReject() {
    if (!rejectDialog) return;
    const { id, reason } = rejectDialog;
    setActionLoadingId(id);
    setError(null);
    try {
      const res = await fetch("/api/leave/requests", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, action: "reject", rejectionReason: reason.trim() || undefined }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Failed to reject request");
      const reqParams = new URLSearchParams({
        page: String(leaveListPage),
        pageSize: String(listPageSize),
      });
      const reqRes = await fetch(`/api/leave/requests?${reqParams}`);
      const reqData = await reqRes.json();
      if (!reqRes.ok) throw new Error(reqData?.error || "Failed to refresh requests");
      setRequests(reqData.requests || []);
      setLeaveRequestsTotal(typeof reqData.total === "number" ? reqData.total : (reqData.requests?.length ?? 0));
      setRejectDialog(null);
      showToast("success", "Rejected");
    } catch (e: any) {
      setError(e?.message || "Failed to reject request");
      showToast("error", e?.message || "Failed to reject request");
    } finally {
      setActionLoadingId(null);
    }
  }

  function openAdjustDialog() {
    setError(null);
    setAdjustEmployeeId("");
    setAdjustLeaveTypeId("");
    setAdjustDays("");
    setAdjustReason("");
    setAdjustEffectiveFrom(istTodayYmd());
    setAdjustBalances([]);
    setAdjustDialogOpen(true);
  }

  function adjustSelectedBalance(): { remaining: number | null } | null {
    if (!adjustLeaveTypeId) return null;
    const row = adjustBalances.find((b) => b.leaveTypeId === adjustLeaveTypeId);
    return row ? { remaining: row.remaining } : null;
  }

  function applySetBalanceToZero() {
    const row = adjustBalances.find((b) => b.leaveTypeId === adjustLeaveTypeId);
    if (!row || row.remaining == null) return;
    if (row.remaining <= 0) {
      showToast("info", "Balance is already zero.");
      return;
    }
    setAdjustDays(String(-row.remaining));
  }

  async function submitBalanceAdjust(e: FormEvent) {
    e.preventDefault();
    if (!adjustEmployeeId || !adjustLeaveTypeId) return;
    const days = parseFloat(adjustDays);
    if (!Number.isFinite(days) || days === 0) {
      showToast("error", "Enter a non-zero adjustment (negative to reduce balance).");
      return;
    }
    if (!adjustReason.trim()) {
      showToast("error", "Reason is required.");
      return;
    }
    setAdjustSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/leave/balance/adjustments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          employeeUserId: adjustEmployeeId,
          leaveTypeId: adjustLeaveTypeId,
          adjustmentDays: days,
          effectiveFrom: adjustEffectiveFrom,
          reason: adjustReason.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Failed to save adjustment");
      showToast("success", "Leave balance updated");
      setAdjustDialogOpen(false);
    } catch (e: any) {
      setError(e?.message || "Failed to save adjustment");
      showToast("error", e?.message || "Failed to save adjustment");
    } finally {
      setAdjustSaving(false);
    }
  }

  async function submitReimbursement(e: FormEvent) {
    e.preventDefault();
    setReimbSubmitted(true);
    setReimbSubmitting(true);
    setError(null);
    try {
      const cat = reimbCat.trim();
      const amt = parseFloat(reimbAmount);
      const desc = reimbDesc.trim();
      if (reimbHasErrors)
        throw new Error(
          reimbErrors.employee ||
            reimbErrors.category ||
            reimbErrors.amount ||
            reimbErrors.claimDate ||
            reimbErrors.description ||
            reimbErrors.attachment ||
            "Fix validation errors"
        );
      // parsed values are safe after validation
      void amt;

      const file = reimbFile;
      if (!file) throw new Error("Attachment is required");

      const fd = new FormData();
      fd.append("file", file);
      const up = await fetch("/api/reimbursements/upload", { method: "POST", body: fd });
      const upData = await up.json();
      if (!up.ok) throw new Error(upData?.error || "Upload failed");
      const attachmentUrl = String(upData.url || "");
      if (!attachmentUrl) throw new Error("Upload did not return a file URL");

      const res = await fetch("/api/reimbursements", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category: cat,
          amount: amt,
          claimDate: reimbClaimDate,
          description: desc,
          attachmentUrl,
          ...(canApprove ? { employeeUserId: reimbEmployeeUserId } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Failed to submit claim");
      setReimbListPage(1);
      const listParams = new URLSearchParams({ page: "1", pageSize: String(listPageSize) });
      const list = await fetch(`/api/reimbursements?${listParams}`);
      const listData = await list.json();
      if (!list.ok) throw new Error(listData?.error || "Failed to refresh");
      setReimbClaims(listData.claims || []);
      setReimbClaimsTotal(typeof listData.total === "number" ? listData.total : (listData.claims?.length ?? 0));
      setReimbCat("");
      setReimbAmount("");
      setReimbClaimDate("");
      setReimbDesc("");
      setReimbFile(null);
      setReimbEmployeeUserId("");
      setReimbDialogOpen(false);
      showToast(
        "success",
        data?.status === "approved" ? "Reimbursement added and approved" : "Reimbursement claim submitted"
      );
    } catch (err: any) {
      setError(err?.message || "Failed to submit");
      showToast("error", err?.message || "Failed to submit");
    } finally {
      setReimbSubmitting(false);
    }
  }

  async function actReimbursement(id: string, action: "approve" | "reject") {
    if (action === "reject") {
      setReimbRejectDialog({ id, reason: "" });
      return;
    }
    setReimbActionId(id);
    try {
      const res = await fetch(`/api/reimbursements/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "approve" }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Failed to approve");
      const listParams = new URLSearchParams({
        page: String(reimbListPage),
        pageSize: String(listPageSize),
      });
      const list = await fetch(`/api/reimbursements?${listParams}`);
      const listData = await list.json();
      if (!list.ok) throw new Error(listData?.error || "Failed to refresh");
      setReimbClaims(listData.claims || []);
      setReimbClaimsTotal(typeof listData.total === "number" ? listData.total : (listData.claims?.length ?? 0));
      showToast("success", "Claim approved");
    } catch (err: any) {
      showToast("error", err?.message || "Failed");
    } finally {
      setReimbActionId(null);
    }
  }

  async function submitReimbReject() {
    if (!reimbRejectDialog) return;
    const { id, reason } = reimbRejectDialog;
    setReimbActionId(id);
    try {
      const res = await fetch(`/api/reimbursements/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reject", rejectionReason: reason.trim() || undefined }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Failed to reject");
      const listParams = new URLSearchParams({
        page: String(reimbListPage),
        pageSize: String(listPageSize),
      });
      const list = await fetch(`/api/reimbursements?${listParams}`);
      const listData = await list.json();
      if (!list.ok) throw new Error(listData?.error || "Failed to refresh");
      setReimbClaims(listData.claims || []);
      setReimbClaimsTotal(typeof listData.total === "number" ? listData.total : (listData.claims?.length ?? 0));
      setReimbRejectDialog(null);
      showToast("success", "Claim rejected");
    } catch (err: any) {
      showToast("error", err?.message || "Failed");
    } finally {
      setReimbActionId(null);
    }
  }

  return (
    <section className="space-y-4">
      <div>
        <h1 className="page-title">Approvals</h1>
        <p className="muted">
          {role === "employee"
            ? "Submit leave and reimbursement requests."
            : "Review and approve requests for your team / company."}
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        <Link
          href="/app/approvals?tab=leave"
          className={`btn ${tab === "leave" ? "btn-primary" : "btn-outline"}`}
        >
          Leave
        </Link>
        <Link
          href="/app/approvals?tab=reimbursement"
          className={`btn ${tab === "reimbursement" ? "btn-primary" : "btn-outline"}`}
        >
          Reimbursement
        </Link>
      </div>

      {tab === "leave" && (
        <div className="space-y-4">
          <ConfirmDialog
            open={!!deleteTypeFor}
            title="Delete leave type?"
            description={
              deleteTypeFor
                ? `This will delete the leave type "${deleteTypeFor.name}" and its policy for the company. This is blocked if any leave requests exist for this type.`
                : ""
            }
            confirmText="Yes, delete"
            cancelText="Cancel"
            danger
            loading={deletingType}
            onClose={() => (deletingType ? null : setDeleteTypeFor(null))}
            onConfirm={confirmDeleteLeaveType}
          />
          <div className="card">
            <h2 className="mb-1 text-lg font-semibold text-slate-900">{canApprove ? "Add leave" : "Request leave"}</h2>
            <p className="muted">
              {canApprove
                ? "Add leave directly. Super Admin/Admin/HR entries are auto-approved."
                : "Submit a leave request. Admin/HR can approve/reject."}
            </p>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              {error && <p className="text-sm text-red-600">{error}</p>}
              <button
                type="button"
                className="btn btn-primary"
                disabled={loading}
                onClick={() => {
                  setError(null);
                  setSelectedEmployeeId("");
                  setSingleDayHalfDay(false);
                  setLeaveDialogOpen(true);
                }}
              >
                {canApprove ? "Add leave" : "Request leave"}
              </button>
            </div>
          </div>

          {canApprove && (
            <div className="card">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h2 className="mb-1 text-lg font-semibold text-slate-900">Leave types & policy (company-wise)</h2>
                  <p className="muted">
                    Configure accrual/quota rules per leave type. Saving creates a new effective-dated version so history is preserved.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="btn btn-outline" onClick={() => setManageTypesOpen(true)}>
                    Add leave type
                  </button>
                  <button type="button" className="btn btn-outline" onClick={openAdjustDialog}>
                    Adjust employee balance
                  </button>
                </div>
              </div>

              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="text-slate-600">
                    <tr>
                      <th className="px-3 py-2">Type</th>
                      <th className="px-3 py-2">Payslip</th>
                      <th className="px-3 py-2">Paid</th>
                      <th className="px-3 py-2">Accrual</th>
                      <th className="px-3 py-2">Monthly</th>
                      <th className="px-3 py-2">Annual quota</th>
                      <th className="px-3 py-2">Effective</th>
                      <th className="px-3 py-2">Requests</th>
                      <th className="px-3 py-2">Employee visibility</th>
                      <th className="px-3 py-2">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {typeRows.map((t: any) => {
                      const p = currentPolicyForType(t);
                      const effFrom = p?.effective_from ? String(p.effective_from).slice(0, 10) : "—";
                      const effTo = p?.effective_to != null ? String(p.effective_to).slice(0, 10) : "open";
                      return (
                        <tr key={t.id} className="border-t border-slate-200">
                          <td className="px-3 py-2">{t.name}</td>
                          <td className="px-3 py-2 font-mono text-xs text-slate-600">
                            {t.payslip_slot ? String(t.payslip_slot) : "—"}
                          </td>
                          <td className="px-3 py-2">{t.is_paid ? "Yes" : "No"}</td>
                          <td className="px-3 py-2">{p?.accrual_method ?? "-"}</td>
                          <td className="px-3 py-2">{p?.monthly_accrual_rate ?? "-"}</td>
                          <td className="px-3 py-2">{p?.annual_quota ?? "-"}</td>
                          <td className="px-3 py-2 text-xs text-slate-600">
                            {effFrom} → {effTo}
                          </td>
                          <td className="px-3 py-2">{p?.request_enabled === false ? "Blocked" : "Allowed"}</td>
                          <td className="px-3 py-2">{p?.show_to_employee === false ? "Hidden" : "Visible"}</td>
                          <td className="px-3 py-2">
                            <div className="flex flex-wrap gap-2">
                              <button type="button" className="btn btn-outline" onClick={() => openEditPolicy(t)}>
                                New version
                              </button>
                              <button type="button" className="btn btn-outline" onClick={() => void openPolicyHistory(t)}>
                                History
                              </button>
                              {isSuperAdmin && (
                                <button
                                  type="button"
                                  className="btn btn-outline text-red-700 hover:bg-red-50"
                                  onClick={() => setDeleteTypeFor({ leaveTypeId: t.id, name: t.name })}
                                >
                                  Delete
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="card">
            <h2 className="mb-1 text-lg font-semibold text-slate-900">Leave requests</h2>
            {loading ? (
              <p className="muted">Loading...</p>
            ) : leaveRequestsTotal === 0 ? (
              <p className="muted">No leave requests yet.</p>
            ) : (
              (() => {
                const hasPendingActions = canApprove && requests.some((r: any) => r?.status === "pending");
                return (
                  <>
                {leaveRequestsTotal > listPageSize && (
                  <div className="mb-4 md:hidden">
                    <PaginationBar
                      page={leaveListPage}
                      total={leaveRequestsTotal}
                      pageSize={listPageSize}
                      onPageChange={setLeaveListPage}
                    />
                  </div>
                )}
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full text-left text-sm">
                    <thead className="text-slate-600">
                      <tr>
                        {canApprove && <th className="px-3 py-2">Employee</th>}
                        <th className="px-3 py-2">Type</th>
                        <th className="px-3 py-2">Dates</th>
                        <th className="px-3 py-2">Days</th>
                        <th className="px-3 py-2">Status</th>
                        <th className="px-3 py-2">Reason</th>
                        {hasPendingActions && <th className="px-3 py-2">Action</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {requests.map((r) => (
                        <tr key={r.id} className="border-t border-slate-200">
                          {canApprove && (
                            <td className="px-3 py-2 font-medium text-slate-900">
                              {r.employeeName?.trim() || r.employeeEmail || "—"}
                            </td>
                          )}
                          <td className="px-3 py-2">{r.leaveTypeName || "-"}</td>
                          <td className="px-3 py-2">
                            {fmtDmy(r.startDate)} → {fmtDmy(r.endDate)}
                          </td>
                          <td className="px-3 py-2">{r.totalDays}</td>
                          <td className="px-3 py-2">{r.status}</td>
                          <td className="px-3 py-2">{r.reason || "-"}</td>
                          {hasPendingActions && r.status === "pending" && (
                            <td className="px-3 py-2">
                              <div className="flex gap-2">
                                <button
                                  type="button"
                                  className="btn btn-primary"
                                disabled={actionLoadingId === r.id}
                                  onClick={() => act(r.id, "approve")}
                                >
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-outline"
                                disabled={actionLoadingId === r.id}
                                  onClick={() => act(r.id, "reject")}
                                >
                                  Reject
                                </button>
                              </div>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="space-y-3 md:hidden">
                  {requests.map((r) => (
                    <div key={r.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                      {canApprove && (
                        <p className="text-sm text-slate-600">
                          <span className="font-medium text-slate-800">Employee:</span>{" "}
                          {r.employeeName?.trim() || r.employeeEmail || "—"}
                        </p>
                      )}
                      <p className={`font-semibold text-slate-900 ${canApprove ? "mt-1" : ""}`}>{r.leaveTypeName || "—"}</p>
                      <p className="mt-1 text-sm text-slate-700">
                        {fmtDmy(r.startDate)} → {fmtDmy(r.endDate)} · {r.totalDays} day(s)
                      </p>
                      <p className="mt-2 text-sm capitalize text-slate-600">Status: {r.status}</p>
                      {r.reason && r.reason !== "-" && <p className="mt-2 text-sm text-slate-600">Reason: {r.reason}</p>}
                      {hasPendingActions && r.status === "pending" && (
                        <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                          <button
                            type="button"
                            className="btn btn-primary text-sm"
                            disabled={actionLoadingId === r.id}
                            onClick={() => act(r.id, "approve")}
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            className="btn btn-outline text-sm"
                            disabled={actionLoadingId === r.id}
                            onClick={() => act(r.id, "reject")}
                          >
                            Reject
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
                {leaveRequestsTotal > listPageSize && (
                  <div className="mt-4 hidden border-t border-slate-200 pt-4 md:block">
                    <PaginationBar
                      page={leaveListPage}
                      total={leaveRequestsTotal}
                      pageSize={listPageSize}
                      onPageChange={setLeaveListPage}
                    />
                  </div>
                )}
                  </>
                );
              })()
            )}
          </div>

          {rejectDialog && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
              <button
                type="button"
                className="absolute inset-0 bg-black/40"
                aria-label="Close dialog"
                onClick={() => setRejectDialog(null)}
              />
              <div
                role="dialog"
                aria-modal="true"
                className="relative z-10 w-full max-w-lg rounded-xl border border-slate-200 bg-white shadow-xl"
              >
                <div className="border-b border-slate-200 px-5 py-4">
                  <h3 className="text-base font-semibold text-slate-900">Reject leave request</h3>
                  <p className="mt-1 text-sm text-slate-500">Add a reason (optional) and confirm.</p>
                </div>
                <div className="p-5 space-y-3">
                  <label className="block text-sm font-medium text-slate-700">Reason</label>
                  <input
                    type="text"
                    value={rejectDialog.reason}
                    onChange={(e) => setRejectDialog((p) => (p ? { ...p, reason: e.target.value } : p))}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                  />
                  <div className="flex justify-end gap-2 pt-2">
                    <button type="button" className="btn btn-outline" onClick={() => setRejectDialog(null)} disabled={actionLoadingId === rejectDialog.id}>
                      Cancel
                    </button>
                    <button type="button" className="btn btn-primary" onClick={submitReject} disabled={actionLoadingId === rejectDialog.id}>
                      {actionLoadingId === rejectDialog.id ? "Rejecting..." : "Reject"}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {leaveDialogOpen && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
              <button
                type="button"
                className="absolute inset-0 bg-black/40"
                aria-label="Close dialog"
                onClick={() => setLeaveDialogOpen(false)}
              />
              <div
                role="dialog"
                aria-modal="true"
                className="relative z-10 w-full max-w-3xl rounded-xl border border-slate-200 bg-white shadow-xl"
              >
                <div className="border-b border-slate-200 px-5 py-4">
                  <h3 className="text-base font-semibold text-slate-900">{canApprove ? "Add leave" : "Request leave"}</h3>
                  <p className="mt-1 text-sm text-slate-500">
                    {canApprove ? "Fill in the details to add leave." : "Fill in the details to submit a leave request."}
                  </p>
                </div>

                <form noValidate onSubmit={submitLeave} className="p-5">
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3">
                      {canApprove && (
                        <div>
                          <label className="mb-1 block text-sm font-medium text-slate-700">Employee</label>
                          <select
                            value={selectedEmployeeId}
                            onChange={(e) => {
                              setSelectedEmployeeId(e.target.value);
                              markTouched(setLeaveTouched, "employee");
                            }}
                            onBlur={() => markTouched(setLeaveTouched, "employee")}
                            className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none focus:ring-1 ${
                              leaveErrors.employee && (leaveSubmitted || leaveTouched.employee)
                                ? "border-red-300 focus:border-red-500 focus:ring-red-200"
                                : "border-slate-300 focus:border-emerald-500 focus:ring-emerald-500"
                            }`}
                          >
                            <option value="">Select employee</option>
                            {currentEmployees.map((e) => (
                              <option key={e.id} value={e.id}>
                                {e.name || e.email}
                              </option>
                            ))}
                          </select>
                          {leaveErrors.employee && (leaveSubmitted || leaveTouched.employee) && (
                            <div className="mt-1 text-xs text-red-700">{leaveErrors.employee}</div>
                          )}
                        </div>
                      )}
                      <div>
                        <label className="mb-1 block text-sm font-medium text-slate-700">Type</label>
                        <select
                          value={leaveTypeId}
                          onChange={(e) => {
                            setLeaveTypeId(e.target.value);
                            markTouched(setLeaveTouched, "type");
                          }}
                          onBlur={() => markTouched(setLeaveTouched, "type")}
                          className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none focus:ring-1 ${
                            leaveErrors.type && (leaveSubmitted || leaveTouched.type)
                              ? "border-red-300 focus:border-red-500 focus:ring-red-200"
                              : "border-slate-300 focus:border-emerald-500 focus:ring-emerald-500"
                          }`}
                        >
                          {typeRows
                            .filter((t: any) => currentPolicyForType(t)?.request_enabled !== false)
                            .map((t: any) => (
                            <option key={t.id} value={t.id}>
                              {t.name}
                            </option>
                          ))}
                        </select>
                        {leaveErrors.type && (leaveSubmitted || leaveTouched.type) && (
                          <div className="mt-1 text-xs text-red-700">{leaveErrors.type}</div>
                        )}
                      </div>
                      <div>
                        <label className="mb-1 block text-sm font-medium text-slate-700">Reason (optional)</label>
                        <input
                          type="text"
                          value={reason}
                          onChange={(e) => setReason(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-sm font-medium text-slate-700">Start date</label>
                        <DatePickerField
                          value={startDate}
                          onChange={(v) => {
                            setStartDate(v);
                            markTouched(setLeaveTouched, "startDate");
                          }}
                          className="w-full"
                        />
                        {leaveErrors.startDate && (leaveSubmitted || leaveTouched.startDate) && (
                          <div className="mt-1 text-xs text-red-700">{leaveErrors.startDate}</div>
                        )}
                      </div>
                      <div>
                        <label className="mb-1 block text-sm font-medium text-slate-700">End date</label>
                        <DatePickerField
                          value={endDate}
                          onChange={(v) => {
                            setEndDate(v);
                            markTouched(setLeaveTouched, "endDate");
                          }}
                          min={startDate || undefined}
                          className="w-full"
                        />
                        {leaveErrors.endDate && (leaveSubmitted || leaveTouched.endDate) && (
                          <div className="mt-1 text-xs text-red-700">{leaveErrors.endDate}</div>
                        )}
                      </div>
                    </div>
                    {singleDayHalfDayEligible && (
                      <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700">
                        <input
                          type="checkbox"
                          className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                          checked={singleDayHalfDay}
                          onChange={(e) => setSingleDayHalfDay(e.target.checked)}
                        />
                        <span>Half day (0.5) — single date only; leave unchecked for a full day</span>
                      </label>
                    )}

                    {isOfficeLeave && (
                      <div>
                        <label className="mb-1 block text-sm font-medium text-slate-700">
                          Attachment <span className="text-red-500">*</span>{" "}
                          <span className="font-normal text-slate-500">(max 8 MB)</span>
                        </label>
                        <input
                          type="file"
                          accept=".pdf,image/*"
                          className={`block w-full text-sm file:mr-3 file:rounded-lg file:border file:bg-white file:px-3 file:py-1.5 file:text-sm file:font-medium ${
                            leaveErrors.attachment && (leaveSubmitted || leaveTouched.attachment)
                              ? "file:border-red-300"
                              : "file:border-slate-300"
                          }`}
                          onChange={(e) => {
                            setLeaveFile(e.target.files?.[0] ?? null);
                            markTouched(setLeaveTouched, "attachment");
                          }}
                          onBlur={() => markTouched(setLeaveTouched, "attachment")}
                        />
                        {leaveErrors.attachment && (leaveSubmitted || leaveTouched.attachment) && (
                          <div className="mt-1 text-xs text-red-700">{leaveErrors.attachment}</div>
                        )}
                        <p className="mt-1 text-xs text-slate-500">
                          Approved Office Leave creates attendance with 9h gross, 1h break, and 8h active per working day.
                        </p>
                      </div>
                    )}

                    {totalDays > 0 && (
                      <div className="rounded-lg bg-slate-50 px-4 py-2 text-sm text-slate-700">
                        <div className="font-medium text-slate-800">Leave calculation</div>
                        <p className="mt-1 text-xs text-slate-600">
                          Calendar span: {leaveBookingSummary.calendarSpanDays}{" "}
                          {leaveBookingSummary.calendarSpanDays === 1 ? "day" : "days"} · Excludes{" "}
                          {leaveBookingSummary.weekendDaysExcluded} weekend ·{" "}
                          {leaveBookingSummary.holidayDaysExcluded} holiday
                        </p>
                        <p className="mt-1 text-sm">
                          <span className="font-semibold text-slate-900">
                            Charged leave: {fmtDays(totalDays)}{" "}
                            {totalDays === 1 || totalDays === 0.5 ? "day" : "days"}
                          </span>
                          {balancePreview ? (
                            <>
                              {balancePreview.paidDays > 0 && (
                                <span className="ml-2 text-emerald-700">{fmtDays(balancePreview.paidDays)} paid</span>
                              )}
                              {balancePreview.unpaidDays > 0 && (
                                <span className="ml-2 text-amber-700">{fmtDays(balancePreview.unpaidDays)} unpaid</span>
                              )}
                            </>
                          ) : selectedLeaveType?.is_paid === false ? (
                            <span className="ml-2 text-amber-700">{fmtDays(totalDays)} unpaid</span>
                          ) : (
                            <span className="ml-2 text-slate-500">Calculating...</span>
                          )}
                        </p>
                      </div>
                    )}
                    {leaveErrors.booking && (leaveSubmitted || leaveTouched.startDate || leaveTouched.endDate) && (
                      <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-800">
                        {leaveErrors.booking}
                      </div>
                    )}

                  </div>

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                    {error && <p className="text-sm text-red-600">{error}</p>}
                    <div className="flex gap-2">
                      <button type="button" className="btn btn-outline" onClick={() => setLeaveDialogOpen(false)} disabled={submitting || loading}>
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="btn btn-primary"
                        disabled={submitting || loading || (canApprove && currentEmployees.length === 0)}
                      >
                        {submitting ? (canApprove ? "Adding..." : "Submitting...") : canApprove ? "Add leave" : "Submit request"}
                      </button>
                    </div>
                  </div>
                </form>
              </div>
            </div>
          )}

          {adjustDialogOpen && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
              <button
                type="button"
                className="absolute inset-0 bg-black/40"
                aria-label="Close dialog"
                onClick={() => setAdjustDialogOpen(false)}
              />
              <div
                role="dialog"
                aria-modal="true"
                className="relative z-10 w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-xl"
              >
                <div className="border-b border-slate-200 px-5 py-4">
                  <h3 className="text-base font-semibold text-slate-900">Adjust leave balance</h3>
                  <p className="mt-1 text-sm text-slate-500">
                    Credit or debit days for one employee. Use negative values to reduce balance.
                  </p>
                </div>
                <form noValidate onSubmit={submitBalanceAdjust} className="p-5 space-y-4">
                  <div>
                    <label className="mb-1 block text-sm font-medium text-slate-700">Employee</label>
                    <select
                      value={adjustEmployeeId}
                      onChange={(e) => {
                        setAdjustEmployeeId(e.target.value);
                        setAdjustLeaveTypeId("");
                        setAdjustDays("");
                      }}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                    >
                      <option value="">Select employee</option>
                      {adjustEmployees.map((e) => (
                        <option key={e.id} value={e.id}>
                          {e.name || e.email}
                        </option>
                      ))}
                    </select>
                  </div>

                  {adjustEmployeeId && (
                    <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">
                      {adjustBalancesLoading ? (
                        <span className="text-slate-500">Loading balances…</span>
                      ) : (
                        <div className="flex flex-wrap gap-x-4 gap-y-1">
                          {adjustBalances
                            .filter((b) => b.payslipSlot === "CL" || b.payslipSlot === "SL")
                            .map((b) => (
                              <span key={b.leaveTypeId}>
                                {b.payslipSlot || b.leaveTypeName}:{" "}
                                <strong>{b.remaining == null ? "∞" : fmtDays(b.remaining)}</strong>
                              </span>
                            ))}
                        </div>
                      )}
                    </div>
                  )}

                  <div>
                    <label className="mb-1 block text-sm font-medium text-slate-700">Leave type</label>
                    <select
                      value={adjustLeaveTypeId}
                      onChange={(e) => {
                        setAdjustLeaveTypeId(e.target.value);
                        setAdjustDays("");
                      }}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                    >
                      <option value="">Select type</option>
                      {typeRows.map((t: any) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                          {t.payslip_slot ? ` (${t.payslip_slot})` : ""}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <label className="text-sm font-medium text-slate-700">Adjustment (days)</label>
                      {adjustLeaveTypeId && (
                        <button
                          type="button"
                          className="text-xs font-medium text-emerald-700 hover:text-emerald-800"
                          onClick={applySetBalanceToZero}
                        >
                          Set balance to 0
                        </button>
                      )}
                    </div>
                    <input
                      type="number"
                      step="0.5"
                      value={adjustDays}
                      onChange={(e) => setAdjustDays(e.target.value)}
                      placeholder="e.g. -2 to reduce, +1 to credit"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                    />
                    {adjustLeaveTypeId && adjustDays && Number(adjustDays) !== 0 && (
                      <p className="mt-1 text-xs text-slate-500">
                        After:{" "}
                        {(() => {
                          const sel = adjustSelectedBalance();
                          const cur = sel?.remaining;
                          const delta = parseFloat(adjustDays);
                          if (cur == null || !Number.isFinite(delta)) return "—";
                          return fmtDays(Math.max(0, cur + delta));
                        })()}
                        days available
                      </p>
                    )}
                  </div>

                  <div>
                    <label className="mb-1 block text-sm font-medium text-slate-700">Effective from</label>
                    <DatePickerField value={adjustEffectiveFrom} onChange={setAdjustEffectiveFrom} />
                  </div>

                  <div>
                    <label className="mb-1 block text-sm font-medium text-slate-700">Reason</label>
                    <input
                      type="text"
                      value={adjustReason}
                      onChange={(e) => setAdjustReason(e.target.value)}
                      placeholder="Required — e.g. balance held until backend update"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    {error && <p className="text-sm text-red-600">{error}</p>}
                    <div className="flex gap-2">
                      <button type="button" className="btn btn-outline" onClick={() => setAdjustDialogOpen(false)} disabled={adjustSaving}>
                        Cancel
                      </button>
                      <button type="submit" className="btn btn-primary" disabled={adjustSaving || !adjustEmployeeId || !adjustLeaveTypeId}>
                        {adjustSaving ? "Saving…" : "Apply adjustment"}
                      </button>
                    </div>
                  </div>
                </form>
              </div>
            </div>
          )}

          {manageTypesOpen && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
              <button type="button" className="absolute inset-0 bg-black/40" aria-label="Close dialog" onClick={() => setManageTypesOpen(false)} />
              <div role="dialog" aria-modal="true" className="relative z-10 w-full max-w-2xl rounded-xl border border-slate-200 bg-white shadow-xl">
                <div className="border-b border-slate-200 px-5 py-4">
                  <h3 className="text-base font-semibold text-slate-900">Add leave type</h3>
                  <p className="mt-1 text-sm text-slate-500">Create a leave type and set company-wise accrual rules.</p>
                </div>

                <form noValidate onSubmit={createLeaveTypeWithPolicy} className="p-5 space-y-4">
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-sm font-medium text-slate-700">Name</label>
                      <input
                        type="text"
                        value={newTypeName}
                        onChange={(e) => {
                          setNewTypeName(e.target.value);
                          markTouched(setLeaveTypeTouched, "name");
                        }}
                        onBlur={() => markTouched(setLeaveTypeTouched, "name")}
                        className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none focus:ring-1 ${
                          leaveTypeErrors.name && (leaveTypeSubmitted || leaveTypeTouched.name)
                            ? "border-red-300 focus:border-red-500 focus:ring-red-200"
                            : "border-slate-300 focus:border-emerald-500 focus:ring-emerald-500"
                        }`}
                        placeholder="Paid Leave"
                      />
                      {leaveTypeErrors.name && (leaveTypeSubmitted || leaveTypeTouched.name) && (
                        <div className="mt-1 text-xs text-red-700">{leaveTypeErrors.name}</div>
                      )}
                    </div>
                    <div className="flex items-end gap-2">
                      <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
                        <input type="checkbox" checked={newTypeIsPaid} onChange={(e) => setNewTypeIsPaid(e.target.checked)} />
                        Paid (affects payroll)
                      </label>
                    </div>

                    <div>
                      <label className="mb-1 block text-sm font-medium text-slate-700">Payslip line</label>
                      <select
                        value={newPayslipSlot}
                        onChange={(e) => setNewPayslipSlot(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                      >
                        <option value="">Not shown</option>
                        <option value="CL">CL — Casual leave</option>
                        <option value="PL">PL — Paid leave</option>
                        <option value="SL">SL — Sick leave</option>
                      </select>
                    </div>

                    <div>
                      <label className="mb-1 block text-sm font-medium text-slate-700">Accrual method</label>
                      <select
                        value={newAccrualMethod}
                        onChange={(e) => setNewAccrualMethod(e.target.value as any)}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                      >
                        <option value="monthly">Monthly (e.g. 1/month)</option>
                        <option value="annual">Annual quota (e.g. 3/year)</option>
                        <option value="none">No limit</option>
                      </select>
                    </div>

                    <div>
                      <label className="mb-1 block text-sm font-medium text-slate-700">Prorate on join</label>
                      <select
                        value={newProrateOnJoin ? "yes" : "no"}
                        onChange={(e) => setNewProrateOnJoin(e.target.value === "yes")}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                      >
                        <option value="yes">Yes</option>
                        <option value="no">No</option>
                      </select>
                    </div>

                    <div className="md:col-span-2">
                      <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
                        <input
                          type="checkbox"
                          checked={newShowToEmployee}
                          onChange={(e) => setNewShowToEmployee(e.target.checked)}
                        />
                        Show to employee
                      </label>
                      <p className="mt-1 text-xs text-slate-500">Show this leave type in employee balances and leave request options.</p>
                    </div>

                    {newAccrualMethod === "monthly" && (
                      <div>
                        <label className="mb-1 block text-sm font-medium text-slate-700">Monthly accrual rate</label>
                        <input
                          type="number"
                          min="0"
                          step="0.5"
                          value={newMonthlyRate}
                          onChange={(e) => {
                            setNewMonthlyRate(e.target.value);
                            markTouched(setLeaveTypeTouched, "monthly");
                          }}
                          onBlur={() => markTouched(setLeaveTypeTouched, "monthly")}
                          className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none focus:ring-1 ${
                            leaveTypeErrors.monthly && (leaveTypeSubmitted || leaveTypeTouched.monthly)
                              ? "border-red-300 focus:border-red-500 focus:ring-red-200"
                              : "border-slate-300 focus:border-emerald-500 focus:ring-emerald-500"
                          }`}
                        />
                        {leaveTypeErrors.monthly && (leaveTypeSubmitted || leaveTypeTouched.monthly) && (
                          <div className="mt-1 text-xs text-red-700">{leaveTypeErrors.monthly}</div>
                        )}
                      </div>
                    )}

                    {newAccrualMethod !== "none" && (
                      <div>
                        <label className="mb-1 block text-sm font-medium text-slate-700">Annual quota</label>
                        <input
                          type="number"
                          min="0"
                          step="0.5"
                          value={newAnnualQuota}
                          onChange={(e) => {
                            setNewAnnualQuota(e.target.value);
                            markTouched(setLeaveTypeTouched, "annual");
                          }}
                          onBlur={() => markTouched(setLeaveTypeTouched, "annual")}
                          className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none focus:ring-1 ${
                            leaveTypeErrors.annual && (leaveTypeSubmitted || leaveTypeTouched.annual)
                              ? "border-red-300 focus:border-red-500 focus:ring-red-200"
                              : "border-slate-300 focus:border-emerald-500 focus:ring-emerald-500"
                          }`}
                        />
                        {leaveTypeErrors.annual && (leaveTypeSubmitted || leaveTypeTouched.annual) && (
                          <div className="mt-1 text-xs text-red-700">{leaveTypeErrors.annual}</div>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    {error && <p className="text-sm text-red-600">{error}</p>}
                    <div className="flex gap-2">
                      <button type="button" className="btn btn-outline" onClick={() => setManageTypesOpen(false)} disabled={creatingType}>
                        Cancel
                      </button>
                      <button type="submit" className="btn btn-primary" disabled={creatingType}>
                        {creatingType ? "Creating..." : "Create"}
                      </button>
                    </div>
                  </div>
                </form>
              </div>
            </div>
          )}

          {editPolicyFor && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
              <button type="button" className="absolute inset-0 bg-black/40" aria-label="Close dialog" onClick={() => setEditPolicyFor(null)} />
              <div role="dialog" aria-modal="true" className="relative z-10 w-full max-w-2xl rounded-xl border border-slate-200 bg-white shadow-xl">
                <div className="border-b border-slate-200 px-5 py-4">
                  <h3 className="text-base font-semibold text-slate-900">New policy version</h3>
                  <p className="mt-1 text-sm text-slate-500">
                    {editPolicyFor.name} — previous version is closed the day before the new effective date. History is kept.
                  </p>
                </div>

                <div className="p-5 space-y-4">
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-sm font-medium text-slate-700">Effective from</label>
                      <input
                        type="date"
                        value={editEffectiveFrom}
                        onChange={(e) => setEditEffectiveFrom(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[var(--primary)] focus:outline-none focus:ring-1 focus:ring-[var(--primary)]"
                        required
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-sm font-medium text-slate-700">Effective to (optional)</label>
                      <input
                        type="date"
                        value={editEffectiveTo}
                        onChange={(e) => setEditEffectiveTo(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[var(--primary)] focus:outline-none focus:ring-1 focus:ring-[var(--primary)]"
                      />
                      <p className="mt-1 text-xs text-slate-500">Leave blank for open-ended / until the next version.</p>
                    </div>
                    <div>
                      <label className="mb-1 block text-sm font-medium text-slate-700">Allow new requests</label>
                      <select
                        value={editRequestEnabled ? "yes" : "no"}
                        onChange={(e) => setEditRequestEnabled(e.target.value === "yes")}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[var(--primary)] focus:outline-none focus:ring-1 focus:ring-[var(--primary)]"
                      >
                        <option value="yes">Yes</option>
                        <option value="no">No</option>
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-sm font-medium text-slate-700">Display name</label>
                      <input
                        type="text"
                        value={editTypeName}
                        onChange={(e) => setEditTypeName(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                        required
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-sm font-medium text-slate-700">Payslip line (government slip)</label>
                      <select
                        value={editPayslipSlot}
                        onChange={(e) => setEditPayslipSlot(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                      >
                        <option value="">Not shown</option>
                        <option value="CL">CL — Casual leave</option>
                        <option value="PL">PL — Paid leave</option>
                        <option value="SL">SL — Sick leave</option>
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-sm font-medium text-slate-700">Accrual method</label>
                      <select
                        value={editAccrualMethod}
                        onChange={(e) => setEditAccrualMethod(e.target.value as any)}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                      >
                        <option value="monthly">Monthly</option>
                        <option value="annual">Annual</option>
                        <option value="none">No limit</option>
                      </select>
                    </div>

                    <div>
                      <label className="mb-1 block text-sm font-medium text-slate-700">Prorate on join</label>
                      <select
                        value={editProrateOnJoin ? "yes" : "no"}
                        onChange={(e) => setEditProrateOnJoin(e.target.value === "yes")}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                      >
                        <option value="yes">Yes</option>
                        <option value="no">No</option>
                      </select>
                    </div>

                    <div className="md:col-span-2">
                      <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
                        <input
                          type="checkbox"
                          checked={editShowToEmployee}
                          onChange={(e) => setEditShowToEmployee(e.target.checked)}
                        />
                        Show to employee
                      </label>
                      <p className="mt-1 text-xs text-slate-500">Show this leave type in employee balances and leave request options.</p>
                    </div>

                    {editAccrualMethod === "monthly" && (
                      <div>
                        <label className="mb-1 block text-sm font-medium text-slate-700">Monthly accrual rate</label>
                        <input
                          type="number"
                          min="0"
                          step="0.5"
                          value={editMonthlyRate}
                          onChange={(e) => setEditMonthlyRate(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                        />
                      </div>
                    )}

                    {editAccrualMethod !== "none" && (
                      <div>
                        <label className="mb-1 block text-sm font-medium text-slate-700">Annual quota</label>
                        <input
                          type="number"
                          min="0"
                          step="0.5"
                          value={editAnnualQuota}
                          onChange={(e) => setEditAnnualQuota(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                        />
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    {error && <p className="text-sm text-red-600">{error}</p>}
                    <div className="flex gap-2">
                      <button type="button" className="btn btn-outline" onClick={() => setEditPolicyFor(null)} disabled={savingPolicy}>
                        Cancel
                      </button>
                      <button type="button" className="btn btn-primary" onClick={savePolicy} disabled={savingPolicy}>
                        {savingPolicy ? "Saving..." : "Save new version"}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {policyHistoryFor && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
              <button
                type="button"
                className="absolute inset-0 bg-black/40"
                aria-label="Close dialog"
                onClick={() => setPolicyHistoryFor(null)}
              />
              <div role="dialog" aria-modal="true" className="relative z-10 w-full max-w-2xl rounded-xl border border-slate-200 bg-white shadow-xl">
                <div className="border-b border-slate-200 px-5 py-4">
                  <h3 className="text-base font-semibold text-slate-900">Policy history</h3>
                  <p className="mt-1 text-sm text-slate-500">{policyHistoryFor.name}</p>
                </div>
                <div className="max-h-[70vh] overflow-auto p-5">
                  {policyHistoryLoading ? (
                    <p className="text-sm text-slate-500">Loading…</p>
                  ) : policyHistoryRows.length === 0 ? (
                    <p className="text-sm text-slate-500">No versions found.</p>
                  ) : (
                    <table className="w-full text-left text-sm">
                      <thead className="text-slate-600">
                        <tr>
                          <th className="px-2 py-2">Effective</th>
                          <th className="px-2 py-2">Accrual</th>
                          <th className="px-2 py-2">Quota</th>
                          <th className="px-2 py-2">Requests</th>
                          <th className="px-2 py-2">Employee visibility</th>
                        </tr>
                      </thead>
                      <tbody>
                        {policyHistoryRows.map((p: any) => (
                          <tr key={p.id} className="border-t border-slate-100">
                            <td className="px-2 py-2 text-xs">
                              {String(p.effective_from ?? "—").slice(0, 10)} →{" "}
                              {p.effective_to != null ? String(p.effective_to).slice(0, 10) : "open"}
                            </td>
                            <td className="px-2 py-2">{p.accrual_method}</td>
                            <td className="px-2 py-2">
                              {p.accrual_method === "monthly"
                                ? `${p.monthly_accrual_rate ?? "—"}/mo (cap ${p.annual_quota ?? "—"})`
                                : p.annual_quota ?? "—"}
                            </td>
                            <td className="px-2 py-2">{p.request_enabled === false ? "Blocked" : "Allowed"}</td>
                            <td className="px-2 py-2">{p.show_to_employee === false ? "Hidden" : "Visible"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
                <div className="border-t border-slate-200 px-5 py-3 text-right">
                  <button type="button" className="btn btn-outline" onClick={() => setPolicyHistoryFor(null)}>
                    Close
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {tab === "reimbursement" && (
        <div className="space-y-4">
          <div className="card">
            <h2 className="mb-1 text-lg font-semibold text-slate-900">Request reimbursement</h2>
            <p className="muted">
              Submit an expense claim with category, amount, date, description, and proof attachment (max 8 MB). Payroll
              period follows your expense date. Super Admin, Admin, or HR must approve before it is paid in payroll.
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              {error && tab === "reimbursement" && !reimbDialogOpen && <p className="text-sm text-red-600">{error}</p>}
              <button
                type="button"
                className="btn btn-primary"
                disabled={reimbLoading}
                onClick={() => {
                  setError(null);
                  setReimbEmployeeUserId("");
                  setReimbDialogOpen(true);
                }}
              >
                Request reimbursement
              </button>
            </div>
          </div>

          <div className="card">
            <h2 className="mb-1 text-lg font-semibold text-slate-900">Claims</h2>
            {reimbLoading ? (
              <p className="muted">Loading…</p>
            ) : reimbClaimsTotal === 0 ? (
              <p className="muted">No reimbursement claims yet.</p>
            ) : (
              <>
                {reimbClaimsTotal > listPageSize && (
                  <div className="mb-4 md:hidden">
                    <PaginationBar
                      page={reimbListPage}
                      total={reimbClaimsTotal}
                      pageSize={listPageSize}
                      onPageChange={setReimbListPage}
                    />
                  </div>
                )}
                <div className="mt-3 hidden overflow-x-auto md:block">
                  <table className="w-full min-w-[960px] text-left text-sm">
                    <thead className="text-slate-600">
                      <tr>
                        <th className="px-2 py-2">Employee</th>
                        <th className="px-2 py-2">Category</th>
                        <th className="px-2 py-2">Amount</th>
                        <th className="px-2 py-2">Claim date</th>
                        <th className="px-2 py-2">Payroll period</th>
                        <th className="px-2 py-2">Status</th>
                        <th className="px-2 py-2">Approved by</th>
                        <th className="px-2 py-2">Attachment</th>
                        {canApprove && <th className="px-2 py-2">Action</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {reimbClaims.map((c: any) => (
                        <tr key={c.id} className="border-t border-slate-200">
                          <td className="px-2 py-2">
                            <div>{c.employeeName || "—"}</div>
                            <div className="text-xs text-slate-500">{c.employeeEmail || ""}</div>
                          </td>
                          <td className="px-2 py-2">{c.category}</td>
                          <td className="px-2 py-2">₹{Number(c.amount ?? 0).toLocaleString("en-IN")}</td>
                          <td className="px-2 py-2">{c.claim_date}</td>
                          <td className="px-2 py-2">
                            {payrollPeriodLabel(c.claim_date, c.payroll_year, c.payroll_month)}
                          </td>
                          <td className="px-2 py-2 capitalize">
                            {c.status === "paid" ? "Paid (payroll)" : c.status}
                          </td>
                          <td className="px-2 py-2">
                            {c.status === "approved" || c.status === "rejected" || c.status === "paid" ? (
                              <div>
                                <div>{c.approverName || "—"}</div>
                                {c.status === "paid" && c.paid_at ? (
                                  <div className="text-xs text-slate-500">{`Paid ${new Date(c.paid_at).toLocaleString()}`}</div>
                                ) : c.status === "approved" && c.approved_at ? (
                                  <div className="text-xs text-slate-500">{`Approved ${new Date(c.approved_at).toLocaleString()}`}</div>
                                ) : c.status === "rejected" && c.rejected_at ? (
                                  <div className="text-xs text-slate-500">{`Rejected ${new Date(c.rejected_at).toLocaleString()}`}</div>
                                ) : null}
                                {c.status === "rejected" && c.rejection_reason && (
                                  <div className="text-xs text-red-600">{c.rejection_reason}</div>
                                )}
                              </div>
                            ) : (
                              "—"
                            )}
                          </td>
                          <td className="px-2 py-2">
                            {c.attachment_url ? (
                              <a
                                href={c.attachment_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-emerald-700 underline"
                              >
                                View
                              </a>
                            ) : (
                              "—"
                            )}
                          </td>
                          {canApprove && (
                            <td className="px-2 py-2">
                              {c.status === "pending" ? (
                                <div className="flex flex-wrap gap-2">
                                  <button
                                    type="button"
                                    className="btn btn-primary text-xs"
                                    disabled={reimbActionId === c.id}
                                    onClick={() => actReimbursement(c.id, "approve")}
                                  >
                                    Approve
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-outline text-xs"
                                    disabled={reimbActionId === c.id}
                                    onClick={() => actReimbursement(c.id, "reject")}
                                  >
                                    Reject
                                  </button>
                                </div>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="mt-3 space-y-3 md:hidden">
                  {reimbClaims.map((c: any) => (
                    <div key={c.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                      <p className="font-semibold text-slate-900">{c.employeeName || "—"}</p>
                      <p className="text-xs text-slate-500 break-all">{c.employeeEmail || ""}</p>
                      <dl className="mt-3 space-y-2 text-sm">
                        <div className="flex justify-between gap-2">
                          <dt className="text-slate-500">Category</dt>
                          <dd>{c.category}</dd>
                        </div>
                        <div className="flex justify-between gap-2">
                          <dt className="text-slate-500">Amount</dt>
                          <dd className="tabular-nums font-medium">₹{Number(c.amount ?? 0).toLocaleString("en-IN")}</dd>
                        </div>
                        <div className="flex justify-between gap-2">
                          <dt className="text-slate-500">Claim date</dt>
                          <dd>{c.claim_date}</dd>
                        </div>
                        <div className="flex justify-between gap-2">
                          <dt className="text-slate-500">Payroll period</dt>
                          <dd>{payrollPeriodLabel(c.claim_date, c.payroll_year, c.payroll_month)}</dd>
                        </div>
                        <div className="flex justify-between gap-2">
                          <dt className="text-slate-500">Status</dt>
                          <dd className="capitalize">{c.status === "paid" ? "Paid (payroll)" : c.status}</dd>
                        </div>
                      </dl>
                      {c.status === "approved" || c.status === "rejected" || c.status === "paid" ? (
                        <div className="mt-3 text-sm text-slate-700">
                          <span className="text-slate-500">Approver: </span>
                          {c.approverName || "—"}
                          {c.status === "paid" && c.paid_at && (
                            <span className="mt-1 block text-xs text-slate-500">{`Paid ${new Date(c.paid_at).toLocaleString()}`}</span>
                          )}
                          {c.status === "approved" && c.approved_at && (
                            <span className="mt-1 block text-xs text-slate-500">{`Approved ${new Date(c.approved_at).toLocaleString()}`}</span>
                          )}
                          {c.status === "rejected" && c.rejected_at && (
                            <span className="mt-1 block text-xs text-slate-500">{`Rejected ${new Date(c.rejected_at).toLocaleString()}`}</span>
                          )}
                          {c.status === "rejected" && c.rejection_reason && (
                            <span className="mt-1 block text-xs text-red-600">{c.rejection_reason}</span>
                          )}
                        </div>
                      ) : null}
                      <div className="mt-3">
                        {c.attachment_url ? (
                          <a
                            href={c.attachment_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-sm font-medium text-emerald-700 underline"
                          >
                            View attachment
                          </a>
                        ) : (
                          <span className="text-sm text-slate-400">No attachment</span>
                        )}
                      </div>
                      {canApprove && c.status === "pending" && (
                        <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                          <button
                            type="button"
                            className="btn btn-primary text-sm"
                            disabled={reimbActionId === c.id}
                            onClick={() => actReimbursement(c.id, "approve")}
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            className="btn btn-outline text-sm"
                            disabled={reimbActionId === c.id}
                            onClick={() => actReimbursement(c.id, "reject")}
                          >
                            Reject
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
                {reimbClaimsTotal > listPageSize && (
                  <div className="mt-4 hidden border-t border-slate-200 pt-4 md:block">
                    <PaginationBar
                      page={reimbListPage}
                      total={reimbClaimsTotal}
                      pageSize={listPageSize}
                      onPageChange={setReimbListPage}
                    />
                  </div>
                )}
              </>
            )}
          </div>

          {reimbDialogOpen && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
              <button
                type="button"
                className="absolute inset-0 bg-black/40"
                aria-label="Close dialog"
                onClick={() => setReimbDialogOpen(false)}
              />
              <div
                role="dialog"
                aria-modal="true"
                className="relative z-10 max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl"
              >
                <div className="border-b border-slate-200 px-5 py-4">
                  <h3 className="text-base font-semibold text-slate-900">Request reimbursement</h3>
                  <p className="mt-1 text-sm text-slate-500">
                    All fields are required, including a proof attachment (max 8 MB). Payroll period is set from the
                    expense date.
                  </p>
                </div>
                <form noValidate onSubmit={submitReimbursement} className="p-5">
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      {canApprove && (
                        <div className="sm:col-span-2">
                          <label className="mb-1 block text-sm font-medium text-slate-700">
                            Employee <span className="text-red-500">*</span>
                          </label>
                          <select
                            value={reimbEmployeeUserId}
                            onChange={(e) => {
                              setReimbEmployeeUserId(e.target.value);
                              markTouched(setReimbTouched, "employee");
                            }}
                            onBlur={() => markTouched(setReimbTouched, "employee")}
                            className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none focus:ring-1 ${
                              reimbErrors.employee && (reimbSubmitted || reimbTouched.employee)
                                ? "border-red-300 focus:border-red-500 focus:ring-red-200"
                                : "border-slate-300 focus:border-emerald-500 focus:ring-emerald-500"
                            }`}
                          >
                            <option value="">Select employee</option>
                            {reimbEmployees.map((e) => (
                              <option key={e.id} value={e.id}>
                                {e.name || e.email}
                              </option>
                            ))}
                          </select>
                          {reimbErrors.employee && (reimbSubmitted || reimbTouched.employee) && (
                            <div className="mt-1 text-xs text-red-700">{reimbErrors.employee}</div>
                          )}
                        </div>
                      )}
                      <div className="sm:col-span-2">
                        <label className="mb-1 block text-sm font-medium text-slate-700">
                          Category <span className="text-red-500">*</span>
                        </label>
                        <input
                          value={reimbCat}
                          onChange={(e) => {
                            setReimbCat(e.target.value);
                            markTouched(setReimbTouched, "category");
                          }}
                          onBlur={() => markTouched(setReimbTouched, "category")}
                          placeholder="e.g. Travel, Medical, Meals"
                          className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none focus:ring-1 ${
                            reimbErrors.category && (reimbSubmitted || reimbTouched.category)
                              ? "border-red-300 focus:border-red-500 focus:ring-red-200"
                              : "border-slate-300 focus:border-emerald-500 focus:ring-emerald-500"
                          }`}
                        />
                        {reimbErrors.category && (reimbSubmitted || reimbTouched.category) && (
                          <div className="mt-1 text-xs text-red-700">{reimbErrors.category}</div>
                        )}
                      </div>
                      <div>
                        <label className="mb-1 block text-sm font-medium text-slate-700">
                          Amount (INR) <span className="text-red-500">*</span>
                        </label>
                        <input
                          type="number"
                          min={0}
                          step="0.01"
                          value={reimbAmount}
                          onChange={(e) => {
                            setReimbAmount(e.target.value);
                            markTouched(setReimbTouched, "amount");
                          }}
                          onBlur={() => markTouched(setReimbTouched, "amount")}
                          className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none focus:ring-1 ${
                            reimbErrors.amount && (reimbSubmitted || reimbTouched.amount)
                              ? "border-red-300 focus:border-red-500 focus:ring-red-200"
                              : "border-slate-300 focus:border-emerald-500 focus:ring-emerald-500"
                          }`}
                        />
                        {reimbErrors.amount && (reimbSubmitted || reimbTouched.amount) && (
                          <div className="mt-1 text-xs text-red-700">{reimbErrors.amount}</div>
                        )}
                      </div>
                      <div>
                        <label className="mb-1 block text-sm font-medium text-slate-700">
                          Expense / claim date <span className="text-red-500">*</span>
                        </label>
                        <DatePickerField
                          value={reimbClaimDate}
                          onChange={(v) => {
                            setReimbClaimDate(v);
                            markTouched(setReimbTouched, "claimDate");
                          }}
                          className="w-full"
                        />
                        {reimbErrors.claimDate && (reimbSubmitted || reimbTouched.claimDate) && (
                          <div className="mt-1 text-xs text-red-700">{reimbErrors.claimDate}</div>
                        )}
                        {reimbPayrollHint && (
                          <p className="mt-1.5 text-xs text-slate-600">
                            Included in the <span className="font-medium text-slate-800">{reimbPayrollHint}</span> payroll
                            when approved (based on this date).
                          </p>
                        )}
                      </div>
                      <div className="sm:col-span-2">
                        <label className="mb-1 block text-sm font-medium text-slate-700">
                          Description <span className="text-red-500">*</span>
                        </label>
                        <textarea
                          value={reimbDesc}
                          onChange={(e) => {
                            setReimbDesc(e.target.value);
                            markTouched(setReimbTouched, "description");
                          }}
                          onBlur={() => markTouched(setReimbTouched, "description")}
                          rows={3}
                          placeholder="Briefly describe the expense"
                          className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none focus:ring-1 ${
                            reimbErrors.description && (reimbSubmitted || reimbTouched.description)
                              ? "border-red-300 focus:border-red-500 focus:ring-red-200"
                              : "border-slate-300 focus:border-emerald-500 focus:ring-emerald-500"
                          }`}
                        />
                        {reimbErrors.description && (reimbSubmitted || reimbTouched.description) && (
                          <div className="mt-1 text-xs text-red-700">{reimbErrors.description}</div>
                        )}
                      </div>
                      <div className="sm:col-span-2">
                        <label className="mb-1 block text-sm font-medium text-slate-700">
                          Attachment <span className="text-red-500">*</span>{" "}
                          <span className="font-normal text-slate-500">(PDF or image, max 8 MB)</span>
                        </label>
                        <input
                          type="file"
                          accept=".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/*"
                          onChange={(e) => {
                            setReimbFile(e.target.files?.[0] ?? null);
                            markTouched(setReimbTouched, "attachment");
                          }}
                          onBlur={() => markTouched(setReimbTouched, "attachment")}
                          className={`w-full text-sm text-slate-600 file:mr-3 file:rounded file:border file:bg-slate-50 file:px-3 file:py-1.5 ${
                            reimbErrors.attachment && (reimbSubmitted || reimbTouched.attachment) ? "file:border-red-300" : "file:border-slate-300"
                          }`}
                        />
                        {reimbErrors.attachment && (reimbSubmitted || reimbTouched.attachment) && (
                          <div className="mt-1 text-xs text-red-700">{reimbErrors.attachment}</div>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="mt-4 flex flex-col gap-2">
                    {error && <p className="text-sm text-red-600">{error}</p>}
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        className="btn btn-outline"
                        onClick={() => setReimbDialogOpen(false)}
                        disabled={reimbSubmitting}
                      >
                        Cancel
                      </button>
                      <button type="submit" className="btn btn-primary" disabled={reimbSubmitting}>
                        {reimbSubmitting ? "Submitting…" : "Submit claim"}
                      </button>
                    </div>
                  </div>
                </form>
              </div>
            </div>
          )}

          {reimbRejectDialog && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
              <button
                type="button"
                className="absolute inset-0 bg-black/40"
                aria-label="Close dialog"
                onClick={() => setReimbRejectDialog(null)}
              />
              <div
                role="dialog"
                aria-modal="true"
                className="relative z-10 w-full max-w-lg rounded-xl border border-slate-200 bg-white shadow-xl"
              >
                <div className="border-b border-slate-200 px-5 py-4">
                  <h3 className="text-base font-semibold text-slate-900">Reject reimbursement</h3>
                  <p className="mt-1 text-sm text-slate-500">Reason is optional.</p>
                </div>
                <div className="space-y-3 p-5">
                  <input
                    type="text"
                    value={reimbRejectDialog.reason}
                    onChange={(e) => setReimbRejectDialog({ ...reimbRejectDialog, reason: e.target.value })}
                    placeholder="Reason"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                  <div className="flex justify-end gap-2">
                    <button type="button" className="btn btn-outline" onClick={() => setReimbRejectDialog(null)}>
                      Cancel
                    </button>
                    <button type="button" className="btn btn-primary" onClick={() => void submitReimbReject()}>
                      Reject
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
