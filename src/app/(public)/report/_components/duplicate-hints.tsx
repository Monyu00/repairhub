import Link from "next/link";

import { TriangleAlertIcon } from "lucide-react";

import { TicketStatusBadge } from "@/components/tickets/ticket-status-badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldLabel } from "@/components/ui/field";
import { formatTicketDate, formatTicketLocation } from "@/lib/formatters";
import type { TicketRecord } from "@/server/tickets/query";

interface DuplicateHintsProps {
  hints: TicketRecord[];
  confirmed: boolean;
  onConfirmedChange: (confirmed: boolean) => void;
}

export function DuplicateHints({ hints, confirmed, onConfirmedChange }: DuplicateHintsProps) {
  return (
    <section className="flex flex-col gap-3" aria-label="可能重複的報修">
      <Alert>
        <TriangleAlertIcon />
        <AlertTitle>發現可能重複的報修</AlertTitle>
        <AlertDescription>請先確認下列 Ticket 是否已涵蓋這個問題。</AlertDescription>
      </Alert>

      <input type="hidden" name="confirmed_duplicate_hint_ids" value={hints.map(({ id }) => id).join(",")} />

      <ul className="m-0 grid list-none gap-2 p-0">
        {hints.map((hint) => (
          <li key={hint.id}>
            <Link
              href={`/track/${hint.id}`}
              prefetch={false}
              className="border-border hover:border-primary/40 bg-card/40 focus-visible:ring-ring flex flex-col gap-2 rounded-lg border p-3 transition-colors outline-none focus-visible:ring-2"
            >
              <span className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-muted-foreground font-mono text-xs font-semibold">#{hint.id.slice(0, 8)}</span>
                <TicketStatusBadge status={hint.status} />
              </span>
              <span className="text-foreground line-clamp-2 text-xs">{hint.description}</span>
              <span className="text-muted-foreground text-xs">
                {hint.category.name} · {formatTicketLocation(hint)} · {formatTicketDate(hint.createdAt)}
              </span>
            </Link>
          </li>
        ))}
      </ul>

      <Field orientation="horizontal">
        <Checkbox
          id="confirmed_no_duplicate"
          name="confirmed_no_duplicate"
          checked={confirmed}
          onCheckedChange={(checked) => onConfirmedChange(checked === true)}
        />
        <FieldLabel htmlFor="confirmed_no_duplicate" className="font-normal">
          我確認這不是同一個問題，仍要新增報修單
        </FieldLabel>
      </Field>
    </section>
  );
}
