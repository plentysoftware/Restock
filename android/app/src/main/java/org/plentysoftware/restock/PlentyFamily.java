package org.plentysoftware.restock;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Binder;
import android.os.Bundle;
import android.util.Log;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/**
 * 1.3.0: Restock joins Plenty Connect with the rest of the Plenty family (plenty-apps ConnectFamily), on Android.
 *
 *  - The Plenty Connect app, joining the phone, lists Restock in its tick list and hands it a one-time code through
 *    Restock's door ({@link Door}): Restock joins by itself, as the same person, with this phone's name. No QR code.
 *  - Opening Restock when another Plenty app on the phone is already joined: "Use Plenty Connect?" asks that app for
 *    a one-time code for Restock and joins with it ({@link #joinedHere}, {@link #codeFrom}).
 *  - Leaving Plenty Connect from any Plenty app (or the Plenty Connect app) leaves Restock too ("leave" at the door).
 *    Leaving from inside Restock leaves only Restock.
 *
 * The door is a ContentProvider only the Plenty apps can use. 1.4.0: Restock has its own signing key, so it can't hold
 * the Plenty apps' "signature" permission, and they can't hold one of Restock's: both sides pin each other's key
 * instead (plenty-apps ConnectTrust). A caller is let in when it's a Plenty app signed with the Plenty Apps key (or
 * with Restock's own, a debug build's), and Restock only asks apps signed that way.
 */
final class PlentyFamily {
    private PlentyFamily() {
    }

    private static final String TAG = "PlentyFamily";
    /** 1.4.0: SHA-256 of the Plenty Apps release certificate (plenty-apps ConnectTrust.PLENTY_KEY). */
    static final String PLENTY_KEY = "1a5e1a45d5a311f2806e65d273ced968aea737f7d70c9c5c8eb4bfe62a45d83b";
    static final String PERMISSION = "org.plentysoftware.permission.FAMILY";
    static final String CONNECT_APP = "org.plentysoftware.connect";
    /** The Plenty apps that join Plenty Connect, and the Plenty Connect app (plenty-apps PlentyApps). */
    static final List<String> FAMILY = Arrays.asList(
        "org.plentysoftware.connect", "org.plentysoftware.talk", "org.plentysoftware.phone", "org.plentysoftware.messages",
        "org.plentysoftware.contacts", "org.plentysoftware.calendar", "org.plentysoftware.notes", "org.plentysoftware.todo",
        "org.plentysoftware.budget", "org.plentysoftware.maps", "org.plentysoftware.clock", "org.plentysoftware.recorder",
        "org.plentysoftware.wallet", "org.plentysoftware.music", "org.plentysoftware.recipes", "org.plentysoftware.files",
        "org.plentysoftware.warranty", "org.plentysoftware.gallery", "org.plentysoftware.plants", "org.plentysoftware.mail",
        "org.plentysoftware.weather", "org.plentysoftware.pricetracker");

    // What this phone joined Plenty Connect as (sync_meta): the "status" others ask for.
    static final String M_SERVER = "connect_server";
    static final String M_HOUSE = "connect_house";
    static final String M_PERSON = "connect_person";
    static final String M_DEVICE = "connect_device";
    static final String M_INSTALL = "connect_install";

    private static String suffix(Context c) {
        return c.getPackageName().endsWith(".debug") ? ".debug" : "";
    }

    /** The other Plenty apps on this phone signed with the same key (Plenty Connect's app first). */
    static List<String> others(Context c) {
        PackageManager pm = c.getPackageManager();
        List<String> out = new ArrayList<>();
        for (String p : FAMILY) {
            String pkg = p + suffix(c);
            try {
                pm.getPackageInfo(pkg, 0);
                if (trusts(c, pkg)) out.add(pkg);
            } catch (PackageManager.NameNotFoundException ignored) {
                // not on this phone
            }
        }
        return out;
    }

