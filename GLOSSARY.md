# 南臺校園維修通報系統

A campus facility repair reporting and tracking system. Anyone can submit repair tickets (anonymously or logged in); technicians claim and resolve them; admins oversee the entire workflow.

## Language

### Core Entities

**Ticket**:
A repair request describing a broken or malfunctioning item at a Building, optionally narrowed to a Space. Created by a reporter, worked on by a technician, and closed after confirmation.
_Avoid_: Case, order, work order, report

**Ticket Detail**:
The complete current view of one Ticket, including its status, location, Equipment, repair progress, photos, notes, and Rating where applicable. Reporter contact information is visible only to permitted viewers.
_Avoid_: Ticket page, ticket view, ticket card

**Reporter**:
The person who submits a ticket. This is a behavior, not a system role — anyone (including technicians and admins) can be a reporter. All reporter contact fields are optional.
_Avoid_: Submitter, requester, user

**Technician**:
A user with the `technician` role who can view pending tickets, claim them, record repair progress, and submit closure.
_Avoid_: Repairman, worker, staff, maintenance personnel

**Admin**:
A user with the `admin` role who has full system access: assigning tickets, managing equipment, viewing reports, and managing system settings.
_Avoid_: Manager, supervisor, operator

**User Projection**:
The resolved read model for one account.
_Avoid_: User record, profile, auth user

**Account**:
The login identity and its profile state for one user. User Projection is the read model for one Account.
_Avoid_: User record, auth user, profile row

**Bulk Import**:
An admin file upload that creates many records at once, validates rows before writing, skips existing records, and reports valid, skipped, and failed rows.
_Avoid_: Batch update, migration, sync

**Default Password**:
The initial password assigned during Bulk Import, set to the full Email.
_Avoid_: temp password, generated password

**Password Change Required**:
An account state that blocks dashboard access until the account replaces an admin-assisted initial password.
_Avoid_: force reset, expired password

### Locations

**Building**:
A named location on campus that contains one or more spaces. The top level of the two-level location hierarchy. User-facing copy calls this “地點”.
_Avoid_: Venue, facility, block

**Space**:
A specific room, hallway, or area within a building. The bottom level of the location hierarchy. Each space can have its own QR code.
_Avoid_: Room (acceptable in casual use), location (too generic), area

**Location Catalog**:
The read model that presents Buildings together with their ordered Spaces.
_Avoid_: Location list, Building tree, location hierarchy

### Assets

**Equipment**:
A trackable physical asset installed in a space (e.g., projector, air conditioner). Has its own lifecycle data (purchase date, warranty, repair history) and can have its own QR code.
_Avoid_: Device, asset (acceptable in technical context), item

**Current Repair Status** (目前維修狀態):
The live repair state derived from an Equipment's open Ticket. In Progress wins over Pending; with no open Ticket, Equipment is Normal. Warranty expiry is separate.
_Avoid_: Repair history, latest repair, warranty status

**Category**:
A classification for repair requests (e.g., plumbing, electrical, HVAC). Stored in the database and manageable by admins. Technicians subscribe to categories they handle.
_Avoid_: Type, kind, tag

**Technician Queue** (維修人員待處理佇列):
The read model of Pending Tickets in Categories a Technician subscribes to; it is the source of the Kanban Board's Pending column.
_Avoid_: Pending list, work queue, realtime queue

**Queue Eligibility** (佇列資格):
The judgment of whether one Ticket belongs to a Technician's **Technician Queue**: the Ticket is Pending and its Category is one of that Technician's **Technician Category** entries.
_Avoid_: queue filter, claimable check, eligibility check

**Claimable Ticket** (可接單案件):
A Pending Ticket in one of a Technician's **Technician Category** entries that has no assigned Technician. Unlike the broader **Technician Queue**, it is always available for the Technician to Claim.
_Avoid_: claimable queue, available ticket, unassigned ticket

**Technician Category** (負責報修類別):
A Category that a Technician declares as part of their repair focus. Admins can see it when assigning, but may still assign outside it.
_Avoid_: Subscription, authorization, permission

**Category Deactivation**:
An admin disabling a Category from new repair reports while preserving its Ticket history. Reversible.
_Avoid_: Delete

**Category Deletion**:
Permanent removal of a Category. Allowed only when no Ticket references it; otherwise the Category must be deactivated.
_Avoid_: Deactivate

### Announcements

**Announcement**:
A system or operational notice published to internal staff or public visitors.
_Avoid_: Notice, Bulletin, News

**Audience**:
Target audience classification for an announcement, restricted to internal staff (`internal`), public visitors (`public`), or all (`all`).
_Avoid_: Target, Scope, Visibility

### Notifications

**Auth Email**:
System emails generated by Supabase Auth itself (e.g., signup confirmation, password reset). Distinct from ticket Deliveries.
_Avoid_: 通知信, notification (when referring to auth emails)

