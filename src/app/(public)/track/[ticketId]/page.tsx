import { createAdminClient } from "@/lib/supabase/admin";
import { getReporterTransitionCapability, type ReporterTransitionDecision } from "@/server/tickets/capabilities";
import { getTicketDetail, resolvePublicTicketId } from "@/server/tickets/detail";

import { TicketNotFound } from "./_components/ticket-not-found";
import { TicketTracker } from "./_components/ticket-tracker";

interface TrackPageProps {
  params: Promise<{
    ticketId: string;
  }>;
}

function reporterActionDecision(
  detail: NonNullable<Awaited<ReturnType<typeof getTicketDetail>>>,
  transition: "confirmFix" | "reopen",
): ReporterTransitionDecision {
  return getReporterTransitionCapability(detail.ticket, { role: "reporter", emailMatches: null }, transition);
}

export default async function TrackPage({ params }: TrackPageProps) {
  const { ticketId } = await params;

  // Public tracking uses the admin adapter, then redacts Reporter and author data in the module.
  const supabase = createAdminClient();
  const resolvedTicketId = await resolvePublicTicketId(supabase, ticketId);

  if (!resolvedTicketId) return <TicketNotFound ticketId={ticketId} />;

  const detail = await getTicketDetail(supabase, resolvedTicketId, { role: null });

  if (!detail) return <TicketNotFound ticketId={ticketId} />;

  return (
    <TicketTracker
      detail={detail}
      reporterActions={{
        confirmFix: reporterActionDecision(detail, "confirmFix"),
        reopen: reporterActionDecision(detail, "reopen"),
      }}
    />
  );
}
