import '../../zodConfig'

  import { z } from "zod";

// <Schemas>
export type AccountDeleteRequest = z.infer<typeof AccountDeleteRequest>;
export const AccountDeleteRequest = z.object({ password: z.string() }).catchall(z.unknown());

export type ActivityEventResponse = z.infer<typeof ActivityEventResponse>;
export const ActivityEventResponse = z.object({ actor_display_name: z.string(), actor_id: z.uuid(), created_at: z.iso.datetime(), entity_id: z.uuid(), entity_type: z.string(), event_id: z.number().int(), event_type: z.string(), payload: z.record(z.string(), z.unknown()) }).catchall(z.unknown());

export type EventType = z.infer<typeof EventType>;
export const EventType = z.enum(["list.created", "list.updated", "list.deleted", "list.reordered", "list.item.created", "list.item.updated", "list.item.checked", "list.item.deleted", "list.item.reordered", "dashboard.created", "dashboard.updated", "dashboard.deleted", "dashboard.share_added", "dashboard.share_updated", "dashboard.share_removed", "calendar.event.created", "calendar.event.updated", "calendar.event.deleted", "calendar.event.occurrence.updated", "calendar.event.occurrence.cancelled", "calendar.tag.created", "calendar.tag.updated", "calendar.tag.deleted"]);

export type ChangedField = z.infer<typeof ChangedField>;
export const ChangedField = z.enum(["layout", "widgets", "name", "restored", "shares"]);

export type ActivitySsePayload = z.infer<typeof ActivitySsePayload>;
export const ActivitySsePayload = z.object({ changed_fields: z.array(ChangedField).nullable(), config: z.record(z.string(), z.unknown()).nullable(), dashboard_id: z.string().nullable(), item: z.record(z.string(), z.unknown()).nullable(), item_ids: z.array(z.string()).nullable(), list_id: z.string().nullable(), list_ids: z.array(z.string()).nullable(), origin_client_id: z.string().nullable(), values: z.record(z.string(), z.unknown()).nullable(), widget_id: z.string().nullable() }).partial().catchall(z.unknown());

export type ActivitySseEvent = z.infer<typeof ActivitySseEvent>;
export const ActivitySseEvent = z.object({ actor_display_name: z.string(), actor_id: z.string(), created_at: z.string(), entity_id: z.string(), entity_type: z.string(), entity_version: z.number().int(), event_id: z.number().int(), event_type: EventType, payload: ActivitySsePayload }).catchall(z.unknown());

export type AgendaWidgetConfig = z.infer<typeof AgendaWidgetConfig>;
export const AgendaWidgetConfig = z.object({  }).partial().catchall(z.unknown());

export type AgendaWidgetCreate = z.infer<typeof AgendaWidgetCreate>;
export const AgendaWidgetCreate = z.strictObject({ config: AgendaWidgetConfig.optional(), widget_type: z.literal("agenda") });

export type AgendaWidgetResponse = z.infer<typeof AgendaWidgetResponse>;
export const AgendaWidgetResponse = z.object({ config: AgendaWidgetConfig, created_at: z.iso.datetime(), dashboard_id: z.uuid(), id: z.uuid(), list_id: z.uuid().nullable().optional(), updated_at: z.iso.datetime(), widget_type: z.literal("agenda") }).catchall(z.unknown());

export type RecurrenceRule = z.infer<typeof RecurrenceRule>;
export const RecurrenceRule = z.object({ by_weekday: z.array(z.number().int()).nullable().optional(), count: z.number().int().min(1).max(1000).nullable().optional(), frequency: z.enum(["daily", "weekly", "monthly", "yearly"]), interval: z.number().int().min(1).max(366).default(1), until: z.iso.datetime().nullable().optional() }).catchall(z.unknown());

export type CalendarEventCreate = z.infer<typeof CalendarEventCreate>;
export const CalendarEventCreate = z.object({ all_day: z.boolean().default(false), dashboard_id: z.uuid(), description: z.string().max(5000).nullable().optional(), ends_at: z.iso.datetime(), location: z.string().max(200).nullable().optional(), participants: z.array(z.uuid()).max(50).optional(), recurrence: RecurrenceRule.nullable().optional(), starts_at: z.iso.datetime(), tag_id: z.uuid().nullable().optional(), timezone: z.string().min(1).max(100), title: z.string().min(1).max(200) }).catchall(z.unknown());

