import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  View,
  Image,
  Text,
  TouchableOpacity,
  StyleSheet,
  Modal,
  Animated,
  Linking,
  AppState,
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

// Popups already shown since the app was launched (so "every app open"
// popups show once per launch, not on every tab switch).
const shownThisLaunch = new Set();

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
  // Only one popup per screen visit; cleared when the screen changes.
  const shownOnThisScreen = useRef(false);

  // ── Track the current screen ─────────────────────────────────────────────
  const lastRoute = useRef(null);
  useEffect(() => {
    const update = () => {
      if (!navigationRef.isReady()) return;
      const name = navigationRef.getCurrentRoute()?.name || null;
      if (name === lastRoute.current) return;
      lastRoute.current = name;
      shownOnThisScreen.current = false;
      setRouteName(name);
    };
    update();
    const unsubscribe = navigationRef.addListener("state", update);
    return unsubscribe;
  }, []);

  // Refetch when the app comes back to the foreground (new popups, dates).
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") refetch();
    });
    return () => sub.remove();
  }, [refetch]);

  // ── Pick and show a popup for this screen ────────────────────────────────
  useEffect(() => {
    if (!token || !routeName || current || shownOnThisScreen.current) return;
    const next = popups.find(
      (p) => !shownThisLaunch.has(p._id) && matchesScreen(p.targetScreen, routeName),
    );
    if (!next) return;

    let cancelled = false;
    const timer = setTimeout(() => {
      // Load the image first so the backdrop never shows without the banner.
      Image.getSize(
        next.imageUrl,
        (w, h) => {
          if (cancelled) return;
          // The user may have moved on while the image loaded.
          const now = navigationRef.getCurrentRoute()?.name;
          if (!matchesScreen(next.targetScreen, now)) return;
          setRatio(w > 0 ? h / w : 1);
          shownThisLaunch.add(next._id);
          shownOnThisScreen.current = true;
          setCurrent(next);
          setVisible(true);
          scale.setValue(0.85);
          opacity.setValue(0);
          Animated.parallel([
            Animated.spring(scale, { toValue: 1, useNativeDriver: true, friction: 7, tension: 70 }),
            Animated.timing(opacity, { toValue: 1, duration: 220, useNativeDriver: true }),
          ]).start();
        },
        () => {
          // Image failed to load: skip this popup for this launch.
          shownThisLaunch.add(next._id);
        },
      );
    }, SHOW_DELAY_MS);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [token, routeName, popups, current]);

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
    <Modal transparent visible={visible} animationType="none" statusBarTranslucent onRequestClose={handleClose}>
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
    </Modal>
  );
};

export default InAppPopup;

const styles = StyleSheet.create({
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