    /**
     * 1.4.0: whether [pkg] is a Plenty app Restock talks to through the doors: one of the family, the same kind of
     * build (debug with debug), signed with the Plenty Apps key (pinned) or with the same key as this Restock.
     */
    static boolean trusts(Context c, String pkg) {
        if (pkg == null || pkg.equals(c.getPackageName())) return false;
        if (pkg.endsWith(".debug") != c.getPackageName().endsWith(".debug")) return false;
        String id = pkg.endsWith(".debug") ? pkg.substring(0, pkg.length() - 6) : pkg;
        if (!FAMILY.contains(id)) return false;
        PackageManager pm = c.getPackageManager();
        try {
            if (pm.checkSignatures(pkg, c.getPackageName()) == PackageManager.SIGNATURE_MATCH) return true;
        } catch (Exception ignored) {
            // not installed
        }
        List<String> keys = certs(c, pkg);
        return !keys.isEmpty() && keys.stream().allMatch(PLENTY_KEY::equals);
    }

    /** The SHA-256 of each certificate [pkg] is signed with now (lower-case hex). */
    static List<String> certs(Context c, String pkg) {
        List<String> out = new ArrayList<>();
        try {
            PackageManager pm = c.getPackageManager();
            android.content.pm.Signature[] sigs;
            if (android.os.Build.VERSION.SDK_INT >= 28) {
                android.content.pm.SigningInfo info = pm.getPackageInfo(pkg, PackageManager.GET_SIGNING_CERTIFICATES).signingInfo;
                if (info == null) return out;
                if (info.hasMultipleSigners()) sigs = info.getApkContentsSigners();
                else {
                    android.content.pm.Signature[] h = info.getSigningCertificateHistory();
                    sigs = h.length == 0 ? h : new android.content.pm.Signature[] {h[h.length - 1]};
                }
            } else {
                //noinspection deprecation
                sigs = pm.getPackageInfo(pkg, PackageManager.GET_SIGNATURES).signatures;
            }
            if (sigs == null) return out;
            java.security.MessageDigest md = java.security.MessageDigest.getInstance("SHA-256");
            for (android.content.pm.Signature sig : sigs) {
                StringBuilder sb = new StringBuilder();
                for (byte b : md.digest(sig.toByteArray())) sb.append(String.format("%02x", b));
                out.add(sb.toString());
            }
        } catch (Exception e) {
            out.clear();
        }
        return out;
    }

    private static Bundle ask(Context c, String pkg, String method, Bundle extras) {
        try {
            return c.getContentResolver().call(Uri.parse("content://" + pkg + ".plentyconnect"), method, null, extras);
        } catch (Exception e) {
            return null; // an older app without the door, or it's gone
        }
    }

    /** Another Plenty app that's joined: { app, server, house, person, device }; null when none is. */
    static JSONObject joinedHere(Context c) {
        for (String pkg : others(c)) {
            Bundle b = ask(c, pkg, "status", null);
            if (b == null || !b.getBoolean("joined")) continue;
            JSONObject o = new JSONObject();
            try {
                o.put("app", pkg);
                o.put("server", b.getString("server"));
                o.put("house", b.getString("house"));
                o.put("person", b.getString("person"));
                o.put("device", b.getString("device"));
                // 1.4.0: the phone's group (Plenty apps 0.22 and newer), to join as the same phone
                if (b.getString("group") != null) o.put("group", b.getString("group"));
            } catch (Exception ignored) {
                // JSONObject.put doesn't fail for strings
            }
            return o;
        }
        return null;
    }

    /** Asks a joined Plenty app for a one-time code for Restock. Throws with what went wrong. */
    static String codeFrom(Context c, String pkg) throws java.io.IOException {
        if (!others(c).contains(pkg)) throw new SyncDav.Problem("That isn't a Plenty app on this phone. Scan the QR code instead.");
        Bundle b = ask(c, pkg, "code", null);
        if (b == null) throw new SyncDav.Problem("Couldn't ask the other Plenty app. Update it, or scan the QR code instead.");
        String link = b.getString("link");
        if (link == null) {
            String p = b.getString("problem");
            throw new SyncDav.Problem(p == null || p.isEmpty() ? "Couldn't get a code. Scan the QR code instead." : p);
        }
        return link;
    }