export type CalendarEventParticipantResponse = z.infer<typeof CalendarEventParticipantResponse>;
export const CalendarEventParticipantResponse = z.object({ display_name: z.string(), user_id: z.uuid() }).catchall(z.unknown());

export type TagColor = z.infer<typeof TagColor>;
export const TagColor = z.enum(["red", "orange", "amber", "lime", "emerald", "cyan", "blue", "violet", "pink"]);

export type CalendarTagResponse = z.infer<typeof CalendarTagResponse>;
export const CalendarTagResponse = z.object({ color: TagColor, id: z.uuid(), name: z.string() }).catchall(z.unknown());

export type CalendarEventResponse = z.infer<typeof CalendarEventResponse>;
export const CalendarEventResponse = z.object({ all_day: z.boolean(), created_at: z.iso.datetime(), created_by: z.uuid(), dashboard_id: z.uuid(), description: z.string().nullable(), end_date: z.iso.date().nullable().optional(), ends_at: z.iso.datetime(), id: z.uuid(), location: z.string().nullable(), participants: z.array(CalendarEventParticipantResponse).default([]), recurrence: RecurrenceRule.nullable(), start_date: z.iso.date().nullable().optional(), starts_at: z.iso.datetime(), tag: CalendarTagResponse.nullable().optional(), timezone: z.string(), title: z.string(), updated_at: z.iso.datetime(), updated_by: z.uuid() }).catchall(z.unknown());

export type CalendarEventUpdate = z.infer<typeof CalendarEventUpdate>;
export const CalendarEventUpdate = z.object({ all_day: z.boolean().nullable(), description: z.string().max(5000).nullable(), drop_changed_dates: z.boolean().default(false), ends_at: z.iso.datetime().nullable(), location: z.string().max(200).nullable(), participants: z.array(z.uuid()).max(50).nullable(), recurrence: RecurrenceRule.nullable(), starts_at: z.iso.datetime().nullable(), tag_id: z.uuid().nullable(), timezone: z.string().min(1).max(100).nullable(), title: z.string().min(1).max(200).nullable() }).partial().catchall(z.unknown());

export type CalendarOccurrenceResponse = z.infer<typeof CalendarOccurrenceResponse>;
export const CalendarOccurrenceResponse = z.object({ all_day: z.boolean(), created_by: z.uuid(), description: z.string().nullable(), end_date: z.iso.date().nullable().optional(), event_id: z.uuid(), is_exception: z.boolean(), location: z.string().nullable(), occurrence_end: z.iso.datetime(), occurrence_start: z.iso.datetime(), original_start: z.iso.datetime(), participants: z.array(CalendarEventParticipantResponse).default([]), recurring: z.boolean(), start_date: z.iso.date().nullable().optional(), tag: CalendarTagResponse.nullable().optional(), timezone: z.string(), title: z.string() }).catchall(z.unknown());

export type CalendarOccurrenceMutationResponse = z.infer<typeof CalendarOccurrenceMutationResponse>;
export const CalendarOccurrenceMutationResponse = z.object({ cancelled: z.boolean(), occurrence: CalendarOccurrenceResponse.nullable().optional() }).catchall(z.unknown());

export type CalendarOccurrenceUpdate = z.infer<typeof CalendarOccurrenceUpdate>;
export const CalendarOccurrenceUpdate = z.object({ all_day: z.boolean().nullable().optional(), cancelled: z.boolean().default(false), description: z.string().max(5000).nullable().optional(), ends_at: z.iso.datetime().nullable().optional(), location: z.string().max(200).nullable().optional(), occurrence_start: z.iso.datetime(), starts_at: z.iso.datetime().nullable().optional(), timezone: z.string().min(1).max(100).nullable().optional(), title: z.string().min(1).max(200).nullable().optional() }).catchall(z.unknown());

export type CalendarTagCreate = z.infer<typeof CalendarTagCreate>;
export const CalendarTagCreate = z.object({ color: TagColor, dashboard_id: z.uuid(), name: z.string().min(1).max(40) }).catchall(z.unknown());

export type CalendarTagUpdate = z.infer<typeof CalendarTagUpdate>;
export const CalendarTagUpdate = z.object({ color: TagColor.nullable(), name: z.string().min(1).max(40).nullable() }).partial().catchall(z.unknown());

