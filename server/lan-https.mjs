import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

const port = Number(process.env.MYBILL_HTTPS_PORT || 5443);
const target = Number(process.env.MYBILL_WEB_PORT || 5173);
const dir = path.resolve("data/certs");
const keyFile = path.join(dir, "dev-key.pem");
const certFile = path.join(dir, "dev-cert.pem");

function lanAddresses() {
  const addresses = ["127.0.0.1"];
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const entry of entries || []) {
      if (entry.family === "IPv4" && !entry.internal) addresses.push(entry.address);
    }
  }
  return [...new Set(addresses)];
}

function ensureCert() {
  fs.mkdirSync(dir, { recursive: true });
  if (fs.existsSync(keyFile) && fs.existsSync(certFile)) return;
  const alt = ["DNS:localhost", ...lanAddresses().map((address) => `IP:${address}`)].join(",");
  execFileSync("openssl", [
    "req", "-x509", "-newkey", "rsa:2048", "-sha256", "-days", "825", "-nodes",
    "-keyout", keyFile,
    "-out", certFile,
    "-subj", "/CN=MyBill",
    "-addext", `subjectAltName=${alt}`,
  ], { stdio: "inherit" });
}

ensureCert();

const server = https.createServer(
  { key: fs.readFileSync(keyFile), cert: fs.readFileSync(certFile) },
  (req, res) => {
    const headers = { ...req.headers, host: `127.0.0.1:${target}` };
    const proxied = http.request(
      { hostname: "127.0.0.1", port: target, path: req.url, method: req.method, headers },
      (upstream) => {
        res.writeHead(upstream.statusCode || 502, upstream.headers);
        upstream.pipe(res);
      },
    );
    proxied.on("error", () => {
      if (!res.headersSent) res.writeHead(502);
      res.end("MyBill is not running.");
    });
    req.pipe(proxied);
  },
);

server.listen(port, "0.0.0.0", () => {
  for (const address of lanAddresses()) {
    if (address === "127.0.0.1") continue;
    console.log(`MyBill phone install https://${address}:${port}`);
  }
});
