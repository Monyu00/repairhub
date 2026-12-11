# Notification preferences are role, item, and channel scoped

Supersedes ADR-0009 and ADR-0010 for preference shape and channel gating.

Personal Settings needs different switches for the same Account acting as Reporter, assigned Technician, or Admin. Each visible item now has separate In-app, Email, and Discord switches. Preferences stay in `profiles.notification_preferences` as nested JSON grouped by recipient role and item; legacy flat keys remain a fallback until the current role is saved.

## Considered Options

A separate preferences table would add joins, RLS, and migration surface for data that is only read inside notification SQL. A flat event key cannot distinguish "my Ticket status" from "all Ticket status" or "my reported Ticket status" from "assigned Ticket status".

## Consequences

- Event recipient rules do not change; preferences only narrow eligibility by recipient role, item, and channel.
- Own reported Tickets use the Reporter recipient role, even when the Account is an Admin or Technician.
- Admin "all Ticket status" includes new-ticket notices and falls back to the logical AND of legacy `ticket_status` and `new_ticket`.
- Reporter own-status includes Submission Confirmation and all Ticket status changes, including return-to-pending.
- Discord remains additionally gated by the verified Webhook and Social Notification Switch.
- Saving only writes the current recipient role's nested object, so settings for other roles are preserved but hidden.
- `ownTicketStatus` always writes the reporter nested group, even when saved by an Admin or Technician account — reporter-group semantics per the preference projection module, not the current role's group.