export type CalendarWidgetConfig = z.infer<typeof CalendarWidgetConfig>;
export const CalendarWidgetConfig = z.object({ view: z.string().nullable() }).partial().catchall(z.unknown());

export type CalendarWidgetCreate = z.infer<typeof CalendarWidgetCreate>;
export const CalendarWidgetCreate = z.strictObject({ config: CalendarWidgetConfig.optional(), widget_type: z.literal("calendar") });

export type CalendarWidgetResponse = z.infer<typeof CalendarWidgetResponse>;
export const CalendarWidgetResponse = z.object({ config: CalendarWidgetConfig, created_at: z.iso.datetime(), dashboard_id: z.uuid(), id: z.uuid(), list_id: z.uuid().nullable().optional(), updated_at: z.iso.datetime(), widget_type: z.literal("calendar") }).catchall(z.unknown());

export type ClockWidgetConfig = z.infer<typeof ClockWidgetConfig>;
export const ClockWidgetConfig = z.object({ timezone: z.string().nullable() }).partial().catchall(z.unknown());

export type ClockWidgetConfigInput = z.infer<typeof ClockWidgetConfigInput>;
export const ClockWidgetConfigInput = z.object({ timezone: z.string().min(1).max(100).nullable() }).partial().catchall(z.unknown());

export type ClockWidgetCreate = z.infer<typeof ClockWidgetCreate>;
export const ClockWidgetCreate = z.strictObject({ config: ClockWidgetConfigInput.optional(), widget_type: z.literal("clock") });

export type ClockWidgetResponse = z.infer<typeof ClockWidgetResponse>;
export const ClockWidgetResponse = z.object({ config: ClockWidgetConfig, created_at: z.iso.datetime(), dashboard_id: z.uuid(), id: z.uuid(), list_id: z.uuid().nullable().optional(), updated_at: z.iso.datetime(), widget_type: z.literal("clock") }).catchall(z.unknown());

export type ConnectedSseEvent = z.infer<typeof ConnectedSseEvent>;
export const ConnectedSseEvent = z.object({ last_event_id: z.number().int().nullable() }).partial().catchall(z.unknown());

export type DashboardCreate = z.infer<typeof DashboardCreate>;
export const DashboardCreate = z.strictObject({ name: z.string().min(1).max(100) });

export type LayoutItem = z.infer<typeof LayoutItem>;
export const LayoutItem = z.object({ h: z.number().int(), i: z.string(), w: z.number().int(), x: z.number().int(), y: z.number().int() }).catchall(z.unknown());

export type ListWidgetConfig = z.infer<typeof ListWidgetConfig>;
export const ListWidgetConfig = z.object({ list_name: z.string().nullable(), list_type: z.string().nullable() }).partial().catchall(z.unknown());

export type ListWidgetResponse = z.infer<typeof ListWidgetResponse>;
export const ListWidgetResponse = z.object({ config: ListWidgetConfig, created_at: z.iso.datetime(), dashboard_id: z.uuid(), id: z.uuid(), list_id: z.uuid().nullable().optional(), updated_at: z.iso.datetime(), widget_type: z.literal("list") }).catchall(z.unknown());

export type DashboardCreatedResponse = z.infer<typeof DashboardCreatedResponse>;
export const DashboardCreatedResponse = z.object({ access_description: z.string().nullable().optional(), can_edit: z.boolean(), can_manage_shares: z.boolean(), created_at: z.iso.datetime(), id: z.uuid(), is_favorite: z.boolean(), is_shared: z.boolean().default(false), layout: z.array(LayoutItem), name: z.string(), updated_at: z.iso.datetime(), user_id: z.uuid(), version: z.number().int(), widgets: z.array(z.discriminatedUnion("widget_type", [AgendaWidgetResponse.extend({ widget_type: z.literal("agenda") }), CalendarWidgetResponse.extend({ widget_type: z.literal("calendar") }), ClockWidgetResponse.extend({ widget_type: z.literal("clock") }), ListWidgetResponse.extend({ widget_type: z.literal("list") })])) }).catchall(z.unknown());

export type DashboardMemberResponse = z.infer<typeof DashboardMemberResponse>;
export const DashboardMemberResponse = z.object({ display_name: z.string(), user_id: z.uuid() }).catchall(z.unknown());

