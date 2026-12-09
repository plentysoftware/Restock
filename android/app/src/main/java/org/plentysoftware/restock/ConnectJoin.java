package org.plentysoftware.restock;

import org.json.JSONObject;

import java.io.IOException;
import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.MessageDigest;
import java.security.PublicKey;
import java.security.SecureRandom;
import java.security.spec.ECGenParameterSpec;
import java.security.spec.X509EncodedKeySpec;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

import javax.crypto.Cipher;
import javax.crypto.KeyAgreement;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * 1.3.0: joining a Plenty Connect server the way every Plenty app does (plenty-connect/docs/protocol.md), with a
 * QR code from its web page or app, a code typed in, or a one-time code another Plenty app on this phone asked for
 * (RestockFamilyProvider). Plain Java (no Android), so it's tested on its own (tools/sync-test/connect-parity.sh).
 *
 *  1. The server's key: GET /api/v1/box. It must be the server the code names, and its fingerprint must match the
 *     QR code's (a code without one is only used over https, where the certificate vouches for the server).
 *  2. Everything after that goes through "the box": for each request a new P-256 key, ECDH with the server's key,
 *     HKDF-SHA256, AES-256-GCM both ways. Nothing is sent in the open, even over plain http at home.
 *  3. POST /api/v1/join (as Restock, with this phone's name). Plenty Connect answers as it does for every app and,
 *     for Restock, adds `restock.code`: a one-time Add a phone code for the Restock inside it, made for the same
 *     person. Restock then joins that the way it joins a Restock server (SyncHub.joinServer3). When the household
 *     has Restock switched off, the server says so in plain words and nothing is joined.
 *
 * Restock never signs requests to Plenty Connect afterwards (it syncs with the Restock inside, at /api/v3), so the
 * key it joins with is only there because joining needs one; Plenty Connect links that phone to the Restock one.
 */
final class ConnectJoin {
    private ConnectJoin() {
    }

    static final String SCHEME = "plentyconnect";
    static final String APP = "org.plentysoftware.restock";
    private static final Pattern SERVER_ID = Pattern.compile("^srv_[A-Za-z0-9_-]{16}$");
    private static final Pattern CODE = Pattern.compile("^[A-Za-z0-9_-]{16,64}$");
    private static final Pattern FINGERPRINT = Pattern.compile("^[A-Za-z0-9_-]{43}$");
    private static final int MAX_ANSWER = 1 << 20;
    private static final SecureRandom RANDOM = new SecureRandom();

    /** What a Plenty Connect QR code (or a code from another Plenty app) holds. */
    static final class Link {
        final String serverId;
        final String code;
        final String home;
        final String away;
        final String fingerprint;

        Link(String serverId, String code, String home, String away, String fingerprint) {
            this.serverId = serverId;
            this.code = code;
            this.home = home;
            this.away = away;
            this.fingerprint = fingerprint;
        }
    }

    /** Is this text a Plenty Connect join link (plentyconnect://join?…)? Cheap: for telling codes apart. */
    static boolean looksLikeLink(String text) {
        return text != null && text.trim().toLowerCase(java.util.Locale.ROOT).startsWith(SCHEME + "://join");
    }

    /** Reads `plentyconnect://join?s=…&c=…&k=…&h=…&a=…`; null when it isn't one (ConnectProtocol.parseJoinLink). */
    static Link parse(String text) {
        if (text == null) return null;
        URI uri;
        try {
            uri = new URI(text.trim());
        } catch (Exception e) {
            return null;
        }
        if (uri.getScheme() == null || !SCHEME.equalsIgnoreCase(uri.getScheme()) || !"join".equals(uri.getHost()) || uri.getRawQuery() == null) return null;
        Map<String, String> q = new HashMap<>();
        for (String part : uri.getRawQuery().split("&")) {
            int i = part.indexOf('=');
            if (i <= 0) continue;
            try {
                q.put(part.substring(0, i), URLDecoder.decode(part.substring(i + 1), "UTF-8"));
            } catch (Exception e) {
                return null;
            }
        }
        String s = q.get("s");
        String c = q.get("c");
        if (s == null || c == null || !SERVER_ID.matcher(s).matches() || !CODE.matcher(c).matches()) return null;
        String home = okAddress(q.get("h"), false) ? stripSlash(q.get("h")) : null;
        String away = okAddress(q.get("a"), true) ? stripSlash(q.get("a")) : null;
        if (home == null && away == null) return null;
        String k = q.get("k");
        return new Link(s, c, home, away, k != null && FINGERPRINT.matcher(k).matches() ? k : null);
    }

    /**
     * A code typed in: the server's address and the code its page shows (no QR code to carry the key's fingerprint,
     * so only over https, where the certificate vouches for the server). `serverId` comes from the server itself.
     */
    static Link typed(String address, String code) throws IOException {
        String a = address == null ? "" : address.trim();
        if (!a.matches("(?i)^https?://.*")) a = "https://" + a;
        if (!a.toLowerCase(java.util.Locale.ROOT).startsWith("https://")) {
            throw new SyncDav.Problem("Type the server's https:// address, or scan its QR code instead (a QR code works at home over http too).");
        }
        String c = code == null ? "" : code.trim().replaceAll("[\\s-]", "");
        if (!okAddress(a, true)) throw new SyncDav.Problem("That isn't a web address. Type the one on your Plenty Connect page.");
        if (!CODE.matcher(c).matches()) throw new SyncDav.Problem("That code isn't right. Check it on your Plenty Connect page and type it again.");
        return new Link(null, c, null, stripSlash(a), null);
    }

    private static String stripSlash(String a) {
        return a == null ? null : a.replaceAll("/+$", "");
    }

    /** http only for a home address (on your own network: checked when connecting, SyncDav); away is https. */
    static boolean okAddress(String address, boolean away) {
        if (address == null || address.isEmpty()) return false;
        URI u;
        try {
            u = new URI(address);
        } catch (Exception e) {
            return false;
        }
        String scheme = u.getScheme() == null ? "" : u.getScheme().toLowerCase(java.util.Locale.ROOT);
        if (u.getHost() == null || u.getHost().isEmpty() || u.getUserInfo() != null) return false;
        return away ? scheme.equals("https") : scheme.equals("https") || scheme.equals("http");
    }

    // ------------------------------------------------------------------ the box

    static String b64u(byte[] b) {
        return Base64.getUrlEncoder().withoutPadding().encodeToString(b);
    }

    static byte[] unb64u(String s) {
        return Base64.getUrlDecoder().decode(s);
    }

    static byte[] sha256(byte[] b) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(b);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    /** base64url(sha256(key)): what a QR code carries as `k`. */
    static String fingerprint(String serverKey) {
        return b64u(sha256(unb64u(serverKey)));
    }

    /** One request's encryption (ConnectBox): its header, and a key each way. */
    static final class Box {
        final String header;
        private final byte[] reqKey;
        private final byte[] resKey;

        private Box(String header, byte[] reqKey, byte[] resKey) {
            this.header = header;
            this.reqKey = reqKey;
            this.resKey = resKey;
        }

        static Box forServer(String serverKey) throws IOException {
            try {
                byte[] spki = unb64u(serverKey);
                PublicKey server = KeyFactory.getInstance("EC").generatePublic(new X509EncodedKeySpec(spki));
                KeyPairGenerator g = KeyPairGenerator.getInstance("EC");
                g.initialize(new ECGenParameterSpec("secp256r1"), RANDOM);
                KeyPair pair = g.generateKeyPair();
                KeyAgreement ka = KeyAgreement.getInstance("ECDH");
                ka.init(pair.getPrivate());
                ka.doPhase(server, true);
                byte[] secret = ka.generateSecret();
                byte[] mine = pair.getPublic().getEncoded();
                byte[] salt = concat(mine, spki);
                return new Box("v1 " + b64u(mine), hkdf(secret, salt, "plenty-connect-box-v1 request"), hkdf(secret, salt, "plenty-connect-box-v1 answer"));
            } catch (Exception e) {
                throw new SyncDav.Problem("The server's key couldn't be used. Show a new QR code and try again.", e);
            }
        }

        byte[] seal(byte[] plain) throws IOException {
            return plain == null || plain.length == 0 ? plain : sealWith(reqKey, plain);
        }

        byte[] open(byte[] blob) throws IOException {
            return openWith(resKey, blob);
        }
    }

    static byte[] concat(byte[] a, byte[] b) {
        byte[] out = new byte[a.length + b.length];
        System.arraycopy(a, 0, out, 0, a.length);
        System.arraycopy(b, 0, out, a.length, b.length);
        return out;
    }

    static byte[] hkdf(byte[] ikm, byte[] salt, String info) {
        try {
            Mac m = Mac.getInstance("HmacSHA256");
            m.init(new SecretKeySpec(salt, "HmacSHA256"));
            byte[] prk = m.doFinal(ikm);
            Mac e = Mac.getInstance("HmacSHA256");
            e.init(new SecretKeySpec(prk, "HmacSHA256"));
            e.update(info.getBytes(StandardCharsets.UTF_8));
            e.update((byte) 1);
            return e.doFinal();
        } catch (Exception x) {
            throw new IllegalStateException(x);
        }
    }

    static byte[] sealWith(byte[] key, byte[] plain) throws IOException {
        try {
            byte[] iv = new byte[12];
            RANDOM.nextBytes(iv);
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.ENCRYPT_MODE, new SecretKeySpec(key, "AES"), new GCMParameterSpec(128, iv));
            byte[] out = c.doFinal(plain);
            // Java puts the tag at the end; on the wire it's after the iv.
            byte[] wire = new byte[12 + out.length];
            System.arraycopy(iv, 0, wire, 0, 12);
            System.arraycopy(out, out.length - 16, wire, 12, 16);
            System.arraycopy(out, 0, wire, 28, out.length - 16);
            return wire;
        } catch (Exception e) {
            throw new SyncDav.Problem("Couldn't lock the request.", e);
        }
    }

    static byte[] openWith(byte[] key, byte[] blob) throws IOException {
        if (blob == null || blob.length < 28) throw new SyncDav.Problem("The server's answer couldn't be opened, so it was ignored.");
        try {
            byte[] iv = java.util.Arrays.copyOfRange(blob, 0, 12);
            byte[] tag = java.util.Arrays.copyOfRange(blob, 12, 28);
            byte[] ct = java.util.Arrays.copyOfRange(blob, 28, blob.length);
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.DECRYPT_MODE, new SecretKeySpec(key, "AES"), new GCMParameterSpec(128, iv));
            return c.doFinal(concat(ct, tag));
        } catch (Exception e) {
            throw new SyncDav.Problem("The server's answer couldn't be opened, so it was ignored. Join again if this keeps happening.", e);
        }
    }

    // ------------------------------------------------------------------ requests

    /** Something the server said no to: its own words, and its code ("off", "code", "box"…). */
    static final class Refused extends IOException {
        final String code;
        final int status;

        Refused(String code, String message, int status) {
            super(message);
            this.code = code;
            this.status = status;
        }
    }

    static List<String> order(Link l) {
        List<String> out = new ArrayList<>();
        if (l.home != null) out.add(l.home);
        if (l.away != null && !out.contains(l.away)) out.add(l.away);
        return out;
    }

    /** One request, home address first then away; the first that answers is used. Returns [address, response]. */
    private static Object[] send(String method, List<String> bases, String path, Map<String, String> headers, byte[] body) throws IOException {
        IOException last = null;
        for (String base : bases) {
            try {
                URI u = new URI(base + path);
                SyncDav.Response r = SyncDav.request(method, u, headers, body, MAX_ANSWER);
                return new Object[] {base, r};
            } catch (java.net.URISyntaxException e) {
                last = new SyncDav.Problem("That server address isn't right.");
            } catch (IOException e) {
                last = e;
            }
        }
        if (last instanceof SyncDav.Problem && last.getMessage() != null && !last.getMessage().isEmpty()) throw last;
        throw new SyncDav.Problem(bases.size() > 1
            ? "Can't reach your Plenty Connect server at home or away. Check you have signal, and that the server is running."
            : "Can't reach your Plenty Connect server. Check this phone is on your home Wi-Fi, and that the server is running.", last);
    }

    /** The server's key, checked: the right server, and the QR code's fingerprint (or https). [key, address]. */
    static String[] serverKey(Link l) throws IOException {
        Map<String, String> h = new LinkedHashMap<>();
        h.put("Accept", "application/json");
        Object[] got = send("GET", order(l), "/api/v1/box", h, null);
        String at = (String) got[0];
        SyncDav.Response r = (SyncDav.Response) got[1];
        if (r.status == 404) throw new SyncDav.Problem("That server isn't a Plenty Connect server, or it's too old. Update Plenty Connect, then show a new QR code.");
        if (r.status != 200) throw new SyncDav.Problem("Plenty Connect answered " + r.status + ". Try again in a minute.");
        JSONObject o;
        try {
            o = new JSONObject(r.text());
        } catch (Exception e) {
            throw new SyncDav.Problem("That server isn't a Plenty Connect server.");
        }
        String key = o.optString("key", "");
        String id = o.optString("serverId", "");
        if (key.isEmpty()) throw new SyncDav.Problem("That Plenty Connect is too old to join safely. Update it, then show a new QR code.");
        if (l.serverId != null && !l.serverId.equals(id)) throw new SyncDav.Problem("That isn't your Plenty Connect server. Check the address on its page.");
        if (l.fingerprint != null) {
            if (!fingerprint(key).equals(l.fingerprint)) throw new SyncDav.Problem("The server's key doesn't match the QR code, so this phone didn't send anything. Show a new QR code and try again.");
        } else if (!at.toLowerCase(java.util.Locale.ROOT).startsWith("https://")) {
            throw new SyncDav.Problem("Without a QR code, Restock only joins over https. Scan the QR code instead.");
        }
        return new String[] {key, at, id};
    }

    /** A request through the box. Throws Refused with the server's own words when it says no. */
    static JSONObject boxed(String key, List<String> bases, String path, JSONObject body) throws IOException {
        Box box = Box.forServer(key);
        Map<String, String> h = new LinkedHashMap<>();
        h.put("Accept", "application/json");
        h.put("X-Plenty-App", APP);
        h.put("X-Plenty-Box", box.header);
        h.put("X-Plenty-Type", "application/json");
        h.put("Content-Type", "application/octet-stream");
        byte[] plain = body.toString().getBytes(StandardCharsets.UTF_8);
        SyncDav.Response r = (SyncDav.Response) send("POST", bases, path, h, box.seal(plain))[1];
        if (!"v1".equals(r.header("x-plenty-box"))) {
            // An encrypted request answered in the open: something in between isn't the server.
            throw new SyncDav.Problem("Something other than your Plenty Connect server answered, so nothing was used. Check its address.");
        }
        JSONObject o;
        try {
            o = new JSONObject(new String(box.open(r.body), StandardCharsets.UTF_8));
        } catch (SyncDav.Problem e) {
            throw e;
        } catch (Exception e) {
            throw new SyncDav.Problem("Plenty Connect's answer didn't make sense. Try again.");
        }
        if (r.status < 200 || r.status > 299) {
            throw new Refused(o.optString("error", "server"), o.optString("message", "Plenty Connect answered " + r.status + "."), r.status);
        }
        return o;
    }

    /** Before joining: the household's name, and who the code is for (null: a code for someone new, who's asked their name). */
    static final class Preview {
        String house;
        String person;
        String home;
        String away;
    }

    static Preview preview(Link l) throws IOException {
        String[] k = serverKey(l);
        JSONObject body = new JSONObject();
        put(body, "code", l.code);
        JSONObject o = boxed(k[0], order(l), "/api/v1/join/preview", body);
        Preview p = new Preview();
        p.house = o.optString("house", "");
        JSONObject who = o.optJSONObject("person");
        p.person = who == null ? null : who.optString("name", null);
        JSONObject a = o.optJSONObject("addresses");
        p.home = a == null ? l.home : a.optString("home", l.home);
        p.away = a == null ? l.away : a.optString("away", l.away);
        return p;
    }

    /** What joining came to. */
    static final class Joined {
        String serverId;
        String house;
        String person;
        String deviceName;
        String home;
        String away;
        /** The Restock inside's Add a phone code, to join with (SyncHub.joinServer3). */
        String restockCode;
    }

    /**
     * Joins Plenty Connect as Restock on this phone. `name`: only for a code made for someone new. `install`: this
     * install's id (a reinstall is a new one). Throws Refused("off", …) when the household has Restock switched off.
     */
    static Joined join(Link l, String deviceName, String name, String install, String version) throws IOException {
        return join(l, deviceName, name, install, version, null);
    }

    /**
     * 1.4.0: with the phone's group from the Plenty apps (their door gives it), so Plenty Connect shows Restock as the
     * same phone as the rest (Restock's own Android ID differs: it has its own signing key).
     */
    static Joined join(Link l, String deviceName, String name, String install, String version, String group) throws IOException {
        String[] k = serverKey(l);
        JSONObject device = new JSONObject();
        put(device, "name", clip(deviceName == null || deviceName.trim().isEmpty() ? "Phone" : deviceName.trim(), 60));
        put(device, "pub", joinKey());
        put(device, "app", APP);
        put(device, "version", clip(version == null ? "" : version, 20));
        if (install != null) put(device, "install", install);
        if (group != null && group.matches("[A-Za-z0-9_-]{8,128}")) put(device, "group", group);
        JSONObject body = new JSONObject();
        put(body, "code", l.code);
        if (name != null && !name.trim().isEmpty()) put(body, "name", clip(name.trim(), 60));
        put(body, "device", device);
        JSONObject o = boxed(k[0], order(l), "/api/v1/join", body);
        JSONObject restock = o.optJSONObject("restock");
        String code = restock == null ? null : restock.optString("code", null);
        if (code == null || code.isEmpty()) {
            // A Plenty Connect from before it could join Restock this way: joined there, but no way into Restock.
            throw new Refused("no-restock", "Your Plenty Connect server needs an update before Restock can join this way. Update it, or scan a QR code from its Restock page for now.", 409);
        }
        Joined j = new Joined();
        j.serverId = o.optString("serverId", k[2]);
        j.house = o.optString("house", null);
        JSONObject who = o.optJSONObject("person");
        j.person = who == null ? null : who.optString("name", null);
        j.deviceName = o.optString("deviceName", deviceName);
        JSONObject a = o.optJSONObject("addresses");
        j.home = a == null ? l.home : a.optString("home", l.home);
        j.away = a == null ? l.away : a.optString("away", l.away);
        j.restockCode = code;
        return j;
    }

    /** A P-256 public key (SPKI, base64url) to join with. Restock doesn't sign with it afterwards (see the top). */
    static String joinKey() throws IOException {
        try {
            KeyPairGenerator g = KeyPairGenerator.getInstance("EC");
            g.initialize(new ECGenParameterSpec("secp256r1"), RANDOM);
            return b64u(g.generateKeyPair().getPublic().getEncoded());
        } catch (Exception e) {
            throw new SyncDav.Problem("Couldn't make this phone's key.", e);
        }
    }

    /** A new install id (Plenty Connect tells a reinstall from the same install with it). */
    static String newInstall() {
        byte[] b = new byte[16];
        RANDOM.nextBytes(b);
        return b64u(b);
    }

    private static String clip(String s, int n) {
        return s.length() > n ? s.substring(0, n) : s;
    }

    private static void put(JSONObject o, String k, Object v) {
        try {
            o.put(k, v);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }
}
