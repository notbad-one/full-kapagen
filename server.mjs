import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { emoteCatalog } from "./emote-catalog.mjs";
import { importDonationAlerts, ImportError } from "./da-import.mjs";

const types = {
  html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8", woff2: "font/woff2",
};
const assets = new Set([
  "index.html", "overlay.html", "styles.css", "config.js", "app.js", "overlay.js",
  "chat.js", "stage.js", "demo.js", "physics.js", "physics-editor.js", "seventv.js", "twemoji.js", "golos-cyrillic.woff2", "golos-latin.woff2",
]);

function json(response, status, value) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  response.end(JSON.stringify(value));
}

async function handleImport(request) {
  if (request.headers["content-type"]?.split(";")[0] !== "application/json") {
    throw new ImportError(415, "Ожидается ссылка из формы импорта.");
  }
  let body = "";
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    body += chunk;
    if (body.length > 16000) throw new ImportError(413, "Ссылка слишком длинная.");
  }
  let url;
  try { ({ url } = JSON.parse(body)); } catch { /* Handled by the value check. */ }
  if (typeof url !== "string") throw new ImportError(400, "Вставьте ссылку на виджет.");
  return importDonationAlerts(url);
}

const server = createServer(async (request, response) => {
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Referrer-Policy", "no-referrer");
  try {
    const { pathname, searchParams } = new URL(request.url, "http://localhost");
    if (pathname === "/api/import") {
      if (request.method !== "POST") return json(response, 405, { error: "Используйте форму импорта." });
      return json(response, 200, await handleImport(request));
    }
    if (request.method !== "GET") return json(response, 405, { error: "Метод не поддерживается." });
    if (pathname === "/api/emotes") {
      const room = searchParams.get("room") ?? "";
      if (room && !/^\d{1,20}$/.test(room)) return json(response, 400, { error: "Неверный ID канала." });
      return json(response, 200, await emoteCatalog(room, { sevenOnly: searchParams.get("refresh") === "seventv" }));
    }
    if (pathname === "/favicon.ico") {
      response.writeHead(204).end();
      return;
    }
    const filename = pathname === "/" ? "index.html" : pathname === "/overlay" ? "overlay.html" : pathname.slice(1);
    if (!assets.has(filename)) return json(response, 404, { error: "Страница не найдена." });
    const contents = await readFile(new URL(`./public/${filename}`, import.meta.url));
    response.writeHead(200, {
      "Content-Type": types[filename.split(".").at(-1)],
      "Cache-Control": "no-cache",
      "Content-Security-Policy": "default-src 'self'; img-src 'self' https:; style-src 'self' 'unsafe-inline'; connect-src 'self' wss://irc-ws.chat.twitch.tv https://events.7tv.io; frame-ancestors 'self'; base-uri 'none'; form-action 'self'",
    });
    response.end(contents);
  } catch (error) {
    const known = error instanceof ImportError;
    json(response, known ? error.status : 500, { error: known ? error.message : "Ошибка локального сервера." });
  }
});

const port = Number(process.env.PORT ?? 8787);
const host = process.env.KAPPAGEN_HOST ?? "127.0.0.1";
server.listen(port, host, () => {
  console.log(`Kappagen: http://${host}:${server.address().port}`);
});
