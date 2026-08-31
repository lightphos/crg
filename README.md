# CQC Syndication Report Generator

A React + Express application that fetches care location changes from the CQC Syndication API and produces a downloadable PDF report.

## Architecture

The CQC API (`api.service.cqc.org.uk`) blocks browser-side requests (no CORS headers). A small Express proxy server (port 3001) acts as a bridge — the React app calls it, and it forwards to CQC with the API key.

```
Browser (5173) → Express proxy (3001) → CQC API (api.service.cqc.org.uk)
```

## Quick Start

```bash
npm install
npm run dev      # starts both Vite (5173) AND the proxy (3001)
```

Then open **http://localhost:5173**.

## Scripts

| Command | Description |
|---|---|
| `npm run dev` | Starts proxy + Vite dev server together |
| `npm run server` | Starts the proxy server only |
| `npm run build` | TypeScript compile + Vite production build |
| `npm run preview` | Preview the production build |
| `npm start` | Starts the proxy server only |

## How It Works

1. **Enter your CQC primary key** (from the [CQC Developer Portal](https://api-portal.service.cqc.org.uk)).
2. **Select a date range** for changes.
3. **Fetch Changes** — the app:
   - Step 1: Paginate through `GET /changes/location` to collect all location IDs in the period.
   - Step 2: Batch-fetch full location details for each ID via `GET /locations/{id}`.
4. **Review** the summary and sample table.
5. **Download PDF Report** — generates a formatted A4 PDF with summary stats and a full table.

## Key Settings

- **Page Size**: IDs fetched per API call during the list phase (default 100).
- **Max Detail Fetches**: Cap on individual location lookups (default 50) — each lookup is one API call, so a large date range can produce many IDs. Increase to see more details.

## API Details

| Endpoint | Notes |
|---|---|
| `GET /changes/location` | Returns array of location IDs + pagination. Params: `startTimestamp`, `endTimestamp`, `page`, `perPage` |
| `GET /locations/{id}` | Returns full location record |
| Auth | `Ocp-Apim-Subscription-Key` header (passed via proxy) |

## Files

- `server.js` — Express proxy (forwards to CQC, handles CORS)
- `src/api.ts` — Client-side API layer
- `src/App.tsx` — Main React UI
- `src/pdf.ts` — PDF generation via pdfmake
- `src/types.ts` — TypeScript interfaces
- `src/index.css` — Styles