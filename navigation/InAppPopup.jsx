import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  View,
  Image,
  Text,
  TouchableOpacity,
  StyleSheet,
  Animated,
  Linking,
  AppState,
  BackHandler,
  useWindowDimensions,
} from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import axios from "axios";
import { useSelector } from "react-redux";
import { useFetchData_v2 } from "../hooks/Requestv2";
import { API_CONFIG } from "../hooks/api";
import { navigationRef } from "./navigationRef";

// In-app popup: a banner image over the current screen with a dimmed
// backdrop, an optional button and a close (X) button. Popups are created in
// the super admin web; the backend returns the ones for this user, and this
// component shows the right one for the screen the user is on.

// At most ONE popup per app open, so users are never flooded on tab
// switches. An "open" is a fresh start, or coming back after being away for
// NEW_OPEN_AFTER_MS (a quick switch to a bank app is not a new open).
let shownThisOpen = false;
let backgroundAt = null;
const NEW_OPEN_AFTER_MS = 30 * 60 * 1000;

// Popups already shown in earlier opens. Each open picks the highest
// priority popup not in here, so the estate's popups take turns; when all
// have had a turn the rotation starts again.
const rotated = new Set();

const SHOW_DELAY_MS = 700;

// Tab names that count as the same screen for targeting.
const SCREEN_ALIASES = { Errands: ["Errands", "ErrandsLeft"] };
const matchesScreen = (target, routeName) => {
  if (!target || target === "any") return true;
  return (SCREEN_ALIASES[target] || [target]).includes(routeName);
};

// Is a route with this name anywhere in the navigation state?
const hasRoute = (state, name) =>
  !!state?.routes?.some((r) => r.name === name || hasRoute(r.state, name));