    /** This install's id for Plenty Connect, made once. */
    static String install(SyncHub hub) throws Exception {
        String i = hub.engine.meta(M_INSTALL);
        if (i == null || i.isEmpty()) {
            i = ConnectJoin.newInstall();
            hub.engine.setMeta(M_INSTALL, i);
        }
        return i;
    }

    /** Plenty Connect joined: kept for the door's "status", and the Restock code to join the Restock inside with. */
    static void remember(SyncHub hub, ConnectJoin.Joined j) throws Exception {
        hub.engine.setMeta(M_SERVER, j.serverId);
        hub.engine.setMeta(M_HOUSE, j.house);
        hub.engine.setMeta(M_PERSON, j.person);
        hub.engine.setMeta(M_DEVICE, j.deviceName);
    }

    /** 1.4.0: when Restock last synced (milliseconds), for the Plenty Connect app's page; 0 if it hasn't. */
    static long lastSyncMs(SyncHub hub) {
        String at = hub.lastSyncAt;
        if (at == null) return 0;
        try {
            return java.time.Instant.parse(at).toEpochMilli();
        } catch (Exception e) {
            return 0;
        }
    }

    /** Forgets Plenty Connect here (left it, or joined something else). */
    static void forget(SyncHub hub) {
        try {
            for (String k : new String[] {M_SERVER, M_HOUSE, M_PERSON, M_DEVICE}) hub.engine.setMeta(k, null);
        } catch (Exception e) {
            Log.w(TAG, "forget", e);
        }
    }

    /** Joined to Plenty Connect's Restock right now (not just once). */
    static boolean joined(SyncHub hub) {
        try {
            return "3".equals(hub.engine.meta("server_api")) && hub.engine.meta(M_SERVER) != null;
        } catch (Exception e) {
            return false;
        }
    }

    /** Is this phone syncing some other way (a Restock server, a household of phones, a folder)? */
    static boolean busyElsewhere(SyncHub hub) {
        try {
            return hub.serverOn() || hub.paired() || "3".equals(hub.engine.meta("server_api"));
        } catch (Exception e) {
            return true;
        }
    }

    /**
     * The door other Plenty apps use. "status", "join" (with a one-time code: Restock joins Plenty Connect and the
     * Restock inside it), "leave" (the phone left Plenty Connect: stop syncing, keep everything on the phone),
     * "interval" (Restock keeps its own) and "code" (Restock doesn't hand out codes: the Plenty Connect app does).
     */
    public static final class Door extends ContentProvider {
        @Override
        public boolean onCreate() {
            return true;
        }

        /**
         * 1.4.0: the caller, if it's a Plenty app Restock trusts (trusts(): the Plenty Apps key, pinned). The provider
         * has no manifest permission any more (Restock can't declare the Plenty apps' one), so this is the whole check;
         * the caller's package is Android's own, checked against its uid.
         */
        private String trusted() {
            Context c = getContext();
            if (c == null) return null;
            String caller = getCallingPackage();
            if (caller == null) return null;
            String[] mine = c.getPackageManager().getPackagesForUid(Binder.getCallingUid());
            if (mine == null || !Arrays.asList(mine).contains(caller)) return null;
            return trusts(c, caller) ? caller : null;
        }

