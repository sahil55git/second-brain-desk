// Run only on a trusted shop LAN behind client-certificate authentication.
const https = require("node:https"),
  fs = require("node:fs"),
  path = require("node:path");
const {
  VAULT_DIR: dir,
  VAULT_KEY: key,
  VAULT_CERT: cert,
  VAULT_CA: ca,
  VAULT_BIND: host,
  VAULT_ORIGIN: origin,
} = process.env;
if (
  !dir ||
  !path.isAbsolute(dir) ||
  !host ||
  !origin ||
  new URL(origin).origin !== origin ||
  !origin.startsWith("https://")
)
  throw Error("Configure the private vault first");
fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
https
  .createServer(
    {
      key: fs.readFileSync(key),
      cert: fs.readFileSync(cert),
      ca: fs.readFileSync(ca),
      requestCert: true,
      rejectUnauthorized: true,
    },
    (req, res) => {
      const end = (n) => {
        res.writeHead(n);
        res.end();
      };
      if (
        !req.socket.authorized ||
        req.headers.origin !== origin ||
        req.url !== "/pending"
      )
        return end(403);
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Access-Control-Allow-Methods", "POST");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type");
      res.setHeader("Access-Control-Allow-Private-Network", "true");
      if (req.method === "OPTIONS") return end(204);
      if (
        req.method !== "POST" ||
        req.headers["content-type"] !== "application/json"
      )
        return end(400);
      let raw = "";
      req.setEncoding("utf8");
      req.on("data", (chunk) => {
        raw += chunk;
        if (raw.length > 262144) req.destroy();
      });
      req.on("end", () => {
        let ticket;
        try {
          ticket = JSON.parse(raw);
        } catch {
          return end(400);
        }
        const b = ticket?.body;
        if (
          b?.counterBill !== true ||
          b.kind !== "SALE" ||
          typeof b.clientId !== "string" ||
          !/^c[a-z0-9]{6,30}$/.test(b.clientId)
        )
          return end(400);
        try {
          fs.writeFileSync(path.join(dir, b.clientId + ".json"), raw, {
            flag: "wx",
            mode: 0o600,
            flush: true,
          });
          end(201);
        } catch (e) {
          end(e.code === "EEXIST" ? 409 : 503);
        }
      });
    },
  )
  .listen(8443, host);
