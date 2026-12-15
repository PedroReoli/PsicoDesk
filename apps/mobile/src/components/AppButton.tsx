import { useRef } from 'react';
import { useMotion } from '../theme/Motion';
import {
  Animated,
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  type PressableProps,
} from 'react-native';
import { colors, radius, spacing, typography } from '../theme/tokens';
interface Props extends PressableProps {
  label: string;
  loading?: boolean;
  tone?: 'primary' | 'secondary' | 'danger';
}
export function AppButton({
  label,
  loading = false,
  tone = 'primary',
  disabled,
  onPressIn,
  onPressOut,
  style,
  ...props
}: Props) {
  const animate = useMotion();
  const scale = useRef(new Animated.Value(1)).current;
  const press = (down: boolean) => {
    if (!animate) {
      scale.setValue(1);
      return;
    }
    Animated.timing(scale, {
      toValue: down ? 0.978 : 1,
      duration: down ? 65 : 95,
      useNativeDriver: true,
    }).start();
  };
  return (
    <Animated.View style={{ transform: [{ scale: animate ? scale : 1 }] }}>
      <Pressable
        onPressIn={(event) => {
          press(true);
          onPressIn?.(event);
        }}
        onPressOut={(event) => {
          press(false);
          onPressOut?.(event);
        }}
        accessibilityRole="button"
        accessibilityState={{ disabled: disabled || loading, busy: loading }}
        disabled={disabled || loading}
        style={(state) => [
          styles.base,
          styles[tone],
          state.pressed && styles.pressed,
          disabled && styles.disabled,
          typeof style === 'function' ? style(state) : style,
        ]}
        {...props}
      >
        {loading ? (
          <ActivityIndicator color={tone === 'secondary' ? colors.brand : colors.surface} />
        ) : (
          <Text style={[styles.label, tone === 'secondary' && styles.secondaryLabel]}>{label}</Text>
        )}
      </Pressable>
    </Animated.View>
  );
}
const styles = StyleSheet.create({
  base: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
    borderRadius: radius.md,
  },
  primary: { backgroundColor: colors.brand },
  secondary: { backgroundColor: colors.brandSoft, borderWidth: 1, borderColor: colors.brand },
  danger: { backgroundColor: colors.danger },
  label: { color: colors.surface, fontSize: typography.body, fontWeight: '700' },
  secondaryLabel: { color: colors.brandDark },
  pressed: { opacity: 0.84 },
  disabled: { opacity: 0.5 },
});
