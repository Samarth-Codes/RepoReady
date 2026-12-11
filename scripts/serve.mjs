import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { relative, resolve } from "node:path";

const root = resolve("out");
const contentTypes = { html: "text/html", js: "text/javascript", css: "text/css", svg: "image/svg+xml", png: "image/png", woff2: "font/woff2", txt: "text/plain", json: "application/json" };
const server = createServer(async (request, response) => {
  try {
    const path = decodeURIComponent(new URL(request.url ?? "/", "http://localhost").pathname);
    const file = resolve(root, "." + path, ...(path.endsWith("/") ? ["index.html"] : []));
    if (relative(root, file).startsWith("..")) throw new Error("File outside export");
    if (!path.endsWith("/") && (await stat(file)).isDirectory()) {
      response.writeHead(308, { Location: path + "/" });
      response.end();
      return;
    }
    const content = await readFile(file);
    const type = path === "/icon" ? "image/png" : contentTypes[file.split(".").at(-1)];
    response.writeHead(200, { "Content-Type": type ?? "application/octet-stream" });
    response.end(content);
  } catch {
    response.writeHead(404);
    response.end("Page not found");
  }
});
server.listen(Number(process.env.REPOREADY_PORT ?? 43173), "127.0.0.1");
