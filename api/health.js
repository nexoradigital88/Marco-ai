export default function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ ok: false, error: "METHOD_NOT_ALLOWED" });
  }
  return res.status(200).json({
    ok: true,
    service: "Marco API",
    version: "1.0.0",
    timestamp: new Date().toISOString()
  });
}
