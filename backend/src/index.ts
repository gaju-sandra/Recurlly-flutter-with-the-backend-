import express from 'express';

// Create the server application.
const app = express();

// Read JSON request bodies (needed later for POST /subscriptions).
app.use(express.json());

// A test route: GET /health answers with a small JSON object.
app.get('/health', (req, res) => {
  res.json({ status: 'ok', time: new Date().toISOString() });
});

const PORT = 4000;

// '0.0.0.0' = accept connections from other devices on your Wi-Fi, not just this PC.
app.listen(PORT, '0.0.0.0', () => {
  console.log(`Recurrly API listening on http://localhost:${PORT}`);
});
