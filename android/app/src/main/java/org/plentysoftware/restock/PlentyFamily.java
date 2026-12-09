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
 * The door is a ContentProvider only apps signed with the same key can use: Android checks the "signature"
 * permission, and the door checks the caller's signature again. Restock and the Plenty apps share the release key.
 */
final class PlentyFamily {
    private PlentyFamily() {
    }

    private static final String TAG = "PlentyFamily";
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
                if (pm.checkSignatures(pkg, c.getPackageName()) == PackageManager.SIGNATURE_MATCH) out.add(pkg);
            } catch (PackageManager.NameNotFoundException ignored) {
                // not on this phone
            }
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

        private String trusted() {
            Context c = getContext();
            if (c == null) return null;
            if (c.checkCallingPermission(PERMISSION) != PackageManager.PERMISSION_GRANTED) return null;
            String caller = getCallingPackage();
            if (caller == null || !caller.startsWith("org.plentysoftware.")) return null;
            if (caller.endsWith(".debug") != c.getPackageName().endsWith(".debug")) return null;
            return c.getPackageManager().checkSignatures(caller, c.getPackageName()) == PackageManager.SIGNATURE_MATCH ? caller : null;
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
                            ConnectJoin.Joined j = ConnectJoin.join(link, device.length() > 60 ? device.substring(0, 60) : device, null, install(hub), BuildConfig.VERSION_NAME);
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