export type DashboardResponse = z.infer<typeof DashboardResponse>;
export const DashboardResponse = z.object({ can_edit: z.boolean(), can_manage_shares: z.boolean(), id: z.uuid(), is_favorite: z.boolean(), is_shared: z.boolean(), layout: z.array(LayoutItem), name: z.string(), user_id: z.uuid(), version: z.number().int(), widgets: z.array(z.discriminatedUnion("widget_type", [AgendaWidgetResponse.extend({ widget_type: z.literal("agenda") }), CalendarWidgetResponse.extend({ widget_type: z.literal("calendar") }), ClockWidgetResponse.extend({ widget_type: z.literal("clock") }), ListWidgetResponse.extend({ widget_type: z.literal("list") })])) }).catchall(z.unknown());

export type DashboardSummary = z.infer<typeof DashboardSummary>;
export const DashboardSummary = z.object({ access_description: z.string().nullable().optional(), can_edit: z.boolean(), can_manage_shares: z.boolean(), created_at: z.iso.datetime(), id: z.uuid(), is_favorite: z.boolean(), is_shared: z.boolean().default(false), name: z.string(), updated_at: z.iso.datetime(), user_id: z.uuid(), version: z.number().int() }).catchall(z.unknown());

export type DashboardUpdate = z.infer<typeof DashboardUpdate>;
export const DashboardUpdate = z.strictObject({ name: z.string().min(1).max(100).nullable() }).partial();

export type EffectiveRole = z.infer<typeof EffectiveRole>;
export const EffectiveRole = z.enum(["viewer", "editor", "owner"]);

export type EmailChangeConfirmRequest = z.infer<typeof EmailChangeConfirmRequest>;
export const EmailChangeConfirmRequest = z.object({ token: z.string().min(1) }).catchall(z.unknown());

export type EmailChangeRequest = z.infer<typeof EmailChangeRequest>;
export const EmailChangeRequest = z.object({ new_email: z.email(), password: z.string() }).catchall(z.unknown());

export type ValidationError = z.infer<typeof ValidationError>;
export const ValidationError = z.object({ ctx: z.record(z.string(), z.unknown()).optional(), input: z.unknown().optional(), loc: z.array(z.union([z.string(), z.number().int()])), msg: z.string(), type: z.string() }).catchall(z.unknown());

export type HTTPValidationError = z.infer<typeof HTTPValidationError>;
export const HTTPValidationError = z.object({ detail: z.array(ValidationError) }).partial().catchall(z.unknown());

export type HealthResponse = z.infer<typeof HealthResponse>;
export const HealthResponse = z.object({ status: z.string() }).catchall(z.unknown());

export type InheritedDashboardAccessResponse = z.infer<typeof InheritedDashboardAccessResponse>;
export const InheritedDashboardAccessResponse = z.object({ dashboard_id: z.uuid(), dashboard_name: z.string() }).catchall(z.unknown());

export type InviteAcceptResponse = z.infer<typeof InviteAcceptResponse>;
export const InviteAcceptResponse = z.object({ dashboard_id: z.uuid(), dashboard_name: z.string(), role: EffectiveRole }).catchall(z.unknown());

export type ShareRole = z.infer<typeof ShareRole>;
export const ShareRole = z.enum(["viewer", "editor"]);

export type InviteCreate = z.infer<typeof InviteCreate>;
export const InviteCreate = z.strictObject({ role: ShareRole });

export type InviteCreatedResponse = z.infer<typeof InviteCreatedResponse>;
export const InviteCreatedResponse = z.object({ code: z.string(), created_at: z.iso.datetime(), expires_at: z.iso.datetime(), id: z.uuid(), role: ShareRole }).catchall(z.unknown());

export type InvitePreviewResponse = z.infer<typeof InvitePreviewResponse>;
export const InvitePreviewResponse = z.object({ dashboard_name: z.string(), invited_by: z.string(), role: ShareRole }).catchall(z.unknown());

export type InviteResponse = z.infer<typeof InviteResponse>;
export const InviteResponse = z.object({ created_at: z.iso.datetime(), expires_at: z.iso.datetime(), id: z.uuid(), role: ShareRole }).catchall(z.unknown());

export type ItemPriority = z.infer<typeof ItemPriority>;
export const ItemPriority = z.enum(["low", "medium", "high"]);

export type ItemReorder = z.infer<typeof ItemReorder>;
export const ItemReorder = z.strictObject({ item_ids: z.array(z.uuid()).min(1).max(1000) });

