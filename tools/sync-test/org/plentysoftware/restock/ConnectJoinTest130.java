package org.plentysoftware.restock;

/**
 * 1.3.0: ConnectJoin (Android) against a Plenty Connect server. Arguments: the join link, then what's expected:
 *   restock   joining works and Plenty Connect hands over a Restock Add a phone code
 *   off       the household has Restock switched off: refused in plain words, nothing joined
 *   old       a Plenty Connect that can't add Restock this way yet
 *   badkey    the QR code's fingerprint isn't the server's: nothing sent
 * Run by tools/sync-test/connect-parity.sh.
 */
public class ConnectJoinTest130 {
    public static void main(String[] args) throws Exception {
        String link = args[0];
        String want = args[1];
        ConnectJoin.Link l = ConnectJoin.parse(link);
        if (l == null) fail("the link didn't read: " + link);
        if ("badkey".equals(want)) l = new ConnectJoin.Link(l.serverId, l.code, l.home, l.away, "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA");
        try {
            ConnectJoin.Preview p = ConnectJoin.preview(l);
            if ("badkey".equals(want)) fail("a wrong key was used");
            System.out.println("preview: " + p.house + " / " + p.person);
        } catch (java.io.IOException e) {
            if ("badkey".equals(want) && e.getMessage().contains("doesn't match the QR code")) {
                System.out.println("ok: " + e.getMessage());
                return;
            }
            throw e;
        }
        try {
            ConnectJoin.Joined j = ConnectJoin.join(l, "Declan's Pixel", "Declan", ConnectJoin.newInstall(), "1.3.0");
            if (!"restock".equals(want)) fail("joined, but expected " + want);
            if (j.restockCode == null || !j.restockCode.startsWith("restock-server:3?")) fail("no Restock code: " + j.restockCode);
            System.out.println("ok: joined " + j.house + " as " + j.person + " (" + j.deviceName + "), Restock code " + j.restockCode.substring(0, 22) + "…");
        } catch (ConnectJoin.Refused e) {
            if ("off".equals(want) && "off".equals(e.code) && e.getMessage().contains("turned off")) {
                System.out.println("ok: " + e.getMessage());
                return;
            }
            if ("old".equals(want) && "no-restock".equals(e.code)) {
                System.out.println("ok: " + e.getMessage());
                return;
            }
            fail("refused (" + e.code + "): " + e.getMessage());
        }
    }

    static void fail(String why) {
        System.out.println("FAIL " + why);
        System.exit(1);
    }
}
