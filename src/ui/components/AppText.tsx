import { Text, TextProps, TextStyle } from 'react-native';
import { TYPO } from '@/ui/design-system/tokens';
import { useColors } from '@/ui/design-system/ThemeProvider';

type Variant = keyof typeof TYPO;

const VARIANT_COLOR_MAP: Record<Variant, 'primary' | 'secondary' | 'muted'> = {
  screenTitle: 'primary',
  heroTitle: 'primary',
  sectionHeader: 'muted',
  cardTitle: 'primary',
  body: 'secondary',
  bodyBold: 'primary',
  caption: 'muted',
  label: 'muted',
  metric: 'primary',
  button: 'primary',
};

interface AppTextProps extends TextProps {
  variant?: Variant;
  color?: string;
}

export function AppText({
  variant = 'body',
  color,
  style,
  ...rest
}: AppTextProps) {
  const colors = useColors();
  const base = TYPO[variant] as TextStyle;
  const defaultColor = colors.text[VARIANT_COLOR_MAP[variant]];
  return <Text style={[base, { color: color ?? defaultColor }, style]} {...rest} />;
}