export type LayoutGesture = z.infer<typeof LayoutGesture>;
export const LayoutGesture = z.strictObject({ action: z.enum(["moved", "resized"]), widget_id: z.uuid() });

export type LayoutUpdate = z.infer<typeof LayoutUpdate>;
export const LayoutUpdate = z.object({ gesture: LayoutGesture.nullable().optional(), layout: z.array(LayoutItem), version: z.number().int() }).catchall(z.unknown());

export type ListType = z.infer<typeof ListType>;
export const ListType = z.enum(["checklist", "grocery", "todo"]);

export type ListCreate = z.infer<typeof ListCreate>;
export const ListCreate = z.object({ dashboard_id: z.uuid(), list_type: ListType, name: z.string().min(1).max(200) }).catchall(z.unknown());

export type ListItemAssigneeResponse = z.infer<typeof ListItemAssigneeResponse>;
export const ListItemAssigneeResponse = z.object({ display_name: z.string(), user_id: z.uuid() }).catchall(z.unknown());

export type ListItemResponse = z.infer<typeof ListItemResponse>;
export const ListItemResponse = z.object({ assigned_to: z.uuid().nullable(), assignee: ListItemAssigneeResponse.nullable(), category: z.string().nullable(), checked: z.boolean(), created_at: z.iso.datetime(), created_by: z.uuid(), due_date: z.iso.date().nullable(), id: z.uuid(), list_id: z.uuid(), priority: ItemPriority.nullable(), sort_order: z.number().int(), text: z.string(), updated_at: z.iso.datetime() }).catchall(z.unknown());

export type ListDetailResponse = z.infer<typeof ListDetailResponse>;
export const ListDetailResponse = z.object({ created_at: z.iso.datetime(), created_by: z.uuid(), dashboard_id: z.uuid(), id: z.uuid(), item_count: z.number().int(), items: z.array(ListItemResponse), list_type: ListType, name: z.string(), sort_order: z.number().int(), updated_at: z.iso.datetime() }).catchall(z.unknown());

export type ListItemCreate = z.infer<typeof ListItemCreate>;
export const ListItemCreate = z.object({ assigned_to: z.uuid().nullable().optional(), category: z.string().max(100).nullable().optional(), due_date: z.iso.date().nullable().optional(), priority: ItemPriority.nullable().optional(), text: z.string().min(1).max(2000) }).catchall(z.unknown());

export type ListItemUpdate = z.infer<typeof ListItemUpdate>;
export const ListItemUpdate = z.object({ assigned_to: z.uuid().nullable(), category: z.string().max(100).nullable(), checked: z.boolean().nullable(), due_date: z.iso.date().nullable(), priority: ItemPriority.nullable(), text: z.string().min(1).max(2000).nullable() }).partial().catchall(z.unknown());

export type ListReorder = z.infer<typeof ListReorder>;
export const ListReorder = z.strictObject({ dashboard_id: z.uuid(), list_ids: z.array(z.uuid()).min(1).max(1000) });

export type ListResponse = z.infer<typeof ListResponse>;
export const ListResponse = z.object({ created_at: z.iso.datetime(), created_by: z.uuid(), dashboard_id: z.uuid(), id: z.uuid(), item_count: z.number().int(), list_type: ListType, name: z.string(), sort_order: z.number().int(), updated_at: z.iso.datetime() }).catchall(z.unknown());

export type ListUpdate = z.infer<typeof ListUpdate>;
export const ListUpdate = z.strictObject({ name: z.string().min(1).max(200).nullable() }).partial();

export type ListWidgetCreateConfig = z.infer<typeof ListWidgetCreateConfig>;
export const ListWidgetCreateConfig = z.object({ list_name: z.string().nullable(), list_type: z.string().nullable(), name: z.string().nullable() }).partial().catchall(z.unknown());

export type ListWidgetCreate = z.infer<typeof ListWidgetCreate>;
export const ListWidgetCreate = z.strictObject({ config: ListWidgetCreateConfig.optional(), list_id: z.uuid().nullable().optional(), widget_type: z.literal("list") });

export type LoginRequest = z.infer<typeof LoginRequest>;
export const LoginRequest = z.object({ email: z.email(), password: z.string() }).catchall(z.unknown());

