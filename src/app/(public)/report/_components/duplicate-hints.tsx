import Link from "next/link";

import { TicketStatusBadge } from "@/components/tickets/ticket-status-badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { formatTicketLocation } from "@/lib/formatters";
import type { TicketRecord } from "@/server/tickets/query";

interface DuplicateHintsDialogProps {
  hints: TicketRecord[];
  confirmed: boolean;
  open: boolean;
  canSubmit: boolean;
  onConfirmedChange: (confirmed: boolean) => void;
  onOpenChange: (open: boolean) => void;
  onSubmitAnyway: () => void;
}

export function DuplicateHintsDialog({
  hints,
  confirmed,
  open,
  canSubmit,
  onConfirmedChange,
  onOpenChange,
  onSubmitAnyway,
}: DuplicateHintsDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[min(85dvh,40rem)] overflow-y-auto sm:max-w-md" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>發現可能重複的報修</DialogTitle>
          <DialogDescription>請先確認下列 Ticket 是否已涵蓋這個問題。</DialogDescription>
        </DialogHeader>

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
                  {hint.category.name} · {formatTicketLocation(hint)}
                </span>
              </Link>
            </li>
          ))}
        </ul>

        <Field orientation="horizontal">
          <Checkbox
            id="confirmed_no_duplicate"
            checked={confirmed}
            onCheckedChange={(checked) => onConfirmedChange(checked === true)}
          />
          <FieldLabel htmlFor="confirmed_no_duplicate" className="font-normal">
            我確認這不是同一個問題，仍要新增報修單
          </FieldLabel>
        </Field>

        {!canSubmit && <p className="text-muted-foreground text-xs">安全驗證完成後才能送出。</p>}

        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="outline">
              返回表單
            </Button>
          </DialogClose>
          <Button type="button" disabled={!canSubmit} onClick={onSubmitAnyway}>
            仍要新增報修單
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
