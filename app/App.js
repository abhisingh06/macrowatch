import { useCallback, useEffect, useRef, useState } from "react";
import { StatusBar } from "expo-status-bar";
import {
  ActivityIndicator, AppState, Linking, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Switch, Text, View,
  useWindowDimensions,
} from "react-native";
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import Svg, { Circle, Ellipse, Line, Polyline } from "react-native-svg";
import { C, SITE_URL, TermContext, getData, niceDate, s } from "./theme";
import {
  loadCachedDebrief, loadSettings, remindersSupported, saveCachedDebrief, saveSettings, setReminder, updateStreak,
} from "./store";
import DebriefScreen from "./DebriefScreen";
import StoriesScreen from "./StoriesScreen";
import QuizScreen from "./QuizScreen";
import MapScreen from "./MapScreen";
import ChartsPanel from "./ChartsPanel";

// Tab id, name shown on screen, icon, and a one-line description for the desktop header
const TABS = [
  ["Debrief", "Today", "newspaper", "The close in plain English"],
  ["Stories", "Stories", "book", "The stories behind the moves"],
  ["Quiz", "Quiz", "school", "Check what you learned"],
  ["Map", "Map", "git-network", "How today's moves connect"],
];

// The MacroWatch globe logo, drawn in code so it stays sharp at any size
function Logo({ size = 28 }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 512 512">
      <Circle cx="256" cy="256" r="236" fill="#1fa8a0" />
      <Ellipse cx="256" cy="256" rx="236" ry="84" fill="none" stroke="#ffffff" strokeOpacity={0.35} strokeWidth={10} />
      <Ellipse cx="256" cy="256" rx="92" ry="236" fill="none" stroke="#ffffff" strokeOpacity={0.35} strokeWidth={10} />
      <Line x1="20" y1="256" x2="492" y2="256" stroke="#ffffff" strokeOpacity={0.35} strokeWidth={10} />
      <Polyline points="116,380 116,140 256,300 396,140 396,380" fill="none" stroke="#ffffff"
        strokeWidth={48} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function lastChecked(at) {
  return at ? `Updated ${at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : "Loading…";
}

const MOOD_COLOR = { "risk-on": C.up, "risk-off": C.down, mixed: C.note };

// A panel that slides up on phones and appears as a centered box on laptops
function Sheet({ visible, onClose, desktop, bottom, children }) {
  return (
    <Modal visible={visible} transparent animationType={desktop ? "fade" : "slide"} onRequestClose={onClose}>
      <View style={[{ flex: 1 }, desktop && a.dialogWrap]}>
        <Pressable style={desktop ? StyleSheet.absoluteFill : { flex: 1 }} onPress={onClose}>
          <View style={[{ flex: 1 }, a.backdrop]} />
        </Pressable>
        <View style={[desktop ? a.dialog : a.sheet, !desktop && { paddingBottom: bottom + 24 }]}>
          {!desktop && <View style={a.grab} />}
          {children}
        </View>
      </View>
    </Modal>
  );
}

// One row in the About panel
function InfoBlock({ icon, title, children }) {
  return (
    <View style={a.extra}>
      <Ionicons name={icon} size={20} color={C.accent} />
      <View style={{ flex: 1 }}>
        <Text style={a.extraTitle}>{title}</Text>
        <Text style={s.body}>{children}</Text>
      </View>
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <Main />
    </SafeAreaProvider>
  );
}

function Main() {
  const [latest, setLatest] = useState(null);     // newest debrief
  const [viewing, setViewing] = useState(null);   // an older debrief picked from "Past days"
  const [offline, setOffline] = useState(false);
  const [streak, setStreak] = useState(null);
  const [reminder, setReminderOn] = useState(false);
  const [showPast, setShowPast] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  const [archive, setArchive] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [notesOn, setNotesOn] = useState(false);
  const [tab, setTab] = useState("Debrief");
  const [term, setTerm] = useState(null);       // the key term whose sheet is open
  const [focus, setFocus] = useState(null);     // market highlighted in the charts panel
  const [checkedAt, setCheckedAt] = useState(null);
  const { width } = useWindowDimensions();
  const desktop = width >= 1000;                // laptop-sized window: sidebar + charts layout
  const showCharts = width >= 1180;             // wide enough for the charts column too
  const scrollRef = useRef(null);
  const insets = useSafeAreaInsets();
  const debrief = viewing || latest;

  // Find a term's definition in today's glossary (ignoring capital letters)
  const glossary = debrief?.glossary || {};
  const termKey = term && Object.keys(glossary).find((k) => k.toLowerCase() === term.toLowerCase());
  const entry = termKey ? glossary[termKey] : null;

  // Download the newest debrief. silent = refresh in the background without the spinner
  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const fresh = await getData("debrief_latest.json");
      // only swap in the new debrief if it changed, so you don't lose your place
      setLatest((old) => (old && old.date === fresh.date && old.headline === fresh.headline ? old : fresh));
      saveCachedDebrief(fresh);
      updateStreak(fresh.date).then(setStreak);
      setOffline(false);
      setError(null);
      setCheckedAt(new Date());
    } catch (e) {
      setOffline(true);
      if (!silent) setError(e.message);
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  // Show the last saved debrief right away, then check for a newer one
  useEffect(() => {
    loadCachedDebrief().then((cached) => { if (cached) setLatest((cur) => cur || cached); });
    loadSettings().then((st) => { setNotesOn(!!st.notesOn); setReminderOn(!!st.reminder); });
  }, []);

  function changeNotes(on) {
    setNotesOn(on);
    saveSettings({ notesOn: on, reminder });
  }

  async function changeReminder(on) {
    const ok = await setReminder(on);
    setReminderOn(ok);
    saveSettings({ notesOn, reminder: ok });
  }

  // "Past days": the list of earlier debriefs
  function openPast() {
    setShowPast(true);
    getData("archive.json", { backup: false }).then(setArchive).catch(() => setArchive([]));
  }

  async function pickDay(date) {
    setShowPast(false);
    if (!latest || date === latest.date) setViewing(null);
    else {
      try { setViewing(await getData(`debrief_${date}.json`)); } catch { setViewing(null); }
    }
    openTab("Debrief");
  }

  useEffect(() => { load(); }, [load]);

  // Check for a new debrief whenever you come back to the app, and every 10 minutes while it's open
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => { if (state === "active") load(true); });
    const timer = setInterval(() => load(true), 10 * 60 * 1000);
    return () => { sub.remove(); clearInterval(timer); };
  }, [load]);

  // Switch tabs and jump back to the top
  function openTab(name) {
    setTab(name);
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }

  const current = TABS.find((t) => t[0] === tab);

  const notesSwitch = (
    <View style={a.toggle}>
      <Text style={a.toggleText}>Notes</Text>
      <Switch value={notesOn} onValueChange={changeNotes} trackColor={{ false: C.raised, true: C.accent }} thumbColor="#ffffff" />
    </View>
  );

  // The page itself (same on phone and desktop)
  const page = (
    <ScrollView
      ref={scrollRef}
      style={{ flex: 1 }}
      contentContainerStyle={desktop ? a.deskContent : a.content}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      refreshControl={desktop ? undefined : <RefreshControl refreshing={loading} onRefresh={() => load()} tintColor={C.accent} />}
    >
      {!debrief && loading && <ActivityIndicator color={C.accent} style={{ marginTop: 40 }} />}
      {viewing && (
        <Pressable style={a.banner} onPress={() => setViewing(null)}>
          <Ionicons name="time-outline" size={16} color={C.note} />
          <Text style={a.bannerText}>Viewing {niceDate(viewing.date)}. Tap to go back to today.</Text>
        </Pressable>
      )}
      {error && !debrief && (
        <View style={s.card}>
          <Text style={s.cardTitle}>Couldn't load today's debrief</Text>
          <Text style={s.body}>{error}. Try again in a minute.</Text>
        </View>
      )}
      {debrief && tab === "Debrief" && <DebriefScreen debrief={debrief} notesOn={notesOn} streak={viewing ? null : streak} />}
      {debrief && tab === "Stories" && <StoriesScreen debrief={debrief} notesOn={notesOn} />}
      {debrief && tab === "Quiz" && <QuizScreen debrief={debrief} />}
      {debrief && tab === "Map" && <MapScreen debrief={debrief} notesOn={notesOn} onFocus={setFocus} />}
      {debrief && (
        <Text style={a.footer}>
          {!desktop && (offline ? `Offline · showing ${niceDate(latest?.date)}` : `${lastChecked(checkedAt)} · new debrief every market day at 4:30pm ET`)}
          {!desktop && "\n"}
          Educational only, not investment advice.
        </Text>
      )}
    </ScrollView>
  );

  return (
    <TermContext.Provider value={{ open: setTerm }}>
      <View style={[a.screen, { paddingTop: desktop ? 0 : Math.max(insets.top, 16) + 8 }]}>
        <StatusBar style="light" />

        {desktop ? (
          // ---------- Desktop: sidebar on the left, page in the middle, charts on the right ----------
          <View style={a.desk}>
            <View style={a.sidebar}>
              <View style={a.logoRow}>
                <Logo size={30} />
                <Text style={a.brand}>Macro<Text style={{ color: C.accent }}>Watch</Text></Text>
              </View>

              <View style={{ gap: 4, marginTop: 28 }}>
                {TABS.map(([name, label, icon]) => {
                  const on = tab === name;
                  return (
                    <Pressable key={name} onPress={() => openTab(name)} style={({ hovered }) => [a.navItem, hovered && a.navHover, on && a.navOn]}>
                      <Ionicons name={on ? icon : `${icon}-outline`} size={19} color={on ? C.accent : C.body} />
                      <Text style={[a.navText, on && { color: C.ink }]}>{label}</Text>
                    </Pressable>
                  );
                })}
              </View>

              <View style={{ gap: 4, marginTop: 20, paddingTop: 16, borderTopWidth: 1, borderColor: C.rule }}>
                <Pressable onPress={openPast} style={({ hovered }) => [a.navItem, hovered && a.navHover]}>
                  <Ionicons name="calendar-outline" size={19} color={C.body} />
                  <Text style={a.navText}>Past days</Text>
                </Pressable>
                <Pressable onPress={() => setShowInfo(true)} style={({ hovered }) => [a.navItem, hovered && a.navHover]}>
                  <Ionicons name="information-circle-outline" size={19} color={C.body} />
                  <Text style={a.navText}>About</Text>
                </Pressable>
              </View>

              <View style={{ flex: 1 }} />
              <View style={a.sideBottom}>
                {notesSwitch}
                <Pressable onPress={() => load()} style={a.refresh}>
                  <Ionicons name="refresh" size={14} color={C.muted} />
                  <Text style={a.small}>{loading ? "Refreshing…" : offline ? "Offline" : lastChecked(checkedAt)}</Text>
                </Pressable>
              </View>
            </View>

            <View style={a.deskMain}>
              <View style={a.deskInner}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <View style={a.deskHeader}>
                    <Text style={a.deskTitle}>{current[1]}</Text>
                    <Text style={a.deskSub}>{current[3]}</Text>
                  </View>
                  {page}
                </View>
                {showCharts && debrief && (
                  <View style={a.chartsCol}>
                    <ChartsPanel date={debrief.date} focus={focus} onFocus={setFocus} />
                  </View>
                )}
              </View>
            </View>
          </View>
        ) : (
          // ---------- Phone: header on top, tabs on the bottom ----------
          <>
            <View style={a.header}>
              {tab === "Debrief"
                ? (
                  <View style={a.logoRow}>
                    <Logo size={24} />
                    <Text style={a.brand}>Macro<Text style={{ color: C.accent }}>Watch</Text></Text>
                  </View>
                )
                : <Text style={a.title}>{current[1]}</Text>}
              <View style={a.headerRight}>
                <Pressable onPress={openPast} hitSlop={10} accessibilityLabel="Past days">
                  <Ionicons name="calendar-outline" size={22} color={C.body} />
                </Pressable>
                <Pressable onPress={() => setShowInfo(true)} hitSlop={10} accessibilityLabel="About">
                  <Ionicons name="information-circle-outline" size={24} color={C.body} />
                </Pressable>
                {notesSwitch}
              </View>
            </View>
            {page}
            <View style={[a.tabBar, { paddingBottom: Math.max(insets.bottom, 12) }]}>
              {TABS.map(([name, label, icon]) => {
                const on = tab === name;
                return (
                  <Pressable key={name} onPress={() => openTab(name)} style={a.tabButton}>
                    <Ionicons name={on ? icon : `${icon}-outline`} size={23} color={on ? C.accent : C.muted} />
                    <Text style={[a.tabText, on && { color: C.accent }]}>{label}</Text>
                  </Pressable>
                );
              })}
            </View>
          </>
        )}

        {/* Key term sheet: slides up when you tap a highlighted word */}
        <Sheet visible={!!term} onClose={() => setTerm(null)} desktop={desktop} bottom={insets.bottom}>
          <Text style={a.sheetTitle}>{termKey || term}</Text>
          <Text style={s.body}>{entry?.def || "No definition saved for this term yet."}</Text>
          {entry?.analogy ? <InfoBlock icon="bulb-outline" title="Think of it like">{entry.analogy}</InfoBlock> : null}
          {entry?.today ? <InfoBlock icon="pulse-outline" title="Today">{entry.today}</InfoBlock> : null}
          <Pressable style={a.close} onPress={() => setTerm(null)}>
            <Text style={a.closeText}>Got it</Text>
          </Pressable>
        </Sheet>

        {/* Past days */}
        <Sheet visible={showPast} onClose={() => setShowPast(false)} desktop={desktop} bottom={insets.bottom}>
          <Text style={a.sheetTitle}>Past days</Text>
          <ScrollView style={{ maxHeight: 420 }}>
            {!archive && <ActivityIndicator color={C.accent} style={{ marginVertical: 20 }} />}
            {archive && archive.length === 0 && <Text style={s.body}>Older debriefs will show up here.</Text>}
            {(archive || []).map((day) => (
              <Pressable key={day.date} onPress={() => pickDay(day.date)} style={a.dayRow}>
                <View style={[a.dot, { backgroundColor: MOOD_COLOR[day.mood] || C.muted }]} />
                <View style={{ flex: 1 }}>
                  <Text style={a.dayDate}>{niceDate(day.date)}{day.date === latest?.date ? " · Today" : ""}</Text>
                  <Text style={s.body} numberOfLines={2}>{day.headline}</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={C.muted} />
              </Pressable>
            ))}
          </ScrollView>
        </Sheet>

        {/* About and settings */}
        <Sheet visible={showInfo} onClose={() => setShowInfo(false)} desktop={desktop} bottom={insets.bottom}>
          <ScrollView style={{ maxHeight: 560 }}>
            <Text style={a.sheetTitle}>About MacroWatch</Text>
            <Text style={s.body}>
              Every market day after the 4pm close, MacroWatch explains what happened across stocks, bonds, currencies and
              commodities, why it happened, and what to watch next.
            </Text>
            {remindersSupported && (
              <View style={a.settingRow}>
                <View style={{ flex: 1 }}>
                  <Text style={a.extraTitle}>Daily reminder</Text>
                  <Text style={a.small}>4:45pm New York time, Monday to Friday</Text>
                </View>
                <Switch value={reminder} onValueChange={changeReminder} trackColor={{ false: C.raised, true: C.accent }} thumbColor="#ffffff" />
              </View>
            )}
            {streak ? (
              <InfoBlock icon="flame-outline" title="Your reading streak">
                {streak.count} market {streak.count === 1 ? "day" : "days"} in a row. Best: {streak.best}.
              </InfoBlock>
            ) : null}
            <InfoBlock icon="sparkles-outline" title="How it's written">
              Each debrief is written by AI (Claude, by Anthropic) from that day's market data and news. It can make mistakes,
              so check anything important against the original articles linked in Stories.
            </InfoBlock>
            <InfoBlock icon="shield-checkmark-outline" title="Not investment advice">
              MacroWatch is for learning only. Nothing in the app is a recommendation to buy or sell anything.
            </InfoBlock>
            <InfoBlock icon="library-outline" title="Sources">
              Prices from Yahoo Finance. Interest rates from the Federal Reserve Bank of St. Louis (FRED). Headlines link to their
              original publishers, including the Wall Street Journal, CNBC, MarketWatch, the Federal Reserve, the ECB and the Bank of England.
            </InfoBlock>
            <View style={{ flexDirection: "row", gap: 18, marginTop: 18 }}>
              <Text style={s.link} onPress={() => Linking.openURL(`${SITE_URL}privacy.html`)}>Privacy policy</Text>
              <Text style={s.link} onPress={() => Linking.openURL(`${SITE_URL}support.html`)}>Support</Text>
            </View>
          </ScrollView>
          <Pressable style={a.close} onPress={() => setShowInfo(false)}>
            <Text style={a.closeText}>Done</Text>
          </Pressable>
        </Sheet>
      </View>
    </TermContext.Provider>
  );
}

const a = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  headerRight: { flexDirection: "row", alignItems: "center", gap: 16 },
  banner: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: C.noteBg, borderRadius: 12, padding: 12, marginBottom: 16 },
  bannerText: { color: C.noteInk, fontSize: 14, fontWeight: "600", flex: 1 },
  dayRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, borderTopWidth: 1, borderColor: C.rule },
  dayDate: { color: C.ink, fontSize: 14, fontWeight: "700", marginBottom: 2 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  settingRow: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 18, padding: 14, backgroundColor: C.card, borderRadius: 14 },

  // phone
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 20, paddingBottom: 14 },
  logoRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  brand: { color: C.ink, fontSize: 20, fontWeight: "800", letterSpacing: -0.4 },
  title: { color: C.ink, fontSize: 30, fontWeight: "800", letterSpacing: -0.7 },
  toggle: { flexDirection: "row", alignItems: "center", gap: 10 },
  toggleText: { color: C.body, fontSize: 14 },
  content: { paddingHorizontal: 20, paddingBottom: 40 },
  footer: { color: C.muted, textAlign: "center", marginTop: 28, fontSize: 12, lineHeight: 18 },
  tabBar: {
    flexDirection: "row", justifyContent: "space-around", borderTopWidth: 1, borderTopColor: C.rule,
    backgroundColor: C.bg, paddingTop: 10,
  },
  tabButton: { alignItems: "center", gap: 3, minWidth: 64 },
  tabText: { color: C.muted, fontSize: 11, fontWeight: "600" },

  // desktop
  desk: { flex: 1, flexDirection: "row" },
  sidebar: { width: 232, backgroundColor: "#0e1215", borderRightWidth: 1, borderColor: C.rule, paddingHorizontal: 16, paddingTop: 28, paddingBottom: 20 },
  navItem: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 10 },
  navHover: { backgroundColor: C.card },
  navOn: { backgroundColor: C.accentBg },
  navText: { color: C.body, fontSize: 15, fontWeight: "600" },
  sideBottom: { gap: 14, borderTopWidth: 1, borderColor: C.rule, paddingTop: 16 },
  refresh: { flexDirection: "row", alignItems: "center", gap: 6 },
  small: { color: C.muted, fontSize: 12 },
  deskMain: { flex: 1 },
  deskInner: { flex: 1, flexDirection: "row", gap: 32, width: "100%", maxWidth: 1240, alignSelf: "center", paddingHorizontal: 40 },
  deskHeader: { paddingTop: 32, paddingBottom: 18, borderBottomWidth: 1, borderColor: C.rule, marginBottom: 4 },
  deskTitle: { color: C.ink, fontSize: 30, fontWeight: "800", letterSpacing: -0.7 },
  deskSub: { color: C.muted, fontSize: 14, marginTop: 4 },
  deskContent: { paddingTop: 24, paddingBottom: 60, maxWidth: 760 },
  chartsCol: { width: 340, paddingTop: 32 },

  // key term sheet (phone) / dialog (desktop)
  backdrop: { backgroundColor: "rgba(0,0,0,0.55)" },
  sheet: { backgroundColor: C.sheet, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 22, paddingBottom: 40 },
  dialogWrap: { justifyContent: "center", alignItems: "center" },
  dialog: { backgroundColor: C.sheet, borderRadius: 20, padding: 26, width: 460, maxWidth: "90%" },
  grab: { width: 38, height: 5, borderRadius: 3, backgroundColor: "#3a4246", alignSelf: "center", marginBottom: 18 },
  sheetTitle: { color: C.ink, fontSize: 24, fontWeight: "800", letterSpacing: -0.4, marginBottom: 8 },
  extra: { flexDirection: "row", gap: 12, marginTop: 16 },
  extraTitle: { color: C.ink, fontSize: 13, fontWeight: "700", marginBottom: 2 },
  close: { backgroundColor: C.accent, borderRadius: 14, paddingVertical: 15, alignItems: "center", marginTop: 24 },
  closeText: { color: C.accentInk, fontWeight: "700", fontSize: 16 },
});