        @Override
        public Bundle call(String method, String arg, Bundle extras) {
            if (trusted() == null) return null;
            Context c = getContext();
            long id = Binder.clearCallingIdentity();
            try {
                SyncHub hub = SyncHub.get(c);
                Bundle out = new Bundle();
                switch (method) {
                    case "status": {
                        boolean joined = joined(hub);
                        out.putBoolean("joined", joined);
                        out.putString("server", joined ? hub.engine.meta(M_SERVER) : null);
                        out.putString("house", joined ? hub.engine.meta(M_HOUSE) : null);
                        out.putString("person", joined ? hub.engine.meta(M_PERSON) : null);
                        out.putString("device", joined ? hub.engine.meta(M_DEVICE) : null);
                        // 1.4.0: for the Plenty Connect app's page for Restock
                        out.putLong("lastSync", joined ? lastSyncMs(hub) : 0);
                        out.putStringArrayList("can", joined ? new ArrayList<>(Arrays.asList("sync", "resync")) : new ArrayList<>());
                        return out;
                    }
                    case "sync":
                    case "resync": {
                        // 1.4.0: Sync now, or a forced resync (everything read and sent again, matched so nothing
                        // doubles, nothing deleted: the same as Settings → Resync's full compare). It runs on here.
                        if (!joined(hub)) {
                            out.putString("problem", "Restock isn't on Plenty Connect.");
                            return out;
                        }
                        if ("resync".equals(method)) hub.engine.setMeta("resync", "1");
                        new Thread(hub::syncAll, "restock-family-" + method).start();
                        out.putBoolean("ok", true);
                        return out;
                    }
                    case "join": {
                        ConnectJoin.Link link = extras == null ? null : ConnectJoin.parse(extras.getString("link"));
                        if (link == null) {
                            out.putString("problem", "bad link");
                            return out;
                        }
                        if (joined(hub)) {
                            boolean same = link.serverId.equals(hub.engine.meta(M_SERVER));
                            out.putBoolean("ok", same);
                            if (same) out.putBoolean("already", true);
                            else out.putString("problem", "Restock is on another Plenty Connect. Open Restock to change it.");
                            return out;
                        }
                        if (busyElsewhere(hub)) {
                            out.putString("problem", "Restock is already syncing another way. Open Restock → Settings → Sync server to join Plenty Connect.");
                            return out;
                        }
                        String device = extras.getString("device");
                        if (device == null || device.trim().isEmpty()) device = SyncHub.defaultName();
                        try {
                            ConnectJoin.Joined j = ConnectJoin.join(link, device.length() > 60 ? device.substring(0, 60) : device, null, install(hub), BuildConfig.VERSION_NAME, extras.getString("group"));
                            hub.joinServer3(j.restockCode, "join");
                            remember(hub, j);
                            hub.schedule();
                            new Thread(hub::syncAll, "restock-family-sync").start();
                            out.putBoolean("ok", true);
                        } catch (ServerFolder.NotEmptyException e) {
                            out.putString("problem", "Your household's Restock is already on that server. Open Restock → Settings → Sync server to join it.");
                        } catch (Exception e) {
                            out.putString("problem", e.getMessage() == null ? "Couldn't join." : e.getMessage());
                        }
                        return out;
                    }
                    case "leave": {
                        // The whole phone left Plenty Connect: stop syncing with its Restock. Everything stays here.
                        if (joined(hub)) {
                            try {
                                hub.leaveHouse(false, new java.util.HashSet<>());
                            } catch (Exception e) {
                                Log.w(TAG, "leave", e);
                            }
                            forget(hub);
                        }
                        out.putBoolean("ok", true);
                        return out;
                    }
                    case "interval":
                        // Restock checks prices and syncs on its own timetable (Settings → Prices and deals).
                        out.putBoolean("ok", true);
                        return out;
                    case "code":
                        out.putString("problem", "Restock doesn't make codes. Use the Plenty Connect app, or another Plenty app.");
                        return out;
                    default:
                        return null;
                }
            } catch (Exception e) {
                Log.w(TAG, "door " + method, e);
                Bundle out = new Bundle();
                out.putString("problem", e.getMessage() == null ? "failed" : e.getMessage());
                return out;
            } finally {
                Binder.restoreCallingIdentity(id);
            }
        }

        @Override
        public Cursor query(Uri uri, String[] projection, String selection, String[] selectionArgs, String sortOrder) {
            return null;
        }

        @Override
        public String getType(Uri uri) {
            return null;
        }

        @Override
        public Uri insert(Uri uri, ContentValues values) {
            return null;
        }

        @Override
        public int delete(Uri uri, String selection, String[] selectionArgs) {
            return 0;
        }

        @Override
        public int update(Uri uri, ContentValues values, String selection, String[] selectionArgs) {
            return 0;
        }
    }
}
