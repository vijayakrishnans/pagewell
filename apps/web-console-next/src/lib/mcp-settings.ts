// The org's MCP page (PW7): the server address and the setup each client needs. Pure helpers.

/** The MCP endpoint on an API origin. */
export function mcpServerUrl(apiUrl: string): string {
  return `${apiUrl.replace(/\/+$/, "")}/mcp`;
}

export interface ClientSetup {
  id: "claude" | "claude-code" | "cursor" | "other";
  name: string;
  steps: string[];
  /** Text to copy, when the client takes some. */
  snippet: string | null;
}

/** How to connect each common client. All use OAuth: the person signs in here and picks the org. */
export function clientSetups(serverUrl: string): ClientSetup[] {
  return [
    {
      id: "claude",
      name: "Claude (claude.ai and the desktop app)",
      steps: ["Open Settings → Connectors → Add custom connector.", "Name it Pagewell and paste the server address.", "Choose Connect, sign in to Pagewell, pick this organization and allow."],
      snippet: serverUrl,
    },
    {
      id: "claude-code",
      name: "Claude Code",
      steps: ["Run this in a terminal, then /mcp in Claude Code to sign in."],
      snippet: `claude mcp add --transport http pagewell ${serverUrl}`,
    },
    {
      id: "cursor",
      name: "Cursor",
      steps: ["Add this to ~/.cursor/mcp.json (or the project's .cursor/mcp.json), then sign in when Cursor asks."],
      snippet: JSON.stringify({ mcpServers: { pagewell: { url: serverUrl } } }, null, 2),
    },
    {
      id: "other",
      name: "Scripts and other agents",
      steps: ["Create an API key (Settings → API keys) and send it as Authorization: Bearer <key> to the server address. A key acts as itself, with the role you give it."],
      snippet: null,
    },
  ];
}
