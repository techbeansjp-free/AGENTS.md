'use client';
import { Button as AriaButton, type ButtonProps as AriaButtonProps } from 'react-aria-components';
import styles from './Button.module.scss';

export type ButtonProps = AriaButtonProps & { variant?: 'primary' | 'secondary' };

// 見た目の決定（variant）だけを足す。操作・状態・a11yはReact Aria Components。
export function Button({ variant = 'primary', className, ...props }: ButtonProps) {
  return <AriaButton {...props} data-variant={variant} className={[styles.root, className].filter(Boolean).join(' ')} />;
}
