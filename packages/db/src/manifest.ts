import type { MigrationManifest } from "./types.js";

export const manifest: MigrationManifest = {
  version: 1,
  migrations: [
    {
      id: "000_control_baseline",
      context: "control",
      path: "000_control/up.sql",
      checksum:
        "c7f11499fa82d6fd2baa1af7fc75eeb73cd7be252af2e56841509c66001d638b",
      description:
        "Baseline control migration — creates the migration tracking schema",
    },
    {
      id: "010_identity_core",
      context: "identity",
      path: "010_identity_core/up.sql",
      checksum:
        "e8275904e2c60c42c6c977c208acd857086c6b93b35f552fd10e41ca16607872",
      description:
        "Identity persistence foundation — users, auth identities, login challenges, sessions",
    },
    {
      id: "020_membership_core",
      context: "membership",
      path: "020_membership_core/up.sql",
      checksum:
        "857bbac3e351b71a2549e6639127611e0918a16a6efe94fe0edb8d12dc7392d5",
      description:
        "Membership persistence foundation — organizations, members, invitations, role assignments",
    },
    {
      id: "030_events_audit_core",
      context: "events",
      path: "030_events_audit_core/up.sql",
      checksum:
        "13c451ca150371f301a85c3a00b36689a6108f31da05c8d1a3fa64b3b1b6bfb4",
      description:
        "Events/audit persistence foundation — canonical event log and audit entry projections",
    },
    {
      id: "040_projects_core",
      context: "projects",
      path: "040_projects_core/up.sql",
      checksum:
        "f40bd14d98f399f0a0cfb6f82a5ac7be31792c74950e597bc90ffe6a6ead3949",
      description:
        "Projects persistence foundation — projects and environments tables with tenant isolation",
    },
    {
      id: "050_identity_security_events",
      context: "identity",
      path: "050_identity_security_events/up.sql",
      checksum:
        "e97f0dc7d4e7f3e246bbdd80f041a64a178949281e30c9e94ceb8a64d9472009",
      description:
        "Identity-owned security-event source facts — pre-organization user activity log",
    },
    {
      id: "060_identity_api_keys",
      context: "identity",
      path: "060_identity_api_keys/up.sql",
      checksum:
        "9adceb6281c2f88449415dceba7f387e16591ffbc115d6199a5efce4acf92aff",
      description:
        "Identity-owned service principals and API keys — org-bound automation actors and credential persistence",
    },
    {
      id: "070_config_settings_flags",
      context: "config",
      path: "070_config_settings_flags/up.sql",
      checksum:
        "0996c9c8e483b1aff84a2b17e4176eaa21316f3c9834070eaee78c23c0b18a48",
      description:
        "Config persistence foundation — scoped settings, feature flags, and secret metadata",
    },
    {
      id: "080_webhooks_core",
      context: "webhooks",
      path: "080_webhooks_core/up.sql",
      checksum:
        "c9157f4836d229b73dd3918b0b090fc776e0ba73727a876e37a2b6c1b098a38a",
      description:
        "Webhook persistence foundation — endpoints, subscriptions, and delivery attempts",
    },
    {
      id: "090_webhooks_delivery",
      context: "webhooks",
      path: "090_webhooks_delivery/up.sql",
      checksum:
        "79ea5500c1e5dff36f70ad6a3f63f4335c1423c4695ca0ac5b60942d6f20cce4",
      description:
        "Webhook delivery runtime — fixes event_id type, adds dispatch cursor and delivery indexes",
    },
    {
      id: "100_metering_foundation",
      context: "metering",
      path: "100_metering_foundation/up.sql",
      checksum:
        "f5448db51935ade1fab8670a27c1104d20b07d0003608550d1749a013f0ac6b9",
      description:
        "Metering persistence foundation — usage records, rollups, quota definitions, and quota violations",
    },
    {
      id: "110_billing_foundation",
      context: "billing",
      path: "110_billing_foundation/up.sql",
      checksum:
        "446e002fada272b2488c745eb855f49685e7f9899297c8df7e39f25ad591e06f",
      description:
        "Billing persistence foundation — provider-neutral plans, billing customers, subscriptions, invoices, and entitlements",
    },
    {
      id: "120_notifications_core",
      context: "notifications",
      path: "120_notifications_core/up.sql",
      checksum:
        "ca99fc52528d2697885776096ee0d0b2b46cab6c18ca37cfc6e46ed4cf0b4d59",
      description:
        "Notifications persistence foundation — preferences, notifications, attempts, suppressions",
    },
    {
      id: "130_webhook_secret_rotation_grace",
      context: "webhooks",
      path: "130_webhook_secret_rotation_grace/up.sql",
      checksum:
        "de5929da0705b34ae3ac94ce978705c857d232997f553ed4abd92996b9ba8134",
      description:
        "Dual-secret rotation window — adds previous_secret_{ciphertext,version,expires_at} for grace-period delivery signing",
    },
    {
      id: "140_support_action_records",
      context: "support",
      path: "140_support_action_records/up.sql",
      checksum:
        "4379358a3692ebc734c1125c3d21c00c023185f42572351d7366f3292388b4b3",
      description:
        "Support persistence foundation — append-only audited support-action ledger owned by the admin-support worker",
    },
    {
      id: "150_entitlement_decision_observations",
      context: "billing",
      path: "150_entitlement_decision_observations/up.sql",
      checksum:
        "51950b97f41b5b03107cf1414a068e5d2a82901331f00687aa647139f40043d5",
      description:
        "Entitlement-decision observability — append-only, counts-only observation table (org × entitlement key × outcome) owned by the billing context",
    },
    {
      id: "160_identity_user_last_org",
      context: "identity",
      path: "160_identity_user_last_org/up.sql",
      checksum:
        "ebfead333c9a5ccfdc782744eef2911ae9c63c70358a8fccecbd8b545a851806",
      description:
        "Per-user last-viewed organization preference (nullable slug hint on identity_users) backing the console's cross-device default landing",
    },
    {
      id: "170_membership_org_parent",
      context: "membership",
      path: "170_membership_org_parent/up.sql",
      checksum:
        "33e280e66b1752832a434fb122d41733e1c325faa443e819a8b402ca63995581",
      description:
        "Optional parent-organization pointer (nullable parent_org_id on membership_organizations) — the dormant seam for the saas-multi-org-billing epic; NULL = standalone, no behavior change",
    },
    {
      id: "180_integrations_foundation",
      context: "integrations",
      path: "180_integrations_foundation/up.sql",
      checksum:
        "f0a65edf90d7d63349628335ca80ddf825555b1686c4873aa4f75ab633b8f2bd",
      description:
        "Integrations persistence foundation (IG0, dormant) — provider-agnostic connections, GitHub installation facts, repo links with branch→environment maps, the durable inbound-delivery inbox, and the encrypted installation-token cache",
    },
    {
      id: "190_integrations_delivery_attribution",
      context: "integrations",
      path: "190_integrations_delivery_attribution/up.sql",
      checksum:
        "b5ffe67f60e3486b9c733146c375341e757145b5d4381475256f1399328d81a0",
      description:
        "Connection pointer on the inbound-delivery inbox (nullable connection_id + partial index) — lets the per-connection delivery log scope precisely; attributed by the IG2 cron drain",
    },
    {
      id: "200_files_core",
      context: "files",
      path: "200_files_core/up.sql",
      checksum:
        "912407c98648428d3d270b471835e6da7d42aa802fa52fb47b39b92221538a85",
      description:
        "Pagewell drive foundation (PW2) — org-scoped folders, documents, versions (numbers from the primary key) and in-flight multipart uploads, with a 30-day soft-delete trash",
    },
    {
      id: "210_files_sharing",
      context: "files",
      path: "210_files_sharing/up.sql",
      checksum:
        "b8b29c0a4e81c6f2e5985d735a2efef2faf691b7d26fcabe13dad7d20d886fe3",
      description:
        "Pagewell drive sharing (PW3) — member and guest grants on folders and documents (inherited down the folder tree at read time), share links stored as token hashes with optional PBKDF2 passwords and expiry, link opens (hashed), and guests matched by verified email",
    },
    {
      id: "220_jobs_core",
      context: "jobs",
      path: "220_jobs_core/up.sql",
      checksum:
        "8fb4ff648b5ddafea84a73ed9c15449e7d8d0b8249f2f21f9851c5aa52c93d3c",
      description:
        "Pagewell heavy jobs (PW4) — one org-scoped row per PdfCraft operation run in the pdf-runner container: inputs (documents at fixed versions), options, status, the versions, documents or day-long result files it made, bounded errors",
    },
    {
      id: "230_files_link_lockout",
      context: "files",
      path: "230_files_link_lockout/up.sql",
      checksum:
        "9078902fc3fe0dddc56ef3cd3d81ae58c93bb6d580a337520b693f3d9c7141ad",
      description:
        "Share-link password lockout (PW-26) — wrong-password count and a lock time on files_links: 10 wrong passwords in a row lock a link for 15 minutes",
    },
    {
      id: "240_review_core",
      context: "review",
      path: "240_review_core/up.sql",
      checksum:
        "c5d998588108a6b27bc3409e3be2ea3c0bd8d91839f4a3dfb35b58aaf8b09d35",
      description:
        "Pagewell review (PW5) — comment threads anchored on a page of a version (carried forward or marked outdated), their comments with mentions, review requests and their reviewers",
    },
    {
      id: "250_sign_core",
      context: "sign",
      path: "250_sign_core/up.sql",
      checksum:
        "6ee769696061ebb8f905785311fd05257c6c28b754679f7725fa4fb5a7e82e2d",
      description:
        "Pagewell e-sign (PW6) — envelopes, their documents (versions and hashes frozen at send), signers with hashed single-use links and email codes, fields per signer, and the append-only hash-chained evidence log",
    },
    {
      id: "251_sign_sender",
      context: "sign",
      path: "251_sign_sender/up.sql",
      checksum:
        "19e192367d7617ac336fafba9484cc036a2030168033daa2809174f7ed3bfa49",
      description:
        "Pagewell e-sign (PW6) — the sender's email on an envelope, shown to signers and used to tell the sender of a decline or completion",
    },
    {
      id: "260_mcp_core",
      context: "mcp",
      path: "260_mcp_core/up.sql",
      checksum:
        "7a6380f0d82bf89421fce410a24ba6367493a689b35771ce441ba19160c60e60",
      description:
        "Pagewell remote MCP (PW7) — single-use confirmations (hashed) for destructive tools, bound to one principal, tool and arguments",
    },
    {
      id: "261_mcp_oauth",
      context: "mcp",
      path: "261_mcp_oauth/up.sql",
      checksum:
        "48bfa63710248c44219242ef85e7b2c8ffca2cacc22e835f3fd47ef1afd54c3e",
      description:
        "Pagewell remote MCP (PW7) — OAuth 2.1 for MCP clients: registered public clients, single-use PKCE codes, access and rotating refresh tokens by family (all hashed)",
    },
    {
      id: "262_mcp_key_settings",
      context: "mcp",
      path: "262_mcp_key_settings/up.sql",
      checksum:
        "f14ff4837733d1246dd2a886079571dbd92a769b2af772ab44af61cacd9721d3",
      description:
        "Pagewell remote MCP (PW7) — per-API-key settings: whether a key's destructive tools ask for a confirmation (on by default)",
    },
    {
      id: "270_ai_core",
      context: "ai",
      path: "270_ai_core/up.sql",
      checksum:
        "984cb2bddf9d3b8fe2f368dca2c60191c2476863c3f22985b9058d08b0caf1cd",
      description:
        "Pagewell chat with documents (PW8) — the search index: per document version and model, page chunks with 8-bit quantized embeddings, and each version's index state",
    },
    {
      id: "280_jobs_edit_ops",
      context: "jobs",
      path: "280_jobs_edit_ops/up.sql",
      checksum:
        "b82e746523b9b5d93267996ccc7e81b51cc89858b233b9a5219b604359dd9b0e",
      description:
        "Pagewell edit by chat (PW9) — job operations move and fill: the jobs table rebuilt with the wider operation check, rows copied",
    },
    {
      id: "290_spaces_core",
      context: "spaces",
      path: "290_spaces_core/up.sql",
      checksum:
        "c6dd610642e832393397e67cd6707e66a5a5a439a22829735c0f5cc179b63d8a",
      description:
        "Pagewell Spaces-lite (PW10) — spaces with an assistant prompt and summary, their documents, share links (hashed tokens), and what visitors opened and asked about",
    },
    {
      id: "300_identity_editor_tokens",
      context: "identity",
      path: "300_identity_editor_tokens/up.sql",
      checksum:
        "b796f8a52c7a75cce7cf69632a50efea6502f0b5b5158b58507508d5c4384aa6",
      description:
        "Pagewell editor tokens (PW11, risk PW-N) — short-lived tokens scoped to one org and one document, minted from a session, hashed",
    },
    {
      id: "301_sign_otp_limits",
      context: "sign",
      path: "301_sign_otp_limits/up.sql",
      checksum:
        "7bf5bea314f13c961e8c77de748927e5fac80a95095548380682df8c162c742d",
      description:
        "Pagewell e-sign (PW11, PW-57) — wrong codes and codes sent are counted over a signing link's life, so its email code cannot be brute-forced",
    },
    {
      id: "302_mcp_confirmation_approval",
      context: "mcp",
      path: "302_mcp_confirmation_approval/up.sql",
      checksum:
        "46cf84d96b64d70fb0e3f1f14e6cc77c2c17a64cefbe5bba740bb75ff5938d83",
      description:
        "Pagewell MCP (PW11, PW-58) — confirmations approved by a person in the console: approval id, the call's arguments, the decision",
    },
    {
      id: "303_mcp_oauth_code_family",
      context: "mcp",
      path: "303_mcp_oauth_code_family/up.sql",
      checksum:
        "ca4a4bcc33d8060eef4c9d6d8a963cc0416cefb8ea6b95b2e70da7fb81f8d48b",
      description:
        "Pagewell MCP OAuth (PW11, PW-60) — a code remembers its grant, so reusing it ends the grant",
    },
    {
      id: "304_spaces_view_time",
      context: "spaces",
      path: "304_spaces_view_time/up.sql",
      checksum:
        "6cb3b83dfdfd6e491d25a6aab6ea23ccd84625645f77d82e618c439fe85d37cf",
      description:
        "Pagewell spaces (PW-97) — seconds each visitor spent on each page of each document",
    },
    {
      id: "305_files_upload_keys",
      context: "files",
      path: "305_files_upload_keys/up.sql",
      checksum:
        "85bcebdf286b2328d9f5064cb8e35e6d41f6c8a8047b75e60ec1c103d91d1be1",
      description:
        "Pagewell drive (PW-104) — an upload key makes its document once; a retry returns it",
    },
    {
      id: "306_jobs_tool_op",
      context: "jobs",
      path: "306_jobs_tool_op/up.sql",
      checksum:
        "f1bd5d6bf1463856d7df21dc0427a32270a694e721b963a0e89f12879f85158a",
      description:
        "Pagewell jobs (PW-108) — the tool operation: one allowed engine tool by name, for MCP's tool_call",
    },
  ],
};
