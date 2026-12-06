# Overdue tickets as derived state

Overdue is a derived marker for unresolved Pending or In Progress Tickets, not a new TicketStatus; adding it to the status enum would ripple through transitions, queries, reports, and notifications for a presentation-only state. SLA Extensions replace the overdue boundary and are recorded on the Ticket so vendor or parts delays can be excluded from escalation.
