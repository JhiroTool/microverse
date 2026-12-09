import { Text as NativeText, type TextProps } from 'react-native';

import { textVariants, type TextVariant } from '@/theme';

export interface AppTextProps extends TextProps {
  variant?: TextVariant;
  /** Overrides the token colour for a single case (never a literal). */
  tone?: string;
}

export function AppText({ variant = 'body', tone, style, ...rest }: AppTextProps) {
  return <NativeText {...rest} style={[textVariants[variant], tone ? { color: tone } : null, style]} />;
}
