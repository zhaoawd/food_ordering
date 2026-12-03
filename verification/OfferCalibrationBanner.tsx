import { StyleSheet, Text, View } from "react-native";
import { ObservedPressable, ObservedText, ObservedView } from "./observation";

const sourceRef = { file: "verification/OfferCalibrationBanner.tsx", symbol: "OfferCalibrationBanner" };
const offerCopy = "活动期间，指定餐品满四十元可减五元。可继续挑选喜欢的餐品，凑单后在购物袋查看本单优惠明细。";

type Props = { buttonOffsetPt: number; onPress: () => void };

export function OfferCalibrationBanner({ buttonOffsetPt, onPress }: Props) {
  return (
    <View accessible={false} style={styles.row}>
      <ObservedView
        accessible
        accessibilityLabel="满减优惠"
        sourceRef={sourceRef}
        stableId="home.offer.banner"
        observationRole="container"
        style={styles.background}
      />
      <ObservedView
        accessible
        accessibilityLabel="减"
        accessibilityRole="image"
        sourceRef={sourceRef}
        stableId="home.offer.icon"
        observationRole="image"
        style={styles.icon}
      >
        <Text style={styles.iconText}>减</Text>
      </ObservedView>
      <ObservedText
        accessibilityRole="text"
        sourceRef={sourceRef}
        stableId="home.offer.copy"
        observationRole="text"
        observationStyle={styles.copyBox}
        style={styles.copy}
      >
        {offerCopy}
      </ObservedText>
      <ObservedPressable
        accessibilityRole="button"
        accessibilityLabel="去凑单"
        sourceRef={sourceRef}
        stableId="home.offer.button"
        observationRole="button"
        onPress={onPress}
        style={[styles.button, { left: buttonOffsetPt }]}
      >
        <Text style={styles.buttonText}>去凑单</Text>
      </ObservedPressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginHorizontal: -3,
    marginTop: 8,
    padding: 13,
    overflow: "hidden",
    borderRadius: 14,
  },
  background: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "#FFF0DF",
    borderColor: "#EFCDA9",
    borderWidth: 1,
    borderRadius: 14,
  },
  icon: {
    width: 24, height: 24, alignItems: "center", justifyContent: "center",
    backgroundColor: "#FFFFFF", borderRadius: 6,
  },
  iconText: { color: "#A33822", fontSize: 12, fontWeight: "700" },
  copyBox: { flex: 1, minWidth: 0 },
  copy: { color: "#241713", fontSize: 13, lineHeight: 20 },
  button: {
    width: 66, height: 32, alignItems: "center", justifyContent: "center",
    backgroundColor: "#A33822", borderRadius: 20,
  },
  buttonText: { color: "#FFFFFF", fontSize: 12, fontWeight: "700" },
});
