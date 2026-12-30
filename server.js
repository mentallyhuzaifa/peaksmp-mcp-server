import express from "express";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";

const PANEL_URL = (process.env.PTERO_PANEL_URL || "https://panel.arvyds.cloud").replace(/\/+$/, "");
const SERVER_ID = process.env.PTERO_SERVER_ID || "91a39e53";
const API_KEY = process.env.PTERO_API_KEY || "";

if (!API_KEY) {
  console.warn("[WARN] PTERO_API_KEY is not set. Set it in your host environment variables.");
}

const pteroHeaders = (extra = {}) => ({
  Authorization: `Bearer ${API_KEY}`,
  Accept: "application/json",
  ...extra,
});

async function pteroRequest(path, options = {}) {
  const url = `${PANEL_URL}/api/client/servers/${SERVER_ID}${path}`;
  const res = await fetch(url, {
    ...options,
    headers: pteroHeaders(options.headers || {}),
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Pterodactyl API ${res.status}: ${body.slice(0, 300)}`);
  }
  const ct = res.headers.get("content-type") || "";
  if (ct.includes("application/json")) return res.json();
  return res.text();
}

function buildMcpServer() {
  const mcp = new McpServer({
    name: "peaksmp-lifesteal-mcp",
    version: "1.0.0",
  });

  mcp.tool(
    "get_server_status",
    "Get live status, uptime, RAM, CPU, and disk usage for PeakSMP Lifesteal.",
    {},
    async () => {
      const [meta, stats] = await Promise.all([
        pteroRequest(""),
        pteroRequest("/resources"),
      ]);
      const a = meta.attributes;
      const r = stats.attributes.resources;
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                name: a.name,
                identifier: a.identifier,
                node: a.node,
                state: stats.attributes.current_state,
                uptime_ms: r.uptime,
                memory_gb: +(r.memory_bytes / 1024 ** 3).toFixed(2),
                memory_limit_mb: a.limits.memory,
                cpu_percent: +r.cpu_absolute.toFixed(2),
                cpu_limit_percent: a.limits.cpu,
                disk_gb: +(r.disk_bytes / 1024 ** 3).toFixed(2),
                disk_limit_mb: a.limits.disk,
                backup_limit: a.feature_limits.backups,
              },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  mcp.tool(
    "read_latest_log",
    "Read the last N lines of logs/latest.log from PeakSMP Lifesteal.",
    { lines: z.number().int().min(10).max(200).default(50) },
    async ({ lines }) => {
      const txt = await pteroRequest(
        `/files/contents?file=${encodeURIComponent("/logs/latest.log")}`
      );
      const tail = String(txt).split(/\r?\n/).slice(-lines).join("\n");
      return { content: [{ type: "text", text: tail }] };
    }
  );

  mcp.tool(
    "list_files",
    "List files and folders inside a directory on PeakSMP Lifesteal.",
    { directory: z.string().default("/") },
    async ({ directory }) => {
      const data = await pteroRequest(
        `/files/list?directory=${encodeURIComponent(directory)}`
      );
      const list = (data.data || []).map((x) => ({
        name: x.attributes.name,
        is_file: x.attributes.is_file,
        size: x.attributes.size,
        modified_at: x.attributes.modified_at,
      }));
      return { content: [{ type: "text", text: JSON.stringify(list, null, 2) }] };
    }
  );

  mcp.tool(
    "read_file",
    "Read text contents of a file on PeakSMP Lifesteal.",
    { path: z.string() },
    async ({ path }) => {
      const txt = await pteroRequest(
        `/files/contents?file=${encodeURIComponent(path)}`
      );
      return { content: [{ type: "text", text: String(txt).slice(0, 30000) }] };
    }
  );

  mcp.tool(
    "write_file",
    "Create or overwrite a text/config file on PeakSMP Lifesteal.",
    { path: z.string(), content: z.string() },
    async ({ path, content }) => {
      await pteroRequest(`/files/write?file=${encodeURIComponent(path)}`, {
        method: "POST",
        headers: { "Content-Type": "text/plain" },
        body: content,
      });
      return { content: [{ type: "text", text: `Saved ${path}` }] };
    }
  );

  mcp.tool(
    "send_console_command",
    "Send a command to the PeakSMP Lifesteal console.",
    { command: z.string() },
    async ({ command }) => {
      await pteroRequest("/command", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ command }),
      });
      return { content: [{ type: "text", text: `Executed: ${command}` }] };
    }
  );

  mcp.tool(
    "list_backups",
    "List all backups on PeakSMP Lifesteal.",
    {},
    async () => {
      const data = await pteroRequest("/backups?per_page=100");
      const items = (data.data || []).map((b) => ({
        uuid: b.attributes.uuid,
        name: b.attributes.name,
        size_gb: +(b.attributes.bytes / 1024 ** 3).toFixed(2),
        is_successful: b.attributes.is_successful,
        is_locked: b.attributes.is_locked,
        created_at: b.attributes.created_at,
      }));
      return { content: [{ type: "text", text: JSON.stringify(items, null, 2) }] };
    }
  );

  mcp.tool(
    "create_backup",
    "Create a new backup on PeakSMP Lifesteal.",
    { name: z.string().optional() },
    async ({ name }) => {
      const res = await pteroRequest("/backups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(name ? { name } : {}),
      });
      return { content: [{ type: "text", text: JSON.stringify(res.attributes, null, 2) }] };
    }
  );

  mcp.tool(
    "list_crash_reports",
    "List recent crash reports on PeakSMP Lifesteal.",
    {},
    async () => {
      const data = await pteroRequest(
        `/files/list?directory=${encodeURIComponent("/crash-reports")}`
      );
      const list = (data.data || [])
        .map((x) => ({
          name: x.attributes.name,
          size: x.attributes.size,
          modified_at: x.attributes.modified_at,
        }))
        .sort((a, b) => (b.modified_at || "").localeCompare(a.modified_at || ""));
      return { content: [{ type: "text", text: JSON.stringify(list.slice(0, 15), null, 2) }] };
    }
  );

  return mcp;
}

const app = express();
app.use(express.json({ limit: "2mb" }));

app.get("/", (_req, res) => {
  res.json({
    ok: true,
    service: "peaksmp-lifesteal-mcp",
    mcp_endpoint: "/mcp",
  });
});

app.post("/mcp", async (req, res) => {
  try {
    const mcp = buildMcpServer();
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    });
    res.on("close", () => {
      transport.close().catch(() => {});
      mcp.close().catch(() => {});
    });
    await mcp.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    console.error("MCP error:", err);
    if (!res.headersSent) {
      res.status(500).json({ error: String(err.message || err) });
    }
  }
});

const PORT = Number(process.env.PORT || 3000);
app.listen(PORT, () => {
  console.log(`PeakSMP MCP server listening on port ${PORT} -> /mcp`);
});
