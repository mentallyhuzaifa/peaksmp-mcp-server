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
    throw new Error(`Pterodactyl API ${res.status}: ${body.slice(0, 400)}`);
  }
  if (res.status === 204) return { ok: true };
  const ct = res.headers.get("content-type") || "";
  if (ct.includes("application/json")) return res.json();
  return res.text();
}

const asText = (obj) => ({
  content: [{ type: "text", text: typeof obj === "string" ? obj : JSON.stringify(obj, null, 2) }],
});

function buildMcpServer() {
  const mcp = new McpServer({
    name: "peaksmp-lifesteal-mcp",
    version: "2.0.0",
  });

  // --- SERVER, POWER & CONSOLE ---
  mcp.tool(
    "get_server_status",
    "Get live status, uptime, RAM, CPU, disk usage, and limits for PeakSMP Lifesteal.",
    {},
    async () => {
      const [meta, stats] = await Promise.all([pteroRequest(""), pteroRequest("/resources")]);
      const a = meta.attributes;
      const r = stats.attributes.resources;
      return asText({
        name: a.name,
        identifier: a.identifier,
        node: a.node,
        state: stats.attributes.current_state,
        is_suspended: stats.attributes.is_suspended,
        uptime_ms: r.uptime,
        memory_gb: +(r.memory_bytes / 1024 ** 3).toFixed(2),
        memory_limit_mb: a.limits.memory,
        cpu_percent: +r.cpu_absolute.toFixed(2),
        cpu_limit_percent: a.limits.cpu,
        disk_gb: +(r.disk_bytes / 1024 ** 3).toFixed(2),
        disk_limit_mb: a.limits.disk,
        backup_limit: a.feature_limits.backups,
        allocation_limit: a.feature_limits.allocations,
        database_limit: a.feature_limits.databases,
      });
    }
  );

  mcp.tool(
    "power_action",
    "Send a power signal (start, stop, restart, or kill) to PeakSMP Lifesteal.",
    { signal: z.enum(["start", "stop", "restart", "kill"]) },
    async ({ signal }) => {
      await pteroRequest("/power", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ signal }),
      });
      return asText(`Power signal sent: ${signal}`);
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
      return asText(`Executed: ${command}`);
    }
  );

  mcp.tool(
    "get_activity_logs",
    "List recent panel activity logs for PeakSMP Lifesteal.",
    { per_page: z.number().int().min(1).max(50).default(20) },
    async ({ per_page }) => {
      const data = await pteroRequest(`/activity?per_page=${per_page}`);
      const items = (data.data || []).map((ev) => ({
        timestamp: ev.attributes.timestamp,
        event: ev.attributes.event,
        ip: ev.attributes.ip,
        properties: ev.attributes.properties,
      }));
      return asText(items);
    }
  );

  // --- LOGS & CRASH REPORTS ---
  mcp.tool(
    "read_latest_log",
    "Read the last N lines of logs/latest.log from PeakSMP Lifesteal.",
    { lines: z.number().int().min(10).max(300).default(60) },
    async ({ lines }) => {
      const txt = await pteroRequest(`/files/contents?file=${encodeURIComponent("/logs/latest.log")}`);
      return asText(String(txt).split(/\r?\n/).slice(-lines).join("\n"));
    }
  );

  mcp.tool(
    "list_crash_reports",
    "List recent crash reports on PeakSMP Lifesteal.",
    {},
    async () => {
      const data = await pteroRequest(`/files/list?directory=${encodeURIComponent("/crash-reports")}`);
      const list = (data.data || [])
        .map((x) => ({
          name: x.attributes.name,
          size: x.attributes.size,
          modified_at: x.attributes.modified_at,
        }))
        .sort((a, b) => (b.modified_at || "").localeCompare(a.modified_at || ""));
      return asText(list.slice(0, 20));
    }
  );

  mcp.tool(
    "read_crash_report",
    "Read contents of a specific crash report file inside /crash-reports.",
    { filename: z.string() },
    async ({ filename }) => {
      const txt = await pteroRequest(
        `/files/contents?file=${encodeURIComponent(`/crash-reports/${filename}`)}`
      );
      return asText(String(txt).slice(0, 30000));
    }
  );

  // --- FILES (FULL CRUD + ARCHIVE) ---
  mcp.tool(
    "list_files",
    "List files and folders inside a directory on PeakSMP Lifesteal.",
    { directory: z.string().default("/") },
    async ({ directory }) => {
      const data = await pteroRequest(`/files/list?directory=${encodeURIComponent(directory)}`);
      const list = (data.data || []).map((x) => ({
        name: x.attributes.name,
        is_file: x.attributes.is_file,
        size: x.attributes.size,
        modified_at: x.attributes.modified_at,
      }));
      return asText(list);
    }
  );

  mcp.tool(
    "read_file",
    "Read text contents of a file on PeakSMP Lifesteal.",
    { path: z.string() },
    async ({ path }) => {
      const txt = await pteroRequest(`/files/contents?file=${encodeURIComponent(path)}`);
      return asText(String(txt).slice(0, 30000));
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
      return asText(`Saved ${path}`);
    }
  );

  mcp.tool(
    "delete_files",
    "Delete one or more files/folders in a directory on PeakSMP Lifesteal.",
    { root: z.string().default("/"), files: z.array(z.string()).min(1) },
    async ({ root, files }) => {
      await pteroRequest("/files/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ root, files }),
      });
      return asText(`Deleted from ${root}: ${files.join(", ")}`);
    }
  );

  mcp.tool(
    "create_folder",
    "Create a new folder on PeakSMP Lifesteal.",
    { root: z.string().default("/"), name: z.string() },
    async ({ root, name }) => {
      await pteroRequest("/files/create-folder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ root, name }),
      });
      return asText(`Created folder ${root}/${name}`);
    }
  );

  mcp.tool(
    "rename_file",
    "Rename or move a file/folder on PeakSMP Lifesteal.",
    { root: z.string().default("/"), from: z.string(), to: z.string() },
    async ({ root, from, to }) => {
      await pteroRequest("/files/rename", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ root, files: [{ from, to }] }),
      });
      return asText(`Renamed ${from} -> ${to} in ${root}`);
    }
  );

  mcp.tool(
    "copy_file",
    "Copy a file on PeakSMP Lifesteal.",
    { location: z.string() },
    async ({ location }) => {
      await pteroRequest("/files/copy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ location }),
      });
      return asText(`Copied ${location}`);
    }
  );

  mcp.tool(
    "compress_files",
    "Compress files/folders into an archive on PeakSMP Lifesteal.",
    { root: z.string().default("/"), files: z.array(z.string()).min(1) },
    async ({ root, files }) => {
      const res = await pteroRequest("/files/compress", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ root, files }),
      });
      return asText(res.attributes || res);
    }
  );

  mcp.tool(
    "decompress_file",
    "Extract/unarchive a zip/tar.gz file on PeakSMP Lifesteal.",
    { root: z.string().default("/"), file: z.string() },
    async ({ root, file }) => {
      await pteroRequest("/files/decompress", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ root, file }),
      });
      return asText(`Decompressed ${file} in ${root}`);
    }
  );

  // --- BACKUPS (FULL CRUD + RESTORE) ---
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
        completed_at: b.attributes.completed_at,
      }));
      return asText(items);
    }
  );

  mcp.tool(
    "create_backup",
    "Create a new backup on PeakSMP Lifesteal.",
    {
      name: z.string().optional(),
      ignored: z.string().optional(),
      is_locked: z.boolean().optional(),
    },
    async ({ name, ignored, is_locked }) => {
      const body = {};
      if (name) body.name = name;
      if (ignored) body.ignored = ignored;
      if (typeof is_locked === "boolean") body.is_locked = is_locked;
      const res = await pteroRequest("/backups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      return asText(res.attributes);
    }
  );

  mcp.tool(
    "delete_backup",
    "Delete a backup by UUID on PeakSMP Lifesteal.",
    { uuid: z.string() },
    async ({ uuid }) => {
      await pteroRequest(`/backups/${encodeURIComponent(uuid)}`, { method: "DELETE" });
      return asText(`Deleted backup ${uuid}`);
    }
  );

  mcp.tool(
    "restore_backup",
    "Restore a backup by UUID on PeakSMP Lifesteal.",
    { uuid: z.string(), truncate: z.boolean().default(false) },
    async ({ uuid, truncate }) => {
      await pteroRequest(`/backups/${encodeURIComponent(uuid)}/restore`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ truncate }),
      });
      return asText(`Restore started for backup ${uuid} (truncate=${truncate})`);
    }
  );

  mcp.tool(
    "toggle_backup_lock",
    "Toggle lock status on a backup by UUID on PeakSMP Lifesteal.",
    { uuid: z.string() },
    async ({ uuid }) => {
      const res = await pteroRequest(`/backups/${encodeURIComponent(uuid)}/lock`, {
        method: "POST",
      });
      return asText(res.attributes || `Toggled lock for ${uuid}`);
    }
  );

  // --- NETWORK / ALLOCATIONS ---
  mcp.tool(
    "list_allocations",
    "List all network allocations (IPs, ports, notes, primary) on PeakSMP Lifesteal.",
    {},
    async () => {
      const data = await pteroRequest("/network/allocations");
      return asText((data.data || []).map((a) => a.attributes));
    }
  );

  mcp.tool(
    "create_allocation",
    "Create a new network allocation (port) on PeakSMP Lifesteal.",
    {},
    async () => {
      const res = await pteroRequest("/network/allocations", { method: "POST" });
      return asText(res.attributes);
    }
  );

  mcp.tool(
    "delete_allocation",
    "Delete a network allocation by ID on PeakSMP Lifesteal.",
    { allocation_id: z.number().int() },
    async ({ allocation_id }) => {
      await pteroRequest(`/network/allocations/${allocation_id}`, { method: "DELETE" });
      return asText(`Deleted allocation ${allocation_id}`);
    }
  );

  mcp.tool(
    "set_primary_allocation",
    "Set an allocation as primary by ID on PeakSMP Lifesteal.",
    { allocation_id: z.number().int() },
    async ({ allocation_id }) => {
      const res = await pteroRequest(`/network/allocations/${allocation_id}/primary`, {
        method: "POST",
      });
      return asText(res.attributes);
    }
  );

  mcp.tool(
    "update_allocation_note",
    "Update notes on a network allocation by ID on PeakSMP Lifesteal.",
    { allocation_id: z.number().int(), notes: z.string() },
    async ({ allocation_id, notes }) => {
      const res = await pteroRequest(`/network/allocations/${allocation_id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notes }),
      });
      return asText(res.attributes);
    }
  );

  // --- STARTUP, SCHEDULES, DATABASES, SUBUSERS ---
  mcp.tool(
    "list_startup_variables",
    "List startup command and environment variables on PeakSMP Lifesteal.",
    {},
    async () => {
      const data = await pteroRequest("/startup");
      return asText({
        startup_command: data.meta?.startup_command,
        variables: (data.data || []).map((v) => v.attributes),
      });
    }
  );

  mcp.tool(
    "update_startup_variable",
    "Update a startup environment variable on PeakSMP Lifesteal.",
    { key: z.string(), value: z.string() },
    async ({ key, value }) => {
      const res = await pteroRequest("/startup/variable", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key, value }),
      });
      return asText(res.attributes);
    }
  );

  mcp.tool(
    "list_schedules",
    "List scheduled tasks on PeakSMP Lifesteal.",
    {},
    async () => {
      const data = await pteroRequest("/schedules");
      return asText((data.data || []).map((s) => s.attributes));
    }
  );

  mcp.tool(
    "delete_schedule",
    "Delete a schedule by ID on PeakSMP Lifesteal.",
    { schedule_id: z.number().int() },
    async ({ schedule_id }) => {
      await pteroRequest(`/schedules/${schedule_id}`, { method: "DELETE" });
      return asText(`Deleted schedule ${schedule_id}`);
    }
  );

  mcp.tool(
    "list_databases",
    "List MySQL databases on PeakSMP Lifesteal.",
    {},
    async () => {
      const data = await pteroRequest("/databases");
      return asText((data.data || []).map((d) => d.attributes));
    }
  );

  mcp.tool(
    "list_subusers",
    "List subusers and their permissions on PeakSMP Lifesteal.",
    {},
    async () => {
      const data = await pteroRequest("/users");
      return asText((data.data || []).map((u) => ({
        uuid: u.attributes.uuid,
        username: u.attributes.username,
        email: u.attributes.email,
        permissions: u.attributes.permissions,
      })));
    }
  );

  return mcp;
}

const app = express();
app.use(express.json({ limit: "4mb" }));

app.get("/", (_req, res) => {
  res.json({
    ok: true,
    service: "peaksmp-lifesteal-mcp",
    version: "2.0.0",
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
  console.log(`PeakSMP MCP server v2.0.0 listening on port ${PORT} -> /mcp`);
});
