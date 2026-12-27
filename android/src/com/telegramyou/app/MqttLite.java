package com.telegramyou.app;

import java.io.BufferedInputStream;
import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;

import javax.net.ssl.SSLParameters;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.SSLSocketFactory;

/* Минимальный MQTT 3.1.1 поверх TCP+TLS (8883) или WebSocket+TLS (8884, путь /mqtt — как у веб-клиента).
   Никаких Android-зависимостей, чтобы клиент можно было проверить и на обычной JVM. */
public class MqttLite {
    public static class Packet {
        public int type;
        public int flags;
        public byte[] body;
    }

    private final String host;
    private final int port;
    private final boolean websocket;
    private final String wsPath;
    private final String clientId;
    private final int keepAlive;
    private final SecureRandom rnd = new SecureRandom();

    private SSLSocket ssl;
    private InputStream in;
    private OutputStream out;
    private boolean ws = false;
    private Ws wsIO;
    private volatile boolean closed = false;
    private int soTimeout = 0;

    public MqttLite(String host, int port, boolean websocket, String wsPath, String clientId, int keepAliveSec) {
        this.host = host;
        this.port = port;
        this.websocket = websocket;
        this.wsPath = (wsPath == null || wsPath.length() == 0) ? "/mqtt" : wsPath;
        this.clientId = clientId;
        this.keepAlive = keepAliveSec;
    }

    public void setSoTimeout(int ms) throws IOException {
        soTimeout = ms;
        if (ssl != null) ssl.setSoTimeout(ms);
    }

    public void connect(int timeoutMs) throws IOException {
        try {
            SSLSocketFactory sf = (SSLSocketFactory) SSLSocketFactory.getDefault();
            ssl = (SSLSocket) sf.createSocket();
            ssl.connect(new InetSocketAddress(host, port), timeoutMs);
            SSLParameters sp = ssl.getSSLParameters();
            sp.setEndpointIdentificationAlgorithm("HTTPS");
            ssl.setSSLParameters(sp);
            ssl.setSoTimeout(timeoutMs);
            ssl.startHandshake();
            in = new BufferedInputStream(ssl.getInputStream(), 8192);
            out = ssl.getOutputStream();
            if (websocket) {
                wsHandshake(timeoutMs);
                ws = true;
                wsIO = new Ws();
            }
            writeMqtt(buildConnect());
            ssl.setSoTimeout(timeoutMs);
            Packet p = readPacket();
            if (p == null || p.type != 2) throw new IOException("no CONNACK");
            if (p.body.length >= 2 && p.body[1] != 0) throw new IOException("CONNACK refused: " + p.body[1]);
            ssl.setSoTimeout(soTimeout);
        } catch (IOException e) {
            close();
            throw e;
        } catch (RuntimeException e) {
            close();
            throw new IOException("mqtt connect: " + e);
        }
    }

    public void subscribe(String topicFilter) throws IOException {
        byte[] tp = topicFilter.getBytes(StandardCharsets.UTF_8);
        byte[] body = new byte[2 + 2 + tp.length + 1];
        body[0] = 0; body[1] = 1; /* packet id 1 */
        body[2] = (byte) ((tp.length >> 8) & 0xFF); body[3] = (byte) (tp.length & 0xFF);
        System.arraycopy(tp, 0, body, 4, tp.length);
        body[4 + tp.length] = 0; /* qos 0 */
        writeMqtt(fixed(0x82, body));
    }

    public void publish(String topic, String payload, boolean retain) throws IOException {
        byte[] tp = topic.getBytes(StandardCharsets.UTF_8);
        byte[] pl = payload == null ? new byte[0] : payload.getBytes(StandardCharsets.UTF_8);
        byte[] body = new byte[2 + tp.length + pl.length];
        body[0] = (byte) ((tp.length >> 8) & 0xFF); body[1] = (byte) (tp.length & 0xFF);
        System.arraycopy(tp, 0, body, 2, tp.length);
        System.arraycopy(pl, 0, body, 2 + tp.length, pl.length);
        writeMqtt(fixed(0x30 | (retain ? 1 : 0), body));
    }

    public void ping() throws IOException {
        writeMqtt(new byte[] { (byte) 0xC0, 0x00 });
    }

    public Packet nextPacket() throws IOException {
        return readPacket();
    }

    public void close() {
        closed = true;
        try { if (ssl != null) ssl.close(); } catch (Exception e) { }
        ssl = null;
        in = null;
        out = null;
    }

    public boolean isClosed() { return closed; }

