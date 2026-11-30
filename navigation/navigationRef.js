import { createNavigationContainerRef } from "@react-navigation/native";

// Root navigation ref, so components mounted beside the navigators (like the
// in-app popup) can read the current screen and navigate.
export const navigationRef = createNavigationContainerRef();
