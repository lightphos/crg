// Combined production server for the CQC Syndication Report app.
//
// Handles two roles:
//   1. API proxy — forwards requests to the CQC API (bypasses CORS)
//   2. Static file server — serves the built React app
//
// In production: both the API and the React app run from this single server.
// In development: only the API runs here; Vite serves the React app on port 5173.

import express from 'express';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3001;
const CQC_BASE = 'https://api.service.cqc.org.uk/public/v1';

// ── Express setup ───────────────────────────────────────────────────────────────

const app = express();
app.use(express.json());

// CORS: allow the Vite dev server during local development.
// In production (same origin) CORS is not needed.
const isProd = process.env.NODE_ENV === 'production' || !process.env.NODE_ENV;
if (!isProd) {
  app.use(cors({
    origin: [
      'http://localhost:5173',
      'http://localhost:4173',
      'http://localhost:3000',
    ],
    methods: ['GET', 'OPTIONS'],
    allowedHeaders: ['Ocp-Apim-Subscription-Key', 'Content-Type', 'Accept', 'Origin'],
  }));
}

// ── Health check ────────────────────────────────────────────────────────────────

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', target: CQC_BASE });
});

// ── GET /api/changes-within-timeframe ──────────────────────────────────────────

app.get('/api/changes-within-timeframe', async (req, res) => {
  const {
    startTimestamp,
    endTimestamp,
    top = '100',
    page = '1',
    organisationType = 'location',
    key,
  } = req.query;

  if (!key) {
    return res.status(400).json({ error: 'Missing required query param: key' });
  }
  if (!startTimestamp || !endTimestamp) {
    return res.status(400).json({
      error: 'Missing required query params: startTimestamp and endTimestamp (ISO 8601)',
    });
  }

  const params = new URLSearchParams({
    startTimestamp: String(startTimestamp),
    endTimestamp: String(endTimestamp),
    page: String(page),
    perPage: String(top),
  });

  const targetUrl = `${CQC_BASE}/changes/${organisationType}?${params.toString()}`;

  try {
    const upstream = await fetch(targetUrl, {
      headers: {
        'Ocp-Apim-Subscription-Key': String(key),
        Accept: 'application/json',
      },
    });

    const body = await upstream.text();

    const contentType = upstream.headers.get('content-type');
    if (contentType) res.setHeader('Content-Type', contentType);

    res.status(upstream.status).send(body);
  } catch (err) {
    console.error('[changes] upstream error:', err);
    res.status(502).json({ error: 'Upstream API request failed', detail: String(err) });
  }
});

// ── GET /api/location/:id ─────────────────────────────────────────────────────

app.get('/api/location/:id', async (req, res) => {
  const { id } = req.params;
  const { key } = req.query;

  if (!key) {
    return res.status(400).json({ error: 'Missing required query param: key' });
  }

  const targetUrl = `${CQC_BASE}/locations/${encodeURIComponent(String(id))}`;

  try {
    const upstream = await fetch(targetUrl, {
      headers: {
        'Ocp-Apim-Subscription-Key': String(key),
        Accept: 'application/json',
      },
    });

    const body = await upstream.text();
    res.status(upstream.status).send(body);
  } catch (err) {
    console.error(`[location ${id}] upstream error:`, err);
    res.status(502).json({ error: 'Upstream API request failed', detail: String(err) });
  }
});

// ── Static file serving (production build) ──────────────────────────────────────

// Serve built React app from dist/
const distPath = path.join(__dirname, 'dist');
app.use(express.static(distPath));

// SPA catch-all: serve index.html for any non-API route.
// This lets React Router handle client-side routing.
app.get('/api/*', (_req, res) => {
  res.status(404).json({ error: 'API route not found' });
});

app.get('*', (_req, res) => {
  res.sendFile(path.join(distPath, 'index.html'), (err) => {
    if (err) {
      res.status(404).send(
        'Build not found. Run: npm run build\nThen restart with: npm start',
      );
    }
  });
});

// ── Start ──────────────────────────────────────────────────────────────────────

app.listen(PORT, () => {
  console.log(`CQC Report server running on http://localhost:${PORT}`);
  console.log(`  → API proxy:  http://localhost:${PORT}/api`);
  console.log(`  → Static app: http://localhost:${PORT}/`);
  console.log(`  → CQC target: ${CQC_BASE}`);
});
