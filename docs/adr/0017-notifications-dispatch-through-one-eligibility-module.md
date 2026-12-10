# Ticket notifications dispatch through one eligibility module

Notification recipient rules, preference-item mapping, and per-channel eligibility for Ticket events previously lived in three resolvers, four triggers, and two enqueue helpers, so every rule change touched five places. All Ticket event notifications now dispatch through a single `notify_ticket_event` module: triggers and scheduled jobs only declare that an event happened, and the module resolves Recipient Roles, applies Notification Preferences, and writes In-app Notifications and Deliveries for all three channels.

## Considered Options

- Resolve-only helpers returning eligibility for triggers to write: keeps rule locality split across trigger loops; rejected.
- Per-event-family dispatch functions: no caller varies across families, so a single module with one interface wins.
