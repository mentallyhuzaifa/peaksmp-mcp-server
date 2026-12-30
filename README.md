# PeakSMP Lifesteal Remote MCP Server

Gemini **Customize Connectors** ke liye ready-to-deploy MCP server (`panel.arvyds.cloud`, server `91a39e53`).

## Easy Deploy (Render - Free)
1. Is folder ki files ko apne GitHub par ek **Private** repo mein upload karo.
2. [render.com](https://render.com) → **New +** → **Web Service** → apna repo select karo.
3. Environment Variables mein daalo:
   - `PTERO_PANEL_URL` = `https://panel.arvyds.cloud`
   - `PTERO_SERVER_ID` = `91a39e53`
   - `PTERO_API_KEY` = apni Pterodactyl Client API key (`ptlc_...`)
4. **Deploy** dabao → deploy hone ke baad jo `https://...onrender.com` URL mile, uske aage `/mcp` lagao:
   `https://<your-app>.onrender.com/mcp`

## Gemini Mein Connect Karna
1. Open: `https://gemini.google.com/customize/connectors`
2. Click **+ Custom**
3. Paste: `https://<your-app>.onrender.com/mcp`
4. Click **Next** → **Connect**
