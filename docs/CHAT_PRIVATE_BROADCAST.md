# Private chat Broadcast

Chat windows receive private Supabase Broadcast invalidations. The existing
authenticated HTTP routes remain the source of truth for messages, task results,
cancellation, ownership, attempts and version checks. Notifications contain only
a change kind and request ID; worker notifications contain a worker ID, status
and heartbeat timestamp. No script, dialogue, result JSON or credentials are sent.

`GET /api/std/ai-chat/realtime` resolves the owner through `requireStdUser`,
including its existing impersonation checks. It issues a receive-only topic token
for at most five minutes, bounded by the primary session expiry. Configure the
server-only sensitive environment variable `AIR_CHAT_REALTIME_SIGNING_JWK` with
an imported ES256 signing JWK trusted by this project's Auth service. The primary
in-use signing key does not need to rotate. Never place this key in a public env
variable or source control. The separate client awaits `realtime.setAuth()` before
subscribing, and never persists or replaces the main user's Auth session.

The scoped JWT retains `anon` database privileges with no user subject or email.
The additive RLS SELECT policy requires both its signed purpose and signed topic
to match `realtime.topic()`. There is no client INSERT policy. Trigger functions
live in the non-exposed `air_internal` schema with an empty search path and no
PUBLIC/anon/authenticated execute grant. Private channel namespaces stay isolated
from public channels. The global Realtime private-only setting need not change.

Subscribe first, then reconcile using the existing message and task/action version
cursors. Reconnection and token renewal reconcile again; pagination continues
until caught up. Changes arriving during a read cause one further read. Healthy
idle sockets do not poll chat state. Worker heartbeats update online status
locally and expire after 90 seconds. Hidden windows close their socket and recover
when visible. Disconnected windows use bounded backoff and a 60-second fallback;
401/403 stops recovery until the login scope changes.

The production progress panel refreshes on the same reconciled notifications.
It keeps the existing 10-second advance path only while a run is active; idle runs
do not poll. Unmount and epoch checks prevent a late read from advancing a task
for a previous owner. Production cancellation and expected-revision writes use
the existing server handlers unchanged.

Apply `supabase/migrations/20261222231314_chat_private_broadcast.sql` before
deploying the frontend. Existing frontend versions can keep polling during the
rollout. Open tabs adopt the new client when normally reloaded; do not force reload
editors with unsaved changes. Validate a private owner subscription, foreign and
anonymous rejection, client publishing rejection, reconnect delta recovery and
session expiry using real WebSockets. Use fixture tests for cancellation and
version conflicts rather than submitting production generation jobs.

Broadcast messages and connections have their own metering. Compare idle request
counts separately from total project traffic, DB CPU and final billed cost; a short
browser test alone does not establish a 24-hour billing reduction.
