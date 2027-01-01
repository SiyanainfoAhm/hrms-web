-- Employee visibility follows the effective-dated leave policy.
-- Existing policies remain visible, including Casual Leave.
alter table public."HRMS_leave_policies"
  add column if not exists show_to_employee boolean not null default true;

comment on column public."HRMS_leave_policies".show_to_employee is
  'When false, hide this policy from employee balances and leave request options. Managers retain access.';