export type NotificationResponse = z.infer<typeof NotificationResponse>;
export const NotificationResponse = z.object({ body: z.string(), created_at: z.iso.datetime(), id: z.uuid(), read_at: z.iso.datetime().nullable(), reference_id: z.uuid().nullable(), reference_type: z.string().nullable(), title: z.string(), type: z.string() }).catchall(z.unknown());

export type NotificationPageResponse = z.infer<typeof NotificationPageResponse>;
export const NotificationPageResponse = z.object({ items: z.array(NotificationResponse), next_cursor: z.string().nullable() }).catchall(z.unknown());

export type NotificationSseEvent = z.infer<typeof NotificationSseEvent>;
export const NotificationSseEvent = z.object({ body: z.string(), created_at: z.string(), id: z.string(), read_at: z.string().nullable(), reference_id: z.string().nullable(), reference_type: z.string().nullable(), title: z.string(), type: z.string() }).catchall(z.unknown());

export type OwnerTransfer = z.infer<typeof OwnerTransfer>;
export const OwnerTransfer = z.object({ user_id: z.uuid() }).catchall(z.unknown());

export type PasswordChangeRequest = z.infer<typeof PasswordChangeRequest>;
export const PasswordChangeRequest = z.object({ current_password: z.string(), new_password: z.string().min(8).max(128) }).catchall(z.unknown());

export type PasswordResetConfirmRequest = z.infer<typeof PasswordResetConfirmRequest>;
export const PasswordResetConfirmRequest = z.object({ new_password: z.string().min(8).max(128), token: z.string().min(1) }).catchall(z.unknown());

export type PasswordResetRequest = z.infer<typeof PasswordResetRequest>;
export const PasswordResetRequest = z.object({ email: z.email() }).catchall(z.unknown());

export type PasswordResetTokenCheck = z.infer<typeof PasswordResetTokenCheck>;
export const PasswordResetTokenCheck = z.object({ token: z.string().min(1) }).catchall(z.unknown());

export type PasswordResetTokenStatus = z.infer<typeof PasswordResetTokenStatus>;
export const PasswordResetTokenStatus = z.object({ valid: z.boolean() }).catchall(z.unknown());

export type PreferencesUpdate = z.infer<typeof PreferencesUpdate>;
export const PreferencesUpdate = z.strictObject({ favorite_dashboard_ids: z.array(z.string()).nullable(), home_dashboard_id: z.string().nullable() }).partial();

export type PrincipalType = z.infer<typeof PrincipalType>;
export const PrincipalType = z.literal("user");

export type ProfileUpdate = z.infer<typeof ProfileUpdate>;
export const ProfileUpdate = z.strictObject({ display_name: z.string().nullable() }).partial();

export type ReadinessResponse = z.infer<typeof ReadinessResponse>;
export const ReadinessResponse = z.object({ database: z.boolean(), status: z.string() }).catchall(z.unknown());

export type RegisterRequest = z.infer<typeof RegisterRequest>;
export const RegisterRequest = z.object({ display_name: z.string(), email: z.email(), password: z.string().min(8).max(128) }).catchall(z.unknown());

export type RegistrationResponse = z.infer<typeof RegistrationResponse>;
export const RegistrationResponse = z.object({ email: z.string() }).catchall(z.unknown());

export type ResendVerificationRequest = z.infer<typeof ResendVerificationRequest>;
export const ResendVerificationRequest = z.object({ email: z.email() }).catchall(z.unknown());

export type ShareResponse = z.infer<typeof ShareResponse>;
export const ShareResponse = z.object({ created_at: z.iso.datetime(), granted_by: z.uuid(), id: z.uuid(), principal_id: z.uuid(), principal_name: z.string(), principal_type: PrincipalType, resource_id: z.uuid(), resource_type: z.string(), role: ShareRole }).catchall(z.unknown());

export type ResourceAccessResponse = z.infer<typeof ResourceAccessResponse>;
export const ResourceAccessResponse = z.object({ direct_shares: z.array(ShareResponse), inherited_dashboards: z.array(InheritedDashboardAccessResponse).default([]) }).catchall(z.unknown());

export type ResyncSseEvent = z.infer<typeof ResyncSseEvent>;
export const ResyncSseEvent = z.object({ last_event_id: z.number().int().nullable().optional(), reason: z.string(), scopes: z.array(z.string()).nullable().optional() }).catchall(z.unknown());

