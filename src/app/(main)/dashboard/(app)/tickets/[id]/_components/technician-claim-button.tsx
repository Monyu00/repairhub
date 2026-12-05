"use client";

import { useState } from "react";

import { useRouter } from "next/navigation";

import { Hand } from "lucide-react";
import { toast } from "sonner";

import { ClaimConfirmDialog } from "@/components/tickets/claim-confirm-dialog";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { TicketDetailActionCapability } from "@/server/tickets/capabilities";
import type { TicketRecord } from "@/server/tickets/query";

import { claimTicket } from "../_actions/ticket-actions";

interface TechnicianClaimButtonProps {
  ticket: TicketRecord;
  capability: TicketDetailActionCapability;
}

export function TechnicianClaimButton({ ticket, capability }: TechnicianClaimButtonProps) {
  const router = useRouter();
  const [isConfirming, setIsConfirming] = useState(false);
  const { enabled, disabledReason } = capability;

  const handleClaim = async (ticketId: string) => {
    try {
      const res = await claimTicket(ticketId);
      if (res.success) {
        toast.success("接單成功，案件已轉為維修中");
        router.refresh();
      }
      return res;
    } catch (err) {
      console.error("Failed to claim ticket:", err);
      return { success: false, error: "接單時發生網路錯誤，請稍後再試" };
    }
  };

  const claimButton = (
    <Button
      size="sm"
      variant={enabled ? "default" : "secondary"}
      disabled={!enabled}
      onClick={() => setIsConfirming(true)}
      className="gap-1.5 text-xs shadow-xs"
    >
      <Hand className="size-3.5" />
      <span>
        {enabled && "立即接單"}
        {!enabled && "已不可接單"}
      </span>
    </Button>
  );

  if (!enabled) {
    return (
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="inline-block cursor-not-allowed">{claimButton}</span>
          </TooltipTrigger>
          <TooltipContent side="bottom">
            <p>{disabledReason}</p>
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
    );
  }

  return (
    <>
      {claimButton}
      <ClaimConfirmDialog
        key={isConfirming ? ticket.id : "none"}
        ticket={isConfirming ? ticket : null}
        onConfirm={handleClaim}
        onClose={() => setIsConfirming(false)}
      />
    </>
  );
}
