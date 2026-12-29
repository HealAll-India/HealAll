import { caseStatusMeta } from "@/lib/ui/post-meta";

/** Where a case stands, as icon + word on its tone. */
export function CaseStatusBadge({ status }: { status: string }) {
  const { label, tone, Icon } = caseStatusMeta(status);
  return (
    <span className={`case-status case-status--${tone}`}>
      <Icon size={14} strokeWidth={2.25} aria-hidden="true" />
      {label}
    </span>
  );
}
