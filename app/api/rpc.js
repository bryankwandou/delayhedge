// Server-side Helius devnet proxy: the key stays in the HELIUS_API_KEY env var, never in the browser bundle.
export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  const key = process.env.HELIUS_API_KEY;
  const url = key ? `https://devnet.helius-rpc.com/?api-key=${key}` : "https://api.devnet.solana.com";
  try {
    const body = typeof req.body === "string" ? req.body : JSON.stringify(req.body);
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body });
    res.status(r.status).setHeader("content-type", "application/json").send(await r.text());
  } catch (e) {
    res.status(502).json({ error: "upstream" });
  }
}
