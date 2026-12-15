import { createContext, useContext, useEffect, useState, type PropsWithChildren } from 'react';
import { AccessibilityInfo } from 'react-native';
const Motion = createContext(false);
export const useMotion = () => useContext(Motion);
export function MotionProvider({ children }: PropsWithChildren) {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    let initial = true;
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', (reduced) => {
      initial = false;
      setEnabled(!reduced);
    });
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((reduced) => {
        if (initial) setEnabled(!reduced);
      })
      .catch(() => undefined);
    return () => {
      initial = false;
      subscription.remove();
    };
  }, []);
  return <Motion.Provider value={enabled}>{children}</Motion.Provider>;
}