const InAppPopup = () => {
  const { userDatav2 } = useSelector((state) => state?.authSlice);
  const token = userDatav2?.data?.token;
  const { width, height } = useWindowDimensions();

  const { data, refetch } = useFetchData_v2("api/v1/popup/active", "inAppPopups", {
    staleTime: 5 * 60 * 1000,
  });
  const popups = Array.isArray(data?.data) ? data.data : [];

  const [routeName, setRouteName] = useState(null);
  const [current, setCurrent] = useState(null); // popup on screen
  const [visible, setVisible] = useState(false);
  const [ratio, setRatio] = useState(1); // image height / width
  const scale = useRef(new Animated.Value(0.85)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  // Bumped on each new app open so the picker runs again.
  const [openTick, setOpenTick] = useState(0);

  // ── Track the current screen ─────────────────────────────────────────────
  const lastRoute = useRef(null);
  useEffect(() => {
    const update = () => {
      if (!navigationRef.isReady()) return;
      const name = navigationRef.getCurrentRoute()?.name || null;
      if (name === lastRoute.current) return;
      lastRoute.current = name;
      setRouteName(name);
    };
    update();
    const unsubscribe = navigationRef.addListener("state", update);
    return unsubscribe;
  }, []);

  // Refetch when the app comes back to the foreground (new popups, dates).
  // Coming back after a long time away counts as a new app open.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "background") {
        backgroundAt = Date.now();
      } else if (s === "active") {
        refetch();
        if (backgroundAt && Date.now() - backgroundAt >= NEW_OPEN_AFTER_MS) {
          shownThisOpen = false;
          setOpenTick((t) => t + 1);
        }
        backgroundAt = null;
      }
    });
    return () => sub.remove();
  }, [refetch]);

  // ── Pick and show one popup for this app open ────────────────────────────
  useEffect(() => {
    console.log("[InAppPopup] screen:", routeName, "popups:", popups.length);
    if (!token || !routeName || current || shownThisOpen) return;
    const candidates = popups.filter((p) => matchesScreen(p.targetScreen, routeName));
    if (!candidates.length) return;
    let next = candidates.find((p) => !rotated.has(p._id));
    if (!next) {
      // Everything here has had a turn: start the rotation again.
      candidates.forEach((p) => rotated.delete(p._id));
      next = candidates[0];
    }
    console.log("[InAppPopup] showing", next._id, "on", routeName);

    let cancelled = false;
    const timer = setTimeout(() => {
      // Load the image first so the backdrop never shows without the banner.
      Image.getSize(
        next.imageUrl,
        (w, h) => {
          if (cancelled) return;
          // The user may have moved on while the image loaded.
          const now = navigationRef.getCurrentRoute()?.name;
          if (!matchesScreen(next.targetScreen, now) || shownThisOpen) return;
          setRatio(w > 0 ? h / w : 1);
          rotated.add(next._id);
          shownThisOpen = true;
          setCurrent(next);
          setVisible(true);
          scale.setValue(0.85);
          opacity.setValue(0);
          Animated.parallel([
            Animated.spring(scale, { toValue: 1, useNativeDriver: true, friction: 7, tension: 70 }),
            Animated.timing(opacity, { toValue: 1, duration: 220, useNativeDriver: true }),
          ]).start();
        },
        (e) => {
          // Image failed to load: let the next popup have this turn.
          console.log("[InAppPopup] image failed", next.imageUrl, e?.message);
          rotated.add(next._id);
        },
      );
    }, SHOW_DELAY_MS);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [token, routeName, popups, current, openTick]);

  const markSeen = useCallback(
    (popupId, clicked) => {
      if (!token) return;
      axios
        .post(
          `${API_CONFIG.BASE_URL}api/v1/popup/${popupId}/seen`,
          { clicked },
          { headers: { Authorization: `Bearer ${token}` } },
        )
        .catch(() => {});
    },
    [token],
  );

  const close = (then) => {
    Animated.timing(opacity, { toValue: 0, duration: 180, useNativeDriver: true }).start(() => {
      setVisible(false);
      setCurrent(null);
      then?.();
    });
  };

  const handleClose = () => {
    if (current) markSeen(current._id, false);
    close();
  };

  const handleButton = () => {
    const p = current;
    if (!p) return;
    markSeen(p._id, true);
    close(() => {
      if (p.actionType === "url" && p.actionValue) {
        Linking.openURL(p.actionValue).catch(() => {});
      } else if (p.actionType === "screen" && p.actionValue && navigationRef.isReady()) {
        let target = p.actionValue;
        // Non-members have the Errands tab on the left as "ErrandsLeft".
        const state = navigationRef.getRootState();
        if (target === "Errands" && !hasRoute(state, "Errands") && hasRoute(state, "ErrandsLeft")) {
          target = "ErrandsLeft";
        }
        try {
          navigationRef.navigate(target);
        } catch (e) {
          console.log("[InAppPopup] cannot open screen", target, e?.message);
        }
      }
    });
  };

  // Android back button closes the popup instead of leaving the screen.
  useEffect(() => {
    if (!visible) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      handleClose();
      return true;
    });
    return () => sub.remove();
  }, [visible, current]);

  if (!current) return null;

  const hasButton = current.actionType !== "none" && !!current.buttonText;
  // Fit the banner: up to screen width minus margins, and leave room for the
  // button and close X below it.
  const maxW = width - 48;
  const maxH = height * 0.62 - (hasButton ? 70 : 0);
  let imgW = maxW;
  let imgH = imgW * ratio;
  if (imgH > maxH) {
    imgH = maxH;
    imgW = imgH / ratio;
  }

  return (
    // A full-screen layer over the app, not a <Modal>: iOS shows only one
    // Modal at a time, so a Modal here silently failed whenever another
    // pop-up (e.g. AppAlert) was already open.
    <View style={styles.overlay} pointerEvents={visible ? "auto" : "none"}>
      <Animated.View style={[styles.backdrop, { opacity }]}>
        <Animated.View style={[styles.content, { transform: [{ scale }] }]}>
          {/* Tapping the banner does the same as the button (if it has an action). */}
          <TouchableOpacity activeOpacity={0.9} onPress={handleButton} disabled={current.actionType === "none"}>
            <Image source={{ uri: current.imageUrl }} style={{ width: imgW, height: imgH, borderRadius: 16 }} resizeMode="contain" />
          </TouchableOpacity>

          {hasButton && (
            <TouchableOpacity style={styles.button} activeOpacity={0.85} onPress={handleButton}>
              <Text style={styles.buttonText} numberOfLines={1}>
                {current.buttonText}
              </Text>
            </TouchableOpacity>
          )}

          <TouchableOpacity
            style={styles.closeBtn}
            onPress={handleClose}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            accessibilityLabel="Close"
          >
            <MaterialCommunityIcons name="close" size={20} color="#FFFFFF" />
          </TouchableOpacity>
        </Animated.View>
      </Animated.View>
    </View>
  );
};

export default InAppPopup;

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 9999,
    elevation: 9999,
  },
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.6)",
    justifyContent: "center",
    alignItems: "center",
  },
  content: {
    alignItems: "center",
  },
  button: {
    marginTop: 18,
    minWidth: 200,
    paddingHorizontal: 36,
    paddingVertical: 14,
    borderRadius: 30,
    backgroundColor: "#10B981",
    alignItems: "center",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 6,
  },
  buttonText: {
    color: "#FFFFFF",
    fontSize: 17,
    fontWeight: "700",
  },
  closeBtn: {
    marginTop: 22,
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 2,
    borderColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
  },
});
