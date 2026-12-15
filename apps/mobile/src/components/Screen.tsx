import { useEffect, useRef, type PropsWithChildren, type ReactNode } from 'react';
import { useMotion } from '../theme/Motion';
import { Animated, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, spacing, typography } from '../theme/tokens';
export function Screen({
  title,
  description,
  action,
  children,
  scroll = true,
}: PropsWithChildren<{
  title: string;
  description?: string;
  action?: ReactNode;
  scroll?: boolean;
}>) {
  const motion = useMotion();
  const enter = useRef(new Animated.Value(motion ? 0 : 1)).current;
  useEffect(() => {
    if (!motion) {
      enter.setValue(1);
      return;
    }
    const animation = Animated.timing(enter, { toValue: 1, duration: 120, useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [motion, enter]);
  const content = (
    <Animated.View
      style={[
        styles.content,
        {
          opacity: enter.interpolate({ inputRange: [0, 1], outputRange: [0.75, 1] }),
          transform: [
            { translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [4, 0] }) },
          ],
        },
      ]}
    >
      <View style={styles.header}>
        <View style={styles.heading}>
          <Text accessibilityRole="header" style={styles.title}>
            {title}
          </Text>
          {description ? <Text style={styles.description}>{description}</Text> : null}
        </View>
        {action}
      </View>
      {children}
    </Animated.View>
  );
  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      {scroll ? (
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          {content}
        </ScrollView>
      ) : (
        content
      )}
    </SafeAreaView>
  );
}
const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  scroll: { flexGrow: 1 },
  content: { flex: 1, padding: spacing.lg, gap: spacing.lg },
  header: {
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingBottom: spacing.lg,
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  heading: { flex: 1, gap: spacing.xs },
  title: { color: colors.ink, fontSize: typography.title, fontWeight: '800', letterSpacing: -0.6 },
  description: { color: colors.muted, fontSize: typography.label, lineHeight: 20 },
});