    /* ---------- MQTT кодирование ---------- */
    private static byte[] fixed(int headerByte, byte[] body) {
        byte[] out = new byte[body.length + 5];
        int h = 0;
        out[h++] = (byte) headerByte;
        int len = body.length;
        do {
            int d = len % 128;
            len /= 128;
            if (len > 0) d |= 128;
            out[h++] = (byte) d;
        } while (len > 0);
        System.arraycopy(body, 0, out, h, body.length);
        byte[] res = new byte[h + body.length];
        System.arraycopy(out, 0, res, 0, res.length);
        return res;
    }

    private byte[] buildConnect() {
        byte[] cid = clientId.getBytes(StandardCharsets.UTF_8);
        byte[] body = new byte[10 + 2 + cid.length];
        int h = 0;
        body[h++] = 0x00; body[h++] = 0x04; body[h++] = 'M'; body[h++] = 'Q'; body[h++] = 'T'; body[h++] = 'T';
        body[h++] = 0x04; /* уровень 3.1.1 */
        body[h++] = 0x02; /* clean session */
        body[h++] = (byte) ((keepAlive >> 8) & 0xFF); body[h++] = (byte) (keepAlive & 0xFF);
        body[h++] = (byte) ((cid.length >> 8) & 0xFF); body[h++] = (byte) (cid.length & 0xFF);
        System.arraycopy(cid, 0, body, h, cid.length);
        return fixed(0x10, body);
    }

    private void writeMqtt(byte[] pkt) throws IOException {
        if (out == null) throw new IOException("not connected");
        if (ws) {
            wsSend(0x2, pkt, 0, pkt.length);
        } else {
            synchronized (this) { out.write(pkt); out.flush(); }
        }
    }

    private int readOne() throws IOException {
        return ws ? wsIO.nextByte() : in.read();
    }

    private void readBody(byte[] b) throws IOException {
        if (ws) { wsIO.readFully(b, 0, b.length); return; }
        int o = 0;
        while (o < b.length) {
            int r = in.read(b, o, b.length - o);
            if (r < 0) throw new EOFException("mqtt eof");
            o += r;
        }
    }

    private Packet readPacket() throws IOException {
        int b0 = readOne();
        if (b0 < 0) throw new EOFException("mqtt eof");
        int mult = 1, rem = 0, cnt = 0, b;
        do {
            b = readOne();
            if (b < 0) throw new EOFException("mqtt eof");
            rem += (b & 127) * mult;
            mult *= 128;
            cnt++;
        } while ((b & 128) != 0 && cnt < 5);
        if (rem < 0 || rem > 8 * 1024 * 1024) throw new IOException("mqtt packet too big: " + rem);
        byte[] body = new byte[rem];
        readBody(body);
        Packet p = new Packet();
        p.type = (b0 >> 4) & 15;
        p.flags = b0 & 15;
        p.body = body;
        return p;
    }

    /* ---------- WebSocket поверх TLS ---------- */
    private void wsHandshake(int timeoutMs) throws IOException {
        byte[] keyBytes = new byte[16];
        rnd.nextBytes(keyBytes);
        String req = "GET " + wsPath + " HTTP/1.1\r\n" +
            "Host: " + host + ":" + port + "\r\n" +
            "Upgrade: websocket\r\n" +
            "Connection: Upgrade\r\n" +
            "Sec-WebSocket-Key: " + base64(keyBytes) + "\r\n" +
            "Sec-WebSocket-Protocol: mqtt\r\n" +
            "Sec-WebSocket-Version: 13\r\n\r\n";
        out.write(req.getBytes(StandardCharsets.ISO_8859_1));
        out.flush();
        ssl.setSoTimeout(timeoutMs);
        StringBuilder sb = new StringBuilder();
        while (true) {
            int b = in.read();
            if (b < 0) throw new EOFException("ws handshake closed");
            sb.append((char) b);
            if (sb.length() > 16384) throw new IOException("ws handshake too long");
            if (sb.length() >= 4 && sb.charAt(sb.length() - 4) == '\r' && sb.charAt(sb.length() - 3) == '\n' && sb.charAt(sb.length() - 2) == '\r' && sb.charAt(sb.length() - 1) == '\n') break;
        }
        String head = sb.toString();
        int nl = head.indexOf("\r\n");
        String status = nl > 0 ? head.substring(0, nl) : head;
        if (status.indexOf(" 101 ") < 0 && !status.endsWith(" 101")) throw new IOException("ws handshake failed: " + status);
    }