**Ticket Event** (票券事件):
A lifecycle occurrence of a Ticket (e.g. `new_ticket`, `in_progress`, `ticket_overdue`) that notification behavior keys off. Its identity is shared across **Delivery**, **In-app Notification**, and **Notification Preference**; each Ticket Event maps to recipient rules and presentation in one place.
_Avoid_: event type, notification event, event_name

**Notification Queue**:
The durable set of Deliveries created by Ticket lifecycle events.
_Avoid_: Notification log, mail queue, trigger chain

**Delivery**:
A single queued send for one Ticket event, recipient, and channel.
_Avoid_: Notification, message, attempt

**In-app Notification** (站內通知):
An account's record of one Ticket event shown in the bell dropdown. The recipient depends on the event: subscribed Technicians and Admins receive new Ticket notices, while the assigned Technician, the Ticket's Reporter, and Admins receive status changes. Read state is tracked per notification, and status or assignment notifications do not exclude the event's actor.
_Avoid_: Notification (ambiguous with Delivery), alert, push

**Recipient Role**:
The perspective used to interpret one **Delivery**: **Reporter**, **Technician**, or **Admin**. The same Account may have different recipient roles for different events on the same Ticket.
_Avoid_: sender role, user role (when describing notification wording)

**Submission Confirmation**:
The Delivery confirming to the Reporter that their Ticket was successfully created. Sent when the Ticket is ready for notifications, separate from the notice sent to subscribed Technicians.
_Avoid_: 報修成功信, receipt, acknowledgement

**Overdue Notice** (逾期通知):
The Delivery sent to Admins when an unresolved Ticket first becomes an **Overdue Ticket** or becomes overdue again after an **SLA Extension** expires.
_Avoid_: Overdue alert, late notice

**SLA Extension Notice** (維修延長通知):
The Delivery sent to Admins when the assigned **Technician** or an **Admin** changes a Ticket's **SLA Extension**.
_Avoid_: Delay notice, extension alert

**Notification Preference**:
A per-account, role-scoped setting for one notification item and channel (In-app Notification, Email, or Social Notification). It controls eligibility without changing the event's recipient rules; the Discord item remains gated by the Social Notification Switch. Data is grouped by recipient role, and legacy flat keys are used only as a fallback.
_Avoid_: Subscription, opt-out, notification setting, 通知訂閱

**Notification Eligibility** (通知資格):
The per-channel decision of whether one Ticket event may notify a recipient, made from the event's recipient rules and that recipient's **Notification Preference**. A **Delivery** or **In-app Notification** is created only for an eligible recipient.
_Avoid_: notification filter, gate, allowed check

**Ticket Status Preference**:
The Notification Preference item covering a Reporter's own Ticket status changes; it is stored under the Reporter recipient role even for an Admin or Technician. For a Reporter it also includes the Submission Confirmation, while an Admin separately controls all Ticket status changes and new Ticket notices.
_Avoid_: status notification, lifecycle switch

**Assigned Ticket Preference**:
The Technician's Notification Preference item for assignment and later status changes to Tickets assigned to them.
_Avoid_: my ticket switch, assignment preference

**Subscribed New Ticket Preference**:
The Technician's Notification Preference item for new Tickets in their subscribed Categories.
_Avoid_: new ticket switch, category notification

**Overdue Preference**:
The Admin's Notification Preference item for Overdue Notices.
_Avoid_: overdue setting, SLA overdue switch

**SLA Extension Preference**:
The Admin's Notification Preference item for SLA Extension Notices.
_Avoid_: extension setting, delayed ticket switch

**Social Notification** (社交通知):
A Ticket event sent to a configured Discord Webhook as a private or group-scoped message; never a public social media post.
_Avoid_: Social media notification, Discord notification, push

**Discord Webhook**:
A configured Discord endpoint bound to one Account and used as the target for Social Notifications.
_Avoid_: Social account, Discord login, channel binding

**Social Notification Target**:
The private Discord destination identified by a Discord Webhook; multiple Accounts may bind the same Target.
_Avoid_: Discord channel, Webhook URL, recipient account

**Social Notification Switch**:
The per-account channel switch that turns Social Notifications on only after a verified Discord Webhook exists.
_Avoid_: Social preference, Discord preference, webhook setting

### Workflow

**Completion Rate**:
The share of Tickets created in the selected report period whose current status is Completed or Closed.
_Avoid_: success rate, closure ratio

**Resolution Time**:
Elapsed time from Ticket creation to the Ticket's latest status update for Tickets that are Completed or Closed.
_Avoid_: handling time, duration

**Application Date**:
The Asia/Taipei calendar date used for business-day logic and date-based comparisons, independent of the viewer's local time zone.
_Avoid_: today, UTC date, browser date

**Claim**:
The act of a technician voluntarily taking ownership of a pending ticket. Atomic operation — only one technician can successfully claim a given ticket.
_Avoid_: Accept, take, pick up