export type SessionCursor = z.infer<typeof SessionCursor>;
export const SessionCursor = z.object({ created_at: z.iso.datetime(), id: z.uuid() }).catchall(z.unknown());

export type SessionSummary = z.infer<typeof SessionSummary>;
export const SessionSummary = z.object({ created_at: z.iso.datetime(), device_name: z.string().nullable().optional(), expires_at: z.iso.datetime(), id: z.uuid(), is_current: z.boolean(), last_used_at: z.iso.datetime() }).catchall(z.unknown());

export type SessionPage = z.infer<typeof SessionPage>;
export const SessionPage = z.object({ items: z.array(SessionSummary), next_cursor: SessionCursor.nullable().optional() }).catchall(z.unknown());

export type ShareUpdate = z.infer<typeof ShareUpdate>;
export const ShareUpdate = z.object({ role: ShareRole }).catchall(z.unknown());

export type TrashedDashboardSummary = z.infer<typeof TrashedDashboardSummary>;
export const TrashedDashboardSummary = z.object({ deleted_at: z.iso.datetime(), id: z.uuid(), name: z.string(), purge_at: z.iso.datetime() }).catchall(z.unknown());

export type TrashedEventCursor = z.infer<typeof TrashedEventCursor>;
export const TrashedEventCursor = z.object({ deleted_at: z.iso.datetime(), id: z.uuid() }).catchall(z.unknown());

export type TrashedEventSummary = z.infer<typeof TrashedEventSummary>;
export const TrashedEventSummary = z.object({ dashboard_id: z.uuid(), deleted_at: z.iso.datetime(), id: z.uuid(), purge_at: z.iso.datetime(), recurring: z.boolean(), start_date: z.iso.date().nullable().optional(), starts_at: z.iso.datetime(), title: z.string() }).catchall(z.unknown());

export type TrashedEventPage = z.infer<typeof TrashedEventPage>;
export const TrashedEventPage = z.object({ items: z.array(TrashedEventSummary), next_cursor: TrashedEventCursor.nullable().optional() }).catchall(z.unknown());

export type TrashedListSummary = z.infer<typeof TrashedListSummary>;
export const TrashedListSummary = z.object({ dashboard_id: z.uuid(), deleted_at: z.iso.datetime(), id: z.uuid(), list_type: ListType, name: z.string(), purge_at: z.iso.datetime() }).catchall(z.unknown());

export type UnreadCountResponse = z.infer<typeof UnreadCountResponse>;
export const UnreadCountResponse = z.object({ count: z.number().int() }).catchall(z.unknown());

export type UserPreferences = z.infer<typeof UserPreferences>;
export const UserPreferences = z.object({ favorite_dashboard_ids: z.array(z.string()), home_dashboard_id: z.string().nullable() }).partial().catchall(z.unknown());

export type UserResponse = z.infer<typeof UserResponse>;
export const UserResponse = z.object({ display_name: z.string(), email: z.string(), email_verified_at: z.iso.datetime().nullable().optional(), id: z.uuid(), preferences: UserPreferences.optional() }).catchall(z.unknown());

export type VerifyEmailRequest = z.infer<typeof VerifyEmailRequest>;
export const VerifyEmailRequest = z.object({ token: z.string().min(1) }).catchall(z.unknown());

export type WidgetAddedResponse = z.infer<typeof WidgetAddedResponse>;
export const WidgetAddedResponse = z.object({ can_edit: z.boolean(), can_manage_shares: z.boolean(), created_list: ListResponse.nullable().optional(), id: z.uuid(), is_favorite: z.boolean(), is_shared: z.boolean(), layout: z.array(LayoutItem), name: z.string(), user_id: z.uuid(), version: z.number().int(), widgets: z.array(z.discriminatedUnion("widget_type", [AgendaWidgetResponse.extend({ widget_type: z.literal("agenda") }), CalendarWidgetResponse.extend({ widget_type: z.literal("calendar") }), ClockWidgetResponse.extend({ widget_type: z.literal("clock") }), ListWidgetResponse.extend({ widget_type: z.literal("list") })])) }).catchall(z.unknown());

export type WidgetConfigUpdate = z.infer<typeof WidgetConfigUpdate>;
export const WidgetConfigUpdate = z.object({ config: z.record(z.string(), z.unknown()) }).catchall(z.unknown());

// </Schemas>

  
  
  