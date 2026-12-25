/** Minimal RFC 6455 server side, no dependencies. Text frames only. */
import crypto from 'node:crypto';

const MAX_BACKLOG = 1024 * 1024;

function frame(text) {
  const payload = Buffer.from(text, 'utf8');
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.from([0x81, len]);
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

/** Encode once, send to many. */
export const encode = frame;

/**
 * Completes the handshake and returns a connection, or null when the request is not a WebSocket.
 * handlers: { onText(text), onClose() }
 */
export function accept(req, socket, handlers, maxBytes = 64 * 1024) {
  socket.on('error', () => socket.destroy());
  const key = req.headers['sec-websocket-key'];
  if (!key) {
    socket.destroy();
    return null;
  }
  const answer = crypto.createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
  socket.write(
    `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${answer}\r\n\r\n`
  );
  socket.setNoDelay(true);
  socket.setTimeout(0);

  const conn = {
    alive: true,
    closed: false,
    /** Bytes waiting for a slow receiver */
    get backlog() {
      return socket.writableLength;
    },
    write(encoded) {
      if (conn.closed) return;
      if (socket.writableLength > MAX_BACKLOG) socket.destroy();
      else socket.write(encoded);
    },
    send(text) {
      conn.write(frame(text));
    },
    ping() {
      if (!conn.closed) socket.write(Buffer.from([0x89, 0x00]));
    },
    close() {
      if (!conn.closed) socket.end(Buffer.from([0x88, 0x00]));
      finish();
    },
    destroy() {
      socket.destroy();
    },
  };
  const finish = () => {
    if (conn.closed) return;
    conn.closed = true;
    handlers.onClose();
  };

  let buffer = Buffer.alloc(0);
  let parts = [];
  let partBytes = 0;
  socket.on('data', (chunk) => {
    if (conn.closed) return;
    conn.alive = true;
    buffer = buffer.length ? Buffer.concat([buffer, chunk]) : chunk;
    while (buffer.length >= 2 && !conn.closed) {
      const fin = (buffer[0] & 0x80) !== 0;
      const opcode = buffer[0] & 0x0f;
      const masked = (buffer[1] & 0x80) !== 0;
      let len = buffer[1] & 0x7f;
      let at = 2;
      if (len === 126) {
        if (buffer.length < 4) return;
        len = buffer.readUInt16BE(2);
        at = 4;
      } else if (len === 127) {
        if (buffer.length < 10) return;
        len = Number(buffer.readBigUInt64BE(2));
        at = 10;
      }
      // Browsers always mask; anything else is not a WebSocket client
      if (!masked || len + partBytes > maxBytes) return socket.destroy();
      if (buffer.length < at + 4 + len) return;
      const mask = buffer.subarray(at, at + 4);
      const payload = Buffer.from(buffer.subarray(at + 4, at + 4 + len));
      for (let i = 0; i < len; i++) payload[i] ^= mask[i & 3];
      buffer = buffer.subarray(at + 4 + len);

      if (opcode === 0x8) return conn.close();
      if (opcode === 0x9) {
        if (len < 126) socket.write(Buffer.concat([Buffer.from([0x8a, len]), payload]));
      } else if (opcode === 0x1 || opcode === 0x0) {
        parts.push(payload);
        partBytes += len;
        if (fin) {
          const text = (parts.length === 1 ? parts[0] : Buffer.concat(parts)).toString('utf8');
          parts = [];
          partBytes = 0;
          handlers.onText(text);
        }
      }
    }
  });
  socket.on('close', finish);
  return conn;
}
