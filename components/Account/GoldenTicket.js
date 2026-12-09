import React, { useEffect, useRef, useState } from "react";
import { Animated, Easing, Image, StyleSheet, Text, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useFetchData_v2 } from "../../hooks/Requestv2";

// Golden ticket: shown on a paid-up resident's profile so estate security can
// see at a glance that their dues are cleared. The backend decides who gets
// it (estate opt-in, nothing overdue, actually paid). The live clock and the
// moving shine make a screenshot easy to spot: in a screenshot both freeze.

const GOLD = "#E8B923";
const GOLD_DARK = "#8A6A00";
const BROWN = "#3D2B00";

const pad = (n) => String(n).padStart(2, "0");

const LiveClock = () => {
  const [now, setNow] = useState(new Date());
  const pulse = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.2, duration: 600, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: 600, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => {
      clearInterval(id);
      loop.stop();
    };
  }, [pulse]);

  const time = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
  const date = now.toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });

  return (
    <View style={styles.clockRow}>
      <Animated.View style={[styles.liveDot, { opacity: pulse }]} />
      <Text style={styles.liveText}>LIVE</Text>
      <Text style={styles.clockTime}>{time}</Text>
      <Text style={styles.clockDate}>{date}</Text>
    </View>
  );
};

const Shine = ({ width }) => {
  const x = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!width) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(x, {
          toValue: 1,
          duration: 1800,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.delay(700),
        Animated.timing(x, { toValue: 0, duration: 0, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [width, x]);

  if (!width) return null;

  const translateX = x.interpolate({
    inputRange: [0, 1],
    outputRange: [-120, width + 120],
  });

  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.shine, { transform: [{ translateX }, { skewX: "-20deg" }] }]}
    />
  );
};

export default function GoldenTicket({ name, photo }) {
  const [width, setWidth] = useState(0);

  // Always re-check on open, so the ticket goes away as soon as a due is
  // overdue.
  const { data } = useFetchData_v2(
    "api/v1/householdDue/golden-ticket",
    "getGoldenTicket",
    { staleTime: 0, refetchOnMount: "always" },
  );

  const ticket = data?.data;
  if (!ticket?.eligible) return null;

  return (
    <View
      style={styles.card}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
    >
      <Shine width={width} />

      <View style={styles.titleRow}>
        <MaterialCommunityIcons name="ticket-confirmation" size={26} color={BROWN} />
        <Text style={styles.title}>GOLDEN TICKET</Text>
      </View>

      <View style={styles.personRow}>
        {photo ? (
          <Image source={{ uri: photo }} style={styles.photo} />
        ) : (
          <View style={[styles.photo, styles.photoEmpty]}>
            <MaterialCommunityIcons name="account" size={40} color={GOLD_DARK} />
          </View>
        )}
        <View style={{ flex: 1 }}>
          <Text style={styles.name} numberOfLines={2}>
            {name}
          </Text>
          {!!ticket.household?.address && (
            <Text style={styles.address} numberOfLines={2}>
              {ticket.household.address}
            </Text>
          )}
        </View>
      </View>

      <View style={styles.clearedPill}>
        <MaterialCommunityIcons name="check-decagram" size={18} color="#FFFFFF" />
        <Text style={styles.clearedText}>DUES CLEARED</Text>
      </View>

      <LiveClock />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: GOLD,
    borderRadius: 20,
    borderWidth: 3,
    borderColor: GOLD_DARK,
    padding: 18,
    marginBottom: 16,
    overflow: "hidden",
    shadowColor: GOLD_DARK,
    shadowOpacity: 0.35,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  shine: {
    position: "absolute",
    top: -40,
    bottom: -40,
    width: 60,
    backgroundColor: "rgba(255,255,255,0.45)",
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 14,
  },
  title: {
    fontSize: 22,
    fontWeight: "900",
    letterSpacing: 2,
    color: BROWN,
    marginLeft: 8,
  },
  personRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 14,
  },
  photo: {
    width: 72,
    height: 72,
    borderRadius: 36,
    borderWidth: 3,
    borderColor: "#FFFFFF",
    marginRight: 14,
  },
  photoEmpty: {
    backgroundColor: "#FFF3C4",
    alignItems: "center",
    justifyContent: "center",
  },
  name: {
    fontSize: 18,
    fontWeight: "800",
    color: BROWN,
  },
  address: {
    fontSize: 15,
    fontWeight: "600",
    color: BROWN,
    marginTop: 4,
  },
  clearedPill: {
    flexDirection: "row",
    alignSelf: "center",
    alignItems: "center",
    backgroundColor: "#047857",
    borderRadius: 999,
    paddingVertical: 6,
    paddingHorizontal: 16,
    marginBottom: 14,
  },
  clearedText: {
    color: "#FFFFFF",
    fontWeight: "800",
    fontSize: 15,
    letterSpacing: 1,
    marginLeft: 6,
  },
  clockRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(61,43,0,0.12)",
    borderRadius: 12,
    paddingVertical: 8,
  },
  liveDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: "#DC2626",
    marginRight: 5,
  },
  liveText: {
    color: "#DC2626",
    fontWeight: "800",
    fontSize: 12,
    marginRight: 10,
  },
  clockTime: {
    color: BROWN,
    fontWeight: "800",
    fontSize: 20,
    fontVariant: ["tabular-nums"],
    marginRight: 10,
  },
  clockDate: {
    color: BROWN,
    fontWeight: "600",
    fontSize: 13,
  },
});