**Kanban Board** (維修看板):
The Technician's page presenting active Tickets in two views: Board View and Table View. The Table View is for review; Claim and Completion happen on the Board View.
_Avoid_: task board, 看板管理, dashboard

**Board View** (看板視圖):
The Kanban Board's three-column view (Pending, In Progress, Completed) where Claim and Completion happen by dragging cards; it excludes Closed Tickets.
_Avoid_: kanban page, column view, dashboard

**Completion Summary**:
Technician-provided notes describing the repair, parts replaced, or follow-up recommendations recorded at Completion.
_Avoid_: Closure note, progress note, repair description

**Assignment**:
An admin manually designating a specific technician to handle a ticket. Unlike a claim, the technician does not choose — they are assigned.
_Avoid_: Dispatch, delegate, allocate

**Closure**:
The final resolution of a ticket. Happens when the reporter confirms the repair is satisfactory, or automatically after 7 days of no response following completion; an Admin or Technician may also confirm on the reporter's behalf.
_Avoid_: Resolution, completion (completion means repair is done, not that the ticket is closed)

**Reopen**:
The act of a reporter returning a completed ticket back to in-progress when the repair is incomplete or the issue persists.
_Avoid_: Reject, refile, renew

**Duplicate Hint**:
A candidate existing **Ticket** that may describe the same unresolved issue as a new report. It is advisory; the **Reporter** decides whether to open another **Ticket**.
_Avoid_: Duplicate ticket, duplicate report, similar ticket

**Return to Pending**:
An admin resetting an in-progress ticket back to pending status and clearing its assigned technician so it can be claimed or assigned again.
_Avoid_: Unassign, reset, withdraw

**Overdue Ticket** (逾期報修單):
An unresolved **Ticket** whose current **Pending** or **In Progress** state has exceeded its allowed repair window; three days for Pending and seven days for In Progress.
_Avoid_: Late ticket, SLA violation, overdue status

**Overdue Ticket Projection** (逾期報修單投影):
The derived read model of an unresolved Ticket's overdue timing and SLA Extension facts. Public viewers receive neither.
_Avoid_: Overdue calculation, overdue query, SLA status

**Overdue State Filter** (逾期狀態篩選):
A management filter option that selects unresolved Tickets whose current state is an **Overdue Ticket**. It combines with other Ticket status filters as a union; it is not a **Ticket Status**.
_Avoid_: Overdue status, overdue enum, late filter

**SLA Extension** (維修期限延長):
A reason-based adjustment that replaces an open Ticket's allowed repair window. The assigned **Technician** or an **Admin** may set it; only an Admin may clear it.
_Avoid_: Delay, pause, exemption

**Deactivation**:
An admin disabling a user account. The account and all its data are preserved, but the user can no longer log in. Reversible — an admin can reactivate the account at any time.
_Avoid_: Ban, suspend, delete, block

**Rating**:
An optional 1–5 star score a reporter provides when confirming a fix. Stored on the ticket. Collected only during reporter-initiated closure; auto-closed and unrated tickets are excluded from statistics. Cleared when a ticket is reopened.
_Avoid_: Review, feedback, survey, satisfaction score

### Ticket Statuses

**Pending** (`pending`):
A newly created ticket awaiting a technician to claim or an admin to assign it.

**In Progress** (`in_progress`):
A ticket that has been claimed or assigned and is actively being worked on.

**Completed** (`completed`):
Repair work is finished and the technician has submitted closure evidence (photos + notes). Awaiting reporter confirmation or auto-closure.

**Closed** (`closed`):
The ticket lifecycle is finished. Either the reporter confirmed satisfaction or the 7-day auto-close triggered.

**Cancelled** (`cancelled`):
The ticket was invalidated by an admin (e.g., duplicate, not actionable). Terminal state.

### Account

**Profile Role** (權限角色):
The privileged role assigned to an Account and read from its profile; auth metadata does not override it.
_Avoid_: auth role, metadata role

**Avatar** (頭像):
The image an account chooses to represent itself. Stored on the account profile and editable only by that account.
_Avoid_: Profile photo, user image, profile picture

**Personal Settings** (個人設定):
The screen where a logged-in account manages its own profile fields, Notification Preferences, and Account Security. Available to every account regardless of role; admin maintenance screens are separate.
_Avoid_: Account settings, my profile, preferences page, 帳號設定

**Account Security** (帳號安全):
The credential self-service part of Personal Settings: verifying the current Password, setting a new one, replacing an admin-assisted initial Password, and managing Passkeys. Excludes admin-issued resets, role, and activation state.
_Avoid_: Security settings, password settings, 密碼設定

**Passkey**:
A passwordless credential registered by an Account and verified by the user's device to sign in. Bound to the site's WebAuthn relying party.
_Avoid_: WebAuthn key, device key, 登入金鑰