    private void wsSend(int opcode, byte[] payload, int off, int len) throws IOException {
        if (out == null) throw new IOException("not connected");
        synchronized (this) {
            byte[] hdr = new byte[14];
            int h = 0;
            hdr[h++] = (byte) (0x80 | opcode);
            if (len < 126) {
                hdr[h++] = (byte) (0x80 | len);
            } else if (len < 65536) {
                hdr[h++] = (byte) (0x80 | 126);
                hdr[h++] = (byte) ((len >> 8) & 0xFF);
                hdr[h++] = (byte) (len & 0xFF);
            } else {
                hdr[h++] = (byte) (0x80 | 127);
                long l = len;
                for (int i = 7; i >= 0; i--) hdr[h++] = (byte) ((l >> (8 * i)) & 0xFF);
            }
            byte[] mask = new byte[4];
            rnd.nextBytes(mask);
            out.write(hdr, 0, h);
            out.write(mask);
            byte[] masked = new byte[len];
            for (int i = 0; i < len; i++) masked[i] = (byte) (payload[off + i] ^ mask[i & 3]);
            out.write(masked);
            out.flush();
        }
    }

    private class Ws {
        private byte[] buf = new byte[0];
        private int pos = 0;

        private void fill() throws IOException {
            while (true) {
                int b0 = in.read();
                if (b0 < 0) throw new EOFException("ws eof");
                int b1 = in.read();
                if (b1 < 0) throw new EOFException("ws eof");
                int op = b0 & 0x0F;
                long len = b1 & 0x7F;
                if (len == 126) {
                    int x1 = in.read(), x2 = in.read();
                    if (x1 < 0 || x2 < 0) throw new EOFException("ws eof");
                    len = ((x1 & 0xFF) << 8) | (x2 & 0xFF);
                } else if (len == 127) {
                    len = 0;
                    for (int i = 0; i < 8; i++) {
                        int x = in.read();
                        if (x < 0) throw new EOFException("ws eof");
                        len = (len << 8) | (long) (x & 0xFF);
                    }
                }
                boolean masked = (b1 & 0x80) != 0;
                byte[] mk = new byte[4];
                if (masked) {
                    for (int i = 0; i < 4; i++) { int x = in.read(); if (x < 0) throw new EOFException("ws eof"); mk[i] = (byte) x; }
                }
                if (len < 0 || len > 16L * 1024 * 1024) throw new IOException("ws frame too big: " + len);
                byte[] p = new byte[(int) len];
                int o = 0;
                while (o < p.length) {
                    int r = in.read(p, o, p.length - o);
                    if (r < 0) throw new EOFException("ws eof");
                    o += r;
                }
                if (masked) for (int i = 0; i < p.length; i++) p[i] ^= mk[i & 3];
                if (op == 0x9) { try { wsSend(0xA, p, 0, p.length); } catch (IOException e) { } continue; }
                if (op == 0x8) throw new EOFException("ws close");
                if (op == 0x2 || op == 0x0 || op == 0x1) {
                    if (p.length == 0) continue;
                    buf = p; pos = 0;
                    return;
                }
            }
        }

        int nextByte() throws IOException {
            if (pos >= buf.length) fill();
            return buf[pos++] & 0xFF;
        }

        void readFully(byte[] dst, int off, int len) throws IOException {
            while (len > 0) {
                if (pos >= buf.length) fill();
                int n = Math.min(len, buf.length - pos);
                System.arraycopy(buf, pos, dst, off, n);
                pos += n; off += n; len -= n;
            }
        }
    }

    private static String base64(byte[] data) {
        final String alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        StringBuilder sb = new StringBuilder();
        int i = 0;
        while (i + 2 < data.length) {
            int n = ((data[i] & 0xFF) << 16) | ((data[i + 1] & 0xFF) << 8) | (data[i + 2] & 0xFF);
            sb.append(alphabet.charAt((n >> 18) & 63)).append(alphabet.charAt((n >> 12) & 63)).append(alphabet.charAt((n >> 6) & 63)).append(alphabet.charAt(n & 63));
            i += 3;
        }
        if (i + 1 == data.length) {
            int n = (data[i] & 0xFF) << 16;
            sb.append(alphabet.charAt((n >> 18) & 63)).append(alphabet.charAt((n >> 12) & 63)).append("==");
        } else if (i + 2 == data.length) {
            int n = ((data[i] & 0xFF) << 16) | ((data[i + 1] & 0xFF) << 8);
            sb.append(alphabet.charAt((n >> 18) & 63)).append(alphabet.charAt((n >> 12) & 63)).append(alphabet.charAt((n >> 6) & 63)).append('=');
        }
        return sb.toString();
    }
}
