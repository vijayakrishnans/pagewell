import { clientSetups, mcpServerUrl } from "@web-console-next/lib/mcp-settings";
import { buildSettingsNav, flattenSettingsNav } from "@web-console-next/components/shell/settings-nav";

// The org's MCP page (PW7): the server address and each client's setup.
describe("mcp-settings", () => {
  it("puts /mcp on the API origin", () => {
    expect(mcpServerUrl("https://api.example.com")).toBe("https://api.example.com/mcp");
    expect(mcpServerUrl("https://api.example.com//")).toBe("https://api.example.com/mcp");
  });

  it("gives Claude, Claude Code and Cursor something to paste, all pointing at the server", () => {
    const s = clientSetups("https://api.example.com/mcp");
    expect(s.map((x) => x.id)).toEqual(["claude", "claude-code", "cursor", "other"]);
    expect(s[0]!.snippet).toBe("https://api.example.com/mcp");
    expect(s[1]!.snippet).toBe("claude mcp add --transport http pagewell https://api.example.com/mcp");
    expect(JSON.parse(s[2]!.snippet!)).toEqual({ mcpServers: { pagewell: { url: "https://api.example.com/mcp" } } });
    expect(s[3]!.snippet).toBeNull();
  });

  it("is in the Developer settings, next to API keys", () => {
    const links = flattenSettingsNav(buildSettingsNav("acme", false)).map((l) => l.href);
    expect(links).toContain("/orgs/acme/settings/mcp");
    expect(links.indexOf("/orgs/acme/settings/mcp")).toBe(links.indexOf("/orgs/acme/settings/api-keys") + 1);
  });
});
