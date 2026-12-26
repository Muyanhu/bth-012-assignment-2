/**
 * Local static server: serves the page and ES module assets with the correct MIME types for npm start.
 */
import { spawn } from 'node:child_process';
import { readFile, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath, URL } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)));
const HOST = '127.0.0.1';
const PORT = Number.parseInt(process.env.PORT ?? '4173', 10) || 4173;
const OPEN_BROWSER = process.argv.includes('--open');

const MIME_TYPES = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.mjs', 'text/javascript; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.ico', 'image/x-icon'],
  ['.txt', 'text/plain; charset=utf-8'],
]);

function sendText(response, statusCode, message) {
  response.writeHead(statusCode, { 'Content-Type': 'text/plain; charset=utf-8' });
  response.end(message);
}

function openBrowser(url) {
  let command = 'xdg-open';
  let args = [url];

  if (process.platform === 'win32') {
    command = 'cmd';
    args = ['/c', 'start', '', 'msedge', url];
  } else if (process.platform === 'darwin') {
    command = 'open';
  }

  const child = spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: true });
  child.on('error', () => {
    console.log(`Open ${url} in Edge manually.`);
  });
  child.unref();
}

const server = createServer(async (request, response) => {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    sendText(response, 405, 'Method Not Allowed');
    return;
  }

  let pathname;
  try {
    pathname = decodeURIComponent(new URL(request.url ?? '/', `http://${HOST}:${PORT}`).pathname);
  } catch {
    sendText(response, 400, 'Bad Request');
    return;
  }

  // Treat directory-style URLs as the app entry point.
  if (pathname.endsWith('/')) {
    pathname += 'index.html';
  }

  if (pathname.split('/').some((part) => part.startsWith('.'))) {
    sendText(response, 404, 'Not Found');
    return;
  }

  const filePath = resolve(ROOT, `.${pathname}`);
  if (filePath !== ROOT && !filePath.startsWith(`${ROOT}${sep}`)) {
    sendText(response, 403, 'Forbidden');
    return;
  }

  try {
    const fileInfo = await stat(filePath);
    if (!fileInfo.isFile()) {
      sendText(response, 404, 'Not Found');
      return;
    }

    const body = await readFile(filePath);
    response.writeHead(200, {
      'Content-Type': MIME_TYPES.get(extname(filePath).toLowerCase()) ?? 'application/octet-stream',
      'Content-Length': body.length,
      'Cache-Control': 'no-store',
    });
    response.end(request.method === 'HEAD' ? undefined : body);
  } catch (error) {
    if (['ENOENT', 'ENOTDIR', 'EISDIR'].includes(error.code)) {
      sendText(response, 404, 'Not Found');
      return;
    }
    console.error(error);
    sendText(response, 500, 'Internal Server Error');
  }
});

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} is already in use. Close the other server, then try again.`);
  } else {
    console.error(error.message);
  }
  process.exitCode = 1;
});

server.listen(PORT, HOST, () => {
  const address = `http://${HOST}:${PORT}/`;
  console.log(`Relic Runner is running at ${address}`);
  console.log('Keep this window open while playing. Press Ctrl+C to stop.');
  if (OPEN_BROWSER) {
    openBrowser(address);
  }
});
