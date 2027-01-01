import { useIsFocused } from "@react-navigation/native";

/** Whether this page is the one on screen. In the app a page stays mounted under the page opened above it. Web twin: always true. */
export const usePageFocused = (): boolean => useIsFocused();
